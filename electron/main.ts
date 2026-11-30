/**
 * TongZip 主进程 — 窗口、生命周期、IPC 装配、命令行任务调度
 *
 * 窗口走 frameless + 自绘标题栏;主题色由渲染层通知,同步到原生背景。
 */
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, nativeImage, screen, shell, Menu } from 'electron';
import { exec } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import type {
  AppAbout, ArchiveFile, ArchiveFormat, ArchiveInfo, CompatWarning, CompressJob, ConflictChoice, ConflictRequest, DirectEditEvent, EngineInfo, EntryEdit, ExtractJob, ExtractStart, FileHashResult, FolderEntry, IpcResult, LaunchPayload, MiniPayload,
  PreviewPayload, ProgressEvent, ScanProgress, Settings, ShelfItem, ShellState, TxnRecoveryInfo, UpdateCheck,
} from '../shared/types';
import { ERR, ASSOC_EXTS, isArchiveExt, tokenToFormat } from '../shared/types';
import {
  EngineError, cancelTask, checkCompatIssues, computeEntryHash, computeFileHash, configureGuard, configureTxnJournal, defaultOutputFor, detectEngine, extractConflicts, extractSingleToTemp,
  inferFormat, isArchivePath, listArchive, materializeInner, pauseTask, preflightCompress, assertZipPw, previewEntry, quickExtractDest, recoverStaleTransactions, replaceEntryInArchive,
  smartExtractDest, fullEngineInfo, sweepStaleTxnTmp,
  runCompress, runConvert, runDelete, runEdit, runExtract, runTest, totalSize,
} from './engine';
import {
  backfillTaskPaths, clearTaskHistory, configureTaskHistory, flushTaskHistory, getTaskHistory, loadTaskHistory, observeTaskEvent, removeTaskHistory,
} from './history';
import { installShell, associationStatus, clearAssociation, registerDefaultAppCapabilities, setAssociation, shellStatus, uninstallShell, unregisterDefaultAppCapabilities } from './shell';
import { checkForUpdate, initUpdater, installUpdate, scheduleStartupCheck } from './updater';
import {
  initPasswordBook, listEntries as pwList, findPassword as pwFind,
  putEntry as pwPut, removeEntry as pwRemove, clearEntries as pwClear,
} from './passwordbook';

/* ------------------------------------------------------------------ */
/* 常量与状态                                                          */
/* ------------------------------------------------------------------ */

const DEV_URL = process.env.VITE_DEV_SERVER_URL;

/* 关于页与更新源:仓库名以远程 origin 为准(Wotrix/Tongzip) */
const REPO = 'Wotrix/Tongzip';
const isWin = process.platform === 'win32';

let win: BrowserWindow | null = null;
/** 独立任务窗口:压缩启动时弹出,展示进行中任务进度 */
let taskWin: BrowserWindow | null = null;
/** 任务快照:taskId → 最新进度事件(任务窗口晚开时回放进行中任务;终态延迟清除) */
const taskFeed = new Map<string, ProgressEvent>();
/** 任务路径登记:taskId → 源包/输出/解压目标(任务窗「打开位置」双钮的数据源) */
interface TaskPaths { archive?: string; output?: string; dest?: string }
const taskPaths = new Map<string, TaskPaths>();
let pendingPayload: LaunchPayload | null = null;
/** 直启载荷:只执行任务并弹任务窗,主界面保持隐藏(需要用户决策时才显示) */
const DIRECT_ARCHIVE_FLAGS = new Set(['--extract', '--auto-extract', '--smart-extract', '--extract-here', '--extract-to']);
/** 主窗是否已显示过:直启模式下任务窗关闭时据此决定是否退出进程,避免留下看不见的常驻进程 */
let mainShown = false;

/** 极简 JSON 设置存储(同步读写,存于 userData 目录) */
const DEFAULTS: Settings = {
  theme: 'auto',
  enginePath: null,
  shellIntegration: false,
  contextMenu: {
    open: true, smartExtract: true, extractTo: true, extractHere: true, extractDialog: true, openWith: true,
    compress7z: true, compressZip: true, compressTarGz: true, compressDialog: true,
  },
  dblClickAction: 'mini',
  hoverPreviewDelay: 600,
  rememberPassword: false,
  taskWindowAutoClose: true,
  recentArchives: [],
  accent: 'violet',
  defaultFormat: '7z',
  defaultLevel: 5,
  showRecentOpen: true,
  showRecentTasks: true,
  sidebarWidth: 220,
  sidebarCollapsed: false,
  treeWidth: 160,
  browseDetails: true,
  toolbarLabels: false,
  uiStyle: 'soft',
  browseTreeRail: false,
  browseViewMode: 'list',
  listColumnWidths: {},
  hiddenColumns: [],
  guard: {}, // 缺省=引擎侧 DEFAULT_GUARD 安全默认值;用户覆盖只存差量
};
/** 设置存储:内存缓存 + 去抖落盘。此前 raw 每键重读文件、settings-set 逐键同步写,
 * 一次 patch 多个键会反复读写的磁盘;改为首次加载后常驻内存,变更后 150ms 合写一次 */
const settingsFile = () => path.join(app.getPath('userData'), 'tongzip-settings.json');
let settingsCache: Settings | null = null;
let settingsWriteTimer: ReturnType<typeof setTimeout> | null = null;

function flushSettings(): void {
  if (settingsWriteTimer) { clearTimeout(settingsWriteTimer); settingsWriteTimer = null; }
  if (!settingsCache) return;
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settingsCache, null, 2), 'utf8');
  } catch { /* 写入失败不阻断运行 */ }
}

const store = {
  get raw(): Settings {
    if (!settingsCache) {
      try {
        const raw = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) as Partial<Settings>;
        /* contextMenu 必须逐键合并:浅合并会让旧配置文件里的整块 contextMenu 覆盖默认值,
           升级后新增的菜单开关(smartExtract 等)变 undefined → falsy → 右键项不写入 */
        settingsCache = {
          ...DEFAULTS, ...raw,
          contextMenu: { ...DEFAULTS.contextMenu, ...(raw.contextMenu ?? {}) },
        } as Settings;
        /* 迁移:旧版本默认 dblClickAction=open;新增 Mini 后默认改为 mini。
           仅对「从未显式选过、仍是历史 open 且无迁移标记」的配置迁移一次;
           用户之后主动选 open/extractDialog/quickExtract 都带标记,不再被改。 */
        if (!settingsCache.dblClickMiniMigrated && raw.dblClickAction === 'open') {
          settingsCache.dblClickAction = 'mini';
          settingsCache.dblClickMiniMigrated = true;
          flushSettings();
        }
      } catch {
        settingsCache = { ...DEFAULTS };
      }
    }
    return settingsCache;
  },
  get(key: keyof Settings): Settings[keyof Settings] {
    return store.raw[key];
  },
  set(key: keyof Settings, value: unknown): void {
    settingsCache = { ...store.raw, [key]: value };
    if (!settingsWriteTimer) settingsWriteTimer = setTimeout(flushSettings, 150);
  },
};

/* ------------------------------------------------------------------ */
/* 命令行解析(shell 右键菜单 / 双击关联进入这里)                       */
/* ------------------------------------------------------------------ */

const OWN_SWITCHES = new Set(['--compress-as', '--compress-dialog', '--extract', '--smart-extract', '--extract-here', '--extract-to', '--extract-dialog', '--open']);

