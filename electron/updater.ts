/**
 * 自动更新（仅安装版）：electron-updater 双源（GitHub Releases / CNB Releases）。
 *
 * 规则：
 * - 只在打包态生效；开发态返回可读错误，不假装检查成功。
 * - 每次检查先并行探测两个源的 latest.yml，选响应更快的源；失败自动切到另一源重试一次。
 * - 检查到新版本后自动下载；下载完成由用户点「重启并安装」或退出时自动安装。
 * - 当前构建未签名：显式跳过 electron-updater 的发布者签名校验，并在发布说明披露
 *   NotSigned 风险；未来接入签名后应删除 verifyUpdateCodeSignature 覆盖。
 *
 * 源约定：
 * - GitHub 用 `releases/latest/download`，最新 Release 必须带 latest.yml + 安装包。
 * - CNB 用仓库内 `updates/latest.yml` 作为稳定指针（内容里的 url 指向 CNB Release 附件），
 *   这样无需知道具体 tag 就能发现版本；发布新版本时要同步更新该文件。
 */
import { app, net } from 'electron';
import type { BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateCheck } from '../shared/types';

interface UpdateFeed {
  id: 'github' | 'cnb' | 'custom';
  label: string;
  /** generic provider 的 base URL：会拼接 /latest.yml 与相对文件名 */
  base: string;
  /** 给用户看的发布页 */
  page: string;
}

const GITHUB_FEED: UpdateFeed = {
  id: 'github',
  label: 'GitHub',
  base: 'https://github.com/Wotrix/Tongzip/releases/latest/download',
  page: 'https://github.com/Wotrix/Tongzip/releases/latest',
};

const CNB_FEED: UpdateFeed = {
  id: 'cnb',
  label: 'CNB',
  base: 'https://cnb.cool/NTZ-333/TongZip/-/git/raw/feat/shadcn-migration/updates',
  page: 'https://cnb.cool/NTZ-333/TongZip/-/releases',
};

const FEEDS: UpdateFeed[] = [CNB_FEED, GITHUB_FEED];
const RELEASE_URL = GITHUB_FEED.page;
/** 探测单源的上限：超过就当作不可用，交给另一源 */
const PROBE_TIMEOUT_MS = 2500;

let getWin: (() => BrowserWindow | null) | null = null;
let initialized = false;
let activeFeed: UpdateFeed | null = null;
let spareFeed: UpdateFeed | null = null;
let failoverAttempted = false;

