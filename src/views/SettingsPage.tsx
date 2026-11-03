/**
 * 设置页 — 参考图版式:左侧分类导航 · 中部内容卡 · 右侧品牌栏
 * 即时保存模型:任何改动立即写盘并广播 tz:settings-patched,页面不再有「保存/取消」。
 * 菜单勾选属高频改动,注册表重写做 500ms 防抖,避免每点一下都跑几十条 reg。
 * 系统级动作(右键菜单注册/默认应用/引擎重检测)同样是命令,即时执行。
 */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { AccentKey, AppAbout, ArchiveFormat, AssociationStatus, ContextMenuSettings, EngineInfo, Settings, UpdateCheck } from '@shared/types';
import { useToast } from '../components/ui';
import { IconAuto, IconSun, IconMoon, IconWarn, IconLock, IconHome, IconClock, IconArchive, IconFolderOpen, IconExtract, IconRefresh, IconInfo, IconCode, IconSettings, IconProperties, IconFile, IconLink, IconPointer } from '../components/icons';
import AppLogo from '../components/AppLogo';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Switch } from '../components/ui/switch';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '../components/ui/select';
import { cn } from '@/lib/utils';

/* —— 分类导航(参考图七类 + 底部「关于」入口) —— */
const CATS = [
  { id: 'general', label: '常规设置', icon: IconSettings, desc: '基本行为与默认选项。' },
  { id: 'compress', label: '解压缩设置', icon: IconArchive, desc: '压缩默认值与解压行为。' },
  { id: 'assoc', label: '文件关联', icon: IconLink, desc: '设为压缩包默认程序。' },
  { id: 'context', label: '右键菜单', icon: IconPointer, desc: '资源管理器右键菜单项。' },
  { id: 'appearance', label: '外观设置', icon: IconSun, desc: '主题与强调色。' },
  { id: 'advanced', label: '高级设置', icon: IconProperties, desc: '引擎与设置存储。' },
] as const;
type CatId = typeof CATS[number]['id'] | 'about';

const ACCENTS: { v: AccentKey; label: string; color: string }[] = [
  { v: 'violet', label: '品牌紫', color: '#6b69d6' },
  { v: 'blue', label: '品牌蓝', color: '#2b6ef4' },
  { v: 'orange', label: '活力橙', color: '#f0862b' },
  { v: 'cyan', label: '青碧', color: '#14b0c4' },
  { v: 'green', label: '翠绿', color: '#2fa466' },
  { v: 'indigo', label: '靛青', color: '#4f5ff0' },
];

const FORMATS: { v: ArchiveFormat; label: string }[] = [
  { v: '7z', label: '7Z — 压缩率最高' },
  { v: 'zip', label: 'ZIP — 兼容性最好' },
  { v: 'tar.gz', label: 'TAR.GZ — Linux/macOS 通用' },
  { v: 'tar.xz', label: 'TAR.XZ — 更高压缩率' },
  { v: 'tar', label: 'TAR — 仅打包' },
];

const LEVELS = [
  { v: 0, label: '仅存储' }, { v: 1, label: '最快' }, { v: 3, label: '快速' },
  { v: 5, label: '标准(推荐)' }, { v: 7, label: '较高' }, { v: 9, label: '极限' },
];

/** 右键菜单自定义项(参考 Bandizip):[设置键, 菜单里显示的名称, 补充说明] */
const CM_EXTRACT: [keyof ContextMenuSettings, string, string][] = [
  ['open', '打开', '浏览压缩包内容'],
  ['smartExtract', '智能解压', '按包内结构自动选落点'],
  ['extractTo', '解压到同名文件夹', '自动建目录'],
  ['extractHere', '解压到当前文件夹', '文件铺在包所在目录'],
  ['extractDialog', '解压到…', '选目标文件夹'],
  ['openWith', '加入压缩包「打开方式」', '双击时用 TongZip 打开'],
];
const CM_COMPRESS: [keyof ContextMenuSettings, string, string][] = [
  ['compress7z', '压缩为 7z', ''],
  ['compressZip', '压缩为 ZIP', ''],
  ['compressTarGz', '压缩为 tar.gz', ''],
  ['compressDialog', '新建压缩包…', '含格式/等级/密码;空白处右键也可'],
];

/* —— 关于页常量:仓库名以远程 origin 为准,邮箱是对外唯一反馈地址 —— */
const REPO_URL = 'https://github.com/Wotrix/Tongzip';
const ISSUES_URL = `${REPO_URL}/issues`;
const EMAIL = 'wotrix@foxmail.com';

