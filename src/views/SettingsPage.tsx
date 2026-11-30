/**
 * 设置页 — 零废话导语与行内说明书,全面采用微缩实景视觉卡片与分段器自解释。
 * 改动即时落盘并广播 tz:settings-patched。
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type {
  AccentKey, AppAbout, ArchiveFormat, AssociationStatus, ContextMenuSettings,
  EngineInfo, PasswordEntry, Settings, UpdateCheck,
} from '@shared/types';
import { useToast } from '../components/ui';
import {
  IconSun, IconLock, IconArchive, IconFolderOpen, IconExtract, IconRefresh,
  IconShield, IconLink, IconPointer, IconMini, IconAdd, IconDelete, IconZap,
} from '../components/icons';
import AppLogo from '../components/AppLogo';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Switch } from '../components/ui/switch';
import { cn } from '@/lib/utils';

type CatId = 'appearance' | 'compress' | 'pwbook' | 'assoc' | 'context' | 'about';

const CATS: { id: CatId; label: string; icon: typeof IconSun }[] = [
  { id: 'appearance', label: '外观', icon: IconSun },
  { id: 'compress', label: '解压缩', icon: IconArchive },
  { id: 'pwbook', label: '密码本', icon: IconLock },
  { id: 'assoc', label: '格式关联', icon: IconLink },
  { id: 'context', label: '右键菜单', icon: IconPointer },
  { id: 'about', label: '关于', icon: IconShield },
];

const ACCENTS: { v: AccentKey; label: string; color: string }[] = [
  { v: 'violet', label: '竹影紫', color: '#5a36de' },
  { v: 'blue', label: '品牌蓝', color: '#2b6ef4' },
  { v: 'green', label: '翠绿', color: '#2fa466' },
  { v: 'orange', label: '活力橙', color: '#f0862b' },
  { v: 'cyan', label: '青碧', color: '#14b0c4' },
  { v: 'indigo', label: '靛青', color: '#4f5ff0' },
];

const CM_EXTRACT: [keyof ContextMenuSettings, string][] = [
  ['open', '用 TongZip 打开'],
  ['smartExtract', '智能解压'],
  ['extractTo', '解压到同名文件夹'],
  ['extractHere', '解压到当前文件夹'],
  ['extractDialog', '解压到…'],
  ['openWith', '加入「打开方式」'],
];

const CM_COMPRESS: [keyof ContextMenuSettings, string][] = [
  ['compress7z', '压缩为 .7z'],
  ['compressZip', '压缩为 .zip'],
  ['compressTarGz', '压缩为 .tar.gz'],
  ['compressDialog', '新建压缩包…'],
];

const REPO_URL = 'https://github.com/Wotrix/Tongzip';
const ISSUES_URL = `${REPO_URL}/issues`;
const EMAIL = 'wotrix@foxmail.com';

const GROUP_CLS = 'rounded-[12px] bg-muted/65 p-4 flex flex-col gap-3.5';
const GROUP_TITLE = 'text-[13px] font-semibold text-foreground';
const SEG_WRAP = 'inline-flex items-center gap-0.5 rounded-[9px] bg-background p-[3px] ring-1 ring-border/70';
const SEG_BTN = (on: boolean) => cn(
  'inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] font-medium transition-colors',
  on ? 'bg-primary font-semibold text-primary-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground',
);

const applyTheme = (t: Settings['theme']) => {
  const dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
};
const applyAccent = (a: AccentKey) => {
  if (a === 'violet') delete document.documentElement.dataset.accent;
  else document.documentElement.dataset.accent = a;
};

export default function SettingsPage() {
  const toast = useToast();
  const [cat, setCat] = useState<CatId>('appearance');
  const [s, setS] = useState<Settings | null>(null);
  const shellTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [shellOn, setShellOn] = useState(false);
  const [assoc, setAssoc] = useState<AssociationStatus | null>(null);
  const [assocBusy, setAssocBusy] = useState(false);
  const [engine, setEngine] = useState<EngineInfo | null>(null);
  const [about, setAbout] = useState<AppAbout | null>(null);
  const [update, setUpdate] = useState<UpdateCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [pwEntries, setPwEntries] = useState<PasswordEntry[]>([]);
  const [pwName, setPwName] = useState('');
  const [pwValue, setPwValue] = useState('');

  const loadPwBook = () => {
    void window.tz.pwbookList().then((r) => { if (r.ok) setPwEntries(r.data); });
  };

  useEffect(() => {
    void (async () => {
      const got = await window.tz.getSettings();
      setS(got);
      setShellOn((await window.tz.shellStatus()).installed);
      const r = await window.tz.detectEngine();
      if (r.ok) setEngine(r.data);
      const a = await window.tz.aboutInfo();
      if (a.ok) setAbout(a.data);
    })();
  }, []);

  useEffect(() => window.tz.onUpdateEvent((ev) => {
    setUpdate(ev);
    if (ev.status === 'checking') setChecking(true);
    else if (ev.status !== 'downloading' && ev.status !== 'available') setChecking(false);
  }), []);

  useEffect(() => () => { if (shellTimer.current) clearTimeout(shellTimer.current); }, []);
  useEffect(() => { if (cat === 'pwbook') loadPwBook(); }, [cat]);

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

  const patch = (p: Partial<Settings>) => {
    setS((v) => (v ? { ...v, ...p } : v));
    if (p.theme) applyTheme(p.theme);
    if (p.accent) applyAccent(p.accent);
    if ('toolbarLabels' in p && typeof p.toolbarLabels === 'boolean') {
      document.documentElement.dataset.labels = p.toolbarLabels ? 'on' : 'off';
    }
    if (p.uiStyle) {
      document.documentElement.dataset.style = p.uiStyle;
    }
    void window.tz.setSettings(p).then(() => {
      window.dispatchEvent(new CustomEvent('tz:settings-patched', { detail: p }));
    });
  };

  const queueShellRefresh = () => {
    if (!shellOn) return;
    if (shellTimer.current) clearTimeout(shellTimer.current);
    shellTimer.current = setTimeout(() => {
      void window.tz.shellRefresh().then((r) => { if (!r.ok) toast(r.message, 'err'); });
    }, 450);
  };

  const toggleShell = async () => {
    const r = shellOn ? await window.tz.shellUninstall() : await window.tz.shellInstall();
    if (!r.ok) { toast(r.message, 'err'); return; }
    setShellOn(!shellOn);
    toast(shellOn ? '已移除右键菜单' : '已启用右键菜单');
  };

  const setCmItem = (k: keyof ContextMenuSettings, v: boolean) => {
    patch({ contextMenu: { ...s.contextMenu, [k]: v } });
    queueShellRefresh();
  };

  const loadAssoc = async () => {
    setAssocBusy(true);
    const r = await window.tz.assocStatus();
    setAssocBusy(false);
    if (r.ok) setAssoc(r.data); else toast(r.message, 'err');
  };

  const setOne = async (ext: string) => {
    if (assoc?.associated.includes(ext)) {
      const r = await window.tz.clearAssoc(ext);
      if (!r.ok) { toast(r.message, 'err'); return; }
      void loadAssoc();
      return;
    }
    const r = await window.tz.setAssoc(ext);
    if (!r.ok) { toast(r.message, 'err'); return; }
    if (r.data.locked) {
      toast(`.${ext} 需在系统默认应用中切换`, 'info');
      void window.tz.openDefaultApps();
      return;
    }
    void loadAssoc();
  };

  const setAsDefault = async () => {
    const r = await window.tz.setDefaultApp();
    if (!r.ok) { toast(r.message, 'err'); return; }
    setTimeout(() => { void loadAssoc(); }, 4000);
  };

  const openLink = async (url: string) => {
    const r = await window.tz.openExternal(url);
    if (!r.ok) toast(r.message, 'err');
  };

  const doCheckUpdate = async () => {
    setChecking(true);
    setUpdate({ status: 'checking' });
    const r = await window.tz.checkUpdate();
    if (r.ok) {
      setUpdate(r.data);
      if (r.data.status !== 'checking') setChecking(false);
    } else {
      setChecking(false);
      setUpdate({ status: 'error', message: r.message });
    }
  };

  const addPwEntry = () => {
    if (!pwName.trim() || !pwValue) return;
    void window.tz.pwbookPut(pwName.trim(), pwName.trim(), pwValue).then((r) => {
      if (r.ok) {
        setPwName('');
        setPwValue('');
        loadPwBook();
        toast('已存入密码本');
      } else {
        toast(r.message ?? '保存失败', 'err');
      }
    });
  };

  const uiStyle = s.uiStyle ?? 'soft';

  return (
    <div className="flex min-h-0 flex-1 bg-background">
      {/* 左侧分类导航 */}
      <nav className="flex w-[168px] shrink-0 flex-col gap-1 border-r border-border/70 px-2.5 py-5">
        {CATS.map(({ id, label, icon: Ico }) => {
          const on = cat === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setCat(id)}
              className={cn(
                'flex h-[35px] items-center gap-2.5 rounded-lg px-3 text-left text-[13px] font-medium transition-colors',
                on ? 'bg-primary/12 font-semibold text-primary-text' : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                id === 'about' && 'mt-auto',
              )}
            >
              <Ico className="size-[15px] shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* 右侧设置主舞台 */}
      <main key={cat} className="min-w-0 flex-1 overflow-auto px-9 py-6">
        <div className="flex max-w-[660px] flex-col gap-4">
          {cat === 'appearance' && (
            <>
              {/* 工具栏与操作按钮:实景微缩卡片对比,零文字说明书 */}
              <section className={GROUP_CLS}>
                <span className={GROUP_TITLE}>操作按钮</span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => patch({ toolbarLabels: false })}
                    className={cn(
                      'flex w-full flex-col items-stretch gap-2 rounded-[10px] bg-background p-2.5 text-left transition-shadow',
                      !s.toolbarLabels ? 'bg-primary/[.06] ring-2 ring-primary' : 'ring-1 ring-border hover:ring-primary/40',
                    )}
                  >
                    <div className="flex h-[50px] w-full items-center justify-center gap-1.5 rounded-[7px] bg-muted/75 px-3">
                      <span className="inline-flex h-6 items-center rounded-md bg-primary px-2 text-primary-foreground"><IconExtract className="size-3.5" /></span>
                      <span className="inline-flex h-6 items-center rounded-md bg-background px-2 text-foreground ring-1 ring-border/70"><IconAdd className="size-3.5" /></span>
                      <span className="inline-flex h-6 items-center rounded-md bg-background px-2 text-foreground ring-1 ring-border/70"><IconShield className="size-3.5" /></span>
                    </div>
                    <div className="flex w-full items-center justify-between px-0.5 text-[12px] font-semibold">
                      <span className={!s.toolbarLabels ? 'text-primary-text' : 'text-secondary-foreground'}>纯图标</span>
                      {!s.toolbarLabels && <span className="text-primary-text">✓</span>}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => patch({ toolbarLabels: true })}
                    className={cn(
                      'flex w-full flex-col items-stretch gap-2 rounded-[10px] bg-background p-2.5 text-left transition-shadow',
                      s.toolbarLabels ? 'bg-primary/[.06] ring-2 ring-primary' : 'ring-1 ring-border hover:ring-primary/40',
                    )}
                  >
                    <div className="flex h-[50px] w-full items-center justify-center gap-1.5 rounded-[7px] bg-muted/75 px-3">
                      <span className="inline-flex h-6 items-center gap-1 rounded-md bg-primary px-2 text-[11.5px] font-semibold text-primary-foreground"><IconExtract className="size-3" />解压</span>
                      <span className="inline-flex h-6 items-center gap-1 rounded-md bg-background px-2 text-[11.5px] font-medium text-foreground ring-1 ring-border/70"><IconAdd className="size-3" />添加</span>
                      <span className="inline-flex h-6 items-center gap-1 rounded-md bg-background px-2 text-[11.5px] font-medium text-foreground ring-1 ring-border/70"><IconShield className="size-3" />校验</span>
                    </div>
                    <div className="flex w-full items-center justify-between px-0.5 text-[12px] font-semibold">
                      <span className={s.toolbarLabels ? 'text-primary-text' : 'text-secondary-foreground'}>图标 + 文字</span>
                      {s.toolbarLabels && <span className="text-primary-text">✓</span>}
                    </div>
                  </button>
                </div>
              </section>

              {/* 主题与强调色 */}
              <section className={GROUP_CLS}>
                <div className="flex items-center justify-between">
                  <span className={GROUP_TITLE}>主题与强调色</span>
                  <div className="flex items-center gap-2">
                    {ACCENTS.map((a) => {
                      const on = s.accent === a.v;
                      return (
                        <button
                          key={a.v}
                          type="button"
                          title={a.label}
                          aria-label={a.label}
                          onClick={() => patch({ accent: a.v })}
                          className={cn(
                            'grid size-6 place-items-center rounded-full bg-[color:var(--dot)] text-[11px] font-bold text-white transition-transform hover:scale-105',
                            on && 'ring-2 ring-[color:var(--dot)] ring-offset-2 ring-offset-background',
                          )}
                          style={{ '--dot': a.color } as CSSProperties}
                        >
                          {on ? '✓' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {([
                    ['light', '浅色'],
                    ['dark', '深色'],
                    ['auto', '跟随系统'],
                  ] as const).map(([v, label]) => {
                    const on = s.theme === v;
                    return (
                      <button
                        key={v}
                        type="button"
                        onClick={() => patch({ theme: v })}
                        className={cn(
                          'flex w-full flex-col items-stretch gap-2 rounded-[10px] bg-background p-2.5 text-left transition-shadow',
                          on ? 'bg-primary/[.06] ring-2 ring-primary' : 'ring-1 ring-border hover:ring-primary/40',
                        )}
                      >
                        {v === 'light' ? (
                          <div className="flex h-[48px] w-full overflow-hidden rounded-[6px] ring-1 ring-black/6" style={{ background: '#f2f1f8' }}>
                            <span className="h-full w-[26%]" style={{ background: '#e4e2f0' }} />
                            <span className="mt-2 flex-1 rounded-tl-[5px] bg-white shadow-2xs" />
                          </div>
                        ) : v === 'dark' ? (
                          <div className="flex h-[48px] w-full overflow-hidden rounded-[6px] ring-1 ring-white/10" style={{ background: '#16161e' }}>
                            <span className="h-full w-[26%]" style={{ background: '#1f1e29' }} />
                            <span className="mt-2 flex-1 rounded-tl-[5px]" style={{ background: '#282736' }} />
                          </div>
                        ) : (
                          <div className="grid h-[48px] w-full grid-cols-2 overflow-hidden rounded-[6px] ring-1 ring-black/8">
                            <div className="flex h-full overflow-hidden" style={{ background: '#f2f1f8' }}>
                              <span className="h-full w-[34%]" style={{ background: '#e4e2f0' }} />
                              <span className="mt-2 flex-1 rounded-tl-[4px] bg-white" />
                            </div>
                            <div className="flex h-full overflow-hidden" style={{ background: '#16161e' }}>
                              <span className="h-full w-[34%]" style={{ background: '#1f1e29' }} />
                              <span className="mt-2 flex-1 rounded-tl-[4px]" style={{ background: '#282736' }} />
                            </div>
                          </div>
                        )}
                        <div className="flex w-full items-center justify-between px-0.5 text-[12px] font-semibold">
                          <span className={on ? 'text-primary-text' : 'text-secondary-foreground'}>{label}</span>
                          {on && <span className="text-primary-text">✓</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 窗口风格与首页板块 */}
              <section className={GROUP_CLS}>
                <div className="flex items-center justify-between">
                  <span className={GROUP_TITLE}>窗口风格</span>
                  <div className={SEG_WRAP}>
                    {([
                      ['soft', '柔和层叠'],
                      ['crisp', '深邃领航'],
                      ['bento', '悬浮双岛'],
                    ] as const).map(([v, label]) => (
                      <button key={v} type="button" className={SEG_BTN(uiStyle === v)} onClick={() => patch({ uiStyle: v })}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-border/60 pt-3">
                  <span className={GROUP_TITLE}>首页分区</span>
                  <div className="flex items-center gap-5 text-[12.5px] text-secondary-foreground">
                    <label className="flex cursor-pointer items-center gap-2">
                      <Switch checked={s.showRecentOpen} onCheckedChange={() => patch({ showRecentOpen: !s.showRecentOpen })} />
                      <span>最近</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <Switch checked={s.showRecentTasks} onCheckedChange={() => patch({ showRecentTasks: !s.showRecentTasks })} />
                      <span>任务</span>
                    </label>
                  </div>
                </div>
              </section>
            </>
          )}

          {cat === 'compress' && (
            <>
              <section className={GROUP_CLS}>
                <div className="flex items-center justify-between gap-3">
                  <span className={GROUP_TITLE}>双击压缩包</span>
                  <div className={SEG_WRAP}>
                    {([
                      ['mini', 'Mini 窗', IconMini],
                      ['open', '浏览', IconFolderOpen],
                      ['quickExtract', '智能解压', IconZap],
                      ['extractDialog', '解压到…', IconExtract],
                    ] as const).map(([v, label, Ico]) => (
                      <button key={v} type="button" className={SEG_BTN(s.dblClickAction === v)} onClick={() => patch({ dblClickAction: v })}>
                        <Ico className="size-3.5" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
                  <span className={GROUP_TITLE}>默认格式</span>
                  <div className={SEG_WRAP}>
                    {(['7z', 'zip', 'tar.gz', 'tar.xz', 'tar'] as ArchiveFormat[]).map((f) => (
                      <button key={f} type="button" className={cn(SEG_BTN(s.defaultFormat === f), 'font-mono uppercase')} onClick={() => patch({ defaultFormat: f })}>
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
                  <span className={GROUP_TITLE}>默认压缩等级</span>
                  <div className={SEG_WRAP}>
                    {([
                      [0, '仅存储'],
                      [1, '最快'],
                      [5, '标准'],
                      [9, '极限'],
                    ] as const).map(([v, label]) => (
                      <button key={v} type="button" className={SEG_BTN(s.defaultLevel === v)} onClick={() => patch({ defaultLevel: v })}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section className={GROUP_CLS}>
                <div className="flex items-center justify-between gap-3">
                  <span className={GROUP_TITLE}>Mini 悬浮预览延迟</span>
                  <div className={SEG_WRAP}>
                    {([
                      [300, '300ms'],
                      [600, '600ms'],
                      [1000, '1s'],
                      [1500, '1.5s'],
                    ] as const).map(([v, label]) => (
                      <button key={v} type="button" className={SEG_BTN((s.hoverPreviewDelay ?? 600) === v)} onClick={() => patch({ hoverPreviewDelay: v })}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-border/60 pt-3">
                  <span className={GROUP_TITLE}>会话内缓存已验证密码</span>
                  <Switch checked={s.rememberPassword} onCheckedChange={() => patch({ rememberPassword: !s.rememberPassword })} />
                </div>
              </section>
            </>
          )}

          {cat === 'pwbook' && (
            <section className={GROUP_CLS}>
              <div className="flex items-center justify-between">
                <span className={GROUP_TITLE}>密码本 <span className="ml-1 font-normal tabular-nums text-muted-foreground">{pwEntries.length}</span></span>
                {pwEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void window.tz.pwbookClear().then((r) => { if (r.ok) { loadPwBook(); toast('已清空密码本'); } })}
                    className="text-[12px] text-muted-foreground transition-colors hover:text-destructive"
                  >
                    清空
                  </button>
                )}
              </div>

              {/* 单行内联添加 */}
              <form
                onSubmit={(e) => { e.preventDefault(); addPwEntry(); }}
                className="grid grid-cols-[1.2fr_1fr_auto] gap-2"
              >
                <input
                  value={pwName}
                  onChange={(e) => setPwName(e.target.value)}
                  placeholder="压缩包文件名或路径"
                  aria-label="压缩包名称"
                  className="h-8 rounded-lg border border-border bg-background px-2.5 text-[12.5px] outline-none focus:border-primary"
                />
                <input
                  value={pwValue}
                  onChange={(e) => setPwValue(e.target.value)}
                  type="password"
                  placeholder="密码"
                  aria-label="密码"
                  className="h-8 rounded-lg border border-border bg-background px-2.5 text-[12.5px] outline-none focus:border-primary"
                />
                <Button type="submit" size="sm" disabled={!pwName.trim() || !pwValue} className="h-8 px-3 text-[12px]">
                  <IconAdd className="size-3.5" />
                  <span>保存</span>
                </Button>
              </form>

              {pwEntries.length === 0 ? (
                <div className="rounded-lg bg-background/70 py-8 text-center text-[12.5px] text-muted-foreground">暂无保存的密码</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {pwEntries.map((e) => (
                    <div key={e.key} className="flex h-10 items-center gap-2.5 rounded-lg bg-background px-3 ring-1 ring-border/60">
                      <IconLock className="size-3.5 shrink-0 text-primary-text" />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">{e.label}</span>
                      <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">
                        {new Date(e.savedAt).toLocaleDateString('zh-CN')}
                      </span>
                      <button
                        type="button"
                        title="删除"
                        aria-label="删除"
                        onClick={() => void window.tz.pwbookRemove(e.key).then((r) => { if (r.ok) loadPwBook(); })}
                        className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                      >
                        <IconDelete className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {cat === 'assoc' && (
            <section className={GROUP_CLS}>
              <div className="flex items-center justify-between">
                <span className={GROUP_TITLE}>
                  格式关联
                  {assoc && <span className="ml-2 font-normal tabular-nums text-muted-foreground">{assoc.associated.length} / {assoc.total}</span>}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={assocBusy}
                    onClick={() => void loadAssoc()}
                    title="刷新状态"
                    aria-label="刷新"
                    className="grid size-7 place-items-center rounded-lg bg-background text-muted-foreground ring-1 ring-border/70 transition-colors hover:text-foreground"
                  >
                    <IconRefresh className={cn('size-3.5', assocBusy && 'spin')} />
                  </button>
                  <Button size="sm" className="h-7 px-3 text-[12px]" onClick={() => void setAsDefault()}>
                    设为默认程序
                  </Button>
                </div>
              </div>

              {assoc && (
                <div className="grid grid-cols-8 gap-1.5">
                  {assoc.exts.map((ext) => {
                    const ok = assoc.associated.includes(ext);
                    return (
                      <button
                        key={ext}
                        type="button"
                        onClick={() => void setOne(ext)}
                        title={ok ? `.${ext} 已关联（点击取消）` : `关联 .${ext}`}
                        className={cn(
                          'h-7 rounded-[6px] font-mono text-[12px] transition-colors',
                          ok
                            ? 'bg-primary/15 font-bold text-primary-text'
                            : 'bg-background text-muted-foreground ring-1 ring-border/60 hover:text-foreground',
                        )}
                      >
                        {ext}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {cat === 'context' && (
            <section className={GROUP_CLS}>
              <div className="flex items-center justify-between">
                <span className={GROUP_TITLE}>资源管理器右键菜单</span>
                <div className="flex items-center gap-2.5">
                  {shellOn && (
                    <button
                      type="button"
                      title="重新写入注册表"
                      aria-label="重新注册"
                      onClick={() => void window.tz.shellRefresh().then((r) => toast(r.ok ? '已刷新右键菜单' : r.message, r.ok ? 'ok' : 'err'))}
                      className="grid size-7 place-items-center rounded-lg bg-background text-muted-foreground ring-1 ring-border/70 transition-colors hover:text-foreground"
                    >
                      <IconRefresh className="size-3.5" />
                    </button>
                  )}
                  <Switch checked={shellOn} onCheckedChange={() => void toggleShell()} />
                </div>
              </div>

              <div className={cn('grid grid-cols-2 gap-6 border-t border-border/60 pt-3.5 transition-opacity', !shellOn && 'pointer-events-none opacity-45')}>
                <div className="flex flex-col gap-2">
                  <span className="text-[12px] font-semibold text-muted-foreground">文件与文件夹</span>
                  {CM_COMPRESS.map(([k, name]) => (
                    <label key={k} className="flex cursor-pointer items-center gap-2.5 py-0.5 text-[13px] text-foreground">
                      <Checkbox checked={s.contextMenu[k]} onCheckedChange={(v) => setCmItem(k, v === true)} />
                      <span>{name}</span>
                    </label>
                  ))}
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-[12px] font-semibold text-muted-foreground">压缩包</span>
                  {CM_EXTRACT.map(([k, name]) => (
                    <label key={k} className="flex cursor-pointer items-center gap-2.5 py-0.5 text-[13px] text-foreground">
                      <Checkbox checked={s.contextMenu[k]} onCheckedChange={(v) => setCmItem(k, v === true)} />
                      <span>{name}</span>
                    </label>
                  ))}
                </div>
              </div>
            </section>
          )}

          {cat === 'about' && (
            <>
              <section className={GROUP_CLS}>
                <div className="flex items-center gap-4">
                  <AppLogo className="size-[48px] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <b className="text-[17px] font-bold">TongZip</b>
                      <span className="rounded-full bg-primary/12 px-2 py-0.5 font-mono text-[11.5px] font-semibold text-primary-text">
                        v{about?.version ?? '1.0.0'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[12px] tabular-nums text-muted-foreground">
                      {engine ? `${engine.version}` : '内置 7-Zip 引擎'} · Electron {about?.electron ?? '—'}
                    </div>
                  </div>
                  {update?.status === 'downloaded' ? (
                    <Button size="sm" className="h-8 px-3 text-[12px]" onClick={() => void window.tz.installUpdate()}>
                      重启更新 v{update.latest}
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 px-3 text-[12px]"
                      disabled={checking || update?.status === 'downloading'}
                      onClick={() => void doCheckUpdate()}
                    >
                      {checking ? '检查中…' : update?.status === 'downloading' ? `下载 ${update.percent ?? 0}%` : update?.status === 'latest' ? '已是最新' : '检查更新'}
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                  <Button variant="outline" size="sm" className="h-7 px-2.5 text-[12px]" onClick={() => void openLink(REPO_URL)}>GitHub</Button>
                  <Button variant="outline" size="sm" className="h-7 px-2.5 text-[12px]" onClick={() => void openLink(ISSUES_URL)}>反馈 Issue</Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2.5 text-[12px]"
                    onClick={() => void openLink(`mailto:${EMAIL}?subject=${encodeURIComponent('TongZip 反馈')}`)}
                  >
                    {EMAIL}
                  </Button>
                  <Button variant="ghost" size="sm" className="ml-auto h-7 px-2.5 text-[12px]" onClick={() => void window.tz.openAppDir()}>
                    打开程序目录
                  </Button>
                </div>
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