function parseArgv(argv: string[]): LaunchPayload | null {
  /* 不能直接 slice:dev 下 second-instance 的 argv 会被 Electron 注入额外开关(--allow-file-access…)
   * 及应用目录参数,统一过滤后只剩自己的开关与文件路径 */
  const appDir = path.resolve(app.getAppPath());
  /* 入口(main.js)必须排除:dev 移交时 Electron 重排 argv,入口可能落在 --open 与其目标之间被当成目标 */
  const entries = new Set([appDir, path.resolve(__dirname, 'main.js')]);
  const args = argv.slice(1).filter((a) => {
    if (OWN_SWITCHES.has(a)) return true;
    if (a.startsWith('-')) return false;
    return !entries.has(path.resolve(a));
  });
  const switchOf = (name: string) => args.findIndex((a) => a === `--${name}`);

  const tryPath = (p: string | undefined): string | null =>
    (p && fs.existsSync(p) ? p : null);

  const compressAsIdx = switchOf('compress-as');
  if (compressAsIdx >= 0) {
    const target = tryPath(args[compressAsIdx + 1]);
    /* ISS-11:token 原样移交渲染层经 shared 协议表解析;不再 default ".7z" 兜底,
       未识别的显式格式请求由渲染层明确报错,禁止静默改格式 */
    const token = args[compressAsIdx + 2];
    if (target) return { kind: 'compress', paths: [target], ...(token ? { token } : {}) };
  }
  const compressDialogIdx = switchOf('compress-dialog');
  if (compressDialogIdx >= 0) {
    const target = tryPath(args[compressDialogIdx + 1]);
    if (target) return { kind: 'compress', paths: [target] };
  }
  const smartIdx = switchOf('smart-extract');
  if (smartIdx >= 0) {
    const target = tryPath(args[smartIdx + 1]);
    if (target) return { kind: 'archive', paths: [target, '--smart-extract'] };
  }
  const extractIdx = switchOf('extract');
  if (extractIdx >= 0) {
    const target = tryPath(args[extractIdx + 1]);
    if (target) return { kind: 'archive', paths: [target, '--auto-extract'] };
  }
  const extractHereIdx = switchOf('extract-here');
  if (extractHereIdx >= 0) {
    const target = tryPath(args[extractHereIdx + 1]);
    if (target) return { kind: 'archive', paths: [target, '--extract-here'] };
  }
  const extractToIdx = switchOf('extract-to');
  if (extractToIdx >= 0) {
    const target = tryPath(args[extractToIdx + 1]);
    if (target) return { kind: 'archive', paths: [target, '--extract-to'] };
  }
  const extractDialogIdx = switchOf('extract-dialog');
  if (extractDialogIdx >= 0) {
    const target = tryPath(args[extractDialogIdx + 1]);
    if (target) return { kind: 'archive', paths: [target, '--extract-dialog'] };
  }
  const openIdx = switchOf('open');
  if (openIdx >= 0) {
    const target = tryPath(args[openIdx + 1]);
    if (target) return { kind: 'archive', paths: [target] };
  }
  // 直接传入的文件
  const real = args.filter((a) => !a.startsWith('-')).map(tryPath).filter((p): p is string => !!p);
  if (real.length) {
    if (isArchivePath(real[0])) return { kind: 'archive', paths: real };
    return { kind: 'compress', paths: real };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 窗口                                                                */
/* ------------------------------------------------------------------ */

function createWindow(showOnReady = true): BrowserWindow {
  const work = screen.getPrimaryDisplay().workAreaSize;
  /* 默认按“列表 + 预览面板”一起留宽,窗口稳定不随预览开关伸缩 */
  const width = Math.min(1312, Math.max(960, work.width - 64));
  const w = new BrowserWindow({
    width,
    height: 700,
    minWidth: 860,
    minHeight: 560,
    show: false,
    frame: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'), // Linux/开发期窗口图标;Windows 任务栏取自 icon.ico
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1b22' : '#ffffff',
    title: 'TongZip',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      /* 直启时主窗虽然隐藏,解压/压缩指令仍在它里面执行;Chromium 默认会重度节流隐藏窗口,
         任务会被拖到几秒后才开始,必须关掉节流 */
      backgroundThrottling: false,
    },
  });
  /* 直启载荷(右键直接压缩/解压)不亮主窗:只让任务窗出现,避免把用户拽进主界面 */
  w.once('ready-to-show', () => {
    if (!showOnReady) return;
    w.show();
    mainShown = true;
  });
  /* 主窗移动/缩放时,右侧抽屉贴住右缘并保持同高;最小化时一起收起 */
  w.on('resize', syncPreviewBounds);
  w.on('move', syncPreviewBounds);
  w.on('minimize', () => { if (previewWin && !previewWin.isDestroyed()) previewWin.hide(); });
  w.on('restore', () => { if (previewWin && !previewWin.isDestroyed()) previewWin.showInactive(); });
  if (DEV_URL) {
    w.loadURL(DEV_URL);
    w.webContents.openDevTools({ mode: 'detach' });
  } else {
    w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
  return w;
}

/** 独立文件夹浏览窗口(浏览视图右键「在新窗口浏览」手动调用;解压不再自动弹此窗) */
function openBrowseWindow(dir: string): void {
  const q = encodeURIComponent(dir);
  const w = new BrowserWindow({
    width: 1000,
    height: 660,
    minWidth: 800,
    minHeight: 500,
    show: false,
    frame: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1b22' : '#ffffff',
    title: 'TongZip',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  w.once('ready-to-show', () => w.show());
  if (DEV_URL) {
    void w.loadURL(`${DEV_URL}${DEV_URL.includes('?') ? '&' : '?'}window=folder&dir=${q}`);
  } else {
    void w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { query: { window: 'folder', dir: q } });
  }
}

/* 进度事件节流合帧:7za 大 archive 每秒可输出数十行日志,逐行×逐窗广播会打满 IPC;
 * 运行中事件每 100ms 转发一次(同任务仅保留最新帧),终态立即送达;广播剔除 log 字段(渲染层无消费者) */
const feedPending = new Map<string, ProgressEvent>();
let feedTimer: ReturnType<typeof setTimeout> | null = null;

function pushFeed(): void {
  feedTimer = null;
  const events = [...feedPending.values()];
  feedPending.clear();
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) continue;
    for (const ev of events) w.webContents.send('tz:progress', { ...ev, log: undefined });
  }
}

/** 向所有窗口广播一条事件:打开归档的阶段进度走这里(与任务进度 send 分开,不写快照与历史) */
function broadcast(channel: string, data: unknown): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(channel, data);
  }
}

function send(ev: ProgressEvent, presetPaths?: TaskPaths): void {
  if (presetPaths && !taskPaths.has(ev.taskId)) {
    taskPaths.set(ev.taskId, presetPaths);
  }
  const tp = presetPaths ?? taskPaths.get(ev.taskId);
  const fullTarget = tp?.archive || tp?.output || tp?.dest;
  const fullLabel = ev.label || (fullTarget ? path.basename(fullTarget) : undefined);
  /* 快照维护:任务窗口打开瞬间靠它回放已在跑的任务;终态 6s 后清理
   * taskFeed/feedPending 一律存剔除 log 的副本,并首帧注入完整 label 与 targetPath 杜绝竞态丢名 */
  const stripped: ProgressEvent = {
    ...ev,
    log: undefined,
    ...(fullLabel ? { label: fullLabel } : {}),
    ...(fullTarget ? { targetPath: fullTarget } : {}),
  };
  observeTaskEvent(stripped, tp);
  taskFeed.set(ev.taskId, stripped);
  if (ev.status !== 'running') setTimeout(() => taskFeed.delete(ev.taskId), 6000);
  feedPending.set(ev.taskId, stripped);
  if (ev.status !== 'running') {
    if (feedTimer) { clearTimeout(feedTimer); feedTimer = null; }
    pushFeed();
    return;
  }
  if (!feedTimer) feedTimer = setTimeout(pushFeed, 100);
}

/** 构造绑定归档/输出路径的事件发射器,确保 emitStart 首帧就有完整文件名与路径 */
const taskSender = (p: TaskPaths) => (ev: ProgressEvent) => send(ev, p);

/* 包内直接编辑自动写回会话管理 */
interface DirectEditSession {
  id: string;
  archive: string;
  entry: string;
  localFile: string;
  tempDir: string;
  password?: string;
  lastSha: string;
  watcher: fs.FSWatcher | null;
  timer: ReturnType<typeof setTimeout> | null;
  saving: boolean;
}
const directEdits = new Map<string, DirectEditSession>();

