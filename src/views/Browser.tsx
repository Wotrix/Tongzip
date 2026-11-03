/**
 * 压缩包浏览 — 参考图形态:
 * 导航行:返回/前进 + 面包屑 + 搜索
 * 动作行:解压到(主按钮+下拉) · 添加文件 · 新建压缩包 · 右侧删除/更多
 * 右侧常显面板:压缩包属性(存储位置可复制) / 选中单文件时切文件详情+预览
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ArchiveEntry, ArchiveInfo, EntryPreview } from '@shared/types';
import { isArchiveExt } from '@shared/types';
import {
  IconAdd, IconArchive, IconBack, IconChevronDown, IconForward, IconChevronRight, IconCopy,
  IconDelete, IconExtract, IconFolder, IconInfo, IconMore, IconOpen, IconRename, IconSearch, IconRefresh,
  IconClose, IconReveal, IconTest, IconPanel, IconTree, IconSidebar,
} from '../components/icons';
import FileGlyph, { EntryGlyph } from '../components/FileGlyph';
import { ContextMenu, PanelHandle, rubberClamp, usePanelDrag, useToast, type CtxItem } from '../components/ui';
import { Button } from '../components/ui/button';
import { cn } from '@/lib/utils';
import { fmtBytes, fmtRatio, basename, parentDir, FORMAT_LABEL } from '../lib/format';

/* ---------- T11/T13 版式令牌:与 FolderView 共享单一真相(listTokens) ---------- */
import {
  ARROW_CLS, CRUMB_CLS, TB_CLS, TB_OUTLINE_CLS, COL_DEFAULTS, clampCol, clampName, COL_LIMITS,
  measure, CELL_FONT, HEAD_FONT, LIST_GRID, CK_CLS, loadColWidths, loadHiddenCols, HIDEABLE_COLS,
  isHiddenCol,
  type ColKey, type AnyColKey,
} from './listTokens';

/** 浏览导航状态(由 App 上提历史,Browser 导航行消费) */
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
  /** 弹出解压对话框(空数组=全部) */
  onExtract(entries: string[]): void;
  /** 快速解压到同名文件夹 */
  onExtractHere(entries: string[]): void;
  onTest(): void;
  onDelete(entries: string[]): void;
  onOpenFile(entry: ArchiveEntry): void;
  /** 双击包中包:把该条目解出并在新标签打开 */
  onOpenInner(entry: ArchiveEntry): void;
  onPreview(entry: ArchiveEntry): void;
  /** 拖条目出窗口 → 解压到桌面级拖拽 */
  onDragOut(entry: ArchiveEntry): void;
  onReveal(): void;
  onCompressAgain(): void;
  /** 重命名磁盘上的压缩包文件 */
  onRenameArchive(): void;
  /** 重新载入当前包列表(工具栏刷新钮/F5) */
  onReload(): void;
  /** 显示/隐藏左侧导航栏 */
  onToggleSidebar(): void;
}

type SortKey = 'name' | 'type' | 'size' | 'packed' | 'time';

/* 目录树可拖宽度:默认/双击复位 160(取下限档),自由拖到 TREE_MAX(旧 400 太局促);
   松手低于 TREE_COLLAPSE 即收起为竖条;从竖条往回拖过 TREE_PULL_BACK 实时预览完整面板 */
const TREE_DEFAULT = 160;
const TREE_COLLAPSE = 120;
const TREE_MAX = 560;
const TREE_RAIL_W = 36;
const TREE_PULL_BACK = 96;