/* —— 版式令牌:每节一张大圆角卡,卡内标题 + 行分隔线 —— */
const SEC_CARD = 'overflow-hidden rounded-[18px] border border-border bg-card';
const SEC_HEAD = 'px-[24px] pt-[18px] pb-[6px] text-[14px] font-bold text-foreground';
const SEC_ROWS = 'divide-y divide-border';
const GROUP_LABEL_CLS = 'text-xs font-semibold tracking-[.02em] text-muted-foreground';
const SEC_TITLE = 'text-[13.5px] font-medium leading-[1.35] text-foreground';
const SEC_SUB = 'mt-[3px] text-[12px] leading-[1.55] text-muted-foreground';

/** 设置行:左描边图标 + 标题/描述 + 右控件;stack=true 时控件另起一行左对齐到文字基线 */
function Row({ icon, title, sub, right, stack }: {
  icon: ReactNode; title: string; sub?: ReactNode; right?: ReactNode; stack?: boolean;
}) {
  return (
    <div className="px-[24px] py-[16px]">
      <div className="flex items-center gap-[15px]">
        <span className="grid size-[20px] shrink-0 place-items-center text-muted-foreground [&_svg]:size-[19px]">{icon}</span>
        <div className="min-w-0 flex-1">
          <div className={SEC_TITLE}>{title}</div>
          {sub && <div className={SEC_SUB}>{sub}</div>}
        </div>
        {!stack && right}
      </div>
      {stack && <div className="mt-[14px] pl-[35px]">{right}</div>}
    </div>
  );
}

/** 主题预览迷你窗口:中性内容线 + 单点 accent 强调 */
const PREV_BASE_CLS = 'relative block h-[88px] overflow-hidden rounded-[8px] border border-border';
const PREV_BG: Record<'light' | 'dark' | 'auto', string> = {
  light: 'bg-[#f2f1f7]',
  dark: 'bg-[#232229]',
  auto: 'bg-[linear-gradient(105deg,#f2f1f7_0_46%,#232229_46%_100%)]',
};

/* —— 主题/强调色直接写 DOM 做即时预览,持久化由 patch() 同时完成 —— */
const applyTheme = (t: Settings['theme']) => {
  const dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
};
const applyAccent = (a: AccentKey) => {
  if (a === 'violet') delete document.documentElement.dataset.accent;
  else document.documentElement.dataset.accent = a;
};