function closeDirectEdit(id: string): void {
  const s = directEdits.get(id);
  if (!s) return;
  if (s.timer) clearTimeout(s.timer);
  try { s.watcher?.close(); } catch { /* ignore */ }
  directEdits.delete(id);
  try { fs.rmSync(s.tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
  broadcast('tz:direct-edit-event', {
    id: s.id, archive: s.archive, entry: s.entry, status: 'closed',
  } satisfies DirectEditEvent);
}

function closeAllDirectEdits(): void {
  for (const id of [...directEdits.keys()]) closeDirectEdit(id);
}

/** 打开/唤回独立任务窗口(frameless 小窗,同 bundle 加 ?window=task 分流渲染) */
function openTaskWindow(): void {
  if (taskWin && !taskWin.isDestroyed()) {
    if (taskWin.isMinimized()) taskWin.restore();
    taskWin.show();
    taskWin.focus();
    return;
  }
  taskWin = new BrowserWindow({
    width: 520,
    height: 268,
    minWidth: 440,
    minHeight: 236,
    show: false,
    frame: false,
    title: 'TongZip 任务',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1b22' : '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  taskWin.once('ready-to-show', () => taskWin?.show());
  taskWin.on('closed', () => {
    taskWin = null;
    maybeQuitWhenHidden();
  });
  if (DEV_URL) {
    void taskWin.loadURL(`${DEV_URL}${DEV_URL.includes('?') ? '&' : '?'}window=task`);
  } else {
    void taskWin.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { query: { window: 'task' } });
  }
}

/** 直启模式(右键直接压缩/解压)下所有小窗都关了、主窗又从未亮过:
 *  先落盘、再销毁隐藏主窗,由 window-all-closed 走正常退出,避免留下看不见的常驻进程。
 *  (隐藏主窗时直接 exit/quit 会让 Chromium 崩,实测 0xC0000409) */
function maybeQuitWhenHidden(): void {
  if (mainShown) return;
  if (taskWin && !taskWin.isDestroyed()) return;
  if (conflictWin && !conflictWin.isDestroyed()) return;
  if (miniWin && !miniWin.isDestroyed()) return;
  setTimeout(() => {
    if (mainShown) return;
    if (taskWin && !taskWin.isDestroyed()) return;
    if (conflictWin && !conflictWin.isDestroyed()) return;
    if (miniWin && !miniWin.isDestroyed()) return;
    flushSettings();
    flushTaskHistory();
    if (win && !win.isDestroyed()) win.destroy();
  }, 150);
}

/** 解压冲突上下文 + 独立冲突窗口(?window=conflict):只弹这个小窗,不亮主界面 */
let conflictWin: BrowserWindow | null = null;
let conflictReq: ConflictRequest | null = null;

function openConflictWindow(req: ConflictRequest): void {
  conflictReq = req;
  if (conflictWin && !conflictWin.isDestroyed()) {
    conflictWin.webContents.reload(); // 重新拉一次上下文
    conflictWin.show();
    conflictWin.focus();
    return;
  }
  conflictWin = new BrowserWindow({
    width: 520,
    height: 320,
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    title: 'TongZip 解压冲突',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1b22' : '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  conflictWin.once('ready-to-show', () => conflictWin?.show());
  conflictWin.on('closed', () => {
    conflictWin = null;
    conflictReq = null;
    maybeQuitWhenHidden();
  });
  if (DEV_URL) {
    void conflictWin.loadURL(`${DEV_URL}${DEV_URL.includes('?') ? '&' : '?'}window=conflict`);
  } else {
    void conflictWin.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { query: { window: 'conflict' } });
  }
}

/** Mini 快速浏览窗口上下文:按 webContents.id 隔离,允许同时打开多个 Mini 各看各的包 */
const miniContexts = new Map<number, MiniPayload>();
let miniWin: BrowserWindow | null = null;

/** Mini 紧凑浏览窗口(480×420 frameless,?window=mini 分流渲染)。
 *  与任务/冲突窗一致走同 bundle;窗口尺寸可缩放但列表区自适应。 */
function openMiniWindow(payload: MiniPayload): void {
  const ctx: MiniPayload = { archive: payload.archive, prefix: payload.prefix ?? '' };
  const w = new BrowserWindow({
    width: 480,
    height: 420,
    minWidth: 400,
    minHeight: 320,
    show: false,
    frame: false,
    resizable: true,
    title: 'TongZip Mini',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1b22' : '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  miniWin = w;
  /* 先取 id:closed 事件触发时 webContents 已销毁,再访问 w.webContents.id 会抛
     "Object has been destroyed"(点「打开工作区」关 Mini 时实测主进程崩溃) */
  const wcId = w.webContents.id;
  miniContexts.set(wcId, ctx);
  w.once('ready-to-show', () => { if (!w.isDestroyed()) w.show(); });
  w.on('closed', () => {
    miniContexts.delete(wcId);
    if (miniWin === w) miniWin = null;
    maybeQuitWhenHidden();
  });
  if (DEV_URL) {
    void w.loadURL(`${DEV_URL}${DEV_URL.includes('?') ? '&' : '?'}window=mini`);
  } else {
    void w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { query: { window: 'mini' } });
  }
}

/** 右侧预览抽屉:无边框、透明留白、贴主窗右缘全高滑出;不是独立标题栏窗口 */
const PREVIEW_CARD_W = 296;
const PREVIEW_PAD = 8;
const previewContexts = new Map<number, PreviewPayload>();
let previewWin: BrowserWindow | null = null;

function previewBounds(parent: BrowserWindow): Electron.Rectangle {
  const pb = parent.getBounds();
  const area = screen.getDisplayMatching(pb).workArea;
  const width = PREVIEW_CARD_W + PREVIEW_PAD * 2;
  const height = Math.max(360, pb.height);
  let x = pb.x + pb.width;
  if (x + width > area.x + area.width) x = area.x + area.width - width;
  const y = Math.min(Math.max(pb.y, area.y), area.y + area.height - height);
  return { x: Math.round(x), y: Math.round(y), width, height };
}

function syncPreviewBounds(): void {
  if (!previewWin || previewWin.isDestroyed() || !win || win.isDestroyed()) return;
  previewWin.setBounds(previewBounds(win));
}

function openPreviewWindow(payload: PreviewPayload): boolean {
  const parent = win && !win.isDestroyed() ? win : null;
  if (!parent) return false;
  const existing = previewWin && !previewWin.isDestroyed() ? previewWin : null;
  if (existing) {
    previewContexts.set(existing.webContents.id, payload);
    existing.webContents.send('tz:preview-data', payload);
    existing.setBounds(previewBounds(parent));
    if (!existing.isVisible()) existing.showInactive();
    return true;
  }
  const b = previewBounds(parent);
  const w = new BrowserWindow({
    ...b,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    parent,
    title: 'TongZip 预览',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  previewWin = w;
  const wcId = w.webContents.id;
  previewContexts.set(wcId, payload);
  w.once('ready-to-show', () => { if (!w.isDestroyed()) w.showInactive(); });
  w.on('closed', () => {
    previewContexts.delete(wcId);
    if (previewWin === w) previewWin = null;
    if (win && !win.isDestroyed()) win.webContents.send('tz:preview-closed');
  });
  if (DEV_URL) {
    void w.loadURL(`${DEV_URL}${DEV_URL.includes('?') ? '&' : '?'}window=preview`);
  } else {
    void w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { query: { window: 'preview' } });
  }
  return true;
}

function closePreviewWindow(): void {
  if (previewWin && !previewWin.isDestroyed()) previewWin.close();
}

/** 菜单结构版本:新增菜单项/改了注册表结构(AppliesTo、直启命令)时 +1,
 *  启动发现落盘版本落后就重写一次注册表,让老用户升级后无需手动点「重新注册」 */
const SHELL_MENU_VERSION = 8;

/** 直启载荷:解压三项 + 带格式 token 的压缩(--compress-as)。
 *  「打开」「压缩选项…」「解压到…」都要界面,不算直启。 */
function isDirectPayload(p: LaunchPayload | null): boolean {
  if (!p) return false;
  if (p.kind === 'compress') return !!p.token;
  return p.paths.some((x) => DIRECT_ARCHIVE_FLAGS.has(x));
}

/** 是否为「普通打开压缩包」:archive 载荷且没有直启解压 flag、没有 view 覆盖。
 *  这类载荷由 dblClickAction 决定去向;设为 mini 时主进程直接弹 Mini 窗,不亮主界面。 */
function isPlainArchiveOpen(p: LaunchPayload | null): boolean {
  return !!p && p.kind === 'archive' && !p.view && !isDirectPayload(p);
}

/** 显示主窗:只在需要用户决策时调用(密码、覆盖冲突、错误提示),直启流程默认保持隐藏 */
function showMainWindow(): void {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  mainShown = true;
}

/** 右键「压缩为 7z/ZIP/tar.gz」直启:主进程直接建任务,只弹任务窗,不经过压缩对话框 */
async function runShellCompress(target: string, token: string): Promise<boolean> {
  const format = tokenToFormat(token);
  if (!format) return false;
  await detectEngine(store.get('enginePath') as string | null).catch(() => undefined);
  const job: CompressJob = {
    sources: [target],
    output: defaultOutputFor([target], token),
    format,
    level: store.raw.defaultLevel,
    dict: '16m',
    solid: 'auto',
    multiThread: true,
  };
  try {
    preflightCompress(job); // ISS-02:不支持的格式/参数在启动引擎前明确拒绝
    const r = await runCompress(job, send);
    taskPaths.set(r.taskId, { output: job.output });
    backfillTaskPaths(r.taskId, { output: job.output });
    openTaskWindow();
    return true;
  } catch {
    return false; // 未知 token/预检失败:由调用方退回主界面弹对话框,不静默失败
  }
}

function pushToRenderer(p: LaunchPayload): void {
  /* 页面还没加载完时 send 会丢事件 — 存入 pending 由渲染层启动后拉取 */
  if (!win || win.isDestroyed() || win.webContents.isLoading()) { pendingPayload = p; return; }
  win.webContents.send('tz:launch-event', p);
}

function deliverPayload(p: LaunchPayload | null): void {
  if (!p) return;
  if (isDirectPayload(p)) {
    /* 压缩:主进程直接开任务;解压:交给渲染层执行,extract IPC 会自行打开任务窗。两者都不亮主窗 */
    if (p.kind === 'compress' && p.token) {
      void runShellCompress(p.paths[0], p.token).then((ok) => {
        if (ok) return;
        showMainWindow();
        pushToRenderer(p);
      });
      return;
    }
    pushToRenderer(p);
    return;
  }
  /* 普通打开压缩包且设为 Mini:主进程直接弹快速浏览小窗,不亮主界面、不推标签载荷 */
  if (isPlainArchiveOpen(p) && store.get('dblClickAction') === 'mini') {
    const archive = p.paths.find((x) => !x.startsWith('--'));
    if (archive) { openMiniWindow({ archive }); return; }
  }
  showMainWindow();
  pushToRenderer(p);
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

function ok<T>(data: T): IpcResult<T> { return { ok: true, data }; }
function fail(err: unknown): IpcResult<never> {
  if (err instanceof EngineError) return { ok: false, code: err.code, message: err.message };
  const e = err as Error;
  return { ok: false, code: e.name ?? 'ERROR', message: e.message };
}

function wrap<A extends unknown[], T>(fn: (...args: A) => Promise<T> | T) {
  return async (_e: Electron.IpcMainInvokeEvent, ...args: A): Promise<IpcResult<T>> => {
    try { return ok(await fn(...args)); } catch (err) { return fail(err); }
  };
}

/** 扫描常用目录中的压缩包(深度≤2,上限 120,按修改时间倒序) — 「我的压缩包」页数据源。
 *  异步逐目录推进并回调 onProgress:同步一次性扫描无法报进度,且大目录会阻塞主进程事件循环;
 *  每发现一批/切一个顶层目录就 setImmediate 让行,IPC 进度事件才能及时刷到渲染层 */
function fmtMtime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
const tick = () => new Promise<void>((r) => setImmediate(r));
async function scanArchives(onProgress?: (p: ScanProgress) => void): Promise<ArchiveFile[]> {
  const rootDefs = [['desktop', '桌面'], ['documents', '文档'], ['downloads', '下载']] as const;
  const roots: { name: string; path: string }[] = [];
  for (const [key, label] of rootDefs) {
    try { const p = app.getPath(key); if (p) roots.push({ name: label, path: p }); } catch { /* 该目录不可用则跳过 */ }
  }
  const total = roots.length;
  const out: ArchiveFile[] = [];
  onProgress?.({ phase: 'start', rootsDone: 0, rootsTotal: total, current: '', found: 0 });
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 2 || out.length >= 120) return;
    let items: fs.Dirent[];
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const it of items) {
      if (out.length >= 120) return;
      if (it.name.startsWith('.')) continue;
      const full = path.join(dir, it.name);
      if (it.isDirectory()) { await walk(full, depth + 1); continue; }
      const dot = it.name.lastIndexOf('.');
      if (dot < 0 || !isArchiveExt(it.name.slice(dot + 1))) continue;
      try {
        const st = fs.statSync(full);
        out.push({ path: full, name: it.name, size: st.size, mtime: fmtMtime(st.mtime) });
        if (out.length % 16 === 0) await tick();
      } catch { /* 跳过无法读取的文件 */ }
    }
  };
  for (let r = 0; r < roots.length; r++) {
    onProgress?.({ phase: 'scanning', rootsDone: r, rootsTotal: total, current: roots[r].name, found: out.length });
    await walk(roots[r].path, 0);
    await tick();
  }
  onProgress?.({ phase: 'done', rootsDone: total, rootsTotal: total, current: '', found: out.length });
  return out.sort((a, b) => b.mtime.localeCompare(a.mtime));
}

/** 跳到 Windows「设置 ▸ 默认应用」并定位 TongZip 条目;ms-settings 不可用时用 start 兜底 */
async function openDefaultAppsSettings(): Promise<void> {
  const uris = ['ms-settings:defaultapps?registeredAppUser=TongZip', 'ms-settings:defaultapps'];
  for (const uri of uris) {
    try { await shell.openExternal(uri); return; } catch { /* 尝试下一级 */ }
  }
  await new Promise<void>((resolve, reject) => {
    exec(`start "" "${uris[0]}"`, (e) => (e ? reject(e) : resolve()));
  });
}

/** 语义化版本逐段数字比较(1.0.10 > 1.0.9),供检查更新判断新旧 */
function cmpSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** GitHub 最新 Release:404(无发布)返回 null;网络/解析失败抛 NETWORK_FAILED。
 * 走主进程 https 而非渲染层 fetch,避开 CORS 与 CSP,也不给渲染层开任意请求能力 */
function ghLatestRelease(): Promise<{ tag: string; url: string } | null> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      `https://api.github.com/repos/${REPO}/releases/latest`,
      { headers: { 'User-Agent': 'TongZip', Accept: 'application/vnd.github+json' }, timeout: 8000 },
      (res) => {
        if (res.statusCode === 404) { res.resume(); resolve(null); return; }
        if (res.statusCode !== 200) { res.resume(); reject(new EngineError(ERR.NETWORK_FAILED, `更新源返回了状态码 ${res.statusCode}。`)); return; }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            const j = JSON.parse(body) as { tag_name?: unknown; html_url?: unknown };
            resolve({ tag: String(j.tag_name ?? ''), url: String(j.html_url ?? '') });
          } catch {
            reject(new EngineError(ERR.NETWORK_FAILED, '更新源返回了无法解析的内容。'));
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('连接超时')));
    req.on('error', (e) => reject(new EngineError(ERR.NETWORK_FAILED, `检查更新失败：${e.message}`)));
  });
}