export default function Browser({ info, archive, query, onSearch, actions, nav, sidebarHidden, shellOpened }: {
  info: ArchiveInfo;
  archive: string;
  query: string;
  onSearch: (v: string) => void;
  actions: BrowserActions;
  nav: NavState;
  sidebarHidden: boolean;
  /** 双击/资源管理器打开:目录树初始收起为竖条(仅本标签初始态,不写持久设置) */
  shellOpened: boolean;
}) {
  const prefix = nav.prefix;

  const [sel, setSel] = useState<Set<string>>(new Set());
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [asc, setAsc] = useState(true);
  const [menu, setMenu] = useState<{ x: number; y: number; row: ArchiveEntry | null } | null>(null);
  const [moreMenu, setMoreMenu] = useState<{ x: number; y: number } | null>(null);
  /* 「解压到」下拉与面板「更多」菜单(复用 ContextMenu 定位) */
  const [extractMenu, setExtractMenu] = useState<{ x: number; y: number } | null>(null);
  const [panelMenu, setPanelMenu] = useState<{ x: number; y: number } | null>(null);
  const [showDetails, setShowDetails] = useState(true);
  /* 目录树:full=200px 面板 / rail=36px 图标窄条;shell 打开的标签默认从竖条起步 */
  const [treeMode, setTreeMode] = useState<'full' | 'rail'>(shellOpened ? 'rail' : 'full');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['']));
  const [focusPath, setFocusPath] = useState<string | null>(null);
  const [treeMenu, setTreeMenu] = useState<{ x: number; y: number; node: TreeDir } | null>(null);
  const treeRef = useRef<HTMLElement | null>(null);
  const [pv, setPv] = useState<{ entry: ArchiveEntry; data: EntryPreview } | null>(null);
  const [pvBusy, setPvBusy] = useState(false);
  const lastClick = useRef<string | null>(null);
  const dragging = useRef(false);

  /* 可拖列宽:CSS 变量挂在滚动容器上作单一真相;未拖过的列 = 内容自适应宽(autoW),松手才写设置 */
  const [cols, setCols] = useState<Partial<Record<ColKey, number>> & { name?: number }>({});
  const [colDrag, setColDrag] = useState<AnyColKey | null>(null);
  /* 被拖到下限而隐藏的辅助列(名称列恒显);表头「更多」菜单可恢复 */
  const [hidden, setHidden] = useState<Set<ColKey>>(new Set());
  /* 工具栏按钮文字标注:默认纯图标(设置页可开文字),tooltip 始终保留 */
  const [tbLabels, setTbLabels] = useState(false);
  /* 目录树面板宽度:可拖 160–400,默认/双击回 160(尽量小),持久化 treeWidth */
  const [treeW, setTreeW] = useState(160);
  const [treeDrag, setTreeDrag] = useState(false);
  useEffect(() => {
    void (async () => {
      const s = await window.tz.getSettings();
      if (typeof s.treeWidth === 'number') setTreeW(Math.min(TREE_MAX, Math.max(TREE_COLLAPSE, Math.round(s.treeWidth)) || TREE_DEFAULT));
      /* 面板形态跨会话记忆:详情面板开关、目录树是否收起为竖条(旧设置无此两键时保持默认 开/完整) */
      if (typeof s.browseDetails === 'boolean') setShowDetails(s.browseDetails);
      if (typeof s.toolbarLabels === 'boolean') setTbLabels(s.toolbarLabels);
      /* shell 打开的标签强制竖条起步,覆盖持久读回;用户之后手动展开走 setTreeRail 写设置,不受影响 */
      if (s.browseTreeRail || shellOpened) setTreeMode('rail');
      await loadColWidths(setCols);
      setHidden(new Set(await loadHiddenCols()));
    })();
  }, []);
  const commitCols = (next: typeof cols) => {
    setCols(next);
    void window.tz.setSettings({ listColumnWidths: next });
  };
  /* 带记忆的开关:用户这次开/关,下次冷启动仍是这个形态(写 browseDetails / browseTreeRail) */
  const setDetails = (v: boolean) => { setShowDetails(v); void window.tz.setSettings({ browseDetails: v }); };
  const toggleDetails = () => setDetails(!showDetails);
  const setTreeRail = (m: 'full' | 'rail') => { setTreeMode(m); void window.tz.setSettings({ browseTreeRail: m === 'rail' }); };
  /* 隐藏/恢复辅助列:写回 hiddenColumns(单一持久化真相),两视图互见 */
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
    /* 各列未拖过时的拖动基准 = 当前自适应宽 */
    const base = cols[k] ?? autoW[k];
    const at = (ev: PointerEvent) => (k === 'name' ? clampName(base + ev.clientX - startX) : clampCol(k, base + ev.clientX - startX));
    const move = (ev: PointerEvent) => setCols((p) => ({ ...p, [k]: at(ev) }));
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      setColDrag(null);
      /* 拖到最小不弹回原形:向左拖至列宽下限即把该列收起(名称列除外),从表头「更多」恢复 */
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

  /* 目录树右缘拖宽:与列手柄同一套 capture 模式,松手才持久化;
     拖动中全程跟手(越界走橡皮筋,不撞墙卡死),只有明显拖到边(原始手势 <TREE_COLLAPSE)才收起为竖条 */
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
      if (rawAt(ev.clientX) < TREE_COLLAPSE) { setTreeRail('rail'); return; } // 不落地非法宽,展开时回到原宽
      const nu = Math.min(TREE_MAX, Math.max(TREE_COLLAPSE, at(ev.clientX)));
      setTreeW(nu);
      void window.tz.setSettings({ treeWidth: nu });
    };
    setTreeDrag(true);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  /* rail 竖条右缘手柄:拖过阈值直接拉回完整树(与侧栏收起态同一套出路) */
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

  /* 搜索时清空选中 */
  useEffect(() => { setSel(new Set()); }, [query]);
  useEffect(() => { setSel(new Set()); }, [prefix]);

  /* 目录树:显式目录条目与文件隐式祖先合并;仅文件夹节点 */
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
    /* 浅层先建,保证父节点必已在 index 中;加/删条目后 info 刷新自动重建,展开集按路径保留 */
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

  /* 面包屑/双击/历史导航时自动展开当前路径的各级祖先 */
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

  /* 可见行拉平序列:渲染与键盘导航共用单一真相。根节点与普通节点同权走 expanded,
     此前硬编码 depth===0 恒展开导致根箭头点不动(整棵树永远收不起来) */
  const visibleRows = useMemo(() => {
    const out: { node: TreeDir; depth: number }[] = [];
    const walk = (d: TreeDir, depth: number) => {
      out.push({ node: d, depth });
      if (expanded.has(d.path)) d.kids.forEach((k) => walk(k, depth + 1));
    };
    walk(treeRoot, 0);
    return out;
  }, [treeRoot, expanded]);

  /* 导航后高亮行自动滚入视口 */
  useEffect(() => {
    if (treeMode !== 'full') return;
    treeRef.current?.querySelector('.bt-row.on')?.scrollIntoView({ block: 'nearest' });
  }, [prefix, treeMode, visibleRows]);

  /* 键盘焦点行跟随 focusPath 真实 DOM focus */
  useEffect(() => {
    if (treeMode !== 'full' || focusPath === null) return;
    const esc = focusPath.replace(/"/g, '\\"');
    const el = treeRef.current?.querySelector<HTMLElement>(`.bt-row[data-path="${esc}"]`);
    el?.focus();
    el?.scrollIntoView({ block: 'nearest' });
  }, [focusPath, treeMode]);

  /* 搜索模式:跨目录按文件名匹配 */
  const searching = query.trim().length > 0;

  const rows = useMemo(() => {
    let list: ArchiveEntry[];
    if (searching) {
      const q = query.trim().toLowerCase();
      list = info.entries.filter((e) => !e.isDir && e.name.toLowerCase().includes(q));
    } else {
      /* 直接子级:显式条目 + 从无目录条目的包合成隐式目录(与树口径一致)
         7za 对 zip 目录条目不置 Folder 标志,只以尾斜杠结尾,这里统一归一 isDir */
      const norm = (e: ArchiveEntry): ArchiveEntry =>
        (e.isDir || e.path.endsWith('/')) && !e.isDir ? { ...e, isDir: true } : e;
      const kids = info.entries.map(norm).filter((e) => {
        if (!e.path.startsWith(prefix)) return false;
        const rest = e.path.slice(prefix.length);
        return rest.length > 0 && rest !== '/';
      });
      list = kids.filter((e) => {
        const rest = e.path.slice(prefix.length);
        return !rest.slice(0, -1).includes('/'); // 除末尾斜杠外无更深一层 = 直接子级
      });
      /* 仅从各级「祖先目录」合成(不含文件自身段),尾斜杠=目录约定。
         own 必须同时收录目录条目的尾斜杠形式:7z/tar 的显式目录条目 path 不带尾斜杠
         (靠 Folder/Attributes 判定),只收原样会让 own 有 'sub' 而 synth 查 'sub/' 落空,
         同一个文件夹在列表里显示两行(实测 inner.7z 出现两个 sub) */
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
      /* 未压缩条目(存储级/目录)packed=0,跟原大小排,不致整块堆到队头 */
      else if (sortKey === 'packed') r = (a.packed || a.size) - (b.packed || b.size);
      else r = a.mtime.localeCompare(b.mtime);
      return asc ? r : -r;
    };
    return [...list].sort(cmp);
  }, [info, prefix, sortKey, asc, query, searching]);

  /* 默认列宽 = 当前目录内容自适应收紧:表头/最长值取大者 + 内边距,完整不裁切;
     名称列同样按最长文件名收紧(补图标 18 + 间隙 9 + pl-1 4),不再吃满剩余空间 */
  const autoW = useMemo<Record<ColKey | 'name', number>>(() => {
    const pad = 12 /* px-1.5 两侧 */ + 8 /* 列间距余量 */;
    const fit = (k: ColKey, texts: string[], head: string) => clampCol(k,
      Math.max(
        texts.reduce((m, t) => Math.max(m, measure(t, CELL_FONT)), 0),
        measure(head, HEAD_FONT) + 16 /* 排序箭头占位 */,
      ) + pad,
    );
    return {
      name: clampName(Math.max(
        rows.reduce((m, r) => Math.max(m, measure(r.name, CELL_FONT)), 0) + 18 + 9 + 4,
        measure('名称', HEAD_FONT) + 16,
      ) + pad),
      type: fit('type', rows.map((r) => typeLabel(r)), '类型'),
      size: fit('size', rows.filter((r) => !r.isDir).map((r) => fmtBytes(r.size)), '大小'),
      packed: fit('packed', rows.filter((r) => !r.isDir).map((r) => fmtBytes(r.packed || r.size)), '压缩后'),
      time: fit('time', rows.map((r) => r.mtime), '修改时间'),
    };
  }, [rows]);
  /** 生效列宽:用户拖过用用户值,否则自适应 */
  const colW = (k: ColKey | 'name') => cols[k] ?? autoW[k];

  /* Delete / Enter / Ctrl+A / Ctrl+E 等快捷键(与菜单项 kbd 标注一致) */
  const stateRef = useRef({ sel: new Set<string>(), rows: [] as ArchiveEntry[] });
  stateRef.current = { sel, rows };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const { sel: s, rows: r } = stateRef.current;
      if (e.key === 'Delete' && s.size) actions.onDelete([...s]);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSel(new Set(r.map((x) => x.path)));
      }
      /* Enter = 打开唯一选中项(文件夹进目录,文件外部打开) */
      if (e.key === 'Enter' && !e.ctrlKey && !e.altKey) {
        const one = r.filter((x) => s.has(x.path));
        if (one.length === 1) { e.preventDefault(); openRow(one[0]); }
      }
      /* Ctrl+E = 解压选中(无选中=解压全部) */
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        actions.onExtract([...s]);
      }
      if (e.altKey && e.key === 'ArrowLeft') nav.onBack();
      if (e.altKey && e.key === 'ArrowRight') nav.onForward();
      if (e.altKey && e.key.toLowerCase() === 'd') { e.preventDefault(); toggleDetails(); }
      /* F5 刷新、F2 重命名压缩包:tooltip 既然写了就得真能用(此前只有菜单项,键盘无绑定) */
      if (e.key === 'F5') { e.preventDefault(); actions.onReload(); }
      if (e.key === 'F2' && !e.ctrlKey && !e.altKey) { e.preventDefault(); actions.onRenameArchive(); }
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

  const selEntries = [...sel];
  const targets = (row: ArchiveEntry | null): string[] =>
    row && !sel.has(row.path) ? [row.path] : (selEntries.length ? selEntries : []);

  /* 目录判定双保险:zip 目录条目常无 Folder 标志,以尾斜杠为准;前缀约定 = 带尾斜杠路径 */
  const openRow = (r: ArchiveEntry) => {
    if (r.isDir || r.path.endsWith('/')) { nav.onGoto(r.path.endsWith('/') ? r.path : `${r.path}/`); return; }
    /* 包中包:条目本身是归档 → 解到稳定缓存后在新标签打开(与 NanaZip/Bandizip 一致)。
       加密条目不走这条路:内层口令与外层不同,交给外部打开与密码链路处理 */
    const m = r.name.toLowerCase().match(/\.([a-z0-9]{1,6})$/);
    if (m && isArchiveExt(m[1]) && !r.encrypted) { actions.onOpenInner(r); return; }
    actions.onOpenFile(r);
  };

  /* 详情预览:单选非目录文件时自动加载(搜索模式下条目带路径,预览同样可用) */
  const loadPreview = async (r: ArchiveEntry) => {
    setPvBusy(true);
    const res = await window.tz.previewEntry(archive, r.path);
    if (res.ok) setPv({ entry: r, data: res.data });
    else { setPv(null); if (r.encrypted) actions.onPreview(r); }
    setPvBusy(false);
  };
  const selFiles = rows.filter((x) => sel.has(x.path));
  useEffect(() => {
    if (!showDetails) return;
    if (selFiles.length === 1 && !selFiles[0].isDir) void loadPreview(selFiles[0]);
    else setPv(null);
  }, [showDetails, sel, rows, prefix]); // eslint-disable-line react-hooks/exhaustive-deps

  /* 右键菜单项 */
  const menuItems = (row: ArchiveEntry | null): CtxItem[] => {
    const t = targets(row);
    const items: CtxItem[] = [];
    if (row) {
      items.push({ label: '打开', icon: <IconOpen />, kbd: 'Enter', onClick: () => openRow(row) });
      if (!row.isDir && t.length === 1) {
        items.push({ label: '复制文件名', onClick: () => void copyName(row.name) });
      }
      /* 详细信息:单点选中该行并唤开右侧详情面板(与 Alt+D/工具栏开关同源) */
      items.push({ label: '详细信息', icon: <IconPanel />, onClick: () => { setSel(new Set([row.path])); setDetails(true); } });
      items.push({ sep: true, label: '' });
    }
    items.push({ label: t.length ? `解压选中 (${t.length} 项)…` : '解压全部…', icon: <IconExtract />, kbd: 'Ctrl+E', onClick: () => actions.onExtract(t) });
    if (t.length) {
      items.push({ label: '解压到同名文件夹', icon: <IconArchive />, onClick: () => actions.onExtractHere(t) });
    }
    items.push({ sep: true, label: '' });
    items.push({ label: '添加到压缩包…', icon: <IconAdd />, disabled: searching, onClick: actions.onAdd });
    items.push({ label: '测试压缩包', icon: <IconTest />, onClick: actions.onTest });
    items.push({ label: '再压缩一份', icon: <IconArchive />, onClick: actions.onCompressAgain });
    items.push({ label: '在资源管理器中显示', icon: <IconReveal />, onClick: actions.onReveal });
    if (t.length && !searching) {
      items.push({ sep: true, label: '' });
      items.push({ label: `删除 ${t.length} 项`, icon: <IconDelete />, danger: true, kbd: 'Del', onClick: () => actions.onDelete(t) });
    }
    return items;
  };

  const onContextMenu = (e: React.MouseEvent, row: ArchiveEntry | null) => {
    e.preventDefault();
    if (row && !sel.has(row.path)) setSel(new Set([row.path]));
    setMenu({ x: e.clientX, y: e.clientY, row });
  };

  /* 复制文件名到剪贴板(带降级路径,反馈用 toast) */
  const toast = useToast();
  const copyName = async (name: string) => {
    try {
      await navigator.clipboard.writeText(name);
      toast(`已复制「${name}」`);
    } catch {
      toast('复制失败', 'err');
    }
  };

  /* 复制压缩包磁盘路径(反馈用 toast) */
  const copyPath = async (p: string) => {
    try {
      await navigator.clipboard.writeText(p);
      toast('已复制到剪贴板');
    } catch {
      toast('复制失败', 'err');
    }
  };

  /* 表头一律左对齐:旧版数值即左对齐,且右对齐时排序箭头会把表头文字左推,与值错位 */
  const sortHead = (k: SortKey, label: string) => (
    <div className="relative flex h-full min-w-0 items-center">
      <button
        onClick={() => { if (sortKey === k) setAsc(!asc); else { setSortKey(k); setAsc(k === 'name'); } }}
        className={cn(
          'flex h-full w-full items-center rounded px-1.5 text-xs transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]',
          sortKey === k && 'font-semibold text-primary',
          /* 拖动中:被调列表头整块高亮(深一档品牌色底白字,比静止 primary 暗,反馈一目了然) */
          colDrag === k && 'bg-[var(--accent-hover)] text-primary-foreground hover:bg-[var(--accent-hover)] hover:text-primary-foreground',
        )}>
        {label}{sortKey === k ? (asc ? ' ↑' : ' ↓') : ''}
      </button>
      {/* 可拖列手柄:骑在本列右缘(=下一列左界)上,11px 宽命中区+常驻分隔线保证可见可瞄;双击回默认(名称列回自适应) */}
      <span
        aria-hidden
        title="拖拽调整列宽 · 双击恢复自动宽度"
        onPointerDown={(e) => startColDrag(k, e)}
        onDoubleClick={() => commitCols({ ...cols, [k]: undefined })}
        className={cn(
          'absolute -right-[6px] top-0 z-10 h-full w-[11px] cursor-col-resize touch-none',
          'after:absolute after:inset-y-1 after:left-[5px] after:w-px after:bg-border after:transition-all hover:after:left-[4px] hover:after:w-[3px] hover:after:bg-primary/50',
          colDrag === k && 'after:left-[4px] after:w-[3px] after:bg-primary/70',
        )}
      />
    </div>
  );

  const selSize = info.entries.filter((e) => sel.has(e.path)).reduce((s, e) => s + e.size, 0);
  const detail = selFiles.length === 1 ? selFiles[0] : null;

  /* ---------- 目录树交互 ---------- */
  const toggleExpand = (path: string) => {
    setExpanded((prev) => { const s = new Set(prev); if (s.has(path)) s.delete(path); else s.add(path); return s; });
  };

  /* 树容器键盘导航:↑↓移动 / →展开或跳子 / ←折叠或跳父 / Enter进入 */
  const onTreeKey = (e: React.KeyboardEvent) => {
    const cur = focusPath ?? prefix;
    const idx = Math.max(0, visibleRows.findIndex((r) => r.node.path === cur));
    const { node } = visibleRows[idx];
    const parentPath = node.path ? (node.path.lastIndexOf('/') === 0 ? '' : node.path.slice(0, node.path.lastIndexOf('/', node.path.length - 2) + 1)) : '';
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setFocusPath(visibleRows[e.key === 'ArrowDown' ? Math.min(visibleRows.length - 1, idx + 1) : Math.max(0, idx - 1)].node.path);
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

  /* 树节点右键菜单:根=整包,子目录=按条目路径解压该目录 */
  const treeMenuItems = (node: TreeDir): CtxItem[] => {
    const isRoot = node.path === '';
    const items: CtxItem[] = [
      { label: '打开', icon: <IconOpen />, onClick: () => nav.onGoto(node.path) },
      { sep: true, label: '' },
      { label: isRoot ? '解压全部…' : `解压「${node.name}」…`, icon: <IconExtract />, kbd: 'Ctrl+E', onClick: () => actions.onExtract(isRoot ? [] : [node.path]) },
    ];
    if (!isRoot) {
      items.push({ label: '解压到同名文件夹', icon: <IconArchive />, onClick: () => actions.onExtractHere([node.path]) });
    }
    items.push({ sep: true, label: '' });
    items.push({ label: '复制路径', onClick: () => void copyName(isRoot ? archive : node.path.replace(/\/$/, '')) });
    return items;
  };

  const moreItems: CtxItem[] = [
    { label: '打开其他压缩包…', icon: <IconArchive />, onClick: actions.onOpenArchive },
    { label: '测试压缩包', icon: <IconTest />, onClick: actions.onTest },
    { label: '再压缩一份', icon: <IconArchive />, onClick: actions.onCompressAgain },
    { label: '重命名压缩包…', icon: <IconRename />, onClick: actions.onRenameArchive },
    { sep: true, label: '' },
    { label: treeMode === 'full' ? '收起目录树' : '展开目录树', icon: <IconTree />, onClick: () => setTreeRail(treeMode === 'full' ? 'rail' : 'full') },
    { label: showDetails ? '隐藏详细信息面板' : '显示详细信息面板', kbd: 'Alt+D', icon: <IconPanel />, onClick: () => toggleDetails() },
    { label: sidebarHidden ? '显示侧边栏' : '隐藏侧边栏', kbd: 'Alt+B', icon: <IconSidebar />, onClick: actions.onToggleSidebar },
    { sep: true, label: '' },
    /* 列显示/隐藏开关:拖到最小收起的列从这里恢复 */
    ...HIDEABLE_COLS.map((c) => ({ label: hidden.has(c.key) ? `显示${c.label}列` : `隐藏${c.label}列`, onClick: () => toggleCol(c.key) })),
    { label: '在资源管理器中显示', icon: <IconReveal />, onClick: actions.onReveal },
  ];

  return (
    <div className="@container flex min-h-0 flex-1 flex-col bg-background">
      {/* 导航行:箭头 + 面包屑 + 搜索 */}
      <div className="flex flex-none items-center gap-1.5 bg-background px-4 py-2">
        <button className={cn(ARROW_CLS, !sidebarHidden && 'text-primary hover:text-primary')}
          title={`${sidebarHidden ? '显示' : '隐藏'}侧边栏 (Alt+B)`}
          onClick={actions.onToggleSidebar}><IconSidebar className="size-4" /></button>
        <button className={ARROW_CLS} title="返回 (Alt+←)" disabled={!nav.canBack} onClick={() => nav.onBack()}><IconBack className="size-4" /></button>
        <button className={ARROW_CLS} title="前进 (Alt+→)" disabled={!nav.canForward} onClick={() => nav.onForward()}><IconForward className="size-4" /></button>
        {/* 面包屑:重叠坑根治——段外壳可收缩而旧写法按钮 shrink-0,壳压扁字不压→相邻段叠印。
            改为按钮自身可缩(min-w-0+shrink 覆盖 CRUMB_CLS 的 shrink-0),窄时出省略号;
            末段(当前目录)恒 shrink-0 保完整,只挤旧段 */}
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden text-[13px]">
          <button className={cn(CRUMB_CLS, 'inline-flex min-w-0 shrink items-center gap-1.5 [&>span]:min-w-0 [&>span]:truncate', !nav.prefix && 'font-semibold text-foreground')}
            title={nav.archive} onClick={() => nav.onGoto('')}>
            <IconFolder className="size-3.5 shrink-0 text-primary" /><span>{basename(nav.archive)}</span>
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
        {/* tb-search 类名 = App.tsx Ctrl+F 聚焦选择器钩子,不承载样式 */}
        <div className="tb-search ml-auto flex h-7 min-w-[140px] max-w-[260px] flex-1 basis-0 items-center gap-[7px] rounded-[14px] border border-border/80 bg-background px-2.5 text-muted-foreground transition-[border-color,box-shadow] hover:border-input focus-within:border-primary focus-within:shadow-[0_0_0_3px_var(--ring)]" title="搜索压缩包内全部条目 (Ctrl+F)">
          <IconSearch className="size-3.5 shrink-0" />
          <input
            value={query}
            placeholder="搜索当前压缩包中的文件…"
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') onSearch(''); }}
            spellCheck={false}
            className="h-auto w-auto min-w-0 flex-1 border-0 bg-transparent px-0 py-0 text-[12.5px] text-foreground shadow-none outline-none ring-0 focus:outline-none focus:ring-0"
          />
        </div>
      </div>

      {/* 动作行:图标恒显,文字标注由设置 toolbarLabels 决定(纯图标时靠 tooltip 说明);
          主操作「解压到」品牌色,重命名/刷新从 … 提到工具栏,与规范的操作集对齐 */}
      <div className="flex flex-none items-center gap-1.5 border-b border-border bg-background px-4 py-2">
        <div className="inline-flex items-stretch">
          <Button className={cn(TB_CLS, 'rounded-r-none font-semibold', !tbLabels && 'px-2.5 has-[>svg]:px-2.5')} onClick={() => actions.onExtract(selEntries)} title="解压到 (Ctrl+E)"><IconExtract />{tbLabels && <span className="@max-[640px]:hidden">解压到</span>}</Button>
          <Button className={cn(TB_CLS, 'w-auto gap-0 rounded-l-none border-l border-primary-foreground/30 px-[7px] has-[>svg]:px-[7px] [&_svg]:size-[13px]!')}
            title="解压选项" aria-label="解压选项"
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setExtractMenu({ x: Math.max(8, r.left - 8), y: r.bottom + 4 });
            }}><IconChevronDown /></Button>
        </div>
        <TbBtn icon={<IconAdd />} label="添加文件" hint="将文件添加进当前压缩包" variant="outline" show={tbLabels} onClick={actions.onAdd} />
        <TbBtn icon={<IconArchive />} label="新建压缩包" hint="新建压缩包 (Ctrl+N)" variant="outline" show={tbLabels} onClick={actions.onNew} />
        <TbBtn icon={<IconRename />} label="重命名" hint="重命名压缩包 (F2)" show={tbLabels} onClick={actions.onRenameArchive} />
        <TbBtn icon={<IconRefresh />} label="刷新" hint="重新载入列表 (F5)" show={tbLabels} onClick={actions.onReload} />
        <TbBtn icon={<IconDelete />} label="删除" hint="删除选中条目 (Del)" danger disabled={!selEntries.length} show={tbLabels} className="ml-auto" onClick={() => actions.onDelete(selEntries)} />
        <Button variant="ghost" className={cn(TB_CLS, !tbLabels && 'px-2.5 has-[>svg]:px-2.5')} onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setMoreMenu({ x: r.right - 200, y: r.bottom + 4 });
        }} title="更多操作" aria-label="更多操作"><IconMore /></Button>
        {/* 详细信息面板常驻开关:激活染品牌色,与 Alt+D/竖条钮/更多菜单同源 */}
        <Button variant="ghost" className={cn(TB_CLS, !tbLabels && 'px-2.5 has-[>svg]:px-2.5', showDetails && 'text-primary hover:text-primary')}
          title={`${showDetails ? '隐藏' : '显示'}详细信息面板 (Alt+D)`} aria-label="详细信息面板" onClick={() => toggleDetails()}><IconPanel /></Button>
      </div>

      {/* 目录树 + 文件列表 + 详情面板 */}
      <div className="flex min-h-0 flex-1">
        {treeMode === 'rail' ? (
          /* 36px 图标竖条:树展开钮 + 详细信息开关(激活染 primary),纵排居中;右缘手柄可直接拖回完整树 */
          <aside className="br-tree relative flex w-9 flex-none flex-col items-center gap-1 overflow-auto border-r border-border bg-background py-1.5">
            <button className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)] [&_svg]:size-[15px]" title="展开目录树" onClick={() => setTreeRail('full')}><IconTree /></button>
            <button className={cn('grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)] [&_svg]:size-[15px]', showDetails && 'text-primary hover:text-primary')}
              title={`${showDetails ? '隐藏' : '显示'}详细信息面板 (Alt+D)`} onClick={() => toggleDetails()}><IconPanel /></button>
            <span aria-hidden title="拖拽唤回目录树" onPointerDown={startRailDrag}
              className="absolute inset-y-0 right-0 z-20 w-[9px] cursor-col-resize touch-none after:absolute after:inset-y-2 after:right-0 after:w-[2px] after:rounded-full after:bg-transparent after:transition-colors hover:after:bg-primary/40 active:after:bg-primary/60" />
          </aside>
        ) : (
          /* 目录树面板:外层 div 控宽(手柄骑右缘,不受内层滚动影响);bt-row / on = 键盘导航与自动滚动的 querySelector 钩子,不承载样式 */
          <div className={cn('relative flex-none', treeDrag && 'select-none')} style={{ width: treeW }}>
          <aside className="br-tree h-full w-full overflow-auto border-r border-border bg-background p-1.5 pb-3.5 outline-none" ref={treeRef} tabIndex={0} aria-label="压缩包目录树" onKeyDown={onTreeKey}>
            {visibleRows.map(({ node, depth }) => {
              const open = expanded.has(node.path);
              return (
                <div key={node.path}
                  className={cn(
                    'bt-row flex h-7 flex-none cursor-pointer items-center gap-[5px] pr-2',
                    'rounded-md text-[12.5px] whitespace-nowrap text-muted-foreground transition-colors select-none outline-none',
                    'hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)] focus:shadow-[inset_0_0_0_1.5px_var(--ring)]',
                    prefix === node.path && 'on bg-primary/[.14] font-semibold text-primary hover:bg-primary/[.14] active:bg-primary/20 shadow-[inset_0_0_0_1px_var(--ring)]',
                  )}
                  data-path={node.path}
                  tabIndex={-1}
                  style={{ paddingLeft: 6 + depth * 14 }}
                  title={node.path === '' ? archive : node.path}
                  onClick={() => { setFocusPath(node.path); nav.onGoto(node.path); }}
                  onContextMenu={(e) => { e.preventDefault(); setTreeMenu({ x: e.clientX, y: e.clientY, node }); }}>
                  <span className={cn('group grid size-4 flex-none place-items-center rounded opacity-80 transition-colors',
                    node.kids.length ? 'cursor-pointer hover:text-foreground' : 'cursor-default')}
                    data-open={open || undefined}
                    onClick={(e) => { e.stopPropagation(); if (node.kids.length) toggleExpand(node.path); }}>
                    {node.kids.length > 0 && <IconChevronRight className="size-[11px] transition-transform duration-[130ms] ease-out group-data-[open]:rotate-90" />}
                  </span>
                  <IconFolder className="size-3.5 shrink-0 opacity-80" />
                  <span className="min-w-0 truncate">{node.name}</span>
                </div>
              );
            })}
          </aside>
          {/* 右缘拖宽手柄:与侧栏/列手柄同款交互;双击回默认 160(取下限) */}
          <span
            aria-hidden
            title="拖拽调整目录树宽度(拖到最小可收起) · 双击恢复默认"
            onPointerDown={startTreeDrag}
            onDoubleClick={() => { setTreeW(160); void window.tz.setSettings({ treeWidth: 160 }); }}
            className={cn(
              'absolute inset-y-0 right-0 z-20 w-[9px] cursor-col-resize touch-none',
              'after:absolute after:inset-y-2 after:right-0 after:w-[2px] after:rounded-full after:bg-transparent',
              'after:transition-colors hover:after:bg-primary/40', treeDrag && 'after:bg-primary/60',
            )}
          />
          </div>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* 旧坑根治:表头必须在滚动容器内 sticky top-0——此前与行列表平级,纵向滚动条一现行整体左移错位。
              list-head/entry-list/row/ck-box 类名保留作 CDP 探针对选择器钩子,不承载样式 */}
          <div
            className={cn('entry-list min-h-0 flex-1 overflow-auto pb-5', colDrag && 'select-none')}
            style={{ '--col-name': `${colW('name')}px`, '--col-type': isHiddenCol(hidden, 'type') ? '0px' : `${colW('type')}px`, '--col-size': isHiddenCol(hidden, 'size') ? '0px' : `${colW('size')}px`, '--col-packed': isHiddenCol(hidden, 'packed') ? '0px' : `${colW('packed')}px`, '--col-time': isHiddenCol(hidden, 'time') ? '0px' : `${colW('time')}px` } as React.CSSProperties}
            onContextMenu={(e) => onContextMenu(e, null)}
          >
            <div className={cn(LIST_GRID, 'list-head sticky top-0 z-[1] h-8 border-b border-border bg-background text-xs text-muted-foreground')}>
              <label className="ck-box head-ck flex h-full items-center justify-center" title={allChecked ? '取消全选' : '全选'} onClick={toggleAll}>
                <input type="checkbox" checked={allChecked} readOnly className={CK_CLS} />
              </label>
              {sortHead('name', '名称')}
              {isHiddenCol(hidden, 'type') ? <span aria-hidden /> : sortHead('type', '类型')}
              {isHiddenCol(hidden, 'size') ? <span aria-hidden /> : sortHead('size', '大小')}
              {isHiddenCol(hidden, 'packed') ? <span aria-hidden /> : sortHead('packed', '压缩后')}
              {isHiddenCol(hidden, 'time') ? <span aria-hidden /> : sortHead('time', '修改时间')}
              <span aria-hidden />
            </div>
            {rows.length === 0 && (
              <div className="empty-note py-16 text-center text-[13px] text-muted-foreground">{searching ? `没有匹配 “${query.trim()}” 的文件` : '空文件夹'}</div>
            )}
            {rows.map((r) => (
              <Row
                key={r.path} r={r} selected={sel.has(r.path)} hidden={hidden}
                onCheck={() => toggleOne(r.path)}
                onMouseDown={() => { dragging.current = false; }}
                onClick={(e) => clickRow(r, e)}
                onDouble={() => openRow(r)}
                /* 阻止冒泡:否则 entry-list 的空白区 handler 会随后把菜单覆盖成无行版 */
                onContextMenu={(e) => { e.stopPropagation(); onContextMenu(e, r); }}
                onDragStart={(e) => {
                  if (r.isDir || searching) { e.preventDefault(); return; }
                  e.preventDefault(); // 交出 HTML5 拖拽,由主进程 startDrag 接管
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
        </div>

        {showDetails && (
          <aside className="detail-pane relative flex w-[clamp(232px,23vw,300px)] flex-none flex-col overflow-auto border-l border-border bg-secondary">
            <button className="dp-close absolute right-2 top-2 z-[2] grid size-[26px] place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]" title="关闭面板 (Alt+D)" onClick={() => setDetails(false)}><IconClose className="size-3" /></button>
            {detail ? (
              <>
                <div className="dp-hero flex flex-col items-center gap-1.5 px-4 pb-3.5 pt-[26px] text-center">
                  <span className="dp-glyph mb-1.5 grid size-16 place-items-center rounded-[14px] border border-border bg-primary/10"><FileGlyph name={detail.name} isDir={detail.isDir} encrypted={detail.encrypted} size={40} /></span>
                  <b className="dp-name break-all text-[13.5px] font-semibold" title={detail.path}>{detail.name}</b>
                  <span className="dp-sub text-[11.5px] text-muted-foreground">{typeLabel(detail)} · {detail.isDir ? '' : fmtBytes(detail.size)}</span>
                </div>
                <div className="dp-acts flex gap-1.5 border-b border-border px-3.5 pb-3">
                  {!detail.isDir && <DpAct icon={<IconOpen />} label="打开" onClick={() => actions.onOpenFile(detail)} />}
                  <DpAct icon={<IconExtract />} label="解压" onClick={() => actions.onExtract([detail.path])} />
                  {!searching && <DpAct icon={<IconDelete />} label="删除" danger onClick={() => actions.onDelete([detail.path])} />}
                  <DpAct icon={<IconMore />} label="更多" onClick={(e) => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setPanelMenu({ x: Math.max(8, r.right - 190), y: r.bottom + 4 });
                  }} />
                </div>
                <div className="dp-info flex flex-col gap-[7px] px-3.5 py-2.5">
                  <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span>类型</span><b>{detail.isDir ? '文件夹' : typeLabel(detail)}</b></div>
                  <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span>大小</span><b>{detail.isDir ? '-' : fmtBytes(detail.size)}</b></div>
                  {!!detail.packed && !detail.isDir && <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span>压缩后</span><b>{fmtBytes(detail.packed)} ({fmtRatio(detail.size, detail.packed)})</b></div>}
                  <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span>修改时间</span><b>{detail.mtime || '-'}</b></div>
                  <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span>位置</span><b className="ellipsis" title={`${archive}/${detail.path}`}>{detail.path}</b></div>
                  {detail.encrypted && <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span>加密</span><b style={{ color: 'var(--warn)' }}>已加密</b></div>}
                </div>
                <div className="dp-preview px-3.5 pb-[18px] pt-1">
                  {pvBusy && <div className="empty-note py-[22px] text-center text-xs text-muted-foreground">正在提取预览…</div>}
                  {!pvBusy && detail.isDir && <div className="empty-note py-[22px] text-center text-xs text-muted-foreground">文件夹不支持预览</div>}
                  {!pvBusy && !detail.isDir && !pv && <div className="empty-note py-[22px] text-center text-xs text-muted-foreground">该文件暂无可用预览</div>}
                  {!pvBusy && pv?.entry.path === detail.path && pv.data.kind === 'text' && (
                    <pre className="pv-text m-0 max-h-[320px] overflow-auto rounded-md border border-border bg-background px-2.5 py-2 font-mono text-[11.5px] leading-[1.55] whitespace-pre-wrap break-all text-secondary-foreground">{pv.data.text}{pv.data.truncated ? '\n…(内容过大,已截断)' : ''}</pre>
                  )}
                  {!pvBusy && pv?.entry.path === detail.path && pv.data.kind === 'image' && (
                    <img className="pv-img mx-auto mt-1.5 block h-auto max-w-full rounded-md border border-border bg-background" src={pv.data.dataUrl} alt={pv.data.name} />
                  )}
                </div>
              </>
            ) : selFiles.length > 1 ? (
              <>
                <div className="dp-hero flex flex-col items-center gap-1.5 px-4 pb-3.5 pt-[26px] text-center">
                  <b className="dp-name break-all text-[13.5px] font-semibold">已选中 {selFiles.length} 项</b>
                  <span className="dp-sub text-[11.5px] text-muted-foreground">合计 {fmtBytes(selSize)}</span>
                </div>
                <div className="dp-acts flex gap-1.5 border-b border-border px-3.5 pb-3">
                  <DpAct icon={<IconExtract />} label="解压" onClick={() => actions.onExtract(selEntries)} />
                  <DpAct icon={<IconDelete />} label="删除" danger onClick={() => actions.onDelete(selEntries)} />
                </div>
                <div className="dp-info flex flex-col gap-[7px] px-3.5 py-2.5">
                  {selFiles.slice(0, 8).map((e) => (
                    <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate" key={e.path}><span title={e.name} className="ellipsis">{e.name}</span><b>{fmtBytes(e.size)}</b></div>
                  ))}
                  {selFiles.length > 8 && <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span className="muted">其余 {selFiles.length - 8} 项…</span><b /></div>}
                </div>
              </>
            ) : (
              <>
                <div className="dp-hero flex flex-col items-center gap-1.5 px-4 pb-3.5 pt-[26px] text-center">
                  <span className="dp-glyph mb-1.5 grid size-16 place-items-center rounded-[14px] border border-border bg-primary/10"><FileGlyph name={basename(archive)} isDir={false} size={40} /></span>
                  <b className="dp-name break-all text-[13.5px] font-semibold" title={archive}>{basename(archive)}</b>
                  <span className="dp-sub text-[11.5px] text-muted-foreground">{FORMAT_LABEL[info.type] ?? `${info.type.toUpperCase()} 压缩包`} · {fmtBytes(info.physSize)}</span>
                </div>
                <div className="dp-acts flex gap-1.5 border-b border-border px-3.5 pb-3">
                  <DpAct icon={<IconExtract />} label="解压到" onClick={() => actions.onExtract([])} />
                  <DpAct icon={<IconAdd />} label="添加文件" onClick={actions.onAdd} />
                  <DpAct icon={<IconRename />} label="重命名" onClick={actions.onRenameArchive} />
                  <DpAct icon={<IconMore />} label="更多" onClick={(e) => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setPanelMenu({ x: Math.max(8, r.right - 190), y: r.bottom + 4 });
                  }} />
                </div>
                <div className="dp-sec-title px-3.5 pt-2.5 text-[11px] font-semibold text-muted-foreground">文件信息</div>
                <div className="dp-info flex flex-col gap-[7px] px-3.5 py-2.5">
                  <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span>格式</span><b>{info.type.toUpperCase()}</b></div>
                  <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span>项目数</span><b>{info.entries.filter((e) => !e.isDir && !e.path.endsWith('/')).length}</b></div>
                  <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span>原始大小</span><b>{fmtBytes(info.entries.reduce((s, e) => s + (e.isDir ? 0 : e.size), 0))}</b></div>
                  <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span>压缩大小</span><b>{fmtBytes(info.entries.reduce((s, e) => s + (e.isDir ? 0 : (e.packed || e.size)), 0))}</b></div>
                  <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate"><span>加密状态</span><b style={info.hasEncrypted ? { color: 'var(--warn)' } : undefined}>{info.hasEncrypted ? '包含加密内容' : '无'}</b></div>
                  <div className="dp-row flex items-center justify-between gap-3 text-xs [&>span]:flex-none [&>span]:text-muted-foreground [&>b]:min-w-0 [&>b]:font-medium [&>b]:truncate">
                    <span>存储位置</span>
                    <b className="ellipsis" title={archive}>{parentDir(archive)}</b>
                    <button className="dp-copy inline-flex size-[22px] flex-none items-center justify-center rounded-[5px] bg-transparent text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)] [&_svg]:size-[12.5px]" title="复制存储位置" onClick={() => void copyPath(parentDir(archive))}><IconCopy /></button>
                  </div>
                </div>
                <div className={cn(
                  'dp-note mx-3.5 mb-3.5 mt-auto flex items-start gap-2 rounded-lg bg-primary/10 px-[11px] py-[9px] text-[11.5px] leading-[1.55] text-secondary-foreground',
                  '[&_svg]:mt-px [&_svg]:size-[14px] [&_svg]:shrink-0 [&_svg]:text-primary',
                  info.hasEncrypted && 'warn bg-[var(--warn-soft)] [&_svg]:text-[color:var(--warn)]',
                )}>
                  <IconInfo className="size-[14px] shrink-0" />
                  <span>{info.hasEncrypted
                    ? '这个压缩包包含加密内容，解压时需要输入密码。'
                    : '这是一个文件压缩包，可以解压查看其中的内容。'}</span>
                </div>
              </>
            )}
          </aside>
        )}
      </div>

      {/* 状态栏:左侧计数,中部显示压缩包磁盘路径(悬停浮现「打开文件位置」图标,右键直接复制路径) */}
      <div className="flex h-[30px] flex-none items-center gap-[18px] border-t border-border bg-secondary px-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center"><i className="mr-[7px] inline-block size-1.5 shrink-0 rounded-full bg-primary align-[1px]" />{rows.length} 个项目{selEntries.length > 0 && ` · 已选中 ${selEntries.length} 个 (${fmtBytes(selSize)})`}</span>
        {info.hasEncrypted && <span className="text-[color:var(--warn)]">包含加密内容</span>}
        <span className="group flex min-w-0 flex-1 items-center gap-1"
          title={`${archive}\n右键:复制路径`}
          onContextMenu={(e) => { e.preventDefault(); void copyPath(archive); }}>
          <span className="min-w-0 truncate font-mono">{archive}</span>
          {/* 常驻占位仅控可见性:悬停显图标时路径宽度不跳动 */}
          <button className="invisible shrink-0 cursor-pointer rounded-[4px] p-[3px] text-muted-foreground group-hover:visible hover:bg-[var(--bg-active)] hover:text-foreground"
            title="打开文件位置" onClick={() => void window.tz.revealInExplorer(archive)}>
            <IconReveal className="size-[13px]" />
          </button>
        </span>
        <span className="ml-auto font-mono">
          {searching ? `搜索: ${query.trim()}` : `${info.type.toUpperCase()} · ${fmtBytes(info.physSize)}`}
        </span>
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.row)} onClose={() => setMenu(null)} />}
      {moreMenu && <ContextMenu x={moreMenu.x} y={moreMenu.y} items={moreItems} onClose={() => setMoreMenu(null)} />}
      {extractMenu && <ContextMenu x={extractMenu.x} y={extractMenu.y} onClose={() => setExtractMenu(null)} items={[
        { label: selEntries.length ? `解压选中 (${selEntries.length} 项)…` : '解压全部…', icon: <IconExtract />, kbd: 'Ctrl+E', onClick: () => actions.onExtract(selEntries) },
        { label: '解压到同名文件夹', icon: <IconArchive />, disabled: !selEntries.length, onClick: () => actions.onExtractHere(selEntries) },
      ]} />}
      {panelMenu && <ContextMenu x={panelMenu.x} y={panelMenu.y} onClose={() => setPanelMenu(null)} items={[
        ...(detail && !detail.isDir
          ? [
            { label: '复制文件名', onClick: () => void copyName(detail.name) },
            { label: '复制所在路径', onClick: () => void copyPath(archive) },
            { sep: true, label: '' },
            { label: '在资源管理器中显示压缩包', icon: <IconReveal />, onClick: actions.onReveal },
            { label: '删除此条目', icon: <IconDelete />, danger: true, disabled: searching, onClick: () => actions.onDelete([detail.path]) },
          ]
          : [
            { label: '测试压缩包', icon: <IconTest />, onClick: actions.onTest },
            { label: '在资源管理器中显示', icon: <IconReveal />, onClick: actions.onReveal },
            { label: '打开其他压缩包…', icon: <IconArchive />, onClick: actions.onOpenArchive },
          ]),
      ]} />}
      {treeMenu && <ContextMenu x={treeMenu.x} y={treeMenu.y} items={treeMenuItems(treeMenu.node)} onClose={() => setTreeMenu(null)} />}
    </div>
  );
}