export default function SettingsPage({ jump }: { jump?: { cat: string; n: number } | null }) {
  const toast = useToast();
  const [cat, setCat] = useState<CatId>('general');
  /* 侧栏「压缩预设」入口:jump.n 变化时定位到指定分类(不监听则用户手动换类会被拉回) */
  useEffect(() => {
    if (!jump) return;
    if (CATS.some((c) => c.id === (jump.cat as CatId))) setCat(jump.cat as CatId);
  }, [jump]);
  const [s, setS] = useState<Settings | null>(null);         // 当前设置(改动即时落盘)
  const shellTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [shellOn, setShellOn] = useState(false);
  const [assoc, setAssoc] = useState<AssociationStatus | null>(null);
  const [assocBusy, setAssocBusy] = useState(false);
  const [engine, setEngine] = useState<EngineInfo | null>(null);
  const [engineErr, setEngineErr] = useState<string | null>(null);
  const [about, setAbout] = useState<AppAbout | null>(null);
  const [update, setUpdate] = useState<UpdateCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [updErr, setUpdErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const got = await window.tz.getSettings();
      setS(got);
      setShellOn((await window.tz.shellStatus()).installed);
      const r = await window.tz.detectEngine();
      if (r.ok) setEngine(r.data); else setEngineErr(r.message);
      const a = await window.tz.aboutInfo();
      if (a.ok) setAbout(a.data);
    })();
  }, []);

  /* 自动更新事件：主进程推送 checking/available/downloading/downloaded/error；
     下载是后台自动进行的，设置页只负责展示进度与「重启并安装」 */
  useEffect(() => window.tz.onUpdateEvent((ev) => {
    setUpdate(ev);
    if (ev.status === 'checking') setChecking(true);
    else if (ev.status !== 'downloading' && ev.status !== 'available') setChecking(false);
  }), []);

  /* 离开设置页时别把待执行的注册表重写挂空 */
  useEffect(() => () => { if (shellTimer.current) clearTimeout(shellTimer.current); }, []);

  /* 进入「文件关联」时查一次默认程序状态(只读,不改任何关联) */
  useEffect(() => {
    if (cat !== 'assoc' || assoc) return;
    let cancelled = false;
    setAssocBusy(true);
    void window.tz.assocStatus().then((r) => {
      if (cancelled) return;
      setAssocBusy(false);
      if (r.ok) setAssoc(r.data);
    });
    return () => { cancelled = true; };
  }, [cat, assoc]);

  if (!s) return null;

  /** 改动即落盘并广播给 Shell:不再需要点「保存设置」;主题/强调色同时即时预览 */
  const patch = (p: Partial<Settings>) => {
    setS((v) => (v ? { ...v, ...p } : v));
    if (p.theme) applyTheme(p.theme);
    if (p.accent) applyAccent(p.accent);
    void window.tz.setSettings(p).then(() => {
      window.dispatchEvent(new CustomEvent('tz:settings-patched', { detail: p }));
    });
  };

  /** 勾选菜单项 → 即时落盘,注册表重写防抖(一次勾选可能触发几十条 reg) */
  const queueShellRefresh = () => {
    if (!shellOn) return;
    if (shellTimer.current) clearTimeout(shellTimer.current);
    shellTimer.current = setTimeout(() => {
      void window.tz.shellRefresh().then((r) => { if (!r.ok) toast(r.message, 'err'); });
    }, 500);
  };

  const toggleShell = async () => {
    const r = shellOn ? await window.tz.shellUninstall() : await window.tz.shellInstall();
    if (!r.ok) { toast(r.message, 'err'); return; }
    setShellOn(!shellOn);
    toast(shellOn ? '已移除右键菜单' : '已接入资源管理器右键菜单');
  };

  /** 勾选菜单项 → 即时落盘 + 防抖重写注册表 */
  const setCmItem = (k: keyof ContextMenuSettings, v: boolean) => {
    patch({ contextMenu: { ...s.contextMenu, [k]: v } });
    queueShellRefresh();
  };

  const reRegister = async () => {
    const r = await window.tz.shellRefresh();
    if (!r.ok) toast(r.message, 'err'); else toast('右键菜单已按当前选项重新注册');
  };

  /** 跳到 Windows 设置▸默认应用,引导用户把压缩包关联给 TongZip */
  const openDefaultApps = async () => {
    const r = await window.tz.openDefaultApps();
    if (!r.ok) toast(r.message, 'err');
    else toast('在「默认应用」页选中 TongZip,再将压缩包扩展名指定为它');
  };

  /** 重新检查默认程序关联状态 */
  const loadAssoc = async () => {
    setAssocBusy(true);
    const r = await window.tz.assocStatus();
    setAssocBusy(false);
    if (r.ok) setAssoc(r.data); else toast(r.message, 'err');
  };

  /** 点单个格式芯片:未关联→设为默认;已关联→再点一次取消 */
  const setOne = async (ext: string) => {
    if (assoc?.associated.includes(ext)) {
      const r = await window.tz.clearAssoc(ext);
      if (!r.ok) { toast(r.message, 'err'); return; }
      toast(`.${ext} 已取消关联`);
      void loadAssoc();
      return;
    }
    const r = await window.tz.setAssoc(ext);
    if (!r.ok) { toast(r.message, 'err'); return; }
    if (r.data.locked) {
      toast(`.${ext} 已被其他程序占用,需在系统设置里改`, 'err');
      void window.tz.openDefaultApps();
      return;
    }
    toast(`.${ext} 已设为 TongZip`);
    void loadAssoc();
  };

  /** 一键设为默认:先把 TongZip 登记进系统可选应用(写 Capabilities + RegisteredApplications),
   *  再直达系统「默认应用 ▸ TongZip」;用户在那里点一次「设置默认值」即可把所有支持格式交给 TongZip。 */
  const setAsDefault = async () => {
    const r = await window.tz.setDefaultApp();
    if (!r.ok) { toast(r.message, 'err'); return; }
    toast('已打开系统设置:TongZip 页面点一次「设置默认值」即可全部关联', 'ok');
    setTimeout(() => { void loadAssoc(); }, 4000);
  };

  /** 打开外部链接/邮件:主进程白名单仅 http/https/mailto */
  const openLink = async (url: string) => {
    const r = await window.tz.openExternal(url);
    if (!r.ok) toast(r.message, 'err');
  };

  const doCheckUpdate = async () => {
    setChecking(true); setUpdErr(null); setUpdate({ status: 'checking' });
    const r = await window.tz.checkUpdate();
    if (r.ok) {
      setUpdate(r.data);
      if (r.data.status !== 'checking') setChecking(false);
      if (r.data.status === 'available') toast(`发现新版本 v${r.data.latest}，正在下载`, 'ok');
    } else {
      setUpdErr(r.message);
      setChecking(false);
      setUpdate({ status: 'error', message: r.message });
    }
  };

  /** 反馈邮件预填版本与运行时信息,减少一轮往返追问 */
  const sendMail = () => {
    const body = encodeURIComponent(
      `TongZip v${about?.version ?? '?'} · Electron ${about?.electron ?? '?'} · Windows\n\n请描述你遇到的问题:\n`,
    );
    void openLink(`mailto:${EMAIL}?subject=${encodeURIComponent('TongZip 反馈')}&body=${body}`);
  };

  /** 更新状态文案：连接/下载/就绪/错误都要有明确回音，不能只显示「未检查」 */
  const updateHint = updErr
    ?? (update?.status === 'checking' || checking ? '正在连接 GitHub…'
      : update?.status === 'available' ? `发现新版本 v${update.latest}，正在下载…`
        : update?.status === 'downloading' ? `正在下载更新 ${update.percent ?? 0}%…`
          : update?.status === 'downloaded' ? `更新已就绪 v${update.latest}，重启后自动安装`
            : update?.status === 'latest' ? `已是最新版本${update.latest ? ` (v${update.latest})` : ''}`
              : update?.status === 'notfound' ? 'GitHub 上还没有正式版本'
                : update?.status === 'error' ? (update.message ?? '更新检查失败')
                  : '未检查');

  const cur = CATS.find((c) => c.id === cat);
  const title = cat === 'about' ? '关于 TongZip' : cur!.label;
  const desc = cat === 'about' ? '版本信息、反馈渠道与许可声明。' : cur!.desc;

  /** 两组右键菜单勾选项(文件/文件夹 与 压缩包) */
  const cmGroup = (label: string, items: [keyof ContextMenuSettings, string, string][]) => (
    <>
      <div className={cn(GROUP_LABEL_CLS, label !== '文件与文件夹上的菜单' && 'mt-[16px]')}>{label}</div>
      <div className="mt-[8px] flex flex-col">
        {items.map(([k, name, sub]) => (
          <div key={k} className={cn('flex items-start gap-[9px] px-[2px] py-[6px] text-[13px]', shellOn ? 'cursor-pointer' : 'cursor-default')}>
            <Checkbox id={`cm-${k}`} checked={s.contextMenu[k]} disabled={!shellOn}
              onCheckedChange={(v) => setCmItem(k, v === true)}
              className="mt-[2px] size-[15px]" />
            <label htmlFor={`cm-${k}`} className="flex min-w-0 flex-col gap-px">
              <b className="font-medium text-foreground">{name}</b>
              {sub && <small className="text-[11.5px] text-muted-foreground">{sub}</small>}
            </label>
          </div>
        ))}
      </div>
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1">
        {/* ———— 左侧分类导航 ———— */}
        <nav className="flex w-[176px] shrink-0 flex-col gap-0.5 overflow-auto px-3 pt-[26px] pb-4">
          {CATS.map(({ id, label, icon: Ico }) => (
            <button key={id} type="button" onClick={() => setCat(id)}
              className={cn(
                'relative flex h-[34px] items-center gap-[7px] rounded-lg px-[11px] text-left text-[12.5px]',
                'text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]',
                cat === id && 'bg-primary/[.12] font-semibold text-primary hover:bg-primary/[.12] active:bg-primary/20',
                cat === id && 'before:absolute before:left-0 before:top-1/2 before:h-4 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-primary',
              )}>
              <Ico className="size-[15px] shrink-0" />
              {label}
            </button>
          ))}
          <div className="mt-auto flex flex-col gap-1 pt-4">
            <button type="button" onClick={() => setCat('about')}
              className={cn(
                'flex h-[30px] items-center gap-[7px] rounded-lg px-[11px] text-left text-[12px]',
                'text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]',
                cat === 'about' && 'bg-primary/[.12] font-semibold text-primary',
              )}>
              <IconInfo className="size-[14px] shrink-0" /> 关于 TongZip
            </button>
          </div>
        </nav>

        {/* ———— 中部内容 ———— */}
        <main key={cat} className="min-w-0 flex-1 overflow-auto px-8 pt-[26px] pb-10">
          <h2 className="text-[21px] font-bold leading-tight">{title}</h2>
          <p className="mt-[7px] text-[12.5px] leading-[1.6] text-muted-foreground">{desc}</p>
          <div className="mt-[20px] flex max-w-[680px] flex-col gap-[18px]">

            {cat === 'general' && (
              <section className={SEC_CARD}>
                <header className={SEC_HEAD}>常规选项</header>
                <div className={SEC_ROWS}>
                  <Row icon={<IconHome />} title="首页显示「最近打开」"
                    right={<Switch checked={s.showRecentOpen} onCheckedChange={() => patch({ showRecentOpen: !s.showRecentOpen })} />} />
                  <Row icon={<IconClock />} title="首页显示「最近任务」"
                    right={<Switch checked={s.showRecentTasks} onCheckedChange={() => patch({ showRecentTasks: !s.showRecentTasks })} />} />
                </div>
              </section>
            )}

            {cat === 'compress' && (
              <>
              <section className={SEC_CARD}>
                <header className={SEC_HEAD}>压缩默认值</header>
                <div className={SEC_ROWS}>
                  <Row icon={<IconArchive />} title="默认压缩格式" sub="新建时默认。" stack
                    right={<Select value={s.defaultFormat} onValueChange={(v) => patch({ defaultFormat: v as ArchiveFormat })}>
                      <SelectTrigger className="max-w-[320px]"><SelectValue /></SelectTrigger>
                      <SelectContent>{FORMATS.map((f) => <SelectItem key={f.v} value={f.v}>{f.label}</SelectItem>)}</SelectContent>
                    </Select>} />
                  <Row icon={<IconProperties />} title="默认压缩等级" sub="右键指定格式时以菜单为准。" stack
                    right={<Select value={String(s.defaultLevel)} onValueChange={(v) => patch({ defaultLevel: Number(v) })}>
                      <SelectTrigger className="max-w-[320px]"><SelectValue /></SelectTrigger>
                      <SelectContent>{LEVELS.map((l) => <SelectItem key={l.v} value={String(l.v)}>{l.label}</SelectItem>)}</SelectContent>
                    </Select>} />
                </div>
              </section>

              <section className={SEC_CARD}>
                <header className={SEC_HEAD}>解压行为</header>
                <div className={SEC_ROWS}>
                  <Row icon={<IconFolderOpen />} title="双击压缩包时" sub="双击后的动作。" stack
                    right={
                      <div className="seg">
                        {([['open', '打开压缩包', IconFolderOpen], ['quickExtract', '快速解压', IconExtract], ['extractDialog', '询问去向', IconInfo]] as const).map(([v, label, Ico]) => (
                          <button key={v} type="button" className={s.dblClickAction === v ? 'on' : ''} onClick={() => patch({ dblClickAction: v })}><Ico />{label}</button>
                        ))}
                      </div>
                    } />
                  <Row icon={<IconLock />} title="记住本次会话密码" sub="会话内有效,退出即清空。"
                    right={<Switch checked={s.rememberPassword} onCheckedChange={() => patch({ rememberPassword: !s.rememberPassword })} />} />
                </div>
              </section>
              </>
            )}

            {cat === 'assoc' && (
              <section className={SEC_CARD}>
                <header className={SEC_HEAD}>默认程序</header>
                <div className={SEC_ROWS}>
                  <Row icon={<IconLink />} title="把 TongZip 设为压缩包默认程序" stack
                    sub={assoc
                      ? `已关联 ${assoc.associated.length} / ${assoc.total} 个格式。`
                      : (assocBusy ? '正在检查关联状态…' : '点按钮登记为可选程序。')}
                    right={
                      <div className="flex items-center gap-2">
                        <Button size="sm" className="h-[30px] px-[13px] text-xs" onClick={() => void setAsDefault()}>一键设为默认</Button>
                        <Button variant="ghost" size="sm" className="h-[30px] px-[11px] text-xs font-normal" disabled={assocBusy} onClick={() => void loadAssoc()}>
                          {assocBusy ? '检查中…' : '重新检查'}
                        </Button>
                      </div>
                    } />
                  {assoc && (
                    <div className="px-[24px] pb-[18px] pt-[2px]">
                      <div className="grid grid-cols-8 gap-1.5">
                        {assoc.exts.map((ext) => {
                          const ok = assoc.associated.includes(ext);
                          return (
                            <button key={ext} type="button" onClick={() => void setOne(ext)}
                              title={ok ? '点击取消关联' : '点击设为默认'}
                              className={cn(
                                'h-[26px] place-self-stretch rounded-[7px] border text-center text-[11.5px] leading-[24px] tabular-nums transition-colors',
                                ok
                                  ? 'border-primary/40 text-primary'
                                  : 'border-border bg-secondary/50 text-muted-foreground/70 hover:border-primary/40 hover:text-primary',
                              )}>
                              {ext}
                            </button>
                          );
                        })}
                      </div>
                      <div className="mt-[12px] flex items-center gap-4 text-[11.5px] text-muted-foreground">
                        <span className="flex items-center gap-[6px]"><i className="size-[7px] rounded-full bg-primary" />已关联 {assoc.associated.length} 个</span>
                        <span className="flex items-center gap-[6px]"><i className="size-[7px] rounded-full bg-border" />未关联 {assoc.missing.length} 个</span>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}

            {cat === 'context' && (
              <section className={SEC_CARD}>
                <header className={SEC_HEAD}>资源管理器右键菜单</header>
                <div className={SEC_ROWS}>
                  <Row icon={<IconPointer />} title="接入右键菜单" sub="写入当前用户注册表,无需管理员权限。"
                    right={<Switch checked={shellOn} onCheckedChange={() => void toggleShell()} />} />
                  <div className={cn('px-[24px] py-[16px] transition-opacity', !shellOn && 'opacity-50')}>
                    {cmGroup('文件与文件夹上的菜单', CM_COMPRESS)}
                    {cmGroup('压缩包上的菜单', CM_EXTRACT)}
                    <div className="mt-[16px] flex items-center gap-2.5">
                      <Button variant="ghost" size="sm" className="h-[27px] px-[9px] text-xs font-normal" disabled={!shellOn} onClick={() => void reRegister()}>按当前选项重新注册</Button>
                      <span className="note">菜单没刷新时点一下。</span>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {cat === 'appearance' && (
              <>
                <section className={SEC_CARD}>
                  <header className={SEC_HEAD}>主题</header>
                  <div className={cn(SEC_ROWS, 'px-0 py-0')}>
                    <div className="px-[24px] py-[18px]">
                      <div className="grid w-full max-w-[440px] grid-cols-3 gap-3">
                        {([['light', '浅色', IconSun], ['dark', '深色', IconMoon], ['auto', '跟随系统', IconAuto]] as const).map(([v, label, Ico]) => {
                          const on = s.theme === v;
                          return (
                            <button key={v} type="button" onClick={() => patch({ theme: v })}
                              className={cn(
                                /* button 的 UA 样式带 align-items:flex-start,必须显式 items-stretch,否则预览宽度塌成边框 */
                                'relative flex flex-col items-stretch gap-2 rounded-[14px] border border-border bg-card p-[9px] text-left',
                                'transition-[border-color,background-color,transform] duration-150 ease-out',
                                'hover:-translate-y-px hover:border-input active:translate-y-0',
                                on && 'border-primary bg-primary/[.03] ring-2 ring-primary/15',
                              )}>
                              <span className={cn(PREV_BASE_CLS, PREV_BG[v])}>
                                <i className="absolute inset-x-0 top-0 h-[14px] bg-[rgba(127,127,127,.18)] before:absolute before:left-[5px] before:top-1/2 before:size-[3px] before:-translate-y-1/2 before:rounded-full before:bg-[rgba(127,127,127,.55)] before:shadow-[6px_0_0_rgba(127,127,127,.55),12px_0_0_rgba(127,127,127,.55)]" />
                                <i className="absolute bottom-0 left-0 top-[14px] w-[22%] bg-[rgba(127,127,127,.12)] before:absolute before:left-[4px] before:top-[22px] before:h-[7px] before:w-[calc(100%_-_8px)] before:rounded-[3px] before:bg-[rgba(127,127,127,.3)] before:shadow-[0_11px_0_rgba(127,127,127,.3),0_22px_0_rgba(127,127,127,.3)] after:absolute after:left-[4px] after:top-[8px] after:h-[7px] after:w-[calc(100%_-_8px)] after:rounded-[3px] after:bg-primary after:opacity-90" />
                                <i className="absolute left-[28%] top-6 h-2 w-[34%] rounded-[3px] bg-[rgba(120,128,140,.8)]" />
                                <i className="absolute left-[28%] top-10 h-1.5 w-[54%] rounded-[3px] bg-[rgba(133,141,152,.55)]" />
                                <i className="absolute left-[28%] top-[52px] h-1.5 w-[42%] rounded-[3px] bg-[rgba(133,141,152,.55)]" />
                                <i className="absolute bottom-[12px] right-[10%] h-[11px] w-[22%] rounded bg-primary" />
                              </span>
                              <span className={cn('flex items-center gap-1.5 px-px text-xs text-muted-foreground', on && 'font-semibold text-primary')}>
                                <Ico className="size-[13px]" /> {label}
                              </span>
                              {on && (
                                <span className="absolute right-[14px] top-[14px] grid size-[18px] animate-[tc-pop_.18s_ease-out] place-items-center rounded-full bg-primary text-[11px] font-bold leading-none text-primary-foreground shadow-[0_0_0_2.5px_var(--card)]">✓</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </section>
                <section className={SEC_CARD}>
                  <header className={SEC_HEAD}>强调色</header>
                  <div className={SEC_ROWS}>
                    <Row icon={<IconSettings />} title="品牌强调色" sub="点选即预览。" stack
                      right={
                        <div className="flex gap-[11px]">
                          {ACCENTS.map((a) => {
                            const on = s.accent === a.v;
                            return (
                              <button key={a.v} type="button" title={a.label} onClick={() => patch({ accent: a.v })}
                                className={cn(
                                  'relative size-7 shrink-0 rounded-full bg-[color:var(--dot)] transition-[transform,box-shadow] duration-100 ease-out',
                                  'shadow-[inset_0_0_0_2px_var(--background)] hover:scale-110',
                                  on && 'shadow-[inset_0_0_0_2px_var(--background),0_0_0_2px_var(--card),0_0_0_4px_var(--dot)]',
                                )}
                                style={{ '--dot': a.color } as CSSProperties}>
                                {on && <span className="absolute inset-0 grid place-items-center text-[12.5px] font-bold leading-none text-white [text-shadow:0_1px_2px_rgba(0,0,0,.25)]">✓</span>}
                              </button>
                            );
                          })}
                        </div>
                      } />
                  </div>
                </section>
                <section className={SEC_CARD}>
                  <header className={SEC_HEAD}>浏览界面</header>
                  <div className={SEC_ROWS}>
                    <Row icon={<IconSettings />} title="工具栏显示文字标注" sub="关闭时仅显示图标,悬停出提示。"
                      right={<Switch checked={s.toolbarLabels} onCheckedChange={() => patch({ toolbarLabels: !s.toolbarLabels })} />} />
                  </div>
                </section>
              </>
            )}

            {cat === 'advanced' && (
              <>
                <section className={SEC_CARD}>
                  <header className={SEC_HEAD}>压缩引擎</header>
                  <div className={SEC_ROWS}>
                    <Row icon={<IconCode />} title="TongZip 引擎"
                      sub={engine ? '已就绪' : (engineErr ?? '未检测到')}
                      right={
                        <div className="flex gap-1.5">
                          <Button variant="ghost" size="sm" className="h-[27px] px-[9px] text-xs font-normal" onClick={async () => {
                            const r = await window.tz.detectEngine();
                            if (r.ok) { setEngine(r.data); setEngineErr(null); toast('引擎就绪'); }
                            else setEngineErr(r.message);
                          }}>重新检测</Button>
                          <Button variant="ghost" size="sm" className="h-[27px] px-[9px] text-xs font-normal" onClick={async () => {
                            const r = await window.tz.pickFiles();
                            if (r.ok && r.data.length) {
                              patch({ enginePath: r.data[0] });
                              const d = await window.tz.detectEngine();
                              if (d.ok) { setEngine(d.data); setEngineErr(null); }
                            }
                          }}>手动指定</Button>
                        </div>
                      } />
                  </div>
                </section>
                <section className={SEC_CARD}>
                  <header className={SEC_HEAD}>设置存储</header>
                  <div className={SEC_ROWS}>
                    <Row icon={<IconFile />} title="存储位置" sub={'%APPDATA%\\TongZip\\tongzip-settings.json'}
                      right={<Button variant="ghost" size="sm" className="h-[27px] px-[9px] text-xs font-normal"
                        onClick={() => void window.tz.openAppDir()}>打开安装目录</Button>} />
                  </div>
                </section>
              </>
            )}

            {cat === 'about' && (
              <section className={SEC_CARD}>
                {/* 品牌头部:位图 logo + 版本号胶囊 + 品牌主张 */}
                <div className="flex items-center gap-4 px-[24px] py-[22px]">
                  <AppLogo className="size-[56px]" />
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[17px] font-bold leading-tight">TongZip</span>
                      <span className="rounded-full bg-primary/10 px-2 py-[1.5px] text-[11px] font-semibold text-primary">
                        v{about?.version ?? '—'}
                      </span>
                    </div>
                    <div className="mt-[3px] text-[12px] text-muted-foreground">解的舒服,压的安心。</div>
                  </div>
                </div>
                <div className={SEC_ROWS}>
                  <Row icon={<IconRefresh />} title="版本更新" sub={<>
                    当前版本 v{about?.version ?? '—'} · {updateHint}
                    <span className="ml-2 text-[11px]">便携版请手动替换</span>
                  </>}
                    right={
                      <div className="flex items-center gap-1.5">
                        {(update?.status === 'notfound' || update?.status === 'error') && (
                          <Button variant="ghost" size="sm" className="h-[27px] px-[9px] text-xs font-normal"
                            onClick={() => void openLink('https://github.com/Wotrix/Tongzip/releases/latest')}>打开 Releases</Button>
                        )}
                        {update?.status === 'downloaded' ? (
                          <Button size="sm" className="h-[27px] px-[11px] text-xs" onClick={() => void window.tz.installUpdate()}>
                            重启并安装
                          </Button>
                        ) : (
                          <Button variant="ghost" size="sm" className="h-[27px] px-[9px] text-xs font-normal"
                            disabled={checking || update?.status === 'downloading'} onClick={() => void doCheckUpdate()}>
                            {checking ? '连接中…' : update?.status === 'downloading' ? '下载中…' : '检查更新'}
                          </Button>
                        )}
                      </div>
                    } />
                  <Row icon={<IconInfo />} title="Bug 反馈" sub="公开问题走 Issue,私密信息发邮件。"
                    right={
                      <div className="flex items-center gap-1.5">
                        <Button variant="ghost" size="sm" className="h-[27px] px-[9px] text-xs font-normal" onClick={() => void openLink(ISSUES_URL)}>提 Issue</Button>
                        <Button variant="ghost" size="sm" className="h-[27px] px-[9px] text-xs font-normal" onClick={sendMail}>发邮件</Button>
                      </div>
                    } />
                  <Row icon={<IconCode />} title="作者" sub={`Wotrix · ${EMAIL}`}
                    right={<Button variant="ghost" size="sm" className="h-[27px] px-[9px] text-xs font-normal" onClick={() => void openLink(REPO_URL)}>GitHub 仓库</Button>} />
                  <Row icon={<IconFile />} title="运行时与许可" stack
                    sub={<>
                      Electron {about?.electron ?? '—'} · Chromium {about?.chromium ?? '—'} · Node {about?.node ?? '—'}
                      <span className="block">7-Zip 引擎 © Igor Pavlov (LGPL) · 其余依赖各自许可</span>
                    </>}
                    right={<Button variant="ghost" size="sm" className="h-[27px] px-[9px] text-xs font-normal" onClick={async () => {
                      const text = `TongZip v${about?.version ?? '?'} / Electron ${about?.electron ?? '?'} / Chromium ${about?.chromium ?? '?'} / Node ${about?.node ?? '?'}`;
                      try { await navigator.clipboard.writeText(text); toast('诊断信息已复制,反馈时可直接粘贴'); }
                      catch { toast('复制失败,请手动记录版本号', 'err'); }
                    }}>复制诊断信息</Button>} />
                </div>
              </section>
            )}
          </div>
        </main>

        {/* ———— 右侧品牌栏:窗口 ≥1180px 才展开(侧栏156+分类176+内容+本栏280 的最低舒适线) ———— */}
        <aside className="hidden w-[280px] shrink-0 flex-col gap-4 overflow-auto border-l border-border/60 px-5 pt-[26px] pb-6 min-[1180px]:flex">
          <div className="flex flex-col items-center rounded-[18px] border border-border bg-card px-5 pt-8 pb-7 text-center">
            <AppLogo className="size-[64px]" />
            <b className="mt-3.5 text-[17px] font-bold">TongZip</b>
            <span className="mt-1.5 text-[11.5px] text-muted-foreground">更简单 · 更高效 · 更好用</span>
          </div>
          <div className="rounded-[18px] bg-primary/[.06] px-5 py-5">
            <span className="grid size-[42px] place-items-center rounded-[12px] bg-primary/[.14] text-primary"><IconFolderOpen className="size-5" /></span>
            <b className="mt-3.5 block text-[13.5px] font-bold">解压缩，从此更轻松</b>
            <p className="mt-1.5 text-[11.5px] leading-[1.75] text-muted-foreground">多格式 · 快速解压 · 文件预览</p>
          </div>
          <div>
            <div className="text-[12px] font-semibold">支持的格式</div>
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              {['ZIP', '7Z', 'RAR', 'TAR', 'GZ', '更多'].map((f) => (
                <span key={f} className="rounded-[10px] border border-border bg-card py-[7px] text-center text-[11.5px] text-muted-foreground">{f}</span>
              ))}
            </div>
          </div>
          {/* 手写体便签:装饰性口号,微旋转 + 手写字体,系统无字则退回斜体 */}
          <div className="-rotate-6 self-end pr-2 text-right text-[13.5px] leading-[1.5] text-primary/80"
            style={{ fontFamily: "'Segoe Script','Bradley Hand','Comic Sans MS',cursive" }}>
            让文件管理<br />更简单
          </div>
        </aside>
      </div>
    </div>
  );
}