function installIpc(): void {
  ipcMain.handle('tz:engine-detect', wrap(() => detectEngine(store.get('enginePath') as string | null)));
  ipcMain.handle('tz:archive-list', wrap(async (a: { archive: string; password?: string }) => {
    assertZipPw(a.archive, a.password); // ISS-02:ZIP 非 ASCII 口令提前定性,不透传引擎裸错
    /* 阶段实时广播:复合归档(.tar.xz 这类)要先解一层裸流,
       不报进度的话用户点了之后只看到「没反应」,以为软件卡死了 */
    return listArchive(a.archive, a.password, (p) => broadcast('tz:open-progress', p));
  }));
  /* 双击进入包中包:把内层归档条目解到稳定缓存,返回路径供新标签打开 */
  ipcMain.handle('tz:open-inner', wrap(async (a: { archive: string; entry: string; password?: string }) => {
    assertZipPw(a.archive, a.password); // ISS-02:与列表同源的 ZIP 口令预检
    return materializeInner(a.archive, a.entry, a.password);
  }));

  ipcMain.handle('tz:compress', wrap(async (job: CompressJob) => {
    if (!job.output) throw new EngineError(ERR.NO_OUTPUT, '缺少输出路径。');
    preflightCompress(job); // ISS-02:不支持格式/密码字符集在启动引擎前明确拒绝
    const tp: TaskPaths = { output: job.output.replace(/\\/g, '/') };
    const r = await runCompress(job, taskSender(tp));
    taskPaths.set(r.taskId, tp);
    backfillTaskPaths(r.taskId, tp);
    return r;
  }));
  ipcMain.handle('tz:extract', wrap(async (job: ExtractJob): Promise<ExtractStart> => {
    assertZipPw(job.archive, job.password); // ISS-02
    if (job.overwrite === 'ask') {
      const conflicts = await extractConflicts(job);
      if (conflicts.length) return { conflicts };
    }
    openTaskWindow();
    const tp: TaskPaths = { archive: job.archive.replace(/\\/g, '/'), dest: job.dest.replace(/\\/g, '/') };
    const r = await runExtract(job, taskSender(tp));
    taskPaths.set(r.taskId, tp);
    backfillTaskPaths(r.taskId, tp);
    return r;
  }));
  ipcMain.handle('tz:test', wrap(async (a: { archive: string; password?: string }) => {
    assertZipPw(a.archive, a.password);
    const tp: TaskPaths = { archive: a.archive.replace(/\\/g, '/') };
    const r = await runTest(a.archive, a.password, taskSender(tp));
    taskPaths.set(r.taskId, tp);
    backfillTaskPaths(r.taskId, tp);
    return r;
  }));
  ipcMain.handle('tz:delete-entries', wrap(async (a: { archive: string; entries: string[]; password?: string }) => {
    assertZipPw(a.archive, a.password);
    const tp: TaskPaths = { archive: a.archive.replace(/\\/g, '/') };
    const r = await runDelete(a.archive, a.entries, taskSender(tp), a.password);
    taskPaths.set(r.taskId, tp);
    backfillTaskPaths(r.taskId, tp);
    return r;
  }));
  /* 包内编辑一次性落盘:重命名/删除排进同一事务,只在成功时替换一次归档 */
  ipcMain.handle('tz:edit-entries', wrap(async (a: { archive: string; edits: EntryEdit[]; password?: string }) => {
    assertZipPw(a.archive, a.password);
    const tp: TaskPaths = { archive: a.archive.replace(/\\/g, '/') };
    const r = await runEdit(a.archive, a.edits, taskSender(tp), a.password);
    taskPaths.set(r.taskId, tp);
    backfillTaskPaths(r.taskId, tp);
    return r;
  }));
  /* 一键格式转换(如 RAR/ZIP → 7Z/ZIP/TAR.GZ) */
  ipcMain.handle('tz:convert-archive', wrap(async (a: { archive: string; output: string; format: ArchiveFormat; level?: number; password?: string }) => {
    const tp: TaskPaths = { archive: a.archive.replace(/\\/g, '/'), output: a.output.replace(/\\/g, '/') };
    openTaskWindow();
    const r = await runConvert(a.archive, a.output, a.format, a.level ?? 5, a.password, taskSender(tp));
    taskPaths.set(r.taskId, tp);
    backfillTaskPaths(r.taskId, tp);
    return r;
  }));
  /* 跨平台兼容性体检 */
  ipcMain.handle('tz:check-compat', wrap((a: { sources: string[]; purpose: 'general' | 'windows' | 'macos' | 'linux' }): CompatWarning[] =>
    checkCompatIssues(a.sources, a.purpose)));
  /* 文件与压缩包条目哈希计算(SHA-256 / MD5 / CRC32) */
  ipcMain.handle('tz:hash-file', wrap((filePath: string): Promise<FileHashResult> => computeFileHash(filePath)));
  ipcMain.handle('tz:hash-entry', wrap((a: { archive: string; entry: string; password?: string }): Promise<FileHashResult> =>
    computeEntryHash(a.archive, a.entry, a.password)));
  /* 包内直接编辑自动写回 */
  ipcMain.handle('tz:direct-edit-start', wrap(async (a: { archive: string; entry: string; password?: string }) => {
    if (!/\.(zip|7z)$/i.test(a.archive)) {
      throw new EngineError(ERR.BAD_PARAM, '仅单卷 ZIP / 7Z 支持直接编辑自动写回。');
    }
    const existing = [...directEdits.values()].find((s) => s.archive === a.archive && s.entry === a.entry);
    if (existing) {
      await shell.openPath(existing.localFile);
      return { id: existing.id, localFile: existing.localFile };
    }
    const localFile = await extractSingleToTemp(a.archive, a.entry, a.password);
    const tempDir = path.dirname(localFile);
    const initHash = (await computeFileHash(localFile)).sha256;
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const session: DirectEditSession = {
      id, archive: a.archive, entry: a.entry, localFile, tempDir,
      password: a.password, lastSha: initHash, watcher: null, timer: null, saving: false,
    };
    const triggerWriteBack = async () => {
      if (session.saving || !fs.existsSync(session.localFile)) return;
      try {
        const curSha = (await computeFileHash(session.localFile)).sha256;
        if (curSha === session.lastSha) return;
        session.saving = true;
        broadcast('tz:direct-edit-event', { id, archive: a.archive, entry: a.entry, status: 'saving' } satisfies DirectEditEvent);
        await replaceEntryInArchive(a.archive, a.entry, session.localFile, a.password);
        session.lastSha = curSha;
        broadcast('tz:direct-edit-event', { id, archive: a.archive, entry: a.entry, status: 'saved' } satisfies DirectEditEvent);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        broadcast('tz:direct-edit-event', { id, archive: a.archive, entry: a.entry, status: 'error', message: msg } satisfies DirectEditEvent);
      } finally {
        session.saving = false;
      }
    };
    try {
      session.watcher = fs.watch(tempDir, (_ev, filename) => {
        if (filename && filename.toLowerCase() !== path.basename(localFile).toLowerCase()) return;
        if (session.timer) clearTimeout(session.timer);
        session.timer = setTimeout(() => { void triggerWriteBack(); }, 650);
      });
    } catch { /* 某些虚拟文件系统不支持 watch 时仅打开文件 */ }
    directEdits.set(id, session);
    const openErr = await shell.openPath(localFile);
    if (openErr) {
      closeDirectEdit(id);
      throw new EngineError(ERR.OPEN_FAILED, openErr);
    }
    broadcast('tz:direct-edit-event', { id, archive: a.archive, entry: a.entry, status: 'watching' } satisfies DirectEditEvent);
    return { id, localFile };
  }));
  ipcMain.handle('tz:direct-edit-stop', (_e, id: string) => { closeDirectEdit(id); return true; });
  ipcMain.handle('tz:direct-edit-list', () => [...directEdits.values()].map((s) => ({ id: s.id, archive: s.archive, entry: s.entry })));
  /* 文件盒(Shelf)物化:把磁盘文件 + 跨多个压缩包的条目统一准备为可压缩/可提取的本地路径 */
  ipcMain.handle('tz:materialize-shelf', wrap(async (a: { items: ShelfItem[]; destDir?: string }): Promise<string[]> => {
    const out: string[] = [];
    const targetBase = a.destDir ? a.destDir : path.join(os.tmpdir(), 'TongZip', `shelf-${Date.now().toString(36)}`);
    fs.mkdirSync(targetBase, { recursive: true });
    const uniqueTarget = (name: string) => {
      let cand = path.join(targetBase, name);
      if (!fs.existsSync(cand)) return cand;
      const ext = path.extname(name);
      const stem = ext ? name.slice(0, -ext.length) : name;
      let i = 2;
      while (fs.existsSync(cand)) cand = path.join(targetBase, `${stem} (${i++})${ext}`);
      return cand;
    };
    for (const it of a.items) {
      if (it.kind === 'disk') {
        if (!fs.existsSync(it.path)) continue;
        if (a.destDir) {
          const dst = uniqueTarget(path.basename(it.path));
          fs.cpSync(it.path, dst, { recursive: true });
          out.push(dst);
        } else {
          out.push(it.path);
        }
      } else if (it.kind === 'entry' && it.archive) {
        const local = await extractSingleToTemp(it.archive, it.path, it.password);
        const dst = uniqueTarget(path.basename(local));
        fs.copyFileSync(local, dst);
        try { fs.rmSync(path.dirname(local), { recursive: true, force: true }); } catch { /* ignore */ }
        out.push(dst);
      }
    }
    return out;
  }));
  /* 重命名磁盘上的压缩包文件:保留原扩展名,校验合法名与目标冲突,成功后返回新路径 */
  ipcMain.handle('tz:archive-rename', wrap(({ archive, newName }: { archive: string; newName: string }) => {
    const name = newName.trim();
    if (!name || /[\\/:*?"<>|]/.test(name) || name === '.' || name === '..') throw new EngineError(ERR.BAD_NAME, '文件名不能包含 \\ / : * ? " < > |。');
    const dir = path.dirname(archive);
    const ext = path.extname(archive);
    const finalName = ext && name.toLowerCase().endsWith(ext.toLowerCase()) ? name : `${name}${ext}`;
    const newPath = path.join(dir, finalName);
    if (path.basename(newPath).toLowerCase() !== finalName) throw new EngineError(ERR.BAD_NAME, '不允许修改压缩包扩展名。');
    if (path.normalize(archive).toLowerCase() === path.normalize(newPath).toLowerCase()) return { newPath: archive };
    if (fs.existsSync(newPath)) throw new EngineError(ERR.EXISTS, `同名文件已存在:${finalName}`);
    fs.renameSync(archive, newPath);
    return { newPath };
  }));
  ipcMain.handle('tz:task-cancel', wrap((taskId: string) => cancelTask(taskId)));
  ipcMain.handle('tz:task-pause', wrap((taskId: string) => pauseTask(taskId)));
  ipcMain.handle('tz:preview-entry', wrap((a: { archive: string; entry: string; password?: string }) => {
    assertZipPw(a.archive, a.password);
    return previewEntry(a.archive, a.entry, a.password);
  }));
  /* 缩略图:图片取包内真实内容缩到小图;其他文件取系统关联图标。统一返回 data URL,失败返回 null。
     用于 Mini 窗口文件列表「用预览图当图标」;临时文件用完即清理。 */
  ipcMain.handle('tz:thumbnail', wrap(async (a: { archive: string; entry: string; password?: string }): Promise<string | null> => {
    assertZipPw(a.archive, a.password);
    const IMG = /\.(png|jpe?g|gif|webp|bmp|ico|tiff?|avif)$/i;
    let local: string | null = null;
    try {
      local = await extractSingleToTemp(a.archive, a.entry, a.password);
      const ext = path.extname(local).toLowerCase();
      if (IMG.test(ext)) {
        const buf = fs.readFileSync(local);
        const img = nativeImage.createFromBuffer(buf);
        if (!img.isEmpty()) {
          const thumb = img.resize({ width: 40, height: 40, quality: 'good' });
          return thumb.toDataURL();
        }
      }
      /* 非图片(或图片解码失败):系统关联的文件类型图标 */
      const icon = await app.getFileIcon(local, { size: 'small' });
      return icon.isEmpty() ? null : icon.toDataURL();
    } catch {
      return null; // 缩略图是增强项,失败一律静默回落到矢量图标
    } finally {
      if (local) { try { fs.rmSync(path.dirname(local), { recursive: true, force: true }); } catch { /* 尽力清理 */ } }
    }
  }));
  ipcMain.handle('tz:total-size', wrap((paths: string[]) => totalSize(paths)));
  ipcMain.handle('tz:extract-single', wrap((a: { archive: string; entry: string; password?: string }) => {
    assertZipPw(a.archive, a.password);
    return extractSingleToTemp(a.archive, a.entry, a.password);
  }));

  /* 拖拽压缩包内条目到窗口外:先解到临时目录,再启动系统文件拖拽 */
  ipcMain.handle('tz:drag-entry', wrap(async (a: { archive: string; entry: string; password?: string }) => {
    const local = await extractSingleToTemp(a.archive, a.entry, a.password);
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.startDrag({ file: local, icon: nativeImage.createEmpty() });
      } catch {
        shell.showItemInFolder(local); // 拖拽链不可用时降级为在资源管理器中定位
      }
    }
    return local;
  }));

  ipcMain.handle('tz:pick-files', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'] });
    return ok(r.canceled ? [] : r.filePaths);
  });
  ipcMain.handle('tz:pick-folder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] });
    return ok(r.canceled ? null : r.filePaths[0]);
  });
  ipcMain.handle('tz:save-as', async (_e, a: { defaultPath: string; filters: Electron.FileFilter[] }) => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: a.defaultPath, filters: a.filters });
    return ok(r.canceled ? null : r.filePath);
  });

  ipcMain.handle('tz:reveal', wrap(async (p: string) => { shell.showItemInFolder(p); }));
  ipcMain.handle('tz:open-external', wrap(async (url: string) => {
    /* 协议白名单:防止经由 file: 等处理器启动本地程序;mailto: 只拉起邮件客户端,不执行本地载荷 */
    let proto = '';
    try { proto = new URL(url).protocol; } catch { throw new EngineError(ERR.BAD_URL, '无效的链接地址。'); }
    if (proto !== 'https:' && proto !== 'http:' && proto !== 'mailto:') throw new EngineError(ERR.BAD_URL, '仅允许打开 http/https/mailto 链接。');
    await shell.openExternal(url);
  }));

  /* —— 关于页:版本信息与检查更新 —— */
  ipcMain.handle('tz:about-info', wrap((): AppAbout => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    node: process.versions.node,
  })));
  ipcMain.handle('tz:check-update', wrap(async (): Promise<UpdateCheck> => {
    /* 打包态走 electron-updater（GitHub Releases + latest.yml，支持自动下载/安装）；
       开发态无 app-update.yml，退回原有 API 检查，避免假装自动更新可用 */
    if (app.isPackaged) return checkForUpdate();
    const r = await ghLatestRelease();
    if (!r) return { status: 'notfound' };
    const latest = r.tag.replace(/^v/i, '');
    const cur = app.getVersion();
    if (!latest) return { status: 'latest', url: r.url };
    return cmpSemver(latest, cur) > 0
      ? { status: 'available', latest, url: r.url }
      : { status: 'latest', latest, url: r.url };
  }));
  /* 下载完成后由用户确认重启安装（autoInstallOnAppQuit 亦会在退出时兜底） */
  ipcMain.handle('tz:update-install', wrap(async () => { installUpdate(); }));

  ipcMain.handle('tz:settings-get', () => store.raw);
  ipcMain.handle('tz:settings-set', (_e, patch: Partial<Settings>) => {
    for (const [k, v] of Object.entries(patch)) store.set(k as keyof Settings, v);
    if (patch.theme && patch.theme !== 'auto') nativeTheme.themeSource = patch.theme;
    if (patch.theme === 'auto') nativeTheme.themeSource = 'system';
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('tz:theme-changed', nativeTheme.shouldUseDarkColors);
    }
    if (patch.enginePath) void detectEngine(patch.enginePath).catch(() => undefined);
    /* 防护上限改的是引擎行为,须即时重灌(存储只留差量,回落逻辑在 configureGuard 内) */
    if ('guard' in patch) configureGuard(store.raw.guard);
    return store.raw;
  });

  /* 加密密码本(Flow/密码本复刻) */
  ipcMain.handle('tz:pwbook-list', wrap(() => pwList()));
  ipcMain.handle('tz:pwbook-find', wrap((archive: string) => pwFind(archive) ?? null));
  ipcMain.handle('tz:pwbook-put', wrap((a: { key: string; label: string; password: string }) => { pwPut(a.key, a.label, a.password); return true; }));
  ipcMain.handle('tz:pwbook-remove', wrap((key: string) => { pwRemove(key); return true; }));
  ipcMain.handle('tz:pwbook-clear', wrap(() => { pwClear(); return true; }));

  ipcMain.handle('tz:shell-status', async () => ok({ installed: await shellStatus() }));
  ipcMain.handle('tz:shell-install', wrap(async () => {
    await installShell(store.raw.contextMenu);
    await registerDefaultAppCapabilities();
    store.set('shellIntegration', true);
    store.set('shellMenuVersion', SHELL_MENU_VERSION);
  }));
  ipcMain.handle('tz:shell-uninstall', wrap(async () => { await uninstallShell(); store.set('shellIntegration', false); }));
  /* 菜单选项变化/项目路径变更后按当前选项重新注册 */
  ipcMain.handle('tz:shell-refresh', wrap(async () => {
    if (store.raw.shellIntegration) {
      await installShell(store.raw.contextMenu);
      await registerDefaultAppCapabilities();
    }
    store.set('shellMenuVersion', SHELL_MENU_VERSION);
  }));

  /* 打开 Windows「设置 ▸ 默认应用」(TongZip 条目优先,失败逐级降级) */
  ipcMain.handle('tz:open-default-apps', wrap(async () => {
    await openDefaultAppsSettings();
  }));
  /* 默认程序关联状态:已关联 / 未关联的扩展名(只读,不做任何静默改写) */
  ipcMain.handle('tz:assoc-status', wrap(() => associationStatus()));
  /* 单个格式设为默认(设置页点芯片):旧式关联,被他人 UserChoice 锁定时返回 locked */
  ipcMain.handle('tz:assoc-set', wrap((ext: string) => setAssociation(ext)));
  /* 取消单个格式关联(再点一次已关联的芯片) */
  ipcMain.handle('tz:assoc-clear', wrap((ext: string) => clearAssociation(ext)));
  /* 完整引擎(解 rar/iso)状态:设置页展示当前用的是哪个 7z.exe */
  ipcMain.handle('tz:engine-full', wrap(() => fullEngineInfo()));
  /* 打开安装目录:设置页「存储位置」右侧按钮 */
  ipcMain.handle('tz:open-app-dir', wrap(async () => {
    const dir = path.dirname(app.getPath('exe'));
    const err = await shell.openPath(dir);
    if (err) throw new EngineError(ERR.OPEN_FAILED, err);
  }));

  /* 设为默认:先把 TongZip 登记进可选应用(写 Capabilities + RegisteredApplications),
   * 再跳到系统默认应用页,用户点一下即可把压缩包格式关联过来。
   * Windows 不允许第三方静默改 UserChoice,故只能「登记 + 引导」两步。 */
  ipcMain.handle('tz:shell-set-default', wrap(async () => {
    await registerDefaultAppCapabilities();
    await openDefaultAppsSettings();
  }));

  /* 窗控按 sender 定位各自窗口:主窗/任务窗口互不误伤 */
  ipcMain.handle('tz:win-minimize', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize());
  ipcMain.handle('tz:win-maximize', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return;
    if (w.isMaximized()) w.unmaximize(); else w.maximize();
  });
  ipcMain.handle('tz:win-close', (e) => {
    /* 按 sender 关各自窗口:任务窗口的关闭钮不应误关主窗 */
    BrowserWindow.fromWebContents(e.sender)?.close();
  });
  /* 置顶开关:任务窗标题栏图钉钮,切换 alwaysOnTop 并回读窗口真实状态供渲染层高亮 */
  ipcMain.handle('tz:win-pin', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return false;
    w.setAlwaysOnTop(!w.isAlwaysOnTop(), 'floating');
    return w.isAlwaysOnTop();
  });
  ipcMain.handle('tz:win-pin-status', (e) => !!BrowserWindow.fromWebContents(e.sender)?.isAlwaysOnTop());
  /* 直启流程(右键直接压缩/解压)默认不亮主窗;遇到密码、覆盖冲突、错误提示时由渲染层喊它出来 */
  ipcMain.handle('tz:win-show-main', () => { showMainWindow(); return true; });
  /* Mini 快速浏览窗口:主窗发起打开 + 小窗按自身 webContents 读取上下文 */
  ipcMain.handle('tz:mini-window-open', (_e, payload: MiniPayload) => {
    if (!payload?.archive) return false;
    openMiniWindow(payload);
    return true;
  });
  ipcMain.handle('tz:mini-context', (e) => miniContexts.get(e.sender.id) ?? null);
  /* 右侧预览抽屉:同一时间只保留一个;重复 open 视为更新内容 */
  ipcMain.handle('tz:preview-open', (_e, payload: PreviewPayload) => {
    if (!payload?.archive) return false;
    return openPreviewWindow(payload);
  });
  ipcMain.handle('tz:preview-close', () => { closePreviewWindow(); return true; });
  ipcMain.handle('tz:preview-context', (e) => previewContexts.get(e.sender.id) ?? null);
  /* Mini「打开工作区」:亮主窗并以浏览标签打开指定包(带 workspace 标记,忽略双击动作设置) */
  ipcMain.handle('tz:mini-open-workspace', (_e, archive: string) => {
    if (!archive) return false;
    showMainWindow();
    pushToRenderer({ kind: 'archive', paths: [archive], view: 'workspace' });
    return true;
  });
  /* 任务窗口:打开/唤回 + 进行中任务快照(晚开的窗口回放)+ 路径登记(打开位置) */
  ipcMain.handle('tz:task-window-open', () => { openTaskWindow(); return true; });
  /* 解压冲突:独立小窗(不亮主界面);用户选完由主进程直接起任务,不回到主界面 */
  ipcMain.handle('tz:conflict-open', (_e, req: ConflictRequest) => { openConflictWindow(req); return true; });
  ipcMain.handle('tz:conflict-context', () => conflictReq);
  ipcMain.handle('tz:conflict-cancel', () => {
    conflictReq = null;
    if (conflictWin && !conflictWin.isDestroyed()) conflictWin.close();
    return true;
  });
  /* 注意 wrap 已经剥掉了 IPC event,这里的第一个形参就是 choice */
  ipcMain.handle('tz:conflict-submit', wrap(async (choice: ConflictChoice) => {
    const req = conflictReq;
    if (!req) return;
    conflictReq = null;
    const job: ExtractJob = { archive: req.archive, dest: req.dest, entries: req.entries, overwrite: choice, password: req.password };
    try {
      openTaskWindow();
      const paths: TaskPaths = { archive: req.archive.replace(/\\/g, '/'), dest: req.dest.replace(/\\/g, '/') };
      const r = await runExtract(job, taskSender(paths));
      taskPaths.set(r.taskId, paths);
      backfillTaskPaths(r.taskId, paths);
    } finally {
      /* 无论任务是否起得来都要关窗:conflictReq 已在上方置空,不关就成了点不动的僵尸窗 */
      if (conflictWin && !conflictWin.isDestroyed()) conflictWin.close();
    }
  }));
  ipcMain.handle('tz:task-snapshot', () => [...taskFeed.values()]);
  ipcMain.handle('tz:task-paths', () => Object.fromEntries(taskPaths));
  ipcMain.handle('tz:task-path-set', (_e, taskId: string, p: TaskPaths) => {
    taskPaths.set(taskId, p);
    /* 快任务终态可能先于登记到达:回填历史记录的 src/out/label */
    backfillTaskPaths(taskId, p);
    return true;
  });

  /* 任务历史(3.4):跨会话查看;清空同步落盘。返回主进程恢复状态机处理后的记录 */
  ipcMain.handle('tz:history-get', () => getTaskHistory());
  ipcMain.handle('tz:history-clear', () => { clearTaskHistory(); return true; });
  ipcMain.handle('tz:history-remove', (_e, taskId: string) => removeTaskHistory(taskId));

  /* 文件夹浏览:目录读取 / 默认程序打开 / 移入回收站 / 新开浏览窗口 */
  ipcMain.handle('tz:dir-list', wrap((dir: string): FolderEntry[] => {
    const fmt = (st: fs.Stats) => {
      const d = st.mtime;
      const p2 = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
    };
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e): FolderEntry[] => {
      if (e.name.startsWith('~$')) return []; // Office 临时锁文件不展示
      let st: fs.Stats;
      try { st = fs.statSync(path.join(dir, e.name)); } catch { return []; }
      const isDir = st.isDirectory();
      const ext = path.extname(e.name).slice(1).toLowerCase();
      return [{
        name: e.name,
        path: `${dir.replace(/\\/g, '/')}/${e.name}`,
        isDir, size: isDir ? 0 : st.size, mtime: fmt(st),
        isExe: !isDir && ['exe', 'msi', 'lnk', 'bat', 'cmd'].includes(ext),
        isArchive: !isDir && isArchiveExt(ext),
      }];
    }).sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }) : a.isDir ? -1 : 1));
  }));
  ipcMain.handle('tz:open-path', wrap(async (p: string) => {
    const err = await shell.openPath(p);
    if (err) throw new EngineError(ERR.OPEN_FAILED, err);
  }));
  ipcMain.handle('tz:trash', wrap(async (paths: string[]) => {
    for (const p of paths) await shell.trashItem(p); // 单项失败直接抛→渲染层 toast
  }));
  ipcMain.handle('tz:browse-window-open', (_e, dir: string) => { openBrowseWindow(dir); return true; });
  ipcMain.handle('tz:get-launch-payload', () => {
    const p = pendingPayload;
    pendingPayload = null;
    return p;
  });
  ipcMain.handle('tz:default-output', (_e, sources: string[]) => defaultOutputFor(sources));
  ipcMain.handle('tz:quick-dest', (_e, archive: string) => quickExtractDest(archive));
  /* 智能解压目标:主进程列目录后判定落点;加密包抛 NEED_PASSWORD 由 UI 索密后重算 */
  ipcMain.handle('tz:smart-dest', wrap((archive: string, password?: string) => smartExtractDest(archive, password)));
  ipcMain.handle('tz:infer-format', (_e, output: string) => inferFormat(output));
  ipcMain.handle('tz:exists', (_e, p: string) => fs.existsSync(p));
  ipcMain.handle('tz:scan-archives', async (e): Promise<IpcResult<ArchiveFile[]>> => {
    /* 进度回推到发起本次扫描的窗口(渲染层订阅 tz:scan-progress 显示动画/进度) */
    try {
      const data = await scanArchives((p) => { if (!e.sender.isDestroyed()) e.sender.send('tz:scan-progress', p); });
      return ok(data);
    } catch (err) { return fail(err); }
  });
}