function send(ev: UpdateCheck): void {
  const w = getWin?.();
  if (!w || w.isDestroyed()) return;
  w.webContents.send('tz:update-event', ev);
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 把 electron-updater / 网络错误翻成用户能读懂的一句话 */
function friendly(e: unknown): string {
  const m = errText(e);
  if (/No published versions|Cannot find channel|404/i.test(m)) return '更新服务器上还没有正式版本';
  if (/rate limit|403|429/i.test(m)) return '更新服务器限流，请稍后重试';
  if (/net::|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONN|socket hang up|ERR_CONNECTION/i.test(m)) {
    return '无法连接更新服务器，请检查网络后重试';
  }
  if (/signature|publisher/i.test(m)) return '更新包签名校验失败（当前构建未签名）';
  return `更新检查失败：${m}`;
}

function isRetriable(e: unknown): boolean {
  return /net::|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONN|socket hang up|ERR_CONNECTION|403|404|429|50\d/i.test(errText(e));
}

/** 探测一个源的 latest.yml：返回耗时(ms)，超时/404/内容不对返回 null */
async function probeFeed(feed: UpdateFeed, timeoutMs = PROBE_TIMEOUT_MS): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const url = `${feed.base}/latest.yml?probe=${Date.now()}`;
    const res = await net.fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const text = await res.text();
    /* 只认带 sha512 的通道文件，避免把 404 页面/登录页当成可用源 */
    if (!/^\s*sha512\s*:/m.test(text) || !/^\s*version\s*:/m.test(text)) return null;
    return Date.now() - started;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 选源：环境变量优先；否则两源并发测速，取最快可用者 */
async function pickFeed(): Promise<UpdateFeed> {
  const custom = process.env.TONGZIP_UPDATE_URL;
  if (custom) {
    return { id: 'custom', label: '自定义源', base: custom, page: custom };
  }
  const measured = await Promise.all(
    FEEDS.map(async (feed) => ({ feed, ms: await probeFeed(feed) })),
  );
  const usable = measured
    .filter((x): x is { feed: UpdateFeed; ms: number } => x.ms !== null)
    .sort((a, b) => a.ms - b.ms);
  if (!usable.length) throw new Error('所有更新源均不可达');
  return usable[0].feed;
}

function applyFeed(feed: UpdateFeed): void {
  activeFeed = feed;
  autoUpdater.setFeedURL({ provider: 'generic', url: feed.base });
}

export function initUpdater(getWindow: () => BrowserWindow | null): void {
  if (initialized) return;
  initialized = true;
  getWin = getWindow;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  /* Inno 安装器只认 /VERYSILENT；electron-updater 仍按 NSIS 习惯传 /S 或只传 --updated。
     在 spawnLog 出口统一补成 /VERYSILENT，避免 Inno 为 /S 重启自身时被安装器互斥量挡住。 */
  const originalSpawnLog = (autoUpdater as unknown as {
    spawnLog: (cmd: string, args?: string[], env?: unknown, stdio?: unknown) => Promise<boolean>;
  }).spawnLog.bind(autoUpdater);
  (autoUpdater as unknown as {
    spawnLog: (cmd: string, args?: string[], env?: unknown, stdio?: unknown) => Promise<boolean>;
  }).spawnLog = (cmd, args = [], env, stdio) => {
    const next = args.map((a) => (a === '/S' ? '/VERYSILENT' : a));
    if (next.includes('--updated') && !next.includes('/VERYSILENT') && !next.includes('/SILENT')) {
      next.unshift('/VERYSILENT');
    }
    return originalSpawnLog(cmd, next, env, stdio);
  };
  /* 未签名阶段：跳过发布者签名校验（发布说明已披露 NotSigned）；签名接入后必须移除 */
  (autoUpdater as unknown as {
    verifyUpdateCodeSignature: (publisherName: string[], path: string) => Promise<string | null>;
  }).verifyUpdateCodeSignature = async () => null;

  autoUpdater.on('checking-for-update', () => send({ status: 'checking', url: activeFeed?.page ?? RELEASE_URL }));
  autoUpdater.on('update-available', (info) =>
    send({ status: 'available', latest: info.version, url: activeFeed?.page ?? RELEASE_URL }));
  autoUpdater.on('update-not-available', (info) =>
    send({ status: 'latest', latest: info.version, url: activeFeed?.page ?? RELEASE_URL }));
  autoUpdater.on('download-progress', (p) =>
    send({
      status: 'downloading',
      percent: Math.max(0, Math.min(100, Math.round(p.percent))),
      transferred: p.transferred,
      total: p.total,
      url: activeFeed?.page ?? RELEASE_URL,
    }));
  autoUpdater.on('update-downloaded', (info) =>
    send({ status: 'downloaded', latest: info.version, url: activeFeed?.page ?? RELEASE_URL }));
  autoUpdater.on('error', (e) => {
    /* 下载/检查失败且还有备用源：切过去重试一次，实现「哪个快用哪个，挂了换另一个」 */
    if (!failoverAttempted && spareFeed && isRetriable(e)) {
      failoverAttempted = true;
      const failed = activeFeed?.label ?? '当前源';
      const next = spareFeed;
      spareFeed = null;
      applyFeed(next);
      send({
        status: 'checking',
        url: next.page,
        message: `${failed} 不可用，已切换到 ${next.label}`,
      });
      void autoUpdater.checkForUpdates().catch((err) => {
        send({ status: 'error', message: friendly(err), url: next.page });
      });
      return;
    }
    send({ status: 'error', message: friendly(e), url: activeFeed?.page ?? RELEASE_URL });
  });
}

/** 手动检查：返回检查结果；下载进度由 tz:update-event 推送 */
export async function checkForUpdate(): Promise<UpdateCheck> {
  if (!app.isPackaged) {
    return { status: 'error', message: '开发模式不执行自动更新检查', url: RELEASE_URL };
  }
  try {
    const feed = await pickFeed();
    spareFeed = FEEDS.find((f) => f.id !== feed.id) ?? null;
    failoverAttempted = false;
    applyFeed(feed);

    const r = await autoUpdater.checkForUpdates();
    if (!r) return { status: 'notfound', url: feed.page };
    const latest = r.updateInfo.version;
    if (!latest) return { status: 'notfound', url: feed.page };
    return latest !== app.getVersion()
      ? { status: 'available', latest, url: feed.page }
      : { status: 'latest', latest, url: feed.page };
  } catch (e) {
    const msg = errText(e);
    if (/No published versions|Cannot find channel|404/i.test(msg)) {
      return { status: 'notfound', url: activeFeed?.page ?? RELEASE_URL };
    }
    return { status: 'error', message: friendly(e), url: activeFeed?.page ?? RELEASE_URL };
  }
}

/** 启动后静默检查一次（仅打包态）；错误不打扰用户，设置页手动检查时再展示 */
export function scheduleStartupCheck(): void {
  if (!app.isPackaged) return;
  setTimeout(() => { void checkForUpdate().catch(() => undefined); }, 15_000);
}

/** 立即退出并安装已下载的更新 */
export function installUpdate(): void {
  autoUpdater.quitAndInstall(false, true);
}
