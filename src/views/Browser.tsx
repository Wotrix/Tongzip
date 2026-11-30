/**
 * 压缩包浏览 — 纯图标优先工具栏(跟随设置 toolbarLabels) · 无空条纹紧凑列表 · 纯内容预览栏
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ArchiveEntry, ArchiveFormat, ArchiveInfo, BrowseViewMode, EntryEdit, Settings } from '@shared/types';
import { isArchiveExt } from '@shared/types';
import {
  IconAdd, IconArchive, IconBack, IconChevronDown, IconForward, IconChevronRight, IconConvert, IconCopy,
  IconDelete, IconEditLive, IconExtract, IconFolder, IconMore, IconOpen, IconRename, IconSearch, IconRefresh,
  IconReveal, IconShield, IconSparkles, IconPanel, IconTray, IconTree, IconSidebar, IconMini, IconUp, IconUnlock,
  IconViewGrid, IconViewList, IconViewColumns,
} from '../components/icons';
import FileGlyph, { EntryGlyph } from '../components/FileGlyph';
import PreviewPanel from '../components/PreviewPanel';
import { FlowOrbit, type OrbitAction } from '../components/FlowOrbit';
import { ContextMenu, Modal, rubberClamp, useToast, type CtxItem } from '../components/ui';
import { Button } from '../components/ui/button';
import { cn } from '@/lib/utils';
import { fmtBytes, fmtMtime, basename } from '../lib/format';

import {
  ARROW_CLS, CRUMB_CLS, TB_CLS, TB_OUTLINE_CLS, clampCol, clampName, COL_LIMITS,
  measure, CELL_FONT, NAME_FONT, HEAD_FONT, LIST_GRID, CK_CLS, loadColWidths, loadHiddenCols, HIDEABLE_COLS,
  isHiddenCol,
  type ColKey, type AnyColKey,
} from './listTokens';

export interface NavState {
  archive: string;
  prefix: string;
  canBack: boolean;
  canForward: boolean;
  onBack(): void;
  onForward(): void;
  onGoto(prefix: string): void;
}

export interface BrowserActions {
  onNew(): void;
  onOpenArchive(): void;
  onAdd(): void;
  onExtract(entries: string[]): void;
  onExtractHere(entries: string[]): void;
  onTest(): void;
  onDelete(entries: string[]): void;
  onOpenFile(entry: ArchiveEntry): void;
  onOpenInner(entry: ArchiveEntry): void;
  onDragOut(entry: ArchiveEntry): void;
  onReveal(): void;
  onCompressAgain(): void;
  onRenameArchive(): void;
  onOpenMini(): void;
  onReload(): void;
  onSaveEdits(edits: EntryEdit[]): Promise<boolean>;
  onToggleSidebar(): void;
  onUnlock?(): void;
  onAddToShelf?(entries: ArchiveEntry[]): void;
  onDirectEdit?(entry: ArchiveEntry): void;
  onConvertArchive?(format: ArchiveFormat): void;
}

type SortKey = 'name' | 'type' | 'size' | 'packed' | 'time';

const TREE_DEFAULT = 160;
const TREE_COLLAPSE = 120;
const TREE_MAX = 560;
const TREE_RAIL_W = 36;

export default function Browser({
  info,
  archive,
  password,
  query,
  onSearch,
  actions,
  nav,
  sidebarHidden,
  shellOpened,
}: {
  info: ArchiveInfo;
  archive: string;
  password?: string;
  query: string;
  onSearch: (v: string) => void;
  actions: BrowserActions;
  nav: NavState;
  sidebarHidden: boolean;
  shellOpened: boolean;
}) {
  const prefix = nav.prefix;

  const [sel, setSel] = useState<Set<string>>(new Set());
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [asc, setAsc] = useState(true);
  const [viewMode, setViewMode] = useState<BrowseViewMode>('list');
  const [colDir, setColDir] = useState<string>('');
  const [menu, setMenu] = useState<{ x: number; y: number; row: ArchiveEntry | null } | null>(null);
  const [orbit, setOrbit] = useState<{ x: number; y: number; row: ArchiveEntry } | null>(null);
  const [moreMenu, setMoreMenu] = useState<{ x: number; y: number } | null>(null);
  const [extractMenu, setExtractMenu] = useState<{ x: number; y: number } | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [panelMounted, setPanelMounted] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const detailTouched = useRef(false);
  const [treeMode, setTreeMode] = useState<'full' | 'rail'>(shellOpened ? 'rail' : 'full');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['']));
  const [focusPath, setFocusPath] = useState<string | null>(null);
  const [treeMenu, setTreeMenu] = useState<{ x: number; y: number; node: TreeDir } | null>(null);
  const treeRef = useRef<HTMLElement | null>(null);
  const lastClick = useRef<string | null>(null);
  const dragging = useRef(false);

  const [pending, setPending] = useState<EntryEdit[]>([]);
  const [saving, setSaving] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ArchiveEntry | null>(null);
  const [renameErr, setRenameErr] = useState<string | null>(null);
  const pendingRef = useRef<EntryEdit[]>([]);
  pendingRef.current = pending;
  const savingRef = useRef(false);
  const pendingRenames = useMemo(() => {
    const m = new Map<string, string>();
    for (const op of pending) if (op.kind === 'rename') m.set(op.from, op.to);
    return m;
  }, [pending]);
  const pendingDeletes = useMemo(() => {
    const s = new Set<string>();
    for (const op of pending) if (op.kind === 'delete') s.add(op.path);
    return s;
  }, [pending]);
  const canEditEntries = /\.(zip|7z)$/i.test(nav.archive);

  const [cols, setCols] = useState<Partial<Record<ColKey, number>> & { name?: number }>({});
  const [colDrag, setColDrag] = useState<AnyColKey | null>(null);
  const [hidden, setHidden] = useState<Set<ColKey>>(new Set());
  const [tbLabels, setTbLabels] = useState(false);
  const [treeW, setTreeW] = useState(160);
  const [treeDrag, setTreeDrag] = useState(false);

  useEffect(() => {
    void (async () => {
      const s = await window.tz.getSettings();
      if (typeof s.treeWidth === 'number') setTreeW(Math.min(TREE_MAX, Math.max(TREE_COLLAPSE, Math.round(s.treeWidth)) || TREE_DEFAULT));
      if (typeof s.browseDetails === 'boolean' && !detailTouched.current) setShowDetails(s.browseDetails);
      if (typeof s.toolbarLabels === 'boolean') setTbLabels(s.toolbarLabels);
      if (s.browseViewMode === 'grid' || s.browseViewMode === 'columns' || s.browseViewMode === 'list') setViewMode(s.browseViewMode);
      if (s.browseTreeRail || shellOpened) setTreeMode('rail');
      await loadColWidths(setCols);
      setHidden(new Set(await loadHiddenCols()));
    })();
    const onPatched = (e: Event) => {
      const p = (e as CustomEvent<Partial<Settings>>).detail;
      if ('toolbarLabels' in p && typeof p.toolbarLabels === 'boolean') setTbLabels(p.toolbarLabels);
    };
    window.addEventListener('tz:settings-patched', onPatched);
    return () => window.removeEventListener('tz:settings-patched', onPatched);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let raf = 0;
    let raf2 = 0;
    let timer = 0;
    if (showDetails) {
      setPanelMounted(true);
      raf = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setPanelOpen(true));
      });
    } else {
      setPanelOpen(false);
      timer = window.setTimeout(() => setPanelMounted(false), 240);
    }
    return () => {
      if (raf) cancelAnimationFrame(raf);
      if (raf2) cancelAnimationFrame(raf2);
      if (timer) window.clearTimeout(timer);
    };
  }, [showDetails]);

  const commitCols = (next: typeof cols) => {
    setCols(next);
    void window.tz.setSettings({ listColumnWidths: next });
  };
  const switchView = (v: BrowseViewMode) => { setViewMode(v); void window.tz.setSettings({ browseViewMode: v }); };
  const setDetails = (v: boolean) => { detailTouched.current = true; setShowDetails(v); void window.tz.setSettings({ browseDetails: v }); };
  const toggleDetails = () => setDetails(!showDetails);
  const setTreeRail = (m: 'full' | 'rail') => { setTreeMode(m); void window.tz.setSettings({ browseTreeRail: m === 'rail' }); };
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

  const startTreeDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const base = treeW;
    const rawAt = (cx: number) => base + cx - startX;
    const at = (cx: number) => Math.round(rubberClamp(rawAt(cx), TREE_RAIL_W, TREE_MAX)) || TREE_RAIL_W;
    const move = (ev: PointerEvent) => setTreeW(at(ev.clientX));
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      setTreeDrag(false);
      if (rawAt(ev.clientX) < TREE_COLLAPSE) { setTreeRail('rail'); return; }
      const nu = Math.min(TREE_MAX, Math.max(TREE_COLLAPSE, at(ev.clientX)));
      setTreeW(nu);
      void window.tz.setSettings({ treeWidth: nu });
    };
    setTreeDrag(true);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  const startRailDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      const raw = 36 + ev.clientX - startX;
      if (raw < TREE_COLLAPSE) return;
      const nu = Math.min(TREE_MAX, Math.max(TREE_COLLAPSE, Math.round(raw) || TREE_COLLAPSE));
      setTreeW(nu);
      void window.tz.setSettings({ treeWidth: nu });
      setTreeRail('full');
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  useEffect(() => { setSel(new Set()); }, [query]);
  useEffect(() => { setSel(new Set()); setColDir(''); }, [prefix]);

  const treeRoot = useMemo<TreeDir>(() => {
    const root: TreeDir = { name: basename(archive), path: '', kids: [] };
    const index = new Map<string, TreeDir>([['', root]]);
    const dirs = new Set<string>();
    for (const e of info.entries) {
      const p = (e.isDir ? e.path : e.dir).replace(/\/+$/, '');
      let acc = '';
      for (const seg of p.split('/').filter(Boolean)) {
        acc = acc ? `${acc}/${seg}` : seg;
        dirs.add(`${acc}/`);
      }
    }
    for (const p of [...dirs].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))) {
      const cut = p.lastIndexOf('/', p.length - 2);
      const parent = index.get(cut < 0 ? '' : p.slice(0, cut + 1)) ?? root;
      const node: TreeDir = { name: p.slice(cut + 1, -1), path: p, kids: [] };
      parent.kids.push(node);
      index.set(p, node);
    }
    const sortKids = (d: TreeDir) => { d.kids.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true })); d.kids.forEach(sortKids); };
    sortKids(root);
    return root;
  }, [info, archive]);

  useEffect(() => {
    setExpanded((prev) => {
      const s = new Set(prev);
      let acc = '';
      for (const seg of prefix.split('/').filter(Boolean)) {
        acc += `${seg}/`;
        s.add(acc);
      }
      return s;
    });
  }, [prefix]);

  const visibleRows = useMemo(() => {
    const out: { node: TreeDir; depth: number }[] = [];
    const walk = (d: TreeDir, depth: number) => {
      out.push({ node: d, depth });
      if (expanded.has(d.path)) d.kids.forEach((k) => walk(k, depth + 1));
    };
    walk(treeRoot, 0);
    return out;
  }, [treeRoot, expanded]);

  useEffect(() => {
    if (treeMode !== 'full') return;
    treeRef.current?.querySelector('.bt-row.on')?.scrollIntoView({ block: 'nearest' });
  }, [prefix, treeMode, visibleRows]);

  useEffect(() => {
    if (treeMode !== 'full' || focusPath === null) return;
    const esc = focusPath.replace(/"/g, '\\"');
    const el = treeRef.current?.querySelector<HTMLElement>(`.bt-row[data-path="${esc}"]`);
    el?.focus();
    el?.scrollIntoView({ block: 'nearest' });
  }, [focusPath, treeMode]);

  const searching = query.trim().length > 0;

  const rows = useMemo(() => {
    let list: ArchiveEntry[];
    if (searching) {
      const q = query.trim().toLowerCase();
      list = info.entries.filter((e) => !e.isDir && e.name.toLowerCase().includes(q));
    } else {
      const norm = (e: ArchiveEntry): ArchiveEntry =>
        (e.isDir || e.path.endsWith('/')) && !e.isDir ? { ...e, isDir: true } : e;
      const kids = info.entries.map(norm).filter((e) => {
        if (!e.path.startsWith(prefix)) return false;
        const rest = e.path.slice(prefix.length);
        return rest.length > 0 && rest !== '/';
      });
      list = kids.filter((e) => {
        const rest = e.path.slice(prefix.length);
        return !rest.slice(0, -1).includes('/');
      });
      const own = new Set<string>();
      for (const e of kids) {
        own.add(e.path);
        if (e.isDir) own.add(e.path.endsWith('/') ? e.path : `${e.path}/`);
      }
      const synth = new Map<string, ArchiveEntry>();
      for (const e of kids) {
        const segs = e.path.slice(prefix.length).split('/').filter(Boolean);
        let acc = prefix;
        for (let i = 0; i < segs.length - 1; i++) {
          acc = acc ? `${acc}${segs[i]}/` : `${segs[i]}/`;
          if (!own.has(acc) && !synth.has(acc)) {
            synth.set(acc, { path: acc, dir: acc.slice(0, acc.lastIndexOf('/', acc.length - 2) + 1), name: segs[i], isDir: true, size: 0, packed: 0, mtime: '', encrypted: false });
          }
        }
      }
      list = [...list, ...synth.values()];
    }
    const dirRank = (e: ArchiveEntry) => (e.isDir ? 0 : 1);
    const typeOf = (e: ArchiveEntry) => typeLabel(e).toLowerCase();
    const cmp = (a: ArchiveEntry, b: ArchiveEntry) => {
      const d = dirRank(a) - dirRank(b);
      if (d && sortKey === 'name') return d;
      let r = 0;
      if (sortKey === 'name') r = a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true });
      else if (sortKey === 'type') r = typeOf(a).localeCompare(typeOf(b)) || a.name.localeCompare(b.name, 'zh-Hans-CN');
      else if (sortKey === 'size') r = a.size - b.size;
      else if (sortKey === 'packed') r = (a.packed || a.size) - (b.packed || b.size);
      else r = a.mtime.localeCompare(b.mtime);
      return asc ? r : -r;
    };
    return [...list].sort(cmp);
  }, [info, prefix, sortKey, asc, query, searching]);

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
        rows.reduce((m, r) => Math.max(m, measure(r.name, NAME_FONT)), 0) + 31,
        measure('名称', HEAD_FONT) + 16,
      ) + pad),
      type: fit('type', rows.map((r) => typeLabel(r)), '类型'),
      size: fit('size', rows.filter((r) => !r.isDir).map((r) => fmtBytes(r.size)), '大小'),
      packed: fit('packed', rows.filter((r) => !r.isDir).map((r) => fmtBytes(r.packed || r.size)), '压缩后'),
      time: fit('time', rows.map((r) => r.mtime), '修改时间'),
    };
  }, [rows]);

  const colW = (k: ColKey | 'name') => cols[k] ?? autoW[k];

  const goParentPrefix = () => {
    if (!prefix) return;
    const trimmed = prefix.replace(/\/+$/, '');
    const cut = trimmed.lastIndexOf('/');
    nav.onGoto(cut < 0 ? '' : `${trimmed.slice(0, cut + 1)}`);
  };

  const stateRef = useRef({ sel: new Set<string>(), rows: [] as ArchiveEntry[] });
  stateRef.current = { sel, rows };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const { sel: s, rows: r } = stateRef.current;
      if (e.key === 'Delete' && s.size) stageDelete([...s]);
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z' && pendingRef.current.length) {
        e.preventDefault();
        undoPending();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSel(new Set(r.map((x) => x.path)));
      }
      if (e.key === 'Enter' && !e.ctrlKey && !e.altKey) {
        const one = r.filter((x) => s.has(x.path));
        if (one.length === 1) { e.preventDefault(); openRow(one[0]); }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        actions.onExtract([...s]);
      }
      if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && prefix) {
        e.preventDefault();
        goParentPrefix();
      }
      if (e.altKey && e.key === 'ArrowLeft') nav.onBack();
      if (e.altKey && e.key === 'ArrowRight') nav.onForward();
      if (e.altKey && e.key === 'ArrowUp' && prefix) { e.preventDefault(); goParentPrefix(); }
      if (e.altKey && e.key.toLowerCase() === 'd') { e.preventDefault(); toggleDetails(); }
      if (e.key === 'F5') {
        e.preventDefault();
        if (pendingRef.current.length) { toast('请先保存或放弃暂存更改', 'err'); return; }
        actions.onReload();
      }
      if (e.key === 'F2' && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const inList = !!(document.activeElement as HTMLElement | null)?.closest?.('[role="listbox"]');
        const one = r.filter((x) => s.has(x.path));
        if (inList && one.length === 1 && !one[0].isDir && canEditEntries) { setRenameErr(null); setRenameTarget(one[0]); return; }
        actions.onRenameArchive();
      }
      if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const one = r.filter((x) => s.has(x.path));
        if (one.length === 1) {
          e.preventDefault();
          const el = document.querySelector<HTMLElement>(`.tab-slot:not([hidden]) [data-path="${one[0].path.replace(/"/g, '\\"')}"]`);
          const rect = el?.getBoundingClientRect();
          setOrbit({
            x: rect ? rect.left + Math.min(rect.width * 0.55, 280) : window.innerWidth / 2,
            y: rect ? rect.top + rect.height / 2 : window.innerHeight / 2,
            row: one[0],
          });
        }
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const clickRow = (e: ArchiveEntry, ev: React.MouseEvent) => {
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

  const stageDelete = (paths: string[]) => {
    if (!paths.length) return;
    setPending((prev) => {
      const kept = prev.filter((op) => !(op.kind === 'rename' && paths.includes(op.from)));
      const add = paths.filter((p) => !prev.some((op) => op.kind === 'delete' && op.path === p));
      return [...kept, ...add.map((p) => ({ kind: 'delete' as const, path: p }))];
    });
    setSel(new Set());
  };
  const undoPending = () => setPending((prev) => prev.slice(0, -1));
  const discardPending = () => { setPending([]); setRenameErr(null); };
  const savePending = async () => {
    if (!pendingRef.current.length || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const ok = await actions.onSaveEdits(pendingRef.current);
    savingRef.current = false;
    setSaving(false);
    if (ok) setPending([]);
  };

  const submitRename = (entry: ArchiveEntry, raw: string) => {
    const name = raw.trim();
    if (!name) { setRenameErr('名称不能为空'); return; }
    if (/[\\/:*?"<>|]/.test(name)) { setRenameErr('名称不能包含 \\ / : * ? " < > |'); return; }
    if (name === '.' || name === '..') { setRenameErr('非法名称'); return; }
    const dir = entry.path.slice(0, entry.path.lastIndexOf('/') + 1);
    const to = `${dir}${name}`;
    if (to === entry.path) { setRenameTarget(null); setRenameErr(null); return; }
    if (to.toLowerCase() === entry.path.toLowerCase()) { setRenameErr('压缩包内名称不区分大小写'); return; }
    const clash = rows.some((r) => r.path !== entry.path && r.path.toLowerCase() === to.toLowerCase() && !pendingDeletes.has(r.path));
    if (clash) { setRenameErr('已有同名条目'); return; }
    setPending((prev) => [...prev.filter((op) => !(op.kind === 'rename' && op.from === entry.path)), { kind: 'rename', from: entry.path, to }]);
    setRenameTarget(null);
    setRenameErr(null);
  };

  const selEntries = [...sel];
  const targets = (row: ArchiveEntry | null): string[] =>
    row && !sel.has(row.path) ? [row.path] : (selEntries.length ? selEntries : []);

  const openRow = (r: ArchiveEntry) => {
    if (r.isDir || r.path.endsWith('/')) { nav.onGoto(r.path.endsWith('/') ? r.path : `${r.path}/`); return; }
    const m = r.name.toLowerCase().match(/\.([a-z0-9]{1,6})$/);
    if (m && isArchiveExt(m[1]) && !r.encrypted) { actions.onOpenInner(r); return; }
    actions.onOpenFile(r);
  };

  const selFiles = rows.filter((x) => sel.has(x.path));

  const menuItems = (row: ArchiveEntry | null): CtxItem[] => {
    const t = targets(row);
    const items: CtxItem[] = [];
    if (row) {
      items.push({ label: '打开', icon: <IconOpen />, kbd: 'Enter', onClick: () => openRow(row) });
      if (!row.isDir && t.length === 1 && canEditEntries && actions.onDirectEdit) {
        items.push({ label: '编辑并自动写回', icon: <IconEditLive />, onClick: () => actions.onDirectEdit!(row) });
      }
      if (!row.isDir && actions.onAddToShelf) {
        const picked = rows.filter((x) => t.includes(x.path) && !x.isDir);
        if (picked.length) {
          items.push({ label: picked.length > 1 ? `放入文件盒 (${picked.length})` : '放入文件盒', icon: <IconTray />, onClick: () => actions.onAddToShelf!(picked) });
        }
      }
      if (!row.isDir && t.length === 1) {
        items.push({ label: '复制文件名', icon: <IconCopy />, onClick: () => void copyName(row.name) });
        items.push({
          label: '重命名…', icon: <IconRename />,
          disabled: !canEditEntries, onClick: () => { setRenameErr(null); setRenameTarget(row); },
        });
      }
      items.push({ label: '预览', icon: <IconPanel />, onClick: () => { setSel(new Set([row.path])); setDetails(true); } });
      items.push({ sep: true, label: '' });
    }
    items.push({ label: t.length ? `解压 (${t.length} 项)…` : '解压全部…', icon: <IconExtract />, kbd: 'Ctrl+E', onClick: () => actions.onExtract(t) });
    items.push({ label: '智能解压', icon: <IconArchive />, onClick: () => actions.onExtractHere(t) });
    items.push({ sep: true, label: '' });
    items.push({ label: '添加文件…', icon: <IconAdd />, disabled: searching, onClick: actions.onAdd });
    items.push({ label: '完整性校验', icon: <IconShield />, onClick: actions.onTest });
    items.push({ label: '打开所在文件夹', icon: <IconReveal />, onClick: actions.onReveal });
    if (t.length && !searching) {
      items.push({ sep: true, label: '' });
      items.push({ label: `删除 ${t.length} 项`, icon: <IconDelete />, danger: true, kbd: 'Del', onClick: () => stageDelete(t) });
    }
    return items;
  };

  const onContextMenu = (e: React.MouseEvent, row: ArchiveEntry | null) => {
    e.preventDefault();
    if (row && !sel.has(row.path)) setSel(new Set([row.path]));
    setMenu({ x: e.clientX, y: e.clientY, row });
  };

  const toast = useToast();
  const copyName = async (name: string) => {
    try { await navigator.clipboard.writeText(name); toast(`已复制「${name}」`); }
    catch { toast('复制失败', 'err'); }
  };
  const copyPath = async (p: string) => {
    try { await navigator.clipboard.writeText(p); toast('已复制路径'); }
    catch { toast('复制失败', 'err'); }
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

  const selSize = info.entries.filter((e) => sel.has(e.path)).reduce((s, e) => s + e.size, 0);
  const detail = selFiles.length === 1 ? selFiles[0] : null;

  const toggleExpand = (path: string) => {
    setExpanded((prev) => { const s = new Set(prev); if (s.has(path)) s.delete(path); else s.add(path); return s; });
  };

  const focusTreeRow = (path: string) => {
    const esc = path.replace(/"/g, '\\"');
    treeRef.current?.querySelector<HTMLElement>(`.bt-row[data-path="${esc}"]`)?.focus();
  };
  const onTreeKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault();
      const el = (document.activeElement as HTMLElement | null)?.closest?.('.bt-row') as HTMLElement | null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, clientX: Math.round(r.left + 24), clientY: Math.round(r.top + 12),
      }));
      return;
    }
    const el = (document.activeElement as HTMLElement | null)?.closest?.('.bt-row') as HTMLElement | null;
    const cur = el?.getAttribute('data-path') ?? focusPath ?? prefix;
    const idx = Math.max(0, visibleRows.findIndex((r) => r.node.path === cur));
    const { node } = visibleRows[idx];
    const parentPath = node.path ? (node.path.lastIndexOf('/') === 0 ? '' : node.path.slice(0, node.path.lastIndexOf('/', node.path.length - 2) + 1)) : '';
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusPath(visibleRows[e.key === 'ArrowDown' ? Math.min(visibleRows.length - 1, idx + 1) : Math.max(0, idx - 1)].node.path);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      setFocusPath((e.key === 'Home' ? visibleRows[0] : visibleRows[visibleRows.length - 1]).node.path);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (node.kids.length) {
        if (!expanded.has(node.path)) setExpanded((p) => new Set(p).add(node.path));
        else setFocusPath(node.kids[0].path);
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (node.kids.length && expanded.has(node.path)) toggleExpand(node.path);
      else if (node.path) setFocusPath(parentPath);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      nav.onGoto(node.path);
    }
  };

  const treeMenuItems = (node: TreeDir): CtxItem[] => {
    const isRoot = node.path === '';
    const items: CtxItem[] = [
      { label: '打开', icon: <IconOpen />, onClick: () => nav.onGoto(node.path) },
      { sep: true, label: '' },
      { label: isRoot ? '解压全部…' : `解压「${node.name}」…`, icon: <IconExtract />, kbd: 'Ctrl+E', onClick: () => actions.onExtract(isRoot ? [] : [node.path]) },
    ];
    if (!isRoot) {
      items.push({ label: '智能解压', icon: <IconArchive />, onClick: () => actions.onExtractHere([node.path]) });
    }
    items.push({ sep: true, label: '' });
    items.push({ label: '复制路径', onClick: () => void copyName(isRoot ? archive : node.path.replace(/\/$/, '')) });
    return items;
  };

  /** 按文件类型动态生成 ArcZip Flow 情境操作(第 0 项居正上方为主推荐动作) */
  const buildFlowActions = (row: ArchiveEntry): OrbitAction[] => {
    const ext = row.name.includes('.') ? row.name.slice(row.name.lastIndexOf('.') + 1).toLowerCase() : '';
    const isFont = ['ttf', 'otf', 'woff', 'woff2'].includes(ext);
    const isInstaller = ['exe', 'msi', 'msix'].includes(ext);
    const isInnerArc = !row.isDir && isArchiveExt(ext) && !row.encrypted;

    const list: OrbitAction[] = [];
    if (row.isDir) {
      list.push({ label: '进入', icon: <IconOpen />, primary: true, onClick: () => openRow(row) });
      list.push({ label: '智能解压', icon: <IconExtract />, onClick: () => actions.onExtractHere([row.path]) });
      list.push({ label: '解压到…', icon: <IconFolder />, onClick: () => actions.onExtract([row.path]) });
      list.push({ label: '复制名', icon: <IconCopy />, onClick: () => void copyName(row.name) });
      if (!searching) list.push({ label: '删除', icon: <IconDelete />, danger: true, onClick: () => stageDelete([row.path]) });
      return list;
    }

    if (isInnerArc) {
      list.push({ label: '浏览内层', icon: <IconArchive />, primary: true, onClick: () => actions.onOpenInner(row) });
    } else if (isFont) {
      list.push({ label: '安装 / 预览字体', icon: <IconOpen />, primary: true, onClick: () => actions.onOpenFile(row) });
    } else if (isInstaller) {
      list.push({ label: '解压并运行', icon: <IconOpen />, primary: true, onClick: () => actions.onOpenFile(row) });
    } else {
      list.push({ label: '预览', icon: <IconPanel />, primary: true, onClick: () => { setSel(new Set([row.path])); setDetails(true); } });
    }

    if (canEditEntries && actions.onDirectEdit) {
      list.push({ label: '编辑写回', icon: <IconEditLive />, onClick: () => actions.onDirectEdit!(row) });
    }
    if (actions.onAddToShelf) {
      list.push({ label: '放文件盒', icon: <IconTray />, onClick: () => actions.onAddToShelf!([row]) });
    }
    list.push({ label: '智能解压', icon: <IconExtract />, onClick: () => actions.onExtractHere([row.path]) });
    list.push({ label: '打开', icon: <IconOpen />, onClick: () => actions.onOpenFile(row) });
    if (!searching) list.push({ label: '删除', icon: <IconDelete />, danger: true, onClick: () => stageDelete([row.path]) });
    return list;
  };

  const moreItems: CtxItem[] = [
    { label: '打开其他压缩包…', icon: <IconArchive />, onClick: actions.onOpenArchive },
    { label: '新建压缩包…', icon: <IconArchive />, kbd: 'Ctrl+N', onClick: actions.onNew },
    ...(actions.onConvertArchive ? [
      { sep: true, label: '' },
      { label: '转换为 .7z', icon: <IconConvert />, disabled: info.type === '7z', onClick: () => actions.onConvertArchive!('7z') },
      { label: '转换为 .zip', icon: <IconConvert />, disabled: info.type === 'zip', onClick: () => actions.onConvertArchive!('zip') },
      { label: '转换为 .tar.gz', icon: <IconConvert />, onClick: () => actions.onConvertArchive!('tar.gz') },
    ] : []),
    { sep: true, label: '' },
    { label: '再压缩一份', icon: <IconArchive />, onClick: actions.onCompressAgain },
    { label: '重命名压缩包…', icon: <IconRename />, kbd: 'F2', onClick: actions.onRenameArchive },
    { sep: true, label: '' },
    { label: treeMode === 'full' ? '收起目录树' : '展开目录树', icon: <IconTree />, onClick: () => setTreeRail(treeMode === 'full' ? 'rail' : 'full') },
    { label: sidebarHidden ? '显示侧边栏' : '隐藏侧边栏', kbd: 'Alt+B', icon: <IconSidebar />, onClick: actions.onToggleSidebar },
    { sep: true, label: '' },
    ...HIDEABLE_COLS.map((c) => ({ label: hidden.has(c.key) ? `显示${c.label}列` : `隐藏${c.label}列`, onClick: () => toggleCol(c.key) })),
    { label: '打开所在文件夹', icon: <IconReveal />, onClick: actions.onReveal },
  ];

  return (
    <div className="@container flex min-h-0 flex-1 flex-col bg-background">
      {/* 导航栏:侧栏开关/后退/前进/上级 + 面包屑 + 搜索 */}
      <div className="flex h-10 flex-none items-center gap-1 border-b border-border/60 bg-background px-3.5">
        <button
          className={cn(ARROW_CLS, !sidebarHidden && 'text-primary-text hover:text-primary-text')}
          title={`${sidebarHidden ? '显示' : '隐藏'}侧边栏 (Alt+B)`}
          onClick={actions.onToggleSidebar}
        >
          <IconSidebar className="size-4" />
        </button>
        <button className={ARROW_CLS} title="后退 (Alt+←)" disabled={!nav.canBack} onClick={() => nav.onBack()}><IconBack className="size-4" /></button>
        <button className={ARROW_CLS} title="前进 (Alt+→)" disabled={!nav.canForward} onClick={() => nav.onForward()}><IconForward className="size-4" /></button>
        <button className={ARROW_CLS} title="上一级 (Backspace)" disabled={!prefix} onClick={goParentPrefix}><IconUp className="size-4" /></button>

        <div className="ml-1 flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden text-[13px]">
          <button
            className={cn(CRUMB_CLS, 'inline-flex min-w-0 shrink items-center gap-1.5 [&>span]:min-w-0 [&>span]:truncate', !nav.prefix && 'font-semibold text-foreground')}
            title={nav.archive}
            onClick={() => nav.onGoto('')}
          >
            <IconArchive className="size-3.5 shrink-0 text-primary-text" />
            <span>{basename(nav.archive)}</span>
          </button>
          {nav.prefix.split('/').filter(Boolean).map((c, i, arr) => {
            const p = arr.slice(0, i + 1).join('/') + '/';
            const last = i === arr.length - 1;
            return (
              <span key={p} className={cn('inline-flex min-w-0 items-center', last && 'shrink-0')}>
                <span className="inline-flex shrink-0 text-muted-foreground"><IconChevronRight className="size-3.5" /></span>
                <button className={cn(CRUMB_CLS, 'min-w-0 shrink', last && 'shrink-0 font-semibold text-foreground')} title={`/${p}`} onClick={() => nav.onGoto(p)}>{c}</button>
              </span>
            );
          })}
        </div>

        <div
          className="tb-search ml-auto flex h-7 min-w-[132px] max-w-[210px] flex-1 basis-0 items-center gap-1.5 rounded-lg bg-muted/70 px-2.5 text-muted-foreground transition-colors hover:bg-muted focus-within:bg-background focus-within:ring-2 focus-within:ring-ring/35"
          title="过滤当前压缩包 (Ctrl+F)"
        >
          <IconSearch className="size-3.5 shrink-0" />
          <input
            value={query}
            placeholder="Ctrl+F"
            aria-label="搜索压缩包内容"
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') onSearch(''); }}
            spellCheck={false}
            className="h-auto w-auto min-w-0 flex-1 border-0 bg-transparent px-0 py-0 text-[12.5px] text-foreground shadow-none outline-none placeholder:text-muted-foreground"
          />
        </div>
      </div>

      {/* 工具栏:默认全纯图标悬停解释,设置开启 toolbarLabels 时同步展开文字 */}
      <div className="flex h-11 flex-none items-center gap-1.5 border-b border-border/60 bg-background px-3.5">
        <div className="inline-flex items-stretch">
          <Button
            className={cn(TB_CLS, 'rounded-r-none font-semibold', !tbLabels && 'px-2.5 has-[>svg]:px-2.5')}
            onClick={() => actions.onExtract(selEntries)}
            title="解压到… (Ctrl+E)"
            aria-label="解压到"
          >
            <IconExtract />
            {tbLabels && <span className="@max-[640px]:hidden">解压到</span>}
          </Button>
          <Button
            className={cn(TB_CLS, 'w-auto gap-0 rounded-l-none border-l border-primary-foreground/25 px-[7px] has-[>svg]:px-[7px] [&_svg]:size-[13px]!')}
            title="解压方式选项"
            aria-label="解压选项"
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setExtractMenu({ x: Math.max(8, r.left - 8), y: r.bottom + 4 });
            }}
          >
            <IconChevronDown />
          </Button>
        </div>

        <TbBtn icon={<IconAdd />} label="添加" hint="添加文件到当前压缩包" show={tbLabels} onClick={actions.onAdd} />
        <TbBtn icon={<IconShield />} label="校验" hint="测试压缩包完整性" show={tbLabels} onClick={actions.onTest} />
        <TbBtn icon={<IconRefresh />} label="刷新" hint="重新载入列表 (F5)" show={tbLabels} onClick={actions.onReload} />

        <span className="mx-1 h-4 w-px bg-border" aria-hidden />

        <div className="flex shrink-0 items-center gap-[2px] rounded-lg bg-muted/80 p-[2px]" role="group" aria-label="视图方式">
          {([
            ['list', <IconViewList className="size-4" />, '列表'],
            ['grid', <IconViewGrid className="size-4" />, '图标'],
            ['columns', <IconViewColumns className="size-4" />, '分栏'],
          ] as const).map(([m, icon, name]) => (
            <button
              key={m}
              type="button"
              title={`${name}视图`}
              aria-label={`${name}视图`}
              aria-pressed={viewMode === m}
              onClick={() => switchView(m)}
              className={cn(
                'grid size-[26px] place-items-center rounded-md transition-colors',
                viewMode === m ? 'bg-background text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {icon}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-1">
          <TbBtn icon={<IconMini />} label="Mini" hint="在 Mini 小窗中打开" show={tbLabels} onClick={actions.onOpenMini} />
          <TbBtn icon={<IconDelete />} label="删除" hint="删除选中项 (Del)" danger disabled={!selEntries.length} show={tbLabels} onClick={() => stageDelete(selEntries)} />
          <TbBtn
            icon={<IconPanel />}
            label="预览"
            hint={`${showDetails ? '关闭' : '打开'}右侧预览 (Alt+D)`}
            active={showDetails}
            show={tbLabels}
            onClick={() => toggleDetails()}
          />
          <Button
            variant="ghost"
            className={cn(TB_CLS, 'px-2 has-[>svg]:px-2')}
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setMoreMenu({ x: r.right - 200, y: r.bottom + 4 });
            }}
            title="更多操作"
            aria-label="更多操作"
          >
            <IconMore />
          </Button>
        </div>
      </div>

      {/* 主体:目录树 + 文件列表 + 右侧纯内容预览面板 */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {treeMode === 'rail' ? (
          <aside className="br-tree relative flex w-9 flex-none flex-col items-center gap-1 overflow-auto border-r border-border bg-background py-2">
            <button
              className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground [&_svg]:size-[15px]"
              title="展开目录树"
              onClick={() => setTreeRail('full')}
            >
              <IconTree />
            </button>
            <button
              className={cn('grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground [&_svg]:size-[15px]', showDetails && 'bg-primary/12 text-primary-text')}
              title={`${showDetails ? '关闭' : '打开'}预览 (Alt+D)`}
              onClick={() => toggleDetails()}
            >
              <IconPanel />
            </button>
            <span
              aria-hidden
              title="拖拽展开目录树"
              onPointerDown={startRailDrag}
              className="absolute inset-y-0 right-0 z-20 w-[9px] cursor-col-resize touch-none after:absolute after:inset-y-2 after:right-0 after:w-[2px] after:rounded-full after:bg-transparent after:transition-colors hover:after:bg-primary/40 active:after:bg-primary/60"
            />
          </aside>
        ) : (
          <div className={cn('relative flex flex-none flex-col border-r border-border bg-background', treeDrag && 'select-none')} style={{ width: treeW }}>
            <aside
              role="tree"
              className="br-tree min-h-0 flex-1 overflow-auto p-1.5 pb-3 outline-none"
              ref={treeRef}
              tabIndex={0}
              aria-label="压缩包目录树"
              onKeyDown={onTreeKey}
              onFocus={(e) => {
                if (e.target !== e.currentTarget) return;
                setFocusPath(prefix);
                focusTreeRow(prefix);
              }}
            >
              {visibleRows.map(({ node, depth }) => {
                const open = expanded.has(node.path);
                const here = prefix === node.path;
                const isRoot = node.path === '';
                return (
                  <div
                    key={node.path}
                    className={cn(
                      'bt-row flex h-[30px] flex-none cursor-pointer items-center gap-[5px] pr-2',
                      'rounded-lg text-[13px] whitespace-nowrap text-secondary-foreground transition-colors select-none outline-none',
                      'hover:bg-muted/70 hover:text-foreground active:bg-[var(--bg-active)] focus:shadow-[inset_0_0_0_1.5px_var(--ring)]',
                      here && 'on bg-primary/10 font-semibold text-primary-text hover:bg-primary/12',
                    )}
                    data-path={node.path}
                    role="treeitem"
                    aria-level={depth + 1}
                    aria-selected={here}
                    aria-expanded={node.kids.length ? open : undefined}
                    tabIndex={-1}
                    style={{ paddingLeft: 6 + depth * 13 }}
                    title={isRoot ? archive : node.path}
                    onClick={() => { setFocusPath(node.path); nav.onGoto(node.path); }}
                    onContextMenu={(e) => { e.preventDefault(); setTreeMenu({ x: e.clientX, y: e.clientY, node }); }}
                  >
                    <span
                      aria-hidden
                      className={cn('group grid size-4 flex-none place-items-center rounded opacity-80 transition-colors', node.kids.length ? 'cursor-pointer hover:text-foreground' : 'cursor-default')}
                      data-open={open || undefined}
                      onClick={(e) => { e.stopPropagation(); if (node.kids.length) toggleExpand(node.path); }}
                    >
                      {node.kids.length > 0 && <IconChevronRight className="size-[11px] transition-transform duration-[130ms] ease-out group-data-[open]:rotate-90" />}
                    </span>
                    {isRoot
                      ? <IconArchive className="size-3.5 shrink-0 text-primary-text" />
                      : <IconFolder className="size-3.5 shrink-0 opacity-85" />}
                    <span className="min-w-0 truncate">{node.name}</span>
                  </div>
                );
              })}
            </aside>
            <span
              aria-hidden
              title="拖拽调整宽度 · 双击恢复默认"
              onPointerDown={startTreeDrag}
              onDoubleClick={() => { setTreeW(160); void window.tz.setSettings({ treeWidth: 160 }); }}
              className={cn(
                'absolute inset-y-0 right-0 z-20 w-[9px] cursor-col-resize touch-none',
                'after:absolute after:inset-y-2 after:right-0 after:w-[2px] after:rounded-full after:bg-transparent',
                'after:transition-colors hover:after:bg-primary/40',
                treeDrag && 'after:bg-primary/60',
              )}
            />
          </div>
        )}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {viewMode === 'grid' ? (
            <div className="entry-list min-h-0 flex-1 overflow-auto" onContextMenu={(e) => onContextMenu(e, null)}>
              {rows.length === 0 ? (
                <div className="empty-note py-16 text-center text-[13px] text-muted-foreground">{searching ? '无匹配文件' : '空文件夹'}</div>
              ) : (
                <GridView
                  rows={rows}
                  sel={sel}
                  searching={searching}
                  edits={{ renamed: pendingRenames, deleted: pendingDeletes }}
                  onSelect={clickRow}
                  onOpen={openRow}
                  onToggle={toggleOne}
                  onContextMenu={onContextMenu}
                  onDragOut={(r) => actions.onDragOut(r)}
                />
              )}
            </div>
          ) : viewMode === 'columns' ? (
            <div className="min-h-0 flex-1 overflow-hidden" onContextMenu={(e) => onContextMenu(e, null)}>
              <ColumnsView
                entries={info.entries}
                prefix={prefix}
                colDir={colDir}
                sel={sel}
                searching={searching}
                edits={{ renamed: pendingRenames, deleted: pendingDeletes }}
                onColDir={setColDir}
                onOpen={openRow}
                onSelect={clickRow}
                onToggle={toggleOne}
                onContextMenu={onContextMenu}
                onDragOut={(r) => actions.onDragOut(r)}
              />
            </div>
          ) : (
            <div
              className={cn('entry-list min-h-0 flex-1 overflow-auto pb-4 focus-visible:outline-none', colDrag && 'select-none')}
              aria-label="压缩包内容"
              {...navProps('list')}
              style={{
                '--col-name': `${colW('name')}px`,
                '--col-name-max': '1fr',
                '--col-type': isHiddenCol(hidden, 'type') ? '0px' : `${colW('type')}px`,
                '--col-size': isHiddenCol(hidden, 'size') ? '0px' : `${colW('size')}px`,
                '--col-packed': isHiddenCol(hidden, 'packed') ? '0px' : `${colW('packed')}px`,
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
                {isHiddenCol(hidden, 'packed') ? <span aria-hidden /> : sortHead('packed', '压缩后')}
                {isHiddenCol(hidden, 'time') ? <span aria-hidden /> : sortHead('time', '修改时间')}
              </div>
              {rows.length === 0 && (
                <div className="empty-note py-16 text-center text-[13px] text-muted-foreground">{searching ? '无匹配文件' : '空文件夹'}</div>
              )}
              {rows.map((r) => (
                <Row
                  key={r.path}
                  r={r}
                  selected={sel.has(r.path)}
                  hidden={hidden}
                  renameTo={pendingRenames.get(r.path)}
                  deleting={pendingDeletes.has(r.path)}
                  onCheck={() => toggleOne(r.path)}
                  onMouseDown={() => { dragging.current = false; }}
                  onClick={(e) => clickRow(r, e)}
                  onDouble={() => openRow(r)}
                  onContextMenu={(e) => { e.stopPropagation(); onContextMenu(e, r); }}
                  onOpenFlow={(e) => { e.stopPropagation(); setSel(new Set([r.path])); setOrbit({ x: e.clientX, y: e.clientY, row: r }); }}
                  onShelf={actions.onAddToShelf && !r.isDir ? (e) => { e.stopPropagation(); actions.onAddToShelf!([r]); } : undefined}
                  onDragStart={(e) => {
                    if (r.isDir || searching) { e.preventDefault(); return; }
                    e.preventDefault();
                    if (!dragging.current) {
                      dragging.current = true;
                      actions.onDragOut(r);
                      window.setTimeout(() => { dragging.current = false; }, 1200);
                    }
                  }}
                  onDragEnd={() => { dragging.current = false; }}
                />
              ))}
            </div>
          )}
        </div>

        {panelMounted && (
          <PreviewPanel
            archive={archive}
            password={password}
            entry={detail}
            info={info}
            selectedCount={selFiles.length}
            selectedSize={selSize}
            open={panelOpen}
            onClose={() => setDetails(false)}
            onUnlock={actions.onUnlock}
          />
        )}
      </div>

      {pending.length > 0 ? (
        <div className="edit-bar flex h-9 flex-none items-center gap-3 border-t border-border/60 bg-background px-4 text-[12px]">
          <span className="font-semibold text-foreground">{pending.length} 项待保存</span>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="sm" className="h-6 rounded-md px-2 text-[11.5px] font-normal text-muted-foreground" onClick={undoPending}>撤销</Button>
            <Button variant="ghost" size="sm" className="h-6 rounded-md px-2 text-[11.5px] font-normal text-muted-foreground" onClick={discardPending}>放弃</Button>
            <Button size="sm" className="ml-1 h-6 rounded-md px-2.5 text-[11.5px]" disabled={saving} onClick={() => void savePending()}>{saving ? '保存中…' : '保存'}</Button>
          </div>
        </div>
      ) : (
        <div className="flex h-[26px] flex-none items-center gap-3 border-t border-border/55 bg-background px-4 text-[11.5px] tabular-nums text-muted-foreground">
          <span>{selEntries.length > 0 ? `${selEntries.length} / ${rows.length} 项 (${fmtBytes(selSize)})` : `${rows.length} 项`}</span>
          {info.hasEncrypted && (
            password ? (
              <span className="inline-flex items-center text-[color:var(--ok-ink)]" title="已解锁">
                <IconUnlock className="size-3.5" />
              </span>
            ) : (
              <button
                type="button"
                title="点击输入密码解锁"
                onClick={() => actions.onUnlock?.()}
                className="cursor-pointer rounded px-1 text-[color:var(--warn-ink)] transition-colors hover:bg-[var(--warn-soft)]"
              >
                加密
              </button>
            )
          )}
          <span
            className="group flex min-w-0 flex-1 items-center gap-1 font-mono"
            title={archive}
            onContextMenu={(e) => { e.preventDefault(); void copyPath(archive); }}
          >
            <span className="min-w-0 truncate opacity-75">{archive}</span>
            <button
              className="invisible shrink-0 cursor-pointer rounded-[4px] p-[2px] text-muted-foreground group-hover:visible hover:text-foreground"
              title="打开所在文件夹"
              onClick={() => void window.tz.revealInExplorer(archive)}
            >
              <IconReveal className="size-[12px]" />
            </button>
          </span>
          <span className="ml-auto">{info.type.toUpperCase()} · {fmtBytes(info.physSize)}</span>
        </div>
      )}

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.row)} onClose={() => setMenu(null)} />}
      {orbit && (
        <FlowOrbit
          x={orbit.x}
          y={orbit.y}
          title={orbit.row.name}
          actions={buildFlowActions(orbit.row)}
          onClose={() => setOrbit(null)}
        />
      )}
      {moreMenu && <ContextMenu x={moreMenu.x} y={moreMenu.y} items={moreItems} onClose={() => setMoreMenu(null)} />}
      {extractMenu && (
        <ContextMenu
          x={extractMenu.x}
          y={extractMenu.y}
          onClose={() => setExtractMenu(null)}
          items={[
            { label: selEntries.length ? `解压选中 (${selEntries.length} 项)…` : '解压全部…', icon: <IconExtract />, kbd: 'Ctrl+E', onClick: () => actions.onExtract(selEntries) },
            { label: '智能解压', icon: <IconArchive />, onClick: () => actions.onExtractHere(selEntries) },
          ]}
        />
      )}
      {treeMenu && <ContextMenu x={treeMenu.x} y={treeMenu.y} items={treeMenuItems(treeMenu.node)} onClose={() => setTreeMenu(null)} />}
      {renameTarget && (
        <RenameEntryDialog
          err={renameErr}
          initial={pendingRenames.get(renameTarget.path)?.slice(pendingRenames.get(renameTarget.path)!.lastIndexOf('/') + 1) ?? renameTarget.name}
          onCancel={() => { setRenameTarget(null); setRenameErr(null); }}
          onSubmit={(v) => submitRename(renameTarget, v)}
        />
      )}
    </div>
  );
}

function RenameEntryDialog({ initial, err, onCancel, onSubmit }: {
  initial: string; err: string | null; onCancel(): void; onSubmit(name: string): void;
}) {
  const [v, setV] = useState(initial);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.focus();
    const dot = initial.lastIndexOf('.');
    el.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal title="重命名" icon={<IconRename />} onClose={onCancel} width={380}>
      <form className="space-y-3.5" onSubmit={(e) => { e.preventDefault(); onSubmit(v); }}>
        <div>
          <input
            ref={box}
            value={v}
            aria-label="新名称"
            onChange={(e) => setV(e.target.value)}
            aria-invalid={!!err}
            className={cn(
              'h-9 w-full rounded-lg border bg-background px-3 text-[13px] outline-none',
              'focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/40',
              err ? 'border-destructive' : 'border-input',
            )}
          />
          {err && <div role="alert" className="mt-1.5 text-[12px] text-destructive">{err}</div>}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel}>取消</Button>
          <Button type="submit">确定</Button>
        </div>
      </form>
    </Modal>
  );
}