/** 面板动作按钮:上图标下文字,与设计稿一致;窄面板 flex 等比收缩(旧 .dp-act-btn) */
function DpAct({ icon, label, danger, onClick }: {
  icon: React.ReactNode; label: string; danger?: boolean; onClick(e: React.MouseEvent): void;
}) {
  return (
    <button
      className={cn(
        'dp-act-btn flex h-[52px] max-w-[58px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-md',
        'border border-border bg-transparent px-1 text-[11px] text-secondary-foreground transition-colors',
        'hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]',
        '[&>span]:max-w-full [&>span]:truncate [&_svg]:size-[15px]',
        danger && 'danger text-destructive hover:bg-destructive/10 active:bg-destructive/20 hover:text-destructive',
      )}
      onClick={onClick}>
      {icon}<span>{label}</span>
    </button>
  );
}

/** 工具栏按钮:图标恒显,label 由设置 toolbarLabels 决定是否带文字;hint 始终走 tooltip(纯图标时靠它说明) */
function TbBtn({ icon, label, hint, onClick, show, variant = 'ghost', danger, disabled, className }: {
  icon: React.ReactNode; label: string; hint: string; onClick(): void; show: boolean;
  variant?: 'ghost' | 'outline'; danger?: boolean; disabled?: boolean; className?: string;
}) {
  return (
    <Button variant={variant} disabled={disabled} title={hint} aria-label={label} onClick={onClick}
      className={cn(variant === 'outline' ? TB_OUTLINE_CLS : TB_CLS,
        !show && 'px-2.5 has-[>svg]:px-2.5',
        danger && 'text-destructive hover:bg-destructive/10 hover:text-destructive', className)}>
      {icon}{show && <span className="@max-[640px]:hidden">{label}</span>}
    </Button>
  );
}

