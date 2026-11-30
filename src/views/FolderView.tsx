/**
 * 磁盘文件夹浏览 — 与 Browser 共享纯图标工具栏与键盘可达列表
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FolderEntry } from '@shared/types';
import {
  IconAdd, IconArchive, IconBack, IconChevronRight, IconClose, IconDelete, IconFolder,
  IconForward, IconHome, IconMax, IconMin, IconMore, IconOpen, IconRefresh, IconReveal,
  IconSearch, IconUp, IconWarn,
} from '../components/icons';
import AppLogo from '../components/AppLogo';
import FileGlyph from '../components/FileGlyph';
import { ContextMenu, useToast, type CtxItem } from '../components/ui';
import { Button } from '../components/ui/button';
import { cn } from '@/lib/utils';
import { fmtBytes, fmtMtime } from '../lib/format';
import { navProps } from './Browser';
import {
  ARROW_CLS, CRUMB_CLS, TB_CLS, clampCol, clampName, COL_LIMITS, measure,
  CELL_FONT, HEAD_FONT, LIST_GRID, CK_CLS, loadColWidths, loadHiddenCols, HIDEABLE_COLS, isHiddenCol,
  type ColKey, type AnyColKey,
} from './listTokens';

type SortKey = 'name' | 'type' | 'size' | 'time';

const norm = (p: string) => {
  const s = p.replace(/\\/g, '/').replace(/\/+$/, '');
  return s || '/';
};
const parentOf = (p: string) => {
  const cut = p.lastIndexOf('/');
  if (cut <= 1 && !/^[A-Za-z]:/.test(p)) return '/';
  return cut < 0 ? p : (p.slice(0, cut) || '/');
};
function pathSegs(p: string): { label: string; path: string }[] {
  const parts = p.split('/').filter(Boolean);
  const out: { label: string; path: string }[] = [];
  let acc = '';
  for (const s of parts) {
    acc = acc ? `${acc}/${s}` : (s.endsWith(':') ? `${s}/` : s);
    out.push({ label: s, path: norm(acc) });
  }
  return out;
}
const typeOf = (e: FolderEntry) => {
  if (e.isDir) return '文件夹';
  const m = e.name.match(/\.([A-Za-z0-9]{1,6})$/);
  return m ? m[1].toUpperCase() : '文件';
};

export default function FolderView({ dir, standalone = false, query: qProp, onQuery, onOpenArchive, onCompress }: {
  dir: string;
  standalone?: boolean;
  query?: string;
  onQuery?(v: string): void;
  onOpenArchive?: (archivePath: string) => void;
  onCompress?: (sources: string[]) => void;
}) {
  const toast = useToast();
  const [cwd, setCwd] = useState(norm(dir));
  const [entries, setEntries] = useState<FolderEntry[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hist, setHist] = useState<string[]>([norm(dir)]);
  const [hi, setHi] = useState(0);
  const [ownQuery, setOwnQuery] = useState('');
  const query = qProp ?? ownQuery;
  const setQuery = (v: string) => { if (onQuery) onQuery(v); else setOwnQuery(v); };
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [asc, setAsc] = useState(true);
  const [menu, setMenu] = useState<{ x: number; y: number; row: FolderEntry | null } | null>(null);
  const [moreMenu, setMoreMenu] = useState<{ x: number; y: number } | null>(null);
  const lastClick = useRef<string | null>(null);

  const load = useCallback(async (p: string) => {
    setLoading(true);
    const r = await window.tz.listDir(p);
    if (r.ok) { setEntries(r.data); setErr(null); }
    else { setEntries([]); setErr(r.message); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(cwd); setSel(new Set()); setQuery(''); }, [cwd, load]); // eslint-disable-line react-hooks/exhaustive-deps

  const goto = useCallback((p: string) => {
    const np = norm(p);
    setCwd(np);
    setHist((h) => [...h.slice(0, hi + 1), np]);
    setHi((i) => i + 1);
  }, [hi]);
  const goBack = () => { if (hi > 0) { setHi(hi - 1); setCwd(hist[hi - 1]); } };
  const goForward = () => { if (hi < hist.length - 1) { setHi(hi + 1); setCwd(hist[hi + 1]); } };

  const openRow = useCallback((e: FolderEntry) => {
    if (e.isDir) { goto(e.path); return; }
    if (e.isArchive && onOpenArchive) { onOpenArchive(e.path); return; }
    void window.tz.openPath(e.path).then((r) => { if (!r.ok) toast(r.message, 'err'); });
  }, [goto, onOpenArchive, toast]);

  const trashSel = (paths: string[]) => {
    if (!paths.length) return;
    setMenu(null);
    void window.tz.trash(paths).then((r) => {
      if (!r.ok) toast(r.message, 'err');
      else { toast(`已移入回收站 (${paths.length} 项)`); void load(cwd); }
    });
  };

  const searching = query.trim().length > 0;
  const rows = useMemo(() => {
    let list = entries;
    if (searching) {
      const q = query.trim().toLowerCase();
      list = list.filter((e) => e.name.toLowerCase().includes(q));
    }
    if (sortKey === 'name') return list;
    const dirRank = (e: FolderEntry) => (e.isDir ? 0 : 1);
    const cmp = (a: FolderEntry, b: FolderEntry) => {
      const d = dirRank(a) - dirRank(b);
      if (d && sortKey === 'type') return d;
      let r = 0;
      if (sortKey === 'type') r = typeOf(a).localeCompare(typeOf(b)) || a.name.localeCompare(b.name, 'zh-Hans-CN');
      else if (sortKey === 'size') r = a.size - b.size;
      else r = a.mtime.localeCompare(b.mtime);
      return asc ? r : -r;
    };
    return [...list].sort(cmp);
  }, [entries, sortKey, asc, query, searching]);

  const [cols, setCols] = useState<Partial<Record<ColKey, number>> & { name?: number }>({});
  const [colDrag, setColDrag] = useState<AnyColKey | null>(null);
  const [hidden, setHidden] = useState<Set<ColKey>>(new Set());
  useEffect(() => { void (async () => { await loadColWidths(setCols); setHidden(new Set(await loadHiddenCols())); })(); }, []);

  const autoW = useMemo<Record<ColKey | 'name', number>>(() => {
    const pad = 20;
    const fit = (k: ColKey, texts: string[], head: string) => clampCol(k,
      Math.max(
        texts.reduce((m, t) => Math.max(m, measure(t, CELL_FONT)), 0),
        measure(head, HEAD_FONT) + 16,
      ) + pad,
    );
    return {
      name: clampName(Math.max(
        rows.reduce((m, r) => Math.max(m, measure(r.name, CELL_FONT)), 0) + 31,
        measure('名称', HEAD_FONT) + 16,
      ) + pad),
      type: fit('type', rows.map(typeOf), '类型'),
      size: fit('size', rows.filter((r) => !r.isDir).map((r) => fmtBytes(r.size)), '大小'),
      packed: 0,
      time: fit('time', rows.map((r) => r.mtime), '修改时间'),
    };
  }, [rows]);
  const colW = (k: ColKey | 'name') => cols[k] ?? autoW[k];
  const commitCols = (next: typeof cols) => {
    setCols(next);
    void window.tz.setSettings({ listColumnWidths: next });
  };
  const setHiddenCols = (next: Set<ColKey>) => {
    setHidden(next);
    void window.tz.setSettings({ hiddenColumns: [...next] });
  };
  const toggleCol = (k: ColKey) => {
    const next = new Set(hidden);
    if (next.has(k)) next.delete(k); else next.add(k);
    setHiddenCols(next);
  };
  const startColDrag = (k: AnyColKey, e: React.PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const base = cols[k] ?? autoW[k];
    const at = (ev: PointerEvent) => (k === 'name' ? clampName(base + ev.clientX - startX) : clampCol(k, base + ev.clientX - startX));
    const move = (ev: PointerEvent) => setCols((p) => ({ ...p, [k]: at(ev) }));
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      setColDrag(null);
      if (k !== 'name' && ev.clientX < startX && base + ev.clientX - startX <= COL_LIMITS[k][0]) {
        toggleCol(k);
        return;
      }
      commitCols({ ...cols, [k]: at(ev) });
    };
    setColDrag(k);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  const clickRow = (e: FolderEntry, ev: React.MouseEvent) => {
    const cur = e.path;
    if (ev.ctrlKey || ev.metaKey) {
      setSel((prev) => { const s = new Set(prev); if (s.has(cur)) s.delete(cur); else s.add(cur); return s; });
    } else if (ev.shiftKey && lastClick.current) {
      const idx = rows.map((r) => r.path);
      const a = idx.indexOf(lastClick.current);
      const b = idx.indexOf(cur);
      if (a >= 0 && b >= 0) {
        const [lo, hi2] = a < b ? [a, b] : [b, a];
        setSel(new Set(idx.slice(lo, hi2 + 1)));
      }
    } else {
      setSel(new Set([cur]));
    }
    lastClick.current = cur;
  };
  const toggleOne = (path: string) => {
    setSel((prev) => { const s = new Set(prev); if (s.has(path)) s.delete(path); else s.add(path); return s; });
  };
  const allChecked = rows.length > 0 && rows.every((r) => sel.has(r.path));
  const toggleAll = () => setSel(allChecked ? new Set() : new Set(rows.map((r) => r.path)));
  const selEntries = [...sel];
  const targets = (row: FolderEntry | null): string[] =>
    row && !sel.has(row.path) ? [row.path] : (selEntries.length ? selEntries : []);
  const selSize = entries.filter((e) => sel.has(e.path)).reduce((s, e) => s + e.size, 0);

  const stateRef = useRef({ sel: new Set<string>(), rows: [] as FolderEntry[] });
  stateRef.current = { sel, rows };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const { sel: s, rows: r } = stateRef.current;
      if (e.key === 'Delete' && s.size) trashSel([...s]);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSel(new Set(r.map((x) => x.path)));
      }
      if (e.key === 'Enter' && !e.ctrlKey && !e.altKey) {
        const one = r.filter((x) => s.has(x.path));
        if (one.length === 1) { e.preventDefault(); openRow(one[0]); }
      }
      if (e.key === 'F5') { e.preventDefault(); void load(cwd); }
      if (e.altKey && e.key === 'ArrowLeft') goBack();
      if (e.altKey && e.key === 'ArrowRight') goForward();
      if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); goto(parentOf(cwd)); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const menuItems = (row: FolderEntry | null): CtxItem[] => {
    const t = targets(row);
    const items: CtxItem[] = [];
    if (row) {
      items.push({ label: '打开', icon: <IconOpen />, kbd: 'Enter', onClick: () => openRow(row) });
      if (row.isDir) items.push({ label: '在新窗口浏览', icon: <IconFolder />, onClick: () => void window.tz.browseWindowOpen(row.path) });
      items.push({ sep: true, label: '' });
    }
    if (t.length) {
      items.push({ label: `压缩 (${t.length} 项)…`, icon: <IconArchive />, onClick: () => onCompress?.(t) });
      items.push({ sep: true, label: '' });
      items.push({ label: '打开所在文件夹', icon: <IconReveal />, onClick: () => void window.tz.revealInExplorer(t[0]) });
      items.push({ label: '复制路径', onClick: () => void navigator.clipboard.writeText(t.join('\n')).then(() => toast('已复制路径')) });
      items.push({ sep: true, label: '' });
      items.push({ label: `移入回收站 (${t.length} 项)`, icon: <IconDelete />, danger: true, kbd: 'Del', onClick: () => trashSel(t) });
    } else {
      items.push({ label: '新建压缩包…', icon: <IconAdd />, onClick: () => onCompress?.([]) });
      items.push({ label: '刷新', icon: <IconRefresh />, onClick: () => void load(cwd) });
      items.push({ label: '在资源管理器中打开', icon: <IconReveal />, onClick: () => void window.tz.openPath(cwd) });
    }
    return items;
  };

  const onContextMenu = (e: React.MouseEvent, row: FolderEntry | null) => {
    e.preventDefault();
    if (row && !sel.has(row.path)) setSel(new Set([row.path]));
    setMenu({ x: e.clientX, y: e.clientY, row });
  };

  const sortHead = (k: SortKey, label: string) => (
    <div className="relative flex h-full min-w-0 items-center">
      <button
        onClick={() => { if (sortKey === k) setAsc(!asc); else { setSortKey(k); setAsc(k === 'name'); } }}
        className={cn(
          'flex h-full w-full items-center rounded px-1.5 text-xs transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]',
          sortKey === k && 'font-medium text-foreground',
          colDrag === k && 'bg-[var(--accent-hover)] text-primary-foreground hover:bg-[var(--accent-hover)] hover:text-primary-foreground',
        )}
      >
        {label}{sortKey === k ? (asc ? ' ↑' : ' ↓') : ''}
      </button>
      <span
        aria-hidden
        title="拖拽调整列宽 · 双击自适应"
        onPointerDown={(e) => startColDrag(k, e)}
        onDoubleClick={() => commitCols({ ...cols, [k]: undefined })}
        className={cn(
          'absolute -right-[6px] top-0 z-10 h-full w-[11px] cursor-col-resize touch-none',
          'after:absolute after:inset-y-1 after:left-[5px] after:w-px after:bg-transparent after:transition-[left,width,background-color] hover:after:left-[4px] hover:after:w-[3px] hover:after:bg-primary/50',
          colDrag === k && 'after:left-[4px] after:w-[3px] after:bg-primary/70',
        )}
      />
    </div>
  );

  const moreItems: CtxItem[] = [
    { label: '刷新 (F5)', icon: <IconRefresh />, onClick: () => void load(cwd) },
    { label: '新建压缩包…', icon: <IconAdd />, onClick: () => onCompress?.([]) },
    { label: '在新窗口浏览当前目录', icon: <IconFolder />, onClick: () => void window.tz.browseWindowOpen(cwd) },
    { sep: true, label: '' },
    ...HIDEABLE_COLS.filter((c) => c.key !== 'packed').map((c) => ({ label: hidden.has(c.key) ? `显示${c.label}列` : `隐藏${c.label}列`, onClick: () => toggleCol(c.key) })),
    { sep: true, label: '' },
    { label: '在资源管理器中打开', icon: <IconReveal />, onClick: () => void window.tz.openPath(cwd) },
  ];

  const folderName = cwd.split('/').filter(Boolean).pop() ?? cwd;

  return (
    <div className="@container flex min-h-0 flex-1 flex-col bg-background">
      {standalone && (
        <header className="app-drag flex h-[40px] shrink-0 items-center gap-2 bg-secondary pl-3.5 text-[13px] font-semibold">
          <AppLogo className="size-[20px] shrink-0" />
          <span className="min-w-0 truncate" title={cwd}>{folderName}</span>
          <div className="app-nodrag ml-auto flex items-center">
            <button className="inline-flex h-[40px] w-[42px] items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" title="最小化" onClick={() => window.tz.winMinimize()}><IconMin className="size-3" /></button>
            <button className="inline-flex h-[40px] w-[42px] items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" title="最大化" onClick={() => window.tz.winMaximize()}><IconMax className="size-3" /></button>
            <button className="inline-flex h-[40px] w-[42px] items-center justify-center text-muted-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground" title="关闭" onClick={() => window.tz.winClose()}><IconClose className="size-3" /></button>
          </div>
        </header>
      )}

      <div className="flex h-10 flex-none items-center gap-1 border-b border-border/60 bg-background px-3.5">
        <button className={ARROW_CLS} title="后退 (Alt+←)" disabled={hi === 0} onClick={goBack}><IconBack className="size-4" /></button>
        <button className={ARROW_CLS} title="前进 (Alt+→)" disabled={hi >= hist.length - 1} onClick={goForward}><IconForward className="size-4" /></button>
        <button className={ARROW_CLS} title="上级目录 (Alt+↑)" onClick={() => goto(parentOf(cwd))}><IconUp className="size-4" /></button>
        <button className={ARROW_CLS} title="主目录" onClick={() => goto('C:/')}><IconHome className="size-4" /></button>
        <div className="ml-1 flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto text-[13px] [scrollbar-width:none]">
          {pathSegs(cwd).map((s, i, arr) => (
            <span key={s.path} className="inline-flex min-w-0 shrink-0 items-center">
              {i > 0 && <span className="text-muted-foreground"><IconChevronRight className="size-3.5" /></span>}
              <button className={cn(CRUMB_CLS, i === arr.length - 1 && 'font-semibold text-foreground')} title={s.path} onClick={() => goto(s.path)}>{s.label}</button>
            </span>
          ))}
        </div>
        <div className="tb-search ml-auto flex h-7 min-w-[132px] max-w-[210px] flex-1 basis-0 items-center gap-1.5 rounded-lg bg-muted/70 px-2.5 text-muted-foreground transition-colors focus-within:bg-background focus-within:ring-2 focus-within:ring-ring/35" title="过滤当前文件夹 (Ctrl+F)">
          <IconSearch className="size-3.5 shrink-0" />
          <input
            value={query}
            placeholder="Ctrl+F"
            aria-label="过滤当前文件夹"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }}
            spellCheck={false}
            className="h-auto w-auto min-w-0 flex-1 border-0 bg-transparent px-0 py-0 text-[12.5px] text-foreground shadow-none outline-none placeholder:text-muted-foreground"
          />
        </div>
      </div>

      {/* 工具栏:默认纯图标,开启设置后显示 .btn-lbl */}
      <div className="flex h-11 flex-none items-center gap-1.5 border-b border-border/60 bg-background px-3.5">
        <button
          type="button"
          onClick={() => onCompress?.(selEntries)}
          title="压缩选中项 (Ctrl+N)"
          aria-label="新建压缩"
          className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg bg-primary px-2.5 text-[12.5px] font-semibold text-primary-foreground shadow-[0_4px_12px_-4px_color-mix(in_srgb,var(--primary)_45%,transparent)] transition-colors hover:bg-primary/90"
        >
          <IconArchive className="size-[15px]" />
          <span className="btn-lbl">压缩</span>
        </button>
        <button
          type="button"
          onClick={() => void load(cwd)}
          title="刷新 (F5)"
          aria-label="刷新"
          className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <IconRefresh className="size-[15px]" />
          <span className="btn-lbl">刷新</span>
        </button>
        <button
          type="button"
          disabled={!selEntries.length}
          onClick={() => trashSel(targets(null))}
          title="移入回收站 (Del)"
          aria-label="删除"
          className="ml-auto inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
        >
          <IconDelete className="size-[15px]" />
          <span className="btn-lbl">删除</span>
        </button>
        <Button
          variant="ghost"
          className={cn(TB_CLS, 'px-2 has-[>svg]:px-2')}
          onClick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setMoreMenu({ x: r.right - 220, y: r.bottom + 4 });
          }}
          title="更多操作"
          aria-label="更多操作"
        >
          <IconMore />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1">
        <div
          className={cn('entry-list min-h-0 flex-1 overflow-auto pb-4 focus-visible:outline-none', colDrag && 'select-none')}
          aria-label="文件夹内容"
          {...navProps('list')}
          style={{
            '--col-name': `${colW('name')}px`,
            '--col-type': isHiddenCol(hidden, 'type') ? '0px' : `${colW('type')}px`,
            '--col-size': isHiddenCol(hidden, 'size') ? '0px' : `${colW('size')}px`,
            '--col-packed': '0px',
            '--col-time': isHiddenCol(hidden, 'time') ? '0px' : `${colW('time')}px`,
          } as React.CSSProperties}
          onContextMenu={(e) => onContextMenu(e, null)}
        >
          <div role="presentation" className={cn(LIST_GRID, 'list-head sticky top-0 z-[1] h-8 border-b border-border/60 bg-background/95 text-[11.5px] font-semibold text-muted-foreground backdrop-blur')}>
            <label className="ck-box head-ck flex h-full items-center justify-center" title={allChecked ? '取消全选' : '全选'} onClick={toggleAll}>
              <input type="checkbox" checked={allChecked} readOnly className={CK_CLS} />
            </label>
            {sortHead('name', '名称')}
            {isHiddenCol(hidden, 'type') ? <span aria-hidden /> : sortHead('type', '类型')}
            {isHiddenCol(hidden, 'size') ? <span aria-hidden /> : sortHead('size', '大小')}
            <span aria-hidden />
            {isHiddenCol(hidden, 'time') ? <span aria-hidden /> : sortHead('time', '修改时间')}
          </div>
          {err && (
            <div className="mx-4 mt-4 flex items-center gap-2.5 rounded-lg border border-border bg-secondary px-3.5 py-3 text-[13px]">
              <IconWarn className="size-4 shrink-0 text-[color:var(--warn)]" />
              <span className="min-w-0 flex-1">{err}</span>
              <Button variant="outline" className={TB_CLS} onClick={() => goto(parentOf(cwd))}>上一级</Button>
            </div>
          )}
          {!err && !loading && rows.length === 0 && (
            <div className="empty-note py-16 text-center text-[13px] text-muted-foreground">
              {searching ? '无匹配文件' : '空文件夹'}
            </div>
          )}
          {!err && rows.map((r) => {
            const selected = sel.has(r.path);
            return (
              <div
                key={r.path}
                className={cn(
                  LIST_GRID,
                  'row group h-9 cursor-default transition-colors',
                  selected ? 'sel bg-primary/[.09] shadow-[inset_2.5px_0_0_var(--primary)]' : 'hover:bg-muted/65 active:bg-[var(--bg-active)]',
                )}
                data-path={r.path}
                title={r.name}
                role="option"
                aria-selected={selected}
                tabIndex={-1}
                onClick={(e) => { (e.currentTarget as HTMLElement).focus(); clickRow(r, e); }}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); e.stopPropagation(); toggleOne(r.path); }
                  else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); openRow(r); }
                }}
                onDoubleClick={() => openRow(r)}
                onContextMenu={(e) => { e.stopPropagation(); onContextMenu(e, r); }}
              >
                <label className={cn('ck-box flex items-center justify-center transition-opacity', selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100')} onClick={(e) => { e.stopPropagation(); toggleOne(r.path); }}>
                  <input type="checkbox" checked={selected} readOnly className={CK_CLS} />
                </label>
                <div className="name flex min-w-0 items-center gap-2 pl-1">
                  <FileGlyph name={r.name} isDir={r.isDir} size={18} />
                  <span className="truncate text-[13px] font-medium text-foreground">{r.name}</span>
                </div>
                {isHiddenCol(hidden, 'type') ? <span aria-hidden /> : <div className="type truncate px-1.5 text-[12.5px] tabular-nums text-muted-foreground">{typeOf(r)}</div>}
                {isHiddenCol(hidden, 'size') ? <span aria-hidden /> : <div className="size truncate px-1.5 text-[12.5px] tabular-nums text-secondary-foreground">{r.isDir ? '—' : fmtBytes(r.size)}</div>}
                <span aria-hidden />
                {isHiddenCol(hidden, 'time') ? <span aria-hidden /> : <div className="time truncate px-1.5 text-[12px] tabular-nums text-muted-foreground">{fmtMtime(r.mtime)}</div>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex h-[26px] flex-none items-center gap-3 border-t border-border/55 bg-background px-4 text-[11.5px] tabular-nums text-muted-foreground">
        <span>{selEntries.length > 0 ? `${selEntries.length} / ${rows.length} 项 (${fmtBytes(selSize)})` : `${rows.length} 项`}</span>
        <span className="min-w-0 flex-1 truncate font-mono opacity-75" title={cwd}>{cwd}</span>
        <span className="ml-auto">{loading ? '读取中…' : ''}</span>
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.row)} onClose={() => setMenu(null)} />}
      {moreMenu && <ContextMenu x={moreMenu.x} y={moreMenu.y} items={moreItems} onClose={() => setMoreMenu(null)} />}
    </div>
  );
}