function TbBtn({ icon, label, hint, onClick, show, variant = 'ghost', active, danger, disabled, className }: {
  icon: React.ReactNode; label: string; hint: string; onClick(): void; show: boolean;
  variant?: 'ghost' | 'outline'; active?: boolean; danger?: boolean; disabled?: boolean; className?: string;
}) {
  return (
    <Button
      variant={variant}
      disabled={disabled}
      title={hint}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        variant === 'outline' ? TB_OUTLINE_CLS : TB_CLS,
        !show && 'px-2 has-[>svg]:px-2',
        active && 'bg-primary/12 text-primary-text hover:bg-primary/16 hover:text-primary-text',
        danger && 'text-muted-foreground hover:bg-destructive/10 hover:text-destructive',
        className,
      )}
    >
      {icon}
      {show && <span className="@max-[640px]:hidden">{label}</span>}
    </Button>
  );
}

export function navProps(axis: 'list' | 'grid' = 'list') {
  return {
    role: 'listbox' as const,
    'aria-multiselectable': true as const,
    tabIndex: 0,
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        const cur = (document.activeElement as HTMLElement | null)?.closest?.('[role="option"]') as HTMLElement | null;
        const at = cur ?? e.currentTarget;
        const r = at.getBoundingClientRect();
        at.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true, clientX: Math.round(r.left + Math.min(28, r.width / 2)), clientY: Math.round(r.top + Math.min(18, r.height / 2)),
        }));
        return;
      }
      const list = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]'));
      if (!list.length) return;
      const cols = axis === 'grid' ? Math.max(1, list.filter((el) => el.offsetTop === list[0].offsetTop).length) : 1;
      const at = list.indexOf(document.activeElement as HTMLElement);
      const step = e.key === 'ArrowDown' ? cols
        : e.key === 'ArrowUp' ? -cols
          : axis === 'grid' && e.key === 'ArrowRight' ? 1
            : axis === 'grid' && e.key === 'ArrowLeft' ? -1 : 0;
      if (!step && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      if (e.key === 'Home') { list[0].focus(); return; }
      if (e.key === 'End') { list[list.length - 1].focus(); return; }
      const from = at < 0 ? (step > 0 ? -1 : list.length) : at;
      list[Math.min(Math.max(from + step, 0), list.length - 1)]?.focus();
    },
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return;
      const list = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]'));
      const picked = list.find((el) => el.getAttribute('aria-selected') === 'true');
      (picked ?? list[0])?.focus();
    },
  };
}

