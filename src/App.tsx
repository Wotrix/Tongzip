/**
 * TongZip 渲染中枢 — 壳布局(Sidebar + 一体化标签 TopBar + 视图区) · 多标签编排 · 对话框 · 全局拖放
 * 贯通本机加密密码本自动匹配与浏览态拖入追加。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ArchiveEntry, ArchiveFormat, ArchiveInfo, EntryEdit, ExtractJob, JobKind, OpenProgress, Settings, ShelfItem } from '@shared/types';
import { ERR, isArchiveExt, tokenToFormat } from '@shared/types';
import Home from './views/Home';
import Browser, { type BrowserActions, type NavState } from './views/Browser';
import FolderView from './views/FolderView';
import RecentFiles from './views/RecentFiles';
import MyArchives from './views/MyArchives';
import TasksPage from './views/TasksPage';
import SettingsPage from './views/SettingsPage';
import Sidebar, { SB_DEFAULT, SB_MAX, SB_MIN, type View } from './components/Sidebar';
import TopBar from './components/TopBar';
import CompressDialog from './components/CompressDialog';
import ExtractDialog from './components/ExtractDialog';
import PasswordDialog, { ConfirmDialog } from './components/PasswordDialog';
import RenameDialog from './components/RenameDialog';
import ShortcutsHelp from './components/ShortcutsHelp';
import FileShelf from './components/FileShelf';
import { TaskHubProvider, ToastHost, useTaskHub, useToast, type TrackedJob } from './components/ui';
import { Button } from './components/ui/button';
import { cn } from '@/lib/utils';
import { IconWarn } from './components/icons';
import { basename, parentDir } from './lib/format';

export interface AppApi {
  trackTask(taskId: string, kind: JobKind, onSettled: (j: TrackedJob) => void, meta?: { label?: string; path?: string; totalBytes?: number }): void;
  askPassword(target: string, onOk: (pw: string) => Promise<boolean>): void;
  lastPassword(key: string): string | undefined;
  cachePassword(archive: string, pw: string): void;
  refreshArchive(): void;
}

interface Ctx { archive: string; info: ArchiveInfo }

const SB_BTN = 'h-[27px] gap-[7px] rounded-md px-[9px] text-xs font-normal shadow-none [&_svg]:size-[15px]';

const revealMain = () => { void window.tz.showMainWindow(); };

interface Tab extends Ctx { id: string; dir?: string; shellOpened?: boolean; pw?: string }

type DestMode = 'same' | 'here' | 'smart' | 'pick';

interface HostApi {
  toast: ReturnType<typeof useToast>;
  hub: ReturnType<typeof useTaskHub>;
  askPassword(target: string, onOk: (pw: string) => Promise<boolean>): void;
  lastPassword(key: string): string | undefined;
  cachePassword(archive: string, pw: string): void;
  openCompress(v: { sources: string[]; format?: ArchiveFormat; appendTo?: string }): void;
  openExtract(v: { archive: string; entries: string[]; totalBytes?: number }): void;
  confirm(v: { title: string; body: string; onOk: () => void }): void;
  openRename(archive: string): void;
  toggleSidebar(): void;
  quickExtract(archive: string, destMode?: DestMode, entries?: string[], password?: string, totalBytes?: number,
    overwrite?: ExtractJob['overwrite']): Promise<void>;
  pickAndOpen(): Promise<void>;
  openInTab(archive: string, password?: string, shellOpened?: boolean, noRecent?: boolean): Promise<void>;
  registerReload(fn: (() => Promise<void>) | null): void;
  addToShelf(items: ShelfItem[]): void;
  convertArchive(archive: string, format: ArchiveFormat, password?: string): Promise<void>;
}

const syncDocAttrs = (s: Partial<Settings>) => {
  if ('toolbarLabels' in s && typeof s.toolbarLabels === 'boolean') {
    document.documentElement.dataset.labels = s.toolbarLabels ? 'on' : 'off';
  }
  if ('uiStyle' in s && s.uiStyle) {
    document.documentElement.dataset.style = s.uiStyle;
  }
};

function Shell() {
  const toast = useToast();
  const hub = useTaskHub();
  const [view, setView] = useState<View>('home');
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const tabSeq = useRef(0);
  const reloadRef = useRef<(() => Promise<void>) | null>(null);
  const [compress, setCompress] = useState<{ sources: string[]; format?: ArchiveFormat; appendTo?: string } | null>(null);
  const [extract, setExtract] = useState<{ archive: string; entries: string[]; totalBytes?: number } | null>(null);
  const [pw, setPw] = useState<{ seq: number; target: string; error?: string | null; onOk: (pw: string) => Promise<boolean> } | null>(null);
  const pwSeq = useRef(0);
  const [confirm, setConfirm] = useState<{ title: string; body: string; onOk: () => void } | null>(null);
  const [rename, setRename] = useState<{ archive: string; error?: string | null } | null>(null);
  const [help, setHelp] = useState(false);
  const [shelfOpen, setShelfOpen] = useState(false);
  const [shelfItems, setShelfItems] = useState<ShelfItem[]>([]);
  const [engineWarn, setEngineWarn] = useState<string | null>(null);
  const [opening, setOpening] = useState<OpenProgress | null>(null);
  const [openingShown, setOpeningShown] = useState(false);
  const [recents, setRecents] = useState<string[]>([]);
  const [tabQueries, setTabQueries] = useState<Record<string, string>>({});
  const setTabQuery = useCallback((id: string, v: string) => setTabQueries((q) => ({ ...q, [id]: v })), []);
  const [glow, setGlow] = useState(false);
  const dragDepth = useRef(0);
  const pwCache = useRef(new Map<string, string>());
  const rememberPw = useRef(false);
  const [dblAction, setDblAction] = useState<Settings['dblClickAction']>('open');
  const [sbHidden, setSbHidden] = useState(false);
  const [sbCollapsed, setSbCollapsed] = useState(false);
  const [sbW, setSbW] = useState(SB_DEFAULT);
  const sbTouched = useRef(false);
  const [bootReady, setBootReady] = useState(false);
  const [coldFocus, setColdFocus] = useState(false);

  const toggleSidebar = useCallback(() => {
    sbTouched.current = true;
    setColdFocus(false);
    setSbCollapsed(false);
    void window.tz.setSettings({ sidebarCollapsed: false });
    setSbHidden((v) => !v);
  }, []);
  const collapseSidebar = useCallback(() => {
    sbTouched.current = true;
    setColdFocus(false);
    setSbCollapsed(true);
    setSbHidden(false);
    void window.tz.setSettings({ sidebarCollapsed: true });
  }, []);
  const expandSidebar = useCallback(() => {
    setColdFocus(false);
    setSbCollapsed(false);
    void window.tz.setSettings({ sidebarCollapsed: false });
  }, []);
  const resizeSidebar = useCallback((w: number) => {
    const nu = Math.min(SB_MAX, Math.max(SB_MIN, Math.round(w) || SB_MIN));
    setSbW(nu);
    void window.tz.setSettings({ sidebarWidth: nu });
  }, []);

  /** 查询可用密码:显式口令 > 当前打开标签口令 > 会话缓存 > 本机加密密码本 */
  const lookupBookPw = useCallback(async (archiveRaw: string, explicit?: string): Promise<string | undefined> => {
    if (explicit) return explicit;
    const norm = archiveRaw.replace(/\\/g, '/');
    const cached = pwCache.current.get(norm) ?? pwCache.current.get(archiveRaw);
    if (cached) return cached;
    try {
      const r = await window.tz.pwbookFind?.(archiveRaw);
      if (r?.ok && r.data) return r.data;
    } catch { /* ignore */ }
    return undefined;
  }, []);

  const api: AppApi = {
    trackTask: (taskId, kind, onSettled, meta) => hub.track(taskId, kind, onSettled, meta),
    askPassword: (target, onOk) => setPw({ seq: ++pwSeq.current, target, onOk }),
    lastPassword: (key) => {
      const norm = key.replace(/\\/g, '/');
      return pwCache.current.get(norm) ?? pwCache.current.get(key) ?? tabs.find((t) => t.archive === norm)?.pw;
    },
    cachePassword: (archive, p) => {
      const norm = archive.replace(/\\/g, '/');
      if (rememberPw.current && p) pwCache.current.set(norm, p);
      if (p) setTabs((ts) => ts.map((t) => (t.archive === norm ? { ...t, pw: p } : t)));
    },
    refreshArchive: () => { void reloadRef.current?.(); },
  };

  useEffect(() => {
    const onPatched = (e: Event) => {
      const p = (e as CustomEvent<Partial<Settings>>).detail;
      if (!p || typeof p !== 'object') return;
      if ('rememberPassword' in p) {
        rememberPw.current = !!p.rememberPassword;
        if (!p.rememberPassword) pwCache.current.clear();
      }
      if ('dblClickAction' in p && p.dblClickAction) setDblAction(p.dblClickAction);
      syncDocAttrs(p);
    };
    window.addEventListener('tz:settings-patched', onPatched);
    return () => window.removeEventListener('tz:settings-patched', onPatched);
  }, []);

  const pushRecent = useCallback((archive: string) => {
    setRecents((prev) => {
      const next = [archive, ...prev.filter((p) => p !== archive)].slice(0, 8);
      void window.tz.setSettings({ recentArchives: next });
      return next;
    });
  }, []);

  const removeRecent = useCallback((archive: string) => {
    setRecents((prev) => {
      const next = prev.filter((p) => p !== archive);
      void window.tz.setSettings({ recentArchives: next });
      return next;
    });
  }, []);

  const doRename = useCallback(async (oldPath: string, newName: string) => {
    const r = await window.tz.renameArchive(oldPath, newName);
    if (!r.ok) { setRename((s) => (s ? { ...s, error: r.message } : s)); return false; }
    const nu = r.data.newPath.replace(/\\/g, '/');
    if (nu !== oldPath) {
      setTabs((ts) => ts.map((t) => (t.archive === oldPath ? { ...t, archive: nu } : t)));
      setRecents((prev) => {
        const next = prev.map((p) => (p === oldPath ? nu : p));
        void window.tz.setSettings({ recentArchives: next });
        return next;
      });
      if (rememberPw.current) {
        const old = pwCache.current.get(oldPath);
        if (old) pwCache.current.set(nu, old);
      }
      pwCache.current.delete(oldPath);
    }
    setRename(null);
    toast(`已重命名为「${basename(nu)}」`);
    return true;
  }, [toast]);

  useEffect(() => {
    void (async () => {
      const r = await window.tz.detectEngine();
      setEngineWarn(r.ok ? null : r.message);
    })();
  }, []);

  useEffect(() => window.tz.onTxnRecovery((info) => {
    if (info.restored.length) {
      toast(`已安全还原 ${info.restored.length} 个上次中断的压缩包`);
    } else if (info.cleaned.length) {
      toast(`已清理 ${info.cleaned.length} 个残留临时文件`);
    }
  }), [toast]);

  useEffect(() => window.tz.onOpenProgress((p) => {
    setOpening((cur) => (cur && cur.archive === p.archive && p.phase !== 'done' ? p : cur));
  }), []);

  useEffect(() => {
    if (!opening) { setOpeningShown(false); return; }
    const t = setTimeout(() => setOpeningShown(true), 260);
    return () => clearTimeout(t);
  }, [opening]);

  const createTab = useCallback((archive: string, info: ArchiveInfo, shellOpened = false, verifiedPw?: string) => {
    const id = `tab-${++tabSeq.current}`;
    setTabs((ts) => [...ts, { id, archive, info, shellOpened, pw: verifiedPw }]);
    setActiveId(id);
    setView('browse');
  }, []);

  const closeTab = useCallback((id: string) => {
    const idx = tabs.findIndex((t) => t.id === id);
    const next = tabs.filter((t) => t.id !== id);
    setTabs(next);
    if (idx >= 0) pwCache.current.delete(tabs[idx].archive);
    setTabQueries((q) => { const n = { ...q }; for (const t of tabs) if (!next.includes(t)) delete n[t.id]; return n; });
    if (!next.length) { setActiveId(null); setView('home'); }
    else if (id === activeId) setActiveId(next[Math.min(idx, next.length - 1)].id);
  }, [tabs, activeId]);

  const openInTab = useCallback(async (archiveRaw: string, password?: string, shellOpened = false, noRecent = false): Promise<void> => {
    const archive = archiveRaw.replace(/\\/g, '/');
    const found = tabs.find((t) => t.archive === archive);
    if (found) {
      if (shellOpened) setTabs((ts) => ts.map((t) => (t.id === found.id ? { ...t, shellOpened: true } : t)));
      setActiveId(found.id); setView('browse'); return;
    }
    const candidatePw = await lookupBookPw(archive, password);
    setOpening({ phase: 'reading', label: '正在读取…', archive });
    const r = await window.tz.listArchive(archive, candidatePw).finally(() => setOpening(null));
    if (r.ok) {
      createTab(archive, r.data, shellOpened, candidatePw);
      if (!noRecent) pushRecent(archive);
      if (candidatePw) api.cachePassword(archive, candidatePw);
      return;
    }
    if (r.code === ERR.NEED_PASSWORD) {
      api.askPassword(archive, async (p) => {
        setOpening({ phase: 'reading', label: '正在读取…', archive });
        const rr = await window.tz.listArchive(archive, p).finally(() => setOpening(null));
        if (rr.ok) {
          createTab(archive, rr.data, shellOpened, p);
          if (!noRecent) pushRecent(archive);
          api.cachePassword(archive, p);
          return true;
        }
        setPw((s) => (s ? { ...s, error: rr.code === ERR.BAD_PARAM ? rr.message : '密码不正确' } : s));
        return false;
      });
      return;
    }
    if (r.code === ERR.ENGINE_MISSING) { setEngineWarn(r.message); return; }
    toast(r.message, 'err');
  }, [tabs, toast, pushRecent, createTab, lookupBookPw]); // eslint-disable-line react-hooks/exhaustive-deps

  const openFolder = useCallback((dirRaw: string) => {
    const dir = dirRaw.replace(/\\/g, '/');
    const found = tabs.find((t) => t.dir === dir);
    if (found) { setActiveId(found.id); setView('browse'); return; }
    const id = `tab-${++tabSeq.current}`;
    setTabs((ts) => [...ts, { id, archive: '', info: { type: '', entries: [], physSize: 0, hasEncrypted: false }, dir }]);
    setActiveId(id);
    setView('browse');
  }, [tabs]);

  const quickExtract = useCallback(async (
    archive: string, destMode: DestMode = 'same', entries: string[] = [], password?: string, totalBytes?: number,
    overwrite: ExtractJob['overwrite'] = 'ask',
  ) => {
    const pw2 = await lookupBookPw(archive, password);
    let dest: string;
    if (destMode === 'here') {
      dest = parentDir(archive).replace(/\//g, '\\');
    } else if (destMode === 'pick') {
      const picked = await window.tz.pickFolder();
      if (!picked.ok || !picked.data) return;
      dest = picked.data.replace(/\//g, '\\');
    } else if (destMode === 'smart') {
      const d = await window.tz.smartDest(archive, pw2);
      if (d.ok) dest = d.data;
      else if (d.code === ERR.NEED_PASSWORD) {
        revealMain();
        api.askPassword(archive, async (p) => {
          await quickExtract(archive, destMode, entries, p, totalBytes, overwrite);
          return true;
        });
        return;
      } else {
        dest = await window.tz.quickDest(archive);
      }
    } else {
      dest = await window.tz.quickDest(archive);
    }
    const r = await window.tz.extract({ archive, dest, entries, overwrite, password: pw2 });
    if (!r.ok) {
      revealMain();
      if (r.code === ERR.ENGINE_MISSING) setEngineWarn(r.message);
      else toast(r.message, 'err');
      return;
    }
    if (r.data.conflicts?.length) {
      void window.tz.openConflictWindow({ archive, dest, entries, password: pw2, totalBytes, conflicts: r.data.conflicts });
      return;
    }
    if (!r.data.taskId) return;
    hub.track(r.data.taskId, 'extract', async (j) => {
      if (j.status === 'done') {
        if (pw2) api.cachePassword(archive, pw2);
        toast(`已解压到 ${dest}`);
      }
      else if (j.status === 'error') {
        if (j.code === ERR.NEED_PASSWORD || j.message?.includes('密码')) {
          revealMain();
          api.askPassword(archive, async (p) => {
            await quickExtract(archive, destMode, entries, p, totalBytes, overwrite);
            return true;
          });
        } else { toast(j.message ?? '解压失败', 'err'); }
      }
    }, { label: basename(archive), path: archive, totalBytes });
    void window.tz.taskPathSet(r.data.taskId, { archive, dest: dest.replace(/\\/g, '/') });
  }, [hub, toast, lookupBookPw]); // eslint-disable-line react-hooks/exhaustive-deps

  const handlePayload = useCallback(async (p: { kind: 'archive' | 'compress'; paths: string[]; token?: string; view?: 'workspace' }, coldStart = false, dblOverride?: Settings['dblClickAction']) => {
    const flag = p.paths.find((x) => x.startsWith('--'));
    const real = p.paths.filter((x) => !x.startsWith('--'));
    if (p.kind === 'archive') {
      const archive = real[0];
      if (!archive) return;
      if (p.view === 'workspace') { await openInTab(archive, undefined, false); return; }
      if (flag === '--auto-extract') await quickExtract(archive, 'same');
      else if (flag === '--smart-extract') await quickExtract(archive, 'smart');
      else if (flag === '--extract-here') await quickExtract(archive, 'here');
      else if (flag === '--extract-to') await quickExtract(archive, 'pick');
      else if (flag === '--extract-dialog') setExtract({ archive, entries: [] });
      else {
        if (coldStart && !sbTouched.current) setSbHidden(true);
        const action = dblOverride ?? dblAction;
        if (action === 'quickExtract') await quickExtract(archive);
        else if (action === 'extractDialog') setExtract({ archive, entries: [] });
        else await openInTab(archive, undefined, true);
      }
    } else {
      if (p.token !== undefined) {
        const f = tokenToFormat(p.token);
        if (!f) {
          toast(`无法识别的压缩格式请求「${p.token}」:未执行任何操作。请在 设置→右键菜单 重新注册后重试。`, 'err');
          return;
        }
        setCompress({ sources: real, format: f });
      } else {
        setCompress({ sources: real });
      }
    }
  }, [openInTab, quickExtract, dblAction, toast]);

  useEffect(() => {
    void (async () => {
      try {
        const [s, p] = await Promise.all([window.tz.getSettings(), window.tz.getLaunchPayload()]);
        setRecents(s.recentArchives ?? []);
        setDblAction(s.dblClickAction ?? 'open');
        rememberPw.current = !!s.rememberPassword;
        if (!s.rememberPassword) pwCache.current.clear();
        setSbCollapsed(!!s.sidebarCollapsed);
        if (typeof s.sidebarWidth === 'number' && Number.isFinite(s.sidebarWidth)) {
          setSbW(Math.min(SB_MAX, Math.max(SB_MIN, Math.round(s.sidebarWidth))));
        }
        const acc = (s.accent as string) === 'purple' ? 'violet' : s.accent;
        if (acc && acc !== 'violet') document.documentElement.dataset.accent = acc;
        syncDocAttrs({ toolbarLabels: !!s.toolbarLabels, uiStyle: s.uiStyle ?? 'soft' });
        const action = s.dblClickAction ?? 'open';
        const flag = p?.paths.find((x) => x.startsWith('--'));
        if (p && p.kind === 'archive' && !flag && action === 'open') setColdFocus(true);
        if (p) await handlePayload(p, true, s.dblClickAction);
      } finally {
        setBootReady(true);
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => window.tz.onLaunch((p) => { void handlePayload(p); }), [handlePayload]);

  useEffect(() => window.tz.onUpdateEvent((ev) => {
    if (ev.status === 'available') toast(`发现新版本 v${ev.latest}，正在后台下载`, 'ok');
    else if (ev.status === 'downloaded') toast(`新版本 v${ev.latest} 已下载，退出后自动安装`, 'ok');
  }), [toast]);

  /* 包内直接编辑自动写回事件:保存成功即刷新当前归档并提示 */
  useEffect(() => window.tz.onDirectEditEvent?.((ev) => {
    if (ev.status === 'watching') toast(`已打开「${basename(ev.entry)}」，保存后自动写回压缩包`);
    else if (ev.status === 'saved') {
      toast(`已自动写回「${basename(ev.entry)}」到 ${basename(ev.archive)}`);
      void reloadRef.current?.();
    } else if (ev.status === 'error') {
      toast(`自动写回失败: ${ev.message || basename(ev.entry)}`, 'err');
    }
  }), [toast]);

  const addToShelf = useCallback((incoming: ShelfItem[]) => {
    if (!incoming.length) return;
    setShelfItems((prev) => {
      const seen = new Set(prev.map((x) => `${x.kind}:${x.archive ?? ''}:${x.path}`));
      const add = incoming.filter((x) => !seen.has(`${x.kind}:${x.archive ?? ''}:${x.path}`));
      return add.length ? [...prev, ...add] : prev;
    });
    setShelfOpen(true);
    toast(`已放入文件盒 (${incoming.length} 项)`);
  }, [toast]);

  const addDiskPathsToShelf = useCallback((paths: string[]) => {
    const items: ShelfItem[] = paths.map((p) => {
      const norm = p.replace(/\\/g, '/');
      return {
        id: `disk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'disk',
        name: basename(norm),
        path: norm,
        isDir: !basename(norm).includes('.'),
      };
    });
    addToShelf(items);
  }, [addToShelf]);

  const convertArchive = useCallback(async (archive: string, format: ArchiveFormat, password?: string) => {
    const ext = format === 'tar.gz' ? '.tar.gz' : `.${format}`;
    const dir = parentDir(archive).replace(/\//g, '\\');
    const stem = basename(archive).replace(/(\.tar)?\.[^.]+$/i, '');
    let out = `${dir}\\${stem}${ext}`;
    if (await window.tz.exists(out)) out = `${dir}\\${stem}-converted${ext}`;
    const pw = await lookupBookPw(archive, password);
    const r = await window.tz.convertArchive(archive, out, format, 5, pw);
    if (!r.ok) { toast(r.message, 'err'); return; }
    hub.track(r.data.taskId, 'compress', (j) => {
      if (j.status === 'done') toast(`已转换为 ${basename(out)}`);
      else if (j.status === 'error') toast(j.message ?? '转换失败', 'err');
    }, { label: basename(out), path: out.replace(/\\/g, '/') });
  }, [hub, lookupBookPw, toast]);

  const activeTab = tabs.find((t) => t.id === activeId) ?? null;
  const canAppendCurrent = view === 'browse' && !!activeTab && !activeTab.dir && /\.(7z|zip)$/i.test(activeTab.archive);

  /* ---------- 全局拖放 + 智能分流(浏览可编辑包时支持直接追加) ---------- */
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onEnter = (e: DragEvent) => { if (!hasFiles(e)) return; dragDepth.current++; setGlow(true); };
    const onLeave = () => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setGlow(false); };
    const onOver = (e: DragEvent) => e.preventDefault();
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current = 0; setGlow(false);
      const files = Array.from(e.dataTransfer?.files ?? []).map((f) => window.tz.pathForFile(f));
      if (files.length) void routeDrop(files);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const routeDrop = async (paths: string[]) => {
    const first = paths[0];
    const dot = first.lastIndexOf('.');
    const isSingleArchive = paths.length === 1 && dot > 0 && isArchiveExt(first.slice(dot + 1).toLowerCase());
    if (isSingleArchive) {
      await openInTab(first);
    } else if (canAppendCurrent && activeTab) {
      setCompress({ sources: paths, appendTo: activeTab.archive });
    } else {
      setCompress({ sources: paths });
    }
  };

  const pickAndOpen = async () => {
    const r = await window.tz.pickFiles();
    if (!r.ok || !r.data.length) return;
    const p = r.data[0].replace(/\\/g, '/');
    const ext = p.slice(p.lastIndexOf('.')).toLowerCase().replace(/^\./, '');
    if (isArchiveExt(ext)) await openInTab(p);
    else toast('所选文件不是可识别的压缩包。', 'err');
  };

  const pickFolderAndOpen = useCallback(async () => {
    const r = await window.tz.pickFolder();
    if (r.ok && r.data) openFolder(r.data);
  }, [openFolder]);

  const isArchivePath = (p: string) => {
    const dot = p.lastIndexOf('.');
    return dot > 0 && isArchiveExt(p.slice(dot + 1));
  };
  const extractArchives = (arch: string[]) => {
    if (arch.length === 1) setExtract({ archive: arch[0], entries: [] });
    else arch.forEach((a) => void quickExtract(a, 'same'));
  };
  const pickSmartCompress = async () => {
    const r = await window.tz.pickFiles();
    if (!r.ok || !r.data.length) return;
    const paths = r.data.map((p) => p.replace(/\\/g, '/'));
    const arch = paths.filter(isArchivePath);
    if (arch.length === paths.length) {
      extractArchives(arch);
    } else {
      setCompress({ sources: paths });
    }
  };
  const pickFolderCompress = async () => {
    const r = await window.tz.pickFolder();
    if (r.ok && r.data) setCompress({ sources: [r.data.replace(/\\/g, '/')] });
  };
  const pickSmartExtract = async () => {
    const r = await window.tz.pickFiles();
    if (!r.ok || !r.data.length) return;
    const paths = r.data.map((p) => p.replace(/\\/g, '/'));
    const arch = paths.filter(isArchivePath);
    if (!arch.length) {
      setCompress({ sources: paths });
      return;
    }
    extractArchives(arch);
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA';
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); setCompress({ sources: [] }); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') { e.preventDefault(); void pickAndOpen(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
        if (activeId) { e.preventDefault(); closeTab(activeId); }
      }
      if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault();
        if (tabs.length > 1) {
          const i = Math.max(0, tabs.findIndex((t) => t.id === activeId));
          setActiveId(tabs[(i + 1) % tabs.length].id);
          setView('browse');
        }
      }
      if ((e.ctrlKey || e.metaKey) && !inInput && /^[1-9]$/.test(e.key) && tabs[+e.key - 1]) {
        setActiveId(tabs[+e.key - 1].id);
        setView('browse');
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        if (view === 'browse') {
          e.preventDefault();
          setTimeout(() => {
            const el = document.querySelector<HTMLInputElement>('.tab-slot:not([hidden]) .tb-search input');
            el?.focus(); el?.select();
          }, 60);
        }
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleSidebar(); }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'b') { e.preventDefault(); setShelfOpen((v) => !v); }
      if (!inInput && !e.ctrlKey && !e.altKey && (e.key === 'F1' || e.key === '?')) {
        e.preventDefault();
        setHelp((v) => !v);
      }
      if (e.key === 'Escape' && !inInput) { setCompress(null); setExtract(null); setPw(null); setRename(null); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [tabs, activeId, view]); // eslint-disable-line react-hooks/exhaustive-deps

  const host: HostApi = {
    toast, hub,
    askPassword: api.askPassword,
    lastPassword: api.lastPassword,
    cachePassword: api.cachePassword,
    openCompress: (v) => setCompress(v),
    openExtract: (v) => setExtract(v),
    confirm: (v) => setConfirm(v),
    openRename: (a) => setRename({ archive: a }),
    toggleSidebar,
    quickExtract: (a, d, e, p, tb, ov) => quickExtract(a, d ?? 'same', e ?? [], p, tb, ov),
    pickAndOpen,
    openInTab,
    registerReload: (fn) => { reloadRef.current = fn; },
    addToShelf,
    convertArchive,
  };

  useEffect(() => { if (view === 'browse') setColdFocus(false); }, [view]);
  const lastActRef = useRef<string | null>(activeId);
  useEffect(() => {
    if (activeId && activeId !== lastActRef.current) setTabQueries((q) => ({ ...q, [activeId]: '' }));
    lastActRef.current = activeId;
  }, [activeId]);
  const runningCount = hub.jobs.filter((j) => j.status === 'running').length;
  const sidebarIsHidden = !sbCollapsed && sbHidden && (view === 'browse' || coldFocus);
  const inBrowseTabs = view === 'browse' && tabs.length > 0;

  if (!bootReady) return <div className="app-shell" />;

  return (
    <div className="app-shell">
      <Sidebar
        view={view}
        hidden={sidebarIsHidden}
        collapsed={sbCollapsed}
        onExpand={expandSidebar}
        width={sbW}
        onResize={resizeSidebar}
        onCollapse={collapseSidebar}
        runningCount={runningCount}
        activeArchive={activeTab ? basename(activeTab.archive || activeTab.dir || '') : null}
        shelfCount={shelfItems.length}
        shelfOpen={shelfOpen}
        onToggleShelf={() => setShelfOpen((v) => !v)}
        onDropShelf={addDiskPathsToShelf}
        onNav={(v) => { if (v !== 'browse' || tabs.length) setView(v); }}
      />

      <div className="main-col">
        <TopBar
          showBrandLogo={sidebarIsHidden}
          archiveLabel={sidebarIsHidden && activeTab ? basename(activeTab.archive || activeTab.dir || '') : null}
          tabs={inBrowseTabs ? tabs : undefined}
          activeTabId={activeId}
          onSelectTab={(id) => setActiveId(id)}
          onCloseTab={(id) => closeTab(id)}
          onNewTab={() => void pickAndOpen()}
          onNewFolderTab={() => void pickFolderAndOpen()}
          openArchive={(p) => void openInTab(p)}
        />
        {engineWarn && (
          <div className="flex flex-none items-center gap-[9px] border-b border-border bg-[var(--warn-soft)] px-4 py-2 text-[13px] text-foreground">
            <IconWarn className="size-[15px] shrink-0 text-[color:var(--warn)]" />
            <span>{engineWarn}</span>
            <Button variant="ghost" size="sm" className={cn(SB_BTN, 'ml-auto')} onClick={() => setView('settings')}>设置</Button>
            <Button variant="ghost" size="sm" className={SB_BTN} onClick={() => void window.tz.detectEngine().then((r) => r.ok && setEngineWarn(null))}>重试</Button>
          </div>
        )}

        <div className={cn('content-panel', (inBrowseTabs || sidebarIsHidden) && 'flat-top-left')}>
          {openingShown && opening && (
            <div className="opening-overlay" role="status" aria-live="polite">
              <div className="opening-card">
                <span className="opening-spin" aria-hidden />
                <div className="min-w-0">
                  <div className="opening-label">{opening.label}</div>
                  <div className="opening-file" title={opening.archive}>{basename(opening.archive)}</div>
                </div>
              </div>
              <div className="opening-track"><i className="opening-indet" /></div>
            </div>
          )}
          {inBrowseTabs ? (
            <div className="tabs-stage">
              {tabs.map((t) => (
                <div key={t.id} className="tab-slot" hidden={t.id !== activeId}>
                  <TabView
                    tab={t}
                    active={t.id === activeId}
                    host={host}
                    sbHidden={sidebarIsHidden || sbCollapsed}
                    query={tabQueries[t.id] ?? ''}
                    onQuery={(v) => setTabQuery(t.id, v)}
                  />
                </div>
              ))}
            </div>
          ) : view === 'home' ? (
            <Home
              recents={recents}
              onOpen={(p) => void openInTab(p)}
              onCompress={() => void pickSmartCompress()}
              onCompressFolder={() => void pickFolderCompress()}
              onNewArchive={() => setCompress({ sources: [] })}
              onExtract={() => void pickSmartExtract()}
              onQuickExtract={(p) => void quickExtract(p, 'smart')}
              onOpenPick={() => void pickAndOpen()}
              onSeeAllTasks={() => setView('tasks')}
              onSeeRecent={() => setView('recent')}
              onRemoveRecent={removeRecent}
            />
          ) : view === 'recent' ? (
            <RecentFiles
              recents={recents}
              onOpen={(p) => void openInTab(p)}
              onQuickExtract={(p) => void quickExtract(p, 'smart')}
              onRemoveRecent={removeRecent}
            />
          ) : view === 'archives' ? (
            <MyArchives
              onOpen={(p) => void openInTab(p)}
              onQuickExtract={(p) => void quickExtract(p, 'smart')}
              onNew={() => setCompress({ sources: [] })}
            />
          ) : view === 'tasks' ? (
            <TasksPage openArchive={(p) => void openInTab(p)} />
          ) : (
            <SettingsPage />
          )}
        </div>
      </div>

      {glow && (
        <div className="drop-glow">
          {canAppendCurrent && activeTab ? `+ ${basename(activeTab.archive)}` : ''}
        </div>
      )}

      {compress && (
        <CompressDialog
          sources={compress.sources}
          presetFormat={compress.format}
          appendTo={compress.appendTo}
          api={api}
          onClose={() => setCompress(null)}
        />
      )}
      {extract && (
        <ExtractDialog
          archive={extract.archive}
          entries={extract.entries}
          api={api}
          onClose={() => setExtract(null)}
          totalBytes={extract.totalBytes}
        />
      )}
      {pw && (
        <PasswordDialog
          target={pw.target}
          error={pw.error}
          onClose={() => setPw(null)}
          onSubmit={async (p, saveBook) => {
            const seq = pw.seq;
            const target = pw.target;
            setPw((cur) => (cur && cur.seq === seq ? { ...cur, error: null } : cur));
            if (await pw.onOk(p)) {
              if (saveBook && target) {
                void window.tz.pwbookPut?.(target, basename(target), p);
              }
              setPw((cur) => (cur && cur.seq === seq ? null : cur));
            } else {
              setPw((cur) => (cur && cur.seq === seq && !cur.error ? { ...cur, error: '密码不正确' } : cur));
            }
          }}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          body={confirm.body}
          danger
          onOk={confirm.onOk}
          onClose={() => setConfirm(null)}
        />
      )}
      {rename && (
        <RenameDialog
          currentName={basename(rename.archive)}
          error={rename.error}
          onSubmit={(n) => void doRename(rename.archive, n)}
          onClose={() => setRename(null)}
        />
      )}
      {help && <ShortcutsHelp onClose={() => setHelp(false)} />}
      <FileShelf
        open={shelfOpen}
        items={shelfItems}
        onClose={() => setShelfOpen(false)}
        onAddFiles={addDiskPathsToShelf}
        onRemove={(id) => setShelfItems((prev) => prev.filter((x) => x.id !== id))}
        onClear={() => setShelfItems([])}
        onCompressAll={async () => {
          const r = await window.tz.materializeShelf(shelfItems);
          if (!r.ok) { toast(r.message, 'err'); return; }
          if (!r.data.length) { toast('没有可用的文件', 'err'); return; }
          setShelfOpen(false);
          setCompress({ sources: r.data });
        }}
        onExtractAll={async () => {
          const picked = await window.tz.pickFolder();
          if (!picked.ok || !picked.data) return;
          const r = await window.tz.materializeShelf(shelfItems, picked.data);
          if (!r.ok) { toast(r.message, 'err'); return; }
          toast(`已提取 ${r.data.length} 项到 ${picked.data}`);
          setShelfOpen(false);
        }}
      />
    </div>
  );
}

function TabView({ tab, active, host, sbHidden, query, onQuery }: {
  tab: Tab; active: boolean; host: HostApi; sbHidden: boolean; query: string; onQuery(v: string): void;
}) {
  const [info, setInfo] = useState<ArchiveInfo>(tab.info);
  const [hist, setHist] = useState<string[]>(['']);
  const [hi, setHi] = useState(0);
  const setQuery = onQuery;
  const { toast, hub } = host;
  const archive = tab.archive;
  const effectivePw = tab.pw ?? host.lastPassword(archive);
  const loadedRef = useRef(archive);

  useEffect(() => {
    if (loadedRef.current === archive) return;
    loadedRef.current = archive;
    void (async () => {
      const r = await window.tz.listArchive(archive, effectivePw);
      if (r.ok) { setInfo(r.data); setHist(['']); setHi(0); setQuery(''); }
      else toast(r.message, 'err');
    })();
  }, [archive]); // eslint-disable-line react-hooks/exhaustive-deps

  const goto = (p: string) => { setHist((h) => [...h.slice(0, hi + 1), p]); setHi(hi + 1); };
  const goBack = () => setHi((i) => Math.max(0, i - 1));
  const goForward = () => setHi((i) => Math.min(hist.length - 1, i + 1));

  const reload = async () => {
    const r = await window.tz.listArchive(archive, effectivePw);
    if (r.ok) { setInfo(r.data); setHist(['']); setHi(0); setQuery(''); }
    else toast(r.message, 'err');
  };
  useEffect(() => { host.registerReload(active ? reload : null); });

  const actions: BrowserActions = {
    onNew: () => host.openCompress({ sources: [] }),
    onOpenArchive: () => void host.pickAndOpen(),
    onAdd: async () => {
      const r = await window.tz.pickFiles();
      if (!r.ok || !r.data.length) return;
      host.openCompress({ sources: r.data, appendTo: archive });
    },
    onExtract: (entries: string[]) => host.openExtract({ archive, entries, totalBytes: info.physSize }),
    onExtractHere: (entries: string[]) => void host.quickExtract(archive, 'smart', entries, effectivePw, info.physSize),
    onTest: async () => {
      const r = await window.tz.test(archive, effectivePw);
      if (!r.ok) { toast(r.message, 'err'); return; }
      hub.track(r.data.taskId, 'test', (j) => {
        if (j.status === 'done') toast('压缩包完好。');
        else if (j.status === 'error') toast(j.message ?? '测试失败', 'err');
      }, { label: basename(archive), path: archive, totalBytes: info.physSize });
      void window.tz.taskPathSet(r.data.taskId, { archive });
    },
    onDelete: (entries: string[]) => {
      if (!entries.length) return;
      host.confirm({
        title: '删除条目',
        body: `从压缩包中删除选中的 ${entries.length} 项？`,
        onOk: async () => {
          const r = await window.tz.deleteEntries(archive, entries, effectivePw);
          if (!r.ok) { toast(r.message, 'err'); return; }
          hub.track(r.data.taskId, 'delete', async (j) => {
            if (j.status === 'done') { toast('已删除。'); await reload(); }
            else if (j.status === 'error') toast(j.message ?? '删除失败', 'err');
          }, { label: basename(archive), path: archive });
          void window.tz.taskPathSet(r.data.taskId, { archive });
        },
      });
    },
    onSaveEdits: async (edits: EntryEdit[]) => {
      if (!edits.length) return false;
      const run = async (pw?: string) => {
        const r = await window.tz.editEntries(archive, edits, pw);
        if (!r.ok) {
          if (r.code === ERR.NEED_PASSWORD) {
            return await new Promise<boolean>((resolve) => {
              host.askPassword(archive, async (p) => { const done = await run(p); resolve(done); return done; });
            });
          }
          toast(r.message, 'err');
          return false;
        }
        return await new Promise<boolean>((resolve) => {
          hub.track(r.data.taskId, 'edit', (j) => {
            if (j.status === 'done') { toast(`已保存 ${edits.length} 项更改`); void reload().then(() => resolve(true)); }
            else if (j.status === 'error') { toast(j.message ?? '保存失败', 'err'); resolve(false); }
          }, { label: basename(archive), path: archive });
          void window.tz.taskPathSet(r.data.taskId, { archive });
        });
      };
      return run(effectivePw);
    },
    onOpenFile: async (entry: ArchiveEntry) => {
      const r = await window.tz.extractSingleToTemp(archive, entry.path, effectivePw);
      if (!r.ok) {
        if (r.code === ERR.NEED_PASSWORD) {
          host.askPassword(archive, async (p) => {
            const rr = await window.tz.extractSingleToTemp(archive, entry.path, p);
            if (rr.ok) { const o = await window.tz.openPath(rr.data); if (!o.ok) toast(o.message, 'err'); return true; }
            return false;
          });
        } else toast(r.message, 'err');
        return;
      }
      const o = await window.tz.openPath(r.data);
      if (!o.ok) toast(o.message, 'err');
    },
    onDragOut: async (entry: ArchiveEntry) => {
      const r = await window.tz.dragEntry(archive, entry.path, effectivePw);
      if (!r.ok && r.code !== 'ERROR') toast(r.message, 'err');
    },
    onReveal: () => void window.tz.revealInExplorer(archive),
    onCompressAgain: () => host.openCompress({ sources: [archive] }),
    onRenameArchive: () => host.openRename(archive),
    onOpenInner: (entry) => {
      void (async () => {
        const r = await window.tz.openInner(archive, entry.path, effectivePw);
        if (!r.ok) { toast(r.message, 'err'); return; }
        void host.openInTab(r.data, undefined, false, true);
      })();
    },
    onReload: () => void reload(),
    onOpenMini: () => { void window.tz.miniWindowOpen({ archive, prefix: hist[hi] }); },
    onToggleSidebar: () => host.toggleSidebar(),
    onUnlock: () => {
      const sample = info.entries.find((e) => !e.isDir && e.encrypted);
      host.askPassword(archive, async (p) => {
        if (sample) {
          const r = await window.tz.previewEntry(archive, sample.path, p);
          if (!r.ok) return false;
        } else {
          const r = await window.tz.listArchive(archive, p);
          if (!r.ok) return false;
        }
        host.cachePassword(archive, p);
        return true;
      });
    },
    onAddToShelf: (entries) => {
      const items: ShelfItem[] = entries.map((e) => ({
        id: `ent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'entry',
        name: e.name,
        path: e.path,
        archive,
        password: effectivePw,
        isDir: e.isDir,
        size: e.size,
      }));
      host.addToShelf(items);
    },
    onDirectEdit: (entry) => {
      void (async () => {
        const r = await window.tz.directEditStart(archive, entry.path, effectivePw);
        if (!r.ok) {
          if (r.code === ERR.NEED_PASSWORD) {
            host.askPassword(archive, async (p) => {
              const rr = await window.tz.directEditStart(archive, entry.path, p);
              if (rr.ok) { host.cachePassword(archive, p); return true; }
              return false;
            });
          } else {
            toast(r.message, 'err');
          }
        }
      })();
    },
    onConvertArchive: (format) => { void host.convertArchive(archive, format, effectivePw); },
  };

  const nav: NavState = {
    archive,
    prefix: hist[hi],
    canBack: hi > 0,
    canForward: hi < hist.length - 1,
    onBack: goBack,
    onForward: goForward,
    onGoto: goto,
  };

  if (tab.dir) {
    return (
      <FolderView
        dir={tab.dir}
        query={query}
        onQuery={onQuery}
        onOpenArchive={(p) => void host.openInTab(p)}
        onCompress={(sources) => host.openCompress({ sources })}
      />
    );
  }

  return (
    <Browser
      info={info}
      archive={archive}
      password={effectivePw}
      query={query}
      onSearch={setQuery}
      actions={actions}
      nav={nav}
      sidebarHidden={sbHidden}
      shellOpened={!!tab.shellOpened}
    />
  );
}

export default function App() {
  return (
    <ToastHost>
      <TaskHubProvider>
        <Shell />
      </TaskHubProvider>
    </ToastHost>
  );
}