/* ------------------------------------------------------------------ */
/* 生命周期                                                            */
/* ------------------------------------------------------------------ */

/* 清理陈旧临时提取目录(>24h):双击打开/拖拽导出的副产物此前只增不删,
 * 挂起脚本(也写入同目录)意外残留同样被回收;占用中的条目 rmSync 会失败,跳过即可 */
function gcTempDir(): void {
  const dir = path.join(os.tmpdir(), 'TongZip');
  let names: string[];
  try { names = fs.readdirSync(dir); } catch { return; }
  const cutoff = Date.now() - 24 * 3600 * 1000;
  for (const n of names) {
    const p = path.join(dir, n);
    try {
      if (fs.statSync(p).mtimeMs < cutoff) fs.rmSync(p, { recursive: true, force: true, maxRetries: 1 });
    } catch { /* 无权限/正占用:下次启动再试 */ }
  }
}

/* 安装集成(无头):Inno 安装器在 payload 落盘后调用,按勾选写右键菜单/默认程序。
 * 与卸载不同,这里必须使用真实 userData,设置才能被下一次 GUI 启动读到。 */
if (isWin && process.argv.includes('--install-integration')) {
  void app.whenReady().then(async () => {
    const wantShell = process.argv.includes('--with-shell-menu');
    const wantAssoc = process.argv.includes('--with-default-apps');
    try {
      if (wantShell) {
        await installShell(store.raw.contextMenu);
        store.set('shellIntegration', true);
        store.set('shellMenuVersion', SHELL_MENU_VERSION);
      } else {
        await uninstallShell(true).catch(() => undefined);
        store.set('shellIntegration', false);
        store.set('shellMenuVersion', 0);
      }
      if (wantAssoc) {
        await registerDefaultAppCapabilities();
        for (const e of ASSOC_EXTS) {
          try { await setAssociation(`.${e}`); } catch { /* UserChoice 锁定或系统专属格式,跳过 */ }
        }
      } else {
        await unregisterDefaultAppCapabilities().catch(() => undefined);
      }
      await new Promise((r) => setTimeout(r, 700)); // 等 store 去抖落盘
      app.exit(0);
    } catch {
      app.exit(1);
    }
  });
/* 卸载清理(无头):NSIS 卸载器删文件前调用 `TongZip.exe --uninstall-shell`,仅撤销
 * TongZip 自写的 HKCU 注册项(shell 菜单/ProgID/DefaultIcon/默认应用登记),绝不触碰
 * UserChoice。RC-14 实测:不此举则卸载后残留数十个指向已删 exe 的死链(ISS-03)。
 * 独立实例改用临时 userData,避免与仍在运行的 GUI 抢 Chromium profile 锁。*/
} else if (isWin && process.argv.includes('--uninstall-shell')) {
  app.setPath('userData', path.join(os.tmpdir(), `tz-shell-cleanup-${process.pid}`));
  void app.whenReady().then(async () => {
    await Promise.race([
      uninstallShell().catch(() => undefined),
      new Promise((r) => setTimeout(r, 30_000)), // 兜底:任何 reg 卡点都不许吊死卸载器
    ]);
    app.exit(0);
  });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    deliverPayload(parseArgv(argv));
  });

  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    /* Windows 任务栏按 AppUserModelID 决定图标/分组:不设则回落 electron.exe 默认标(黑环绿点),
     * 我们的窗口 icon.png 再大也不显示。给一个稳定 ID 后,任务栏按钮才用 TongZip 图标。 */
    if (isWin) app.setAppUserModelId('com.tongzip.app');
    /* 归档修改事务(3.1):journal 落 userData;先还原上次崩溃遗留的半替换,再开窗 */
    configureTxnJournal(path.join(app.getPath('userData'), 'tongzip-txn.json'));
    /* 解压资源防护(3.2):设置中的上限覆盖灌入引擎;缺省回落 DEFAULT_GUARD */
    configureGuard(store.raw.guard);
    const txnRecovery = recoverStaleTransactions();
    /* 任务历史(3.4):必须晚于事务恢复——提交阶段崩溃的任务结果由 journal 判定,
     * 历史侧只把 running 映射为 interrupted 并按 restored 清单标记 txnRolledBack */
    configureTaskHistory(path.join(app.getPath('userData'), 'tongzip-history.json'));
    loadTaskHistory(new Set(txnRecovery.restored));
    /* 加密密码本:复刻 ArcZip PasswordBook,密钥机器绑定、落 userData 独立文件 */
    initPasswordBook(app.getPath('userData'));
    const theme = store.get('theme') as Settings['theme'];
    nativeTheme.themeSource = theme === 'auto' ? 'system' : theme;
    installIpc();
    /* 先解析启动载荷:右键直接压缩/解压时主窗不显示,只弹任务窗;
       「双击打开」设为 Mini 时同样不亮主窗,只弹快速浏览小窗 */
    const initial = parseArgv(process.argv);
    const direct = isDirectPayload(initial);
    const miniOpen = isPlainArchiveOpen(initial) && store.get('dblClickAction') === 'mini';
    win = createWindow(!direct && !miniOpen);
    /* 自动更新：事件经 tz:update-event 推给渲染层；打包态启动 15s 后静默检查一次 */
    initUpdater(() => win);
    scheduleStartupCheck();
    if (txnRecovery.restored.length || txnRecovery.cleaned.length) {
      /* 页面加载完成前 send 会丢(同启动载荷教训),挂 did-finish-load 一次性广播 */
      win.webContents.once('did-finish-load', () => {
        if (win && !win.isDestroyed()) win.webContents.send('tz:txn-recovered', txnRecovery);
      });
    }
    // 主窗关闭即退出(否则任务窗口残留会让 app 不退)
    win.on('closed', () => { win = null; app.quit(); });
    /* 升级后菜单结构变了(新增智能解压、压缩菜单加 AppliesTo 排除压缩包、直启命令):
       按版本号只重写一次,不必让用户手动点「重新注册」。
       重装/卸载器清理会删掉 HKCU 键但保留设置,因此还要探测实际注册状态,
       否则版本号相等会被误判为「已注册」,右键菜单静默消失。 */
    if (store.raw.shellIntegration
      && ((store.raw.shellMenuVersion ?? 0) < SHELL_MENU_VERSION || !(await shellStatus()))) {
      void installShell(store.raw.contextMenu)
        .then(() => registerDefaultAppCapabilities()) // 顺带重建默认应用登记(格式清单可能变过)
        .then(() => store.set('shellMenuVersion', SHELL_MENU_VERSION))
        .catch(() => undefined);
    }
    /* 直启/Mini 打开:先把引擎备好再交付载荷,避免开窗瞬间被执行链路判成「引擎未就绪」 */
    if (direct || miniOpen) await detectEngine(store.get('enginePath') as string | null).catch(() => undefined);
    deliverPayload(initial);
    // 引擎预热(失败不阻塞 UI,渲染层会引导用户处理)
    if (!direct && !miniOpen) void detectEngine(store.get('enginePath') as string | null).catch(() => undefined);
    // 临时目录回收放在首帧之后,不拖慢启动
    setTimeout(() => {
      gcTempDir();
      /* ISS-15:临时目录与上次事务涉及目录里 >24h 且未被占用的 .tztmp/.tzbak 残留静默清掉;
         刚崩溃(未过 24h)的那部分由 recoverStaleTransactions 的 journal 记录兜底重试 */
      sweepStaleTxnTmp([
        path.join(os.tmpdir(), 'TongZip'),
        app.getPath('userData'),
        ...txnRecovery.dirs,
      ]);
    }, 3000);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) win = createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (!isWin || process.platform !== 'darwin') app.quit();
  });

  /* 退出去掉去抖窗口期,确保最后一笔设置与任务历史落盘,并释放所有包内直编监听 */
  app.on('will-quit', () => { closeAllDirectEdits(); flushSettings(); flushTaskHistory(); });
}