function rowKeys(onCheck: () => void, onOpen: () => void) {
  return (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); e.stopPropagation(); onCheck(); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); onOpen(); }
  };
}

function GridView({ rows, sel, searching, edits, onSelect, onOpen, onToggle, onContextMenu, onDragOut }: {
  rows: ArchiveEntry[]; sel: Set<string>; searching: boolean;
  edits: { renamed: Map<string, string>; deleted: Set<string> };
  onSelect(e: ArchiveEntry, ev: React.MouseEvent): void;
  onOpen(e: ArchiveEntry): void;
  onToggle(path: string): void;
  onContextMenu(e: React.MouseEvent, row: ArchiveEntry): void;
  onDragOut(e: ArchiveEntry): void;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] content-start gap-1.5 p-3 focus-visible:outline-none" aria-label="压缩包内容" {...navProps('grid')}>
      {rows.map((r) => {
        const on = sel.has(r.path);
        const to = edits.renamed.get(r.path);
        const gone = edits.deleted.has(r.path);
        return (
          <div
            key={r.path}
            className={cn(
              'flex h-[108px] cursor-default flex-col items-center justify-center gap-1.5 rounded-xl px-2 text-center transition-colors',
              gone && 'opacity-45',
              on ? 'bg-primary/10' : 'hover:bg-muted/60 active:bg-[var(--bg-active)]',
            )}
            data-path={r.path}
            title={to ?? r.path}
            draggable={!r.isDir && !searching}
            role="option"
            aria-selected={on}
            tabIndex={-1}
            onKeyDown={rowKeys(() => onToggle(r.path), () => onOpen(r))}
            onClick={(e) => { (e.currentTarget as HTMLElement).focus(); onSelect(r, e); }}
            onDoubleClick={() => onOpen(r)}
            onContextMenu={(e) => { e.stopPropagation(); onContextMenu(e, r); }}
            onDragStart={(e) => { e.preventDefault(); if (!r.isDir && !searching) onDragOut(r); }}
          >
            <FileGlyph name={r.name} isDir={r.isDir} size={40} />
            <span className={cn('w-full truncate text-[13px] font-medium leading-tight text-foreground', gone && 'line-through')}>
              {to ? to.slice(to.lastIndexOf('/') + 1) : r.name}
            </span>
            <span className="text-[11.5px] tabular-nums text-muted-foreground">{gone ? '待删' : r.isDir ? '' : fmtBytes(r.size)}</span>
          </div>
        );
      })}
    </div>
  );
}

