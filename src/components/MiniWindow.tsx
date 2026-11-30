/**
 * Mini 快速压缩包浏览窗口 — 紧凑悬浮小窗(?window=mini):
 * 修复未选文件时解压锁死与漏子文件夹 Bug;新增窗内内联密码输入解锁与存密码本开关;
 * 底栏默认纯图标按钮(随设置 toolbarLabels 显隐文字),移除全部常驻快捷键教学文字。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ArchiveEntry, ArchiveInfo, EntryPreview, ExtractJob } from '@shared/types';
import { ERR } from '@shared/types';
import AppLogo from './AppLogo';
import { EntryGlyph } from './FileGlyph';
import { ContextMenu, type CtxItem } from './ui';
import { FlowOrbit, type OrbitAction } from './FlowOrbit';
import {
  IconAdd, IconArchive, IconBack, IconChevronRight, IconClose, IconCopy,
  IconExtract, IconEye, IconFile, IconFolder, IconFont, IconKey, IconLock, IconMin, IconOpen,
  IconPin, IconPinOff, IconPlay, IconUp, IconZap, IconMore,
} from './icons';
import { basename, fmtBytes } from '../lib/format';
import { cn } from '@/lib/utils';

function splitPrefix(p: string): string[] {
  return p.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.');
}

const thumbCache = new Map<string, string | null>();
const hoverPreviewCache = new Map<string, EntryPreview>();
const HOVER_DELAY_DEFAULT = 600;

interface Row {
  entry: ArchiveEntry;
  path: string;
  isDir: boolean;
  name: string;
}

export default function MiniWindow() {
  const [payload, setPayload] = useState<{ archive: string; prefix: string } | null>(null);
  const [info, setInfo] = useState<ArchiveInfo | null>(null);
  const [prefix, setPrefix] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [needPw, setNeedPw] = useState(false);
  const [pwDraft, setPwDraft] = useState('');
  const [saveBook, setSaveBook] = useState(true);
  const [pinned, setPinned] = useState(false);
  const [password, setPassword] = useState<string | undefined>();
  const listRef = useRef<HTMLDivElement | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const thumbLoading = useRef(new Set<string>());
  const [hover, setHover] = useState<{ row: Row; x: number; y: number } | null>(null);
  const [hoverPv, setHoverPv] = useState<EntryPreview | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverSeq = useRef(0);
  const hoverDelay = useRef(HOVER_DELAY_DEFAULT);
  const [ctx, setCtx] = useState<{ x: number; y: number; row: Row } | null>(null);
  const [orbit, setOrbit] = useState<{ x: number; y: number; row: Row } | null>(null);

  const reload = useCallback(async (archive: string, pw?: string, fromManualUnlock = false) => {
    try {
      const r = await window.tz.listArchive(archive, pw);
      if (!r.ok) {
        if (r.code === ERR.NEED_PASSWORD) {
          setNeedPw(true);
          if (fromManualUnlock) setErr('密码不正确');
          else setErr('');
        } else {
          setErr(r.message ?? '读取失败');
        }
        return false;
      }
      setInfo(r.data);
      setNeedPw(false);
      setErr('');
      return true;
    } catch (e) {
      setErr((e as Error).message ?? '读取失败');
      return false;
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const [p, s] = await Promise.all([
        window.tz.miniContext(),
        window.tz.getSettings().catch(() => null),
      ]);
      if (s) {
        document.documentElement.dataset.labels = s.toolbarLabels ? 'on' : 'off';
        const d = s.hoverPreviewDelay;
        if (typeof d === 'number' && d >= 200 && d <= 2000) hoverDelay.current = d;
      }
      if (!p) { setErr('未能读取上下文'); return; }
      setPayload({ archive: p.archive, prefix: p.prefix ?? '' });
      setPrefix(p.prefix ?? '');
      const found = await window.tz.pwbookFind?.(p.archive).catch(() => null);
      const bookPw = found?.ok && found.data ? found.data : undefined;
      if (bookPw) setPassword(bookPw);
      await reload(p.archive, bookPw);
    })();
    void window.tz.winPinStatus().then(setPinned).catch(() => undefined);
  }, [reload]);

  const submitInlinePw = async () => {
    if (!payload || !pwDraft) return;
    setBusy(true);
    const ok = await reload(payload.archive, pwDraft, true);
    setBusy(false);
    if (ok) {
      setPassword(pwDraft);
      if (saveBook) {
        void window.tz.pwbookPut?.(payload.archive, basename(payload.archive), pwDraft);
      }
      setPwDraft('');
    }
  };

  const [history, setHistory] = useState<string[]>(['']);
  const [hi, setHi] = useState(0);
  useEffect(() => {
    if (!payload) return;
    const start = payload.prefix ?? '';
    setHistory([start]);
    setHi(0);
    setPrefix(start);
  }, [payload?.archive]); // eslint-disable-line react-hooks/exhaustive-deps

  const goto = useCallback((p: string) => {
    setHistory((h) => [...h.slice(0, hi + 1), p]);
    setHi((i) => i + 1);
    setPrefix(p);
    setSel(new Set());
  }, [hi]);
  const back = useCallback(() => {
    if (hi <= 0) return;
    setHi((i) => i - 1);
    setPrefix(history[hi - 1] ?? '');
    setSel(new Set());
  }, [hi, history]);
  const up = useCallback(() => {
    const segs = splitPrefix(prefix);
    if (!segs.length) return;
    goto(segs.slice(0, -1).join('/'));
  }, [prefix, goto]);

  const rows = useMemo<Row[]>(() => {
    if (!info) return [];
    const base = splitPrefix(prefix);
    const depth = base.length;
    const out: Row[] = [];
    const seen = new Set<string>();
    for (const e of info.entries) {
      const segs = splitPrefix(e.path);
      if (segs.length <= depth) continue;
      if (depth && segs.slice(0, depth).join('/') !== base.join('/')) continue;
      const name = segs[depth];
      const isDir = segs.length > depth + 1 || e.isDir;
      const key = `${name}\0${isDir ? 'd' : 'f'}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const rowPath = isDir ? `${segs.slice(0, depth + 1).join('/')}/` : e.path;
      out.push({ entry: { ...e, isDir }, path: rowPath, isDir, name });
    }
    out.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name, 'zh-CN') : a.isDir ? -1 : 1));
    return out;
  }, [info, prefix]);

  const selectedRows = useMemo(() => rows.filter((r) => sel.has(r.path)), [rows, sel]);

  useEffect(() => {
    if (!payload || needPw) return;
    let alive = true;
    for (const r of rows) {
      if (r.isDir) continue;
      const key = `${payload.archive}\0${r.path}`;
      const hit = thumbCache.get(key);
      if (hit !== undefined) { if (alive && hit) setThumbs((m) => (m[key] === hit ? m : { ...m, [key]: hit })); continue; }
      if (thumbLoading.current.has(key)) continue;
      thumbLoading.current.add(key);
      void window.tz.thumbnail(payload.archive, r.path, password).then((res) => {
        thumbLoading.current.delete(key);
        const data = res.ok ? res.data : null;
        thumbCache.set(key, data);
        if (alive && data) setThumbs((m) => ({ ...m, [key]: data }));
      }).catch(() => { thumbLoading.current.delete(key); thumbCache.set(key, null); });
    }
    return () => { alive = false; };
  }, [rows, payload, password, needPw]);

  const onRowClick = (e: React.MouseEvent, r: Row) => {
    if (e.ctrlKey || e.metaKey) {
      setSel((s) => { const n = new Set(s); if (n.has(r.path)) n.delete(r.path); else n.add(r.path); return n; });
    } else if (e.shiftKey && sel.size) {
      const idx = rows.findIndex((x) => x.path === r.path);
      const anchor = rows.findIndex((x) => x.path === [...sel][0]);
      const [a, b] = [Math.min(idx, anchor), Math.max(idx, anchor)];
      setSel(new Set(rows.slice(a, b + 1).map((x) => x.path)));
    } else {
      setSel(new Set([r.path]));
    }
  };

  const preview = useCallback(async (r: Row) => {
    if (!payload || r.isDir || busy) return;
    setBusy(true);
    try {
      const t = await window.tz.extractSingleToTemp(payload.archive, r.path, password);
      if (!t.ok) {
        if (t.code === ERR.NEED_PASSWORD) setNeedPw(true);
        else setErr(t.message ?? '打开失败');
        return;
      }
      const o = await window.tz.openPath(t.data);
      if (!o.ok) setErr(o.message ?? '打开失败');
    } finally { setBusy(false); }
  }, [payload, password, busy]);

  const openRow = useCallback((r: Row) => {
    if (r.isDir) goto(splitPrefix(r.path).join('/'));
    else void preview(r);
  }, [goto, preview]);

  const clearHover = useCallback(() => {
    if (hoverTimer.current) { clearTimeout(hoverTimer.current); hoverTimer.current = null; }
    hoverSeq.current += 1;
    setHover(null);
    setHoverPv(null);
  }, []);

  const onRowEnter = (e: React.MouseEvent, r: Row) => {
    if (r.isDir || needPw) { clearHover(); return; }
    const x = e.clientX;
    const y = e.clientY;
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    const seq = ++hoverSeq.current;
    hoverTimer.current = setTimeout(() => {
      if (seq !== hoverSeq.current || !payload) return;
      setHover({ row: r, x, y });
      const key = `${payload.archive}\0${r.path}`;
      const hit = hoverPreviewCache.get(key);
      if (hit) { setHoverPv(hit); return; }
      setHoverPv(null);
      void window.tz.previewEntry(payload.archive, r.path, password).then((res) => {
        if (seq !== hoverSeq.current) return;
        const data = res.ok ? res.data : null;
        if (data) hoverPreviewCache.set(key, data);
        setHoverPv(data);
      });
    }, hoverDelay.current);
  };
  const onRowMove = (e: React.MouseEvent) => {
    setHover((h) => (h ? { ...h, x: e.clientX, y: e.clientY } : h));
  };

  const flowOpen = useCallback(async (r: Row) => {
    if (!payload || r.isDir) return;
    const t = await window.tz.extractSingleToTemp(payload.archive, r.path, password);
    if (t.ok) await window.tz.openPath(t.data);
    else if (t.code === ERR.NEED_PASSWORD) setNeedPw(true);
  }, [payload, password]);

  const revealArchive = async () => {
    if (payload) await window.tz.revealInExplorer(payload.archive);
  };

  /** 计算待解压条目:未选时在包根传 [] 完整保留全部文件与空目录,在子目录时传当前子目录前缀 */
  const effectiveEntries = (): string[] => {
    if (selectedRows.length > 0) return selectedRows.map((r) => r.path);
    if (!prefix) return [];
    const normPre = splitPrefix(prefix).join('/');
    return normPre ? [`${normPre}/`] : [];
  };

  const quickExtract = async (overrideEntries?: string[]) => {
    if (!payload || busy) return;
    const entries = overrideEntries ?? effectiveEntries();
    setBusy(true);
    try {
      let dest: string;
      if (entries.length === 0) {
        const sd = await window.tz.smartDest(payload.archive, password);
        if (sd.ok) dest = sd.data;
        else if (sd.code === ERR.NEED_PASSWORD) { setNeedPw(true); return; }
        else dest = await window.tz.quickDest(payload.archive);
      } else {
        dest = await window.tz.quickDest(payload.archive);
      }
      const job: ExtractJob = { archive: payload.archive, dest, entries, overwrite: 'ask', password };
      const r = await window.tz.extract(job);
      if (!r.ok) {
        if (r.code === ERR.NEED_PASSWORD) setNeedPw(true);
        else setErr(r.message ?? '解压失败');
      } else if (r.data.conflicts?.length) {
        await window.tz.openConflictWindow({ archive: payload.archive, dest, entries, password, conflicts: r.data.conflicts });
      }
    } finally { setBusy(false); }
  };

  const extractTo = async () => {
    if (!payload || busy) return;
    const entries = effectiveEntries();
    const picked = await window.tz.pickFolder();
    if (!picked.ok || !picked.data) return;
    setBusy(true);
    try {
      const job: ExtractJob = { archive: payload.archive, dest: picked.data, entries, overwrite: 'ask', password };
      const r = await window.tz.extract(job);
      if (!r.ok) {
        if (r.code === ERR.NEED_PASSWORD) setNeedPw(true);
        else setErr(r.message ?? '解压失败');
      } else if (r.data.conflicts?.length) {
        await window.tz.openConflictWindow({ archive: payload.archive, dest: picked.data, entries, password, conflicts: r.data.conflicts });
      }
    } finally { setBusy(false); }
  };

  const addFiles = async () => {
    if (!payload || busy) return;
    const picked = await window.tz.pickFiles();
    if (!picked.ok || !picked.data?.length) return;
    setBusy(true);
    try {
      const r = await window.tz.compress({
        sources: picked.data,
        output: payload.archive,
        format: inferFmt(payload.archive),
        level: 5,
        dict: '16m',
        solid: 'auto',
        multiThread: true,
        password,
        updateMode: true,
      });
      if (!r.ok) setErr(r.message ?? '添加失败');
      else setTimeout(() => void reload(payload.archive, password), 600);
    } finally { setBusy(false); }
  };

  const openWorkspace = async () => {
    if (!payload) return;
    await window.tz.showMainWindow();
    await window.tz.launchMiniWorkspace?.(payload.archive, prefix);
    window.tz.winClose();
  };

  const togglePin = async () => {
    const on = await window.tz.winPin();
    setPinned(on);
  };

  const flowItems = (r: Row): CtxItem[] => {
    const ext = r.name.slice(r.name.lastIndexOf('.') + 1).toLowerCase();
    const FONT = /^(ttf|otf|woff2?|ttc)$/.test(ext);
    const APP = /^(exe|msi|appx|app)$/.test(ext);
    const IMG = /^(png|jpe?g|gif|webp|bmp|ico|avif)$/.test(ext);
    const DOC = /^(pdf|docx?|xlsx?|pptx?|rtf|md|txt|csv)$/.test(ext);
    const items: CtxItem[] = [];
    if (r.isDir) {
      items.push({ label: '进入文件夹', icon: <IconFolder />, kbd: '↵', onClick: () => goto(splitPrefix(r.path).join('/')) });
      items.push({ label: '解压此文件夹', icon: <IconZap />, onClick: () => void quickExtract([r.path]) });
      return items;
    }
    if (FONT) items.push({ label: '预览字体', icon: <IconFont />, onClick: () => void flowOpen(r) });
    else if (APP) items.push({ label: '运行程序', icon: <IconPlay />, onClick: () => void flowOpen(r) });
    else if (IMG || DOC) items.push({ label: '打开', icon: <IconOpen />, onClick: () => void flowOpen(r) });
    else items.push({ label: '打开文件', icon: <IconFile />, onClick: () => void flowOpen(r) });
    items.push({ sep: true, label: '' });
    items.push({ label: '快速预览', icon: <IconEye />, kbd: 'Space', onClick: () => void preview(r) });
    items.push({ label: '复制文件名', icon: <IconCopy />, onClick: () => { void navigator.clipboard?.writeText(r.name); } });
    items.push({ label: '定位压缩包', icon: <IconArchive />, onClick: () => void revealArchive() });
    return items;
  };

  const flowActions = (r: Row): OrbitAction[] => {
    const ext = r.name.slice(r.name.lastIndexOf('.') + 1).toLowerCase();
    const FONT = /^(ttf|otf|woff2?|ttc)$/.test(ext);
    const APP = /^(exe|msi|appx|app)$/.test(ext);
    const IMG = /^(png|jpe?g|gif|webp|bmp|ico|avif)$/.test(ext);
    const DOC = /^(pdf|docx?|xlsx?|pptx?|rtf|md|txt|csv)$/.test(ext);
    const list: OrbitAction[] = [];
    if (r.isDir) {
      list.push({ label: '进入文件夹', icon: <IconFolder />, primary: true, onClick: () => goto(splitPrefix(r.path).join('/')) });
      list.push({ label: '智能解压', icon: <IconZap />, onClick: () => void quickExtract([r.path]) });
      list.push({ label: '更多', icon: <IconMore />, onClick: () => setCtx({ x: orbit?.x ?? 0, y: orbit?.y ?? 0, row: r }) });
      return list;
    }
    if (FONT) list.push({ label: '预览字体', icon: <IconFont />, primary: true, onClick: () => void flowOpen(r) });
    else if (APP) list.push({ label: '运行程序', icon: <IconPlay />, primary: true, danger: true, onClick: () => void flowOpen(r) });
    else if (IMG || DOC) list.push({ label: '打开', icon: <IconOpen />, primary: true, onClick: () => void flowOpen(r) });
    else list.push({ label: '打开文件', icon: <IconFile />, primary: true, onClick: () => void flowOpen(r) });
    list.push({ label: '预览', icon: <IconEye />, onClick: () => void preview(r) });
    list.push({ label: '复制名称', icon: <IconCopy />, onClick: () => { void navigator.clipboard?.writeText(r.name); } });
    list.push({ label: '定位归档', icon: <IconArchive />, onClick: () => void revealArchive() });
    list.push({ label: '更多', icon: <IconMore />, onClick: () => setCtx({ x: orbit?.x ?? 0, y: orbit?.y ?? 0, row: r }) });
    return list;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape') {
        if (orbit) { e.preventDefault(); setOrbit(null); return; }
        if (hover) { e.preventDefault(); clearHover(); return; }
      }
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && selectedRows.length === 1 && !orbit) {
        const row = selectedRows[0];
        const el = listRef.current?.querySelector<HTMLElement>(`[data-row-path="${CSS.escape(row.path)}"]`);
        const box = el?.getBoundingClientRect();
        setOrbit({ x: box ? box.right - 30 : window.innerWidth / 2, y: box ? box.top + box.height / 2 : window.innerHeight / 2, row });
        clearHover();
        e.preventDefault();
        return;
      }
      if (e.code === 'Space' && selectedRows.length === 1 && !selectedRows[0].isDir) {
        e.preventDefault(); void preview(selectedRows[0]);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const i = rows.findIndex((r) => r.path === (selectedRows[0]?.path ?? ''));
        const ni = Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
        if (rows[ni]) setSel(new Set([rows[ni].path]));
      } else if (e.key === 'Enter' && selectedRows.length === 1) {
        e.preventDefault(); openRow(selectedRows[0]);
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowUp' && prefix) {
        e.preventDefault(); up();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rows, selectedRows, preview, openRow, prefix, up, hover, clearHover, orbit]);

  useEffect(() => { clearHover(); setCtx(null); setOrbit(null); }, [payload?.archive, prefix, clearHover]);

  const crumbs = splitPrefix(prefix);
  const canAppend = !!(payload && /\.(7z|zip)$/i.test(payload.archive));
  const readyToExtract = !!info && rows.length > 0 && !needPw;

  return (
    <div className="mini-root flex h-screen select-none flex-col overflow-hidden bg-background text-foreground">
      {/* 紧凑单行标题栏 */}
      <header className="app-drag flex h-[46px] shrink-0 items-center gap-2.5 bg-muted/65 pl-3.5 pr-1">
        <AppLogo className="size-[22px] shrink-0" />
        <b className="min-w-0 flex-1 truncate text-[13px] font-semibold" title={payload?.archive}>
          {payload ? basename(payload.archive) : 'TongZip'}
        </b>
        <div className="app-nodrag flex items-center gap-0.5">
          <button
            type="button"
            className={cn(miniWinBtn, pinned && 'bg-primary/12 text-primary-text')}
            title={pinned ? '取消置顶' : '置顶'}
            aria-label="置顶"
            onClick={() => void togglePin()}
          >
            {pinned ? <IconPinOff className="size-[14px]" /> : <IconPin className="size-[14px]" />}
          </button>
          <button type="button" className={miniWinBtn} title="最小化" aria-label="最小化" onClick={() => window.tz.winMinimize()}>
            <IconMin className="size-[14px]" />
          </button>
          <button type="button" className={cn(miniWinBtn, 'hover:bg-destructive hover:text-destructive-foreground')} title="关闭" aria-label="关闭" onClick={() => window.tz.winClose()}>
            <IconClose className="size-[14px]" />
          </button>
        </div>
      </header>

      {/* 路径栏 + 右侧统计 */}
      <div className="flex h-[38px] shrink-0 items-center gap-1 border-b border-border/70 bg-muted/30 px-2.5">
        <button type="button" className={cn(miniNavBtn, hi <= 0 && 'pointer-events-none opacity-35')} title="后退" aria-label="后退" onClick={back}>
          <IconBack className="size-[14px]" />
        </button>
        <button type="button" className={cn(miniNavBtn, !crumbs.length && 'pointer-events-none opacity-35')} title="上一级" aria-label="上一级" onClick={up}>
          <IconUp className="size-[14px]" />
        </button>
        <div className="ml-1 flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-[12.5px]">
          <IconFolder className="size-3.5 shrink-0 text-primary-text" />
          <button type="button" className="truncate font-medium text-secondary-foreground hover:text-foreground" onClick={() => goto('')}>
            {payload ? basename(payload.archive).replace(/(\.tar)?\.[^.]+$/, '') : '…'}
          </button>
          {crumbs.map((seg, i) => (
            <span key={i} className="flex min-w-0 items-center gap-1">
              <IconChevronRight className="size-3 shrink-0 text-muted-foreground/60" />
              {i === crumbs.length - 1 ? (
                <span className="truncate font-semibold text-foreground">{seg}</span>
              ) : (
                <button type="button" className="shrink-0 text-muted-foreground hover:text-foreground" onClick={() => goto(crumbs.slice(0, i + 1).join('/'))}>{seg}</button>
              )}
            </span>
          ))}
        </div>
        {info && (
          <span className="ml-2 shrink-0 text-[11.5px] tabular-nums text-muted-foreground">
            {rows.length} 项 · {fmtBytes(info.physSize)}
          </span>
        )}
      </div>

      {/* 窗内内联密码解锁条(加密包未命中密码本时原地输入解锁) */}
      {needPw && (
        <form
          onSubmit={(e) => { e.preventDefault(); void submitInlinePw(); }}
          className="mx-2.5 mt-2 flex items-center gap-1.5 rounded-[9px] bg-[var(--warn-soft)] px-2.5 py-1.5 text-[color:var(--warn-ink)]"
        >
          <IconLock className="size-3.5 shrink-0" />
          <input
            type="password"
            autoFocus
            value={pwDraft}
            onChange={(e) => setPwDraft(e.target.value)}
            placeholder="输入密码解锁"
            aria-label="解压密码"
            className="h-7 min-w-0 flex-1 rounded-md border-0 bg-background px-2.5 text-[12px] text-foreground outline-none ring-1 ring-border/70 focus:ring-primary"
          />
          <button
            type="button"
            title={saveBook ? '将同步保存到密码本（点击关闭）' : '保存到密码本'}
            aria-label="保存到密码本"
            aria-pressed={saveBook}
            onClick={() => setSaveBook((v) => !v)}
            className={cn(
              'grid size-7 shrink-0 place-items-center rounded-md transition-colors',
              saveBook ? 'bg-primary/15 text-primary-text' : 'bg-background/60 text-muted-foreground hover:text-foreground',
            )}
          >
            <IconKey className="size-3.5" />
          </button>
          <button
            type="submit"
            disabled={busy || !pwDraft}
            className="h-7 shrink-0 rounded-md bg-primary px-2.5 text-[12px] font-semibold text-primary-foreground disabled:opacity-45"
          >
            解锁
          </button>
        </form>
      )}

      {/* 文件列表(移除底部常驻快捷键教学文字) */}
      <div ref={listRef} className="min-h-0 flex-1 overflow-auto py-1.5">
        {err && <div className="mx-2.5 mb-1 rounded-md bg-destructive/10 px-2.5 py-1.5 text-[12px] text-destructive">{err}</div>}
        {!info && !err && !needPw && <div className="px-4 py-8 text-center text-[12.5px] text-muted-foreground">读取中…</div>}
        {info && rows.length === 0 && <div className="px-4 py-8 text-center text-[12.5px] text-muted-foreground">空文件夹</div>}
        {rows.map((r) => {
          const on = sel.has(r.path);
          const thumb = payload ? thumbs[`${payload.archive}\0${r.path}`] : undefined;
          return (
            <div
              key={r.path}
              data-row-path={r.path}
              className={cn(
                'mx-2 flex h-9 cursor-default items-center gap-2.5 rounded-[7px] px-2.5 text-[13px] transition-colors',
                on ? 'bg-primary/12 font-medium text-foreground' : 'hover:bg-muted/70',
              )}
              onClick={(e) => onRowClick(e, r)}
              onDoubleClick={() => openRow(r)}
              onMouseEnter={(e) => onRowEnter(e, r)}
              onMouseMove={onRowMove}
              onMouseLeave={clearHover}
              onContextMenu={(e) => {
                e.preventDefault();
                clearHover();
                setSel(new Set([r.path]));
                if (e.shiftKey) setCtx({ x: e.clientX, y: e.clientY, row: r });
                else setOrbit({ x: e.clientX, y: e.clientY, row: r });
              }}
              title={r.path}
            >
              {thumb ? (
                <img src={thumb} alt="" draggable={false} className="size-[18px] shrink-0 rounded-[3px] object-cover ring-1 ring-black/5" />
              ) : (
                <EntryGlyph entry={r.entry} size={18} />
              )}
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              {!r.isDir && (
                <span className={cn('shrink-0 text-[12px] tabular-nums', on ? 'text-primary-text' : 'text-muted-foreground')}>
                  {fmtBytes(r.entry.size)}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* 底栏:默认全纯图标悬停解释,设置开启 toolbarLabels 时同步显示 .btn-lbl */}
      <footer className="flex h-[52px] shrink-0 items-center gap-1.5 border-t border-border/70 px-3">
        <button
          type="button"
          onClick={() => void openWorkspace()}
          title="在完整窗口中打开"
          aria-label="打开完整窗口"
          className="mr-auto inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg bg-primary/12 px-2.5 text-[12px] font-semibold text-primary-text transition-colors hover:bg-primary/18"
        >
          <IconOpen className="size-[14px]" />
          <span className="btn-lbl">工作区</span>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {canAppend && (
            <button
              type="button"
              onClick={() => void addFiles()}
              disabled={busy || needPw}
              title="向当前压缩包添加文件"
              aria-label="添加文件"
              className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg bg-muted/80 px-2 text-[12px] font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-40"
            >
              <IconAdd className="size-[15px]" />
              <span className="btn-lbl">添加</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void quickExtract()}
            disabled={busy || !readyToExtract}
            title={selectedRows.length > 0 ? `智能解压选中 (${selectedRows.length} 项)` : '智能解压全部'}
            aria-label="智能解压"
            className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg bg-muted/80 px-2 text-[12px] font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-40"
          >
            <IconZap className="size-[15px] text-primary-text" />
            <span className="btn-lbl">智能解压</span>
          </button>
          <button
            type="button"
            onClick={() => void extractTo()}
            disabled={busy || !readyToExtract}
            title={selectedRows.length > 0 ? `选择位置解压选中 (${selectedRows.length} 项)…` : '选择位置解压全部…'}
            aria-label="解压到"
            className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg bg-primary px-2.5 text-[12px] font-semibold text-primary-foreground shadow-[0_4px_12px_-4px_color-mix(in_srgb,var(--primary)_45%,transparent)] transition-colors hover:bg-primary/90 disabled:opacity-40"
          >
            <IconExtract className="size-[15px]" />
            <span className="btn-lbl">解压到</span>
          </button>
        </div>
      </footer>

      {/* 悬浮预览浮层(纯内容,移除底部教学条) */}
      {hover && (
        <div
          className="pointer-events-none fixed z-[90] w-[236px] overflow-hidden rounded-[10px] border border-[var(--mica-line)] bg-[var(--mica-bg)] shadow-[var(--shadow-mica)] backdrop-blur-[24px]"
          style={{ left: Math.min(hover.x + 18, window.innerWidth - 248), top: Math.min(hover.y + 12, window.innerHeight - 220) }}
        >
          <div className="flex items-center gap-1.5 border-b border-border/60 px-2.5 py-1.5 text-[12px]">
            <span className="min-w-0 flex-1 truncate font-medium">{hover.row.name}</span>
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{fmtBytes(hover.row.entry.size)}</span>
          </div>
          <div className="flex h-[156px] items-center justify-center overflow-hidden bg-muted/30 p-2">
            {!hoverPv ? (
              <span className="text-[12px] text-muted-foreground">读取中…</span>
            ) : hoverPv.kind === 'image' && hoverPv.dataUrl ? (
              <img src={hoverPv.dataUrl} alt="" draggable={false} className="max-h-full max-w-full rounded-[5px] object-contain shadow-sm" />
            ) : hoverPv.kind === 'text' && hoverPv.text ? (
              <pre className="h-full w-full overflow-hidden whitespace-pre-wrap break-all font-mono text-[11px] leading-[1.5] text-foreground/85">
                {hoverPv.text.slice(0, 420)}{hoverPv.truncated ? '…' : ''}
              </pre>
            ) : (
              <EntryGlyph entry={hover.row.entry} size={36} />
            )}
          </div>
        </div>
      )}

      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={flowItems(ctx.row)} onClose={() => setCtx(null)} />}

      {orbit && (
        <FlowOrbit
          x={orbit.x}
          y={orbit.y}
          title={orbit.row.name}
          actions={flowActions(orbit.row)}
          onClose={() => setOrbit(null)}
        />
      )}
    </div>
  );
}

const miniWinBtn = 'inline-flex size-[30px] items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]';
const miniNavBtn = 'inline-flex size-[26px] items-center justify-center rounded-md text-foreground/80 transition-colors hover:bg-accent';

function inferFmt(archive: string): '7z' | 'zip' | 'tar.gz' | 'tar.bz2' | 'tar.xz' {
  const n = archive.toLowerCase();
  if (n.endsWith('.zip')) return 'zip';
  if (n.endsWith('.tar.gz') || n.endsWith('.tgz')) return 'tar.gz';
  if (n.endsWith('.tar.bz2') || n.endsWith('.tbz2')) return 'tar.bz2';
  if (n.endsWith('.tar.xz') || n.endsWith('.txz')) return 'tar.xz';
  return '7z';
}