function Row({ r, selected, hidden, onCheck, onMouseDown, onClick, onDouble, onContextMenu, onDragStart, onDragEnd }: {
  r: ArchiveEntry; selected: boolean; hidden: Set<ColKey>;
  onCheck(): void;
  onMouseDown(e: React.MouseEvent): void;
  onClick(e: React.MouseEvent): void;
  onDouble(): void;
  onContextMenu(e: React.MouseEvent): void;
  onDragStart(e: React.DragEvent): void;
  onDragEnd(): void;
}) {
  return (
    <div
      className={cn(
        LIST_GRID,
        'row group h-8 cursor-default',
        selected ? 'sel bg-primary/[.13] hover:bg-primary/[.13] active:bg-primary/20 shadow-[inset_0_0_0_1px_var(--ring)]' : 'hover:bg-accent active:bg-[var(--bg-active)]',
      )}
      data-path={r.path}
      title={r.path}
      draggable={!r.isDir}
      onClick={onClick}
      onMouseDown={onMouseDown}
      onDoubleClick={onDouble}
      onContextMenu={onContextMenu}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <label className="ck-box flex items-center justify-center" onClick={(e) => { e.stopPropagation(); onCheck(); }}>
        <input type="checkbox" checked={selected} readOnly className={CK_CLS} />
      </label>
      <div className="name flex min-w-0 items-center gap-[9px] pl-1">
        <EntryGlyph entry={r} size={18} />
        <span className="truncate" title={r.path}>{r.name}</span>
      </div>
      {isHiddenCol(hidden, 'type') ? <span aria-hidden /> : <div className="type truncate px-1.5 text-[12.5px] tabular-nums text-muted-foreground">{typeLabel(r)}</div>}
      {isHiddenCol(hidden, 'size') ? <span aria-hidden /> : <div className="size truncate px-1.5 text-[12.5px] tabular-nums text-secondary-foreground">
        {r.isDir ? '' : fmtBytes(r.size)}
      </div>}
      {isHiddenCol(hidden, 'packed') ? <span aria-hidden /> : <div className="packed truncate px-1.5 text-[12.5px] tabular-nums text-muted-foreground">
        {r.isDir ? '' : r.packed ? fmtBytes(r.packed) : '—'}
      </div>}
      {isHiddenCol(hidden, 'time') ? <span aria-hidden /> : <div className="time truncate px-1.5 text-[12.5px] tabular-nums text-secondary-foreground">{r.mtime}</div>}
      <span aria-hidden />
    </div>
  );
}

/** 目录树节点(path 为带尾斜杠的前缀,根为 '') */
interface TreeDir { name: string; path: string; kids: TreeDir[] }

function typeLabel(e: ArchiveEntry): string {
  if (e.isDir) return '文件夹';
  const m = e.name.match(/\.([A-Za-z0-9]{1,6})$/);
  return m ? `${m[1].toUpperCase()} 文件` : '文件';
}