function ColumnsView({ entries, prefix, colDir, sel, searching, edits, onColDir, onOpen, onSelect, onToggle, onContextMenu, onDragOut }: {
  entries: ArchiveEntry[]; prefix: string; colDir: string; sel: Set<string>; searching: boolean;
  edits: { renamed: Map<string, string>; deleted: Set<string> };
  onColDir(p: string): void;
  onOpen(e: ArchiveEntry): void;
  onSelect(e: ArchiveEntry, ev: React.MouseEvent): void;
  onToggle(path: string): void;
  onContextMenu(e: React.MouseEvent, row: ArchiveEntry): void;
  onDragOut(e: ArchiveEntry): void;
}) {
  const leftDirs = useMemo(() => childDirsOf(entries, prefix), [entries, prefix]);
  const activeDir = colDir || prefix;
  const rightRows = useMemo(() => {
    const norm = (e: ArchiveEntry): ArchiveEntry =>
      (e.isDir || e.path.endsWith('/')) && !e.isDir ? { ...e, isDir: true } : e;
    const out = entries.map(norm).filter((e) => {
      if (!e.path.startsWith(activeDir)) return false;
      const rest = e.path.slice(activeDir.length);
      return rest.length > 0 && rest !== '/' && !rest.slice(0, -1).includes('/');
    });
    return [...out].sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }) : a.isDir ? -1 : 1));
  }, [entries, activeDir]);

  const renderRow = (r: ArchiveEntry) => {
    const on = sel.has(r.path);
    const to = edits.renamed.get(r.path);
    const gone = edits.deleted.has(r.path);
    return (
      <div
        key={r.path}
        className={cn(
          'flex h-9 cursor-default items-center gap-2.5 rounded-lg px-2 text-[13px]',
          gone && 'opacity-45',
          on ? 'bg-primary/10' : 'hover:bg-muted/60 active:bg-[var(--bg-active)]',
        )}
        data-path={r.path}
        title={to ?? r.path}
        draggable={!r.isDir && !searching}
        role="option"
        aria-selected={on}
        tabIndex={-1}
        onKeyDown={rowKeys(() => onToggle(r.path), () => onOpen(r))}
        onClick={(e) => { (e.currentTarget as HTMLElement).focus(); onSelect(r, e); if (r.isDir && colDir !== r.path) onColDir(r.path.endsWith('/') ? r.path : `${r.path}/`); }}
        onDoubleClick={() => onOpen(r)}
        onContextMenu={(e) => { e.stopPropagation(); onContextMenu(e, r); }}
        onDragStart={(e) => { e.preventDefault(); if (!r.isDir && !searching) onDragOut(r); }}
      >
        <EntryGlyph entry={r} size={18} />
        <span className={cn('min-w-0 flex-1 truncate text-[13px] font-medium text-foreground', gone && 'line-through')}>
          {to ? to.slice(to.lastIndexOf('/') + 1) : r.name}
        </span>
        {!r.isDir && <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">{gone ? '待删' : fmtBytes(r.size)}</span>}
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[36%] min-w-[144px] max-w-[260px] flex-col border-r border-border bg-muted/35">
        <div className="min-h-0 flex-1 overflow-auto p-1.5">
          <button
            className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px]', !colDir ? 'bg-primary/[.12] font-semibold text-primary-text' : 'hover:bg-accent')}
            onClick={() => onColDir('')}
          >
            <IconFolder className="size-4 shrink-0" />
            <span className="truncate">{prefix ? prefix.split('/').filter(Boolean).pop() : '/'}</span>
          </button>
          {leftDirs.map((d) => (
            <button
              key={d.path}
              className={cn('flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px]', colDir === d.path ? 'bg-primary/[.12] font-semibold text-primary-text' : 'hover:bg-accent')}
              onClick={() => onColDir(d.path)}
              title={d.path}
            >
              <IconFolder className="size-4 shrink-0 opacity-80" />
              <span className="truncate">{d.name}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-auto p-1.5 focus-visible:outline-none" aria-label="压缩包内容" {...navProps('list')}>
          {rightRows.length === 0 && <div className="py-10 text-center text-[12px] text-muted-foreground">空文件夹</div>}
          {rightRows.map(renderRow)}
        </div>
      </div>
    </div>
  );
}

function Row({ r, selected, hidden, renameTo, deleting, onCheck, onMouseDown, onClick, onDouble, onContextMenu, onOpenFlow, onShelf, onDragStart, onDragEnd }: {
  r: ArchiveEntry; selected: boolean; hidden: Set<ColKey>;
  renameTo?: string; deleting?: boolean;
  onCheck(): void;
  onMouseDown(e: React.MouseEvent): void;
  onClick(e: React.MouseEvent): void;
  onDouble(): void;
  onContextMenu(e: React.MouseEvent): void;
  onOpenFlow(e: React.MouseEvent): void;
  onShelf?(e: React.MouseEvent): void;
  onDragStart(e: React.DragEvent): void;
  onDragEnd(): void;
}) {
  const ratio = !r.isDir && r.size > 0 && r.packed > 0 ? Math.min(99, Math.max(1, Math.round((r.packed / r.size) * 100))) : null;
  return (
    <div
      className={cn(
        LIST_GRID,
        'row group h-9 cursor-default transition-colors duration-120',
        deleting && 'opacity-50',
        selected ? 'sel bg-primary/[.09] shadow-[inset_2.5px_0_0_var(--primary)]' : 'hover:bg-muted/65 active:bg-[var(--bg-active)]',
      )}
      data-path={r.path}
      title={renameTo ? `${r.path}  →  ${renameTo}` : r.path}
      draggable={!r.isDir}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onClick={(e) => { (e.currentTarget as HTMLElement).focus(); onClick(e); }}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); e.stopPropagation(); onCheck(); }
        else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); onDouble(); }
      }}
      onMouseDown={onMouseDown}
      onDoubleClick={onDouble}
      onContextMenu={onContextMenu}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <label className={cn('ck-box flex items-center justify-center transition-opacity duration-120', selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100')} onClick={(e) => { e.stopPropagation(); onCheck(); }}>
        <input type="checkbox" checked={selected} readOnly className={CK_CLS} />
      </label>
      <div className="name flex min-w-0 items-center gap-2 pl-1 pr-1">
        <EntryGlyph entry={r} size={19} />
        <span className={cn('min-w-0 flex-1 truncate text-[13px] font-medium text-foreground', deleting && 'line-through')} title={r.path}>
          {renameTo ? renameTo.slice(renameTo.lastIndexOf('/') + 1) : r.name}
        </span>
        <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          {onShelf && (
            <button
              type="button"
              title="放入文件盒"
              aria-label="放入文件盒"
              onClick={onShelf}
              className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-background hover:text-primary-text"
            >
              <IconTray className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            title="Flow 情境菜单 (F)"
            aria-label="Flow"
            onClick={onOpenFlow}
            className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-background hover:text-primary-text"
          >
            <IconSparkles className="size-3.5" />
          </button>
        </span>
      </div>
      {isHiddenCol(hidden, 'type') ? <span aria-hidden /> : <div className="type truncate px-1.5 text-[12.5px] tabular-nums text-muted-foreground">{typeLabel(r)}</div>}
      {isHiddenCol(hidden, 'size') ? <span aria-hidden /> : (
        <div className="size truncate px-1.5 text-[12.5px] tabular-nums text-secondary-foreground">
          {r.isDir ? '—' : fmtBytes(r.size)}
        </div>
      )}
      {isHiddenCol(hidden, 'packed') ? <span aria-hidden /> : (
        <div className="packed flex items-center gap-1 truncate px-1.5 text-[12.5px] tabular-nums text-secondary-foreground">
          <span>{r.isDir ? '—' : r.packed ? fmtBytes(r.packed) : '—'}</span>
          {ratio != null && (
            <span className="shrink-0 whitespace-nowrap rounded bg-muted px-1 text-[11px] text-muted-foreground">{ratio}%</span>
          )}
        </div>
      )}
      {isHiddenCol(hidden, 'time') ? <span aria-hidden /> : <div className="time truncate px-1.5 text-[12px] tabular-nums text-muted-foreground">{fmtMtime(r.mtime)}</div>}
    </div>
  );
}

interface TreeDir { name: string; path: string; kids: TreeDir[] }

function childDirsOf(entries: ArchiveEntry[], prefix: string): ArchiveEntry[] {
  const norm = (e: ArchiveEntry): ArchiveEntry =>
    (e.isDir || e.path.endsWith('/')) && !e.isDir ? { ...e, isDir: true } : e;
  const kids = entries.map(norm).filter((e) => {
    if (!e.path.startsWith(prefix)) return false;
    const rest = e.path.slice(prefix.length);
    return rest.length > 0 && rest !== '/';
  });
  const out = new Map<string, ArchiveEntry>();
  for (const e of kids) {
    const rest = e.path.slice(prefix.length);
    const segs = rest.split('/').filter(Boolean);
    if (!segs.length) continue;
    if (segs.length === 1 && e.isDir) { out.set(e.path, e); continue; }
    if (segs.length > 1) {
      const dirPath = `${prefix}${segs[0]}/`;
      if (!out.has(dirPath)) out.set(dirPath, { path: dirPath, dir: prefix, name: segs[0], isDir: true, size: 0, packed: 0, mtime: '', encrypted: false });
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }));
}

function typeLabel(e: ArchiveEntry): string {
  if (e.isDir) return '文件夹';
  const m = e.name.match(/\.([A-Za-z0-9]{1,6})$/);
  return m ? `${m[1].toUpperCase()}` : '文件';
}
