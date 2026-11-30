/**
 * 左侧导航栏 — shadcn 风:顶部品牌图标 · 主导航(active 染 primary 圆角 pill)· 底部品牌名+版本号
 * 折叠态:宽/内边距/右边框一并过渡归零(注意 border 宽度计入 computed width,必须显式归零)
 * 宽度可自由拖动(SB_MIN–SB_MAX,双击手柄回默认 SB_DEFAULT 220):
 *   拖动中本地 dragW 每帧跟手(实时变宽,越界走橡皮筋阻尼,不撞墙卡死),松手才 onResize 持久化
 * 拖到接近竖条(松手 <SB_MIN=76px)才收起为 36px 竖条(collapsed):可点按唤回,
 *   也可从竖条手柄继续拖——拖程中实时预览面板宽度,拖过 96px 即拉回完整侧栏;
 *   76–132 之间的窄宽度允许停住(标签自然截断),不再一刀切收起
 * 手柄:12px 隐形命中区(cursor-col-resize),平时无线(扁平无描边),仅拖拽中显品牌色细线作反馈
 */
import { useRef, useState } from 'react';
import { IconHome, IconClock, IconArchive, IconTasks, IconSettings, IconFolderOpen, IconChevronRight, IconSidebar, IconTray } from './icons';
import AppLogo from './AppLogo';
import { PanelHandle, usePanelDrag } from './ui';
import { cn } from '@/lib/utils';
import { version as appVersion } from '../../package.json';

export type View = 'home' | 'recent' | 'archives' | 'tasks' | 'settings' | 'browse';

const NAV: { v: View; label: string; icon: typeof IconHome }[] = [
  { v: 'home', label: '首页', icon: IconHome },
  { v: 'recent', label: '最近文件', icon: IconClock },
  { v: 'archives', label: '我的压缩包', icon: IconArchive },
  { v: 'tasks', label: '任务中心', icon: IconTasks },
  { v: 'settings', label: '设置', icon: IconSettings },
];

/** 可拖宽度:默认/双击复位值按设计规档取 220;持久化下限(也即收起判定线:拖到贴近竖条才收起)、上限给足自由拖的空间 */
export const SB_DEFAULT = 220;
export const SB_MIN = 76;
export const SB_MAX = 480;
/** 收起态竖条宽 */
const RAIL_W = 36;
/** 从竖条往回拖时,预览为完整面板的宽度门槛(低于此只显示竖条) */
const PULL_BACK_W = 96;

const clampW = (w: number) => Math.min(SB_MAX, Math.max(SB_MIN, Math.round(w) || SB_MIN));

export default function Sidebar({
  view, onNav, runningCount, activeArchive, hidden = false, collapsed = false, onExpand, width = SB_DEFAULT, onResize, onCollapse,
  shelfCount = 0, shelfOpen = false, onToggleShelf, onDropShelf,
}: {
  view: View;
  onNav: (v: View) => void;
  runningCount: number;
  activeArchive: string | null;
  hidden?: boolean;
  collapsed?: boolean;
  onExpand?: () => void;
  width?: number;
  onResize?: (w: number) => void;
  onCollapse?: () => void;
  shelfCount?: number;
  shelfOpen?: boolean;
  onToggleShelf?: () => void;
  onDropShelf?: (paths: string[]) => void;
}) {
  const [shelfOver, setShelfOver] = useState(false);
  /* 拖动中的实时宽度:null=未拖,用 props.width 单一真相;
     window 级监听(见 usePanelDrag)保证竖条→面板分支切换时手势不断,拖程中宽度实时跟手 */
  const fromRail = useRef(false); // 竖条手柄起拖:基准宽=36;面板手柄:基准宽=当前持久宽
  const { dragW, start } = usePanelDrag({
    min: RAIL_W,
    max: SB_MAX,
    base: () => (fromRail.current ? RAIL_W : width),
    commit: (w) => {
      fromRail.current = false;
      /* 拖到最小不弹回原形:低于阈值直接收起为竖条 */
      if (w < SB_MIN) { if (!collapsed) onCollapse?.(); return; }
      if (collapsed) onExpand?.(); // 从竖条拖回:先展开再落地新宽
      onResize?.(clampW(w));
    },
  });
  const dragging = dragW !== null;
  const shownW = dragW ?? width;
  const startPanel = (e: React.PointerEvent) => { if (hidden) return; fromRail.current = false; start(e); };
  const startRail = (e: React.PointerEvent) => { fromRail.current = true; start(e); };
  /* 统一为单个 nav:宽度在「面板 ↔ 36px 竖条」间走同一条 transition,收起/展开顺滑滑动;
     窄于预览门槛(且收起态)时内容淡出、居中显出展开把手 */
  const targetW = dragging ? shownW : collapsed ? RAIL_W : width;
  const w = hidden ? 0 : targetW;
  const showRail = collapsed && (dragging ? shownW < PULL_BACK_W : true);
  const fade = (hidden || showRail) && 'pointer-events-none opacity-0';
  return (
    <nav
      className={cn(
        /* 不画右边框:与右侧内容区只靠底色差异分界(--bg-sidebar vs --panel),
           这样右列左上角的圆角弧线才不会与一条竖线打架,整体更融合。 */
        'relative flex shrink-0 flex-col gap-2.5 overflow-hidden chrome-glass',
        'px-2 pt-2.5 pb-2',
        /* 拖动中关过渡让手柄实时跟手;收起/展开/双击复位走丝滑宽度过渡(crisp easeOutQuint) */
        !dragging && 'transition-[width,padding] duration-[240ms] ease-[var(--ease-brand)] motion-reduce:transition-none',
        dragging && 'select-none',
        hidden && 'px-0',
      )}
      style={{ width: w }}
    >
      {/* 右缘拖宽手柄:竖条态起拖基准=36,面板态=当前宽;双击:竖条展开、面板复位默认 */}
      <PanelHandle onPointerDown={showRail ? startRail : startPanel} live={dragging}
        onDoubleClick={() => (collapsed ? onExpand?.() : onResize?.(SB_DEFAULT))} />
      {/* 竖条展开把手:绝对居中,仅 showRail 时淡入可点 */}
      <button type="button" onClick={() => onExpand?.()} title="展开侧边栏 (Alt+B)"
        className={cn('absolute left-1/2 top-1.5 z-10 grid size-6 -translate-x-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]',
          showRail ? 'opacity-100' : 'pointer-events-none opacity-0')}>
        <IconChevronRight className="size-[15px]" />
      </button>
      {/* 品牌图标置顶:logo 悬停切换为「侧边栏」图标,点击即收起;名称与版本号移至侧栏底部 */}
      <div className={cn('px-1.5 pt-0.5 pb-1 transition-opacity duration-150', fade)}>
        <button type="button" onClick={() => onCollapse?.()} onDoubleClick={() => onNav('home')}
          title="收起侧边栏"
          className="group relative grid size-[32px] place-items-center rounded-[9px]">
          <AppLogo className="size-[32px] group-hover:opacity-0" />
          <IconSidebar className="absolute size-[17px] text-muted-foreground opacity-0 group-hover:opacity-100" />
        </button>
      </div>

      <div className={cn('flex min-h-0 flex-1 flex-col gap-0.5 overflow-auto transition-opacity duration-150', fade)}>
        {NAV.map(({ v, label, icon: Ico }) => (
          <button key={v} onClick={() => onNav(v)}
            className={cn(
              'flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[14px]',
              'text-foreground transition-colors hover:bg-accent active:bg-[var(--bg-active)]',
              view === v && 'relative bg-primary/[.12] font-semibold text-foreground shadow-[var(--shadow-nav)] hover:bg-primary/[.12] active:bg-primary/20 before:absolute before:left-0 before:top-1/2 before:h-4 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-primary',
            )}>
            <Ico className="size-[17px] shrink-0" />
            <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{label}</span>
            {v === 'tasks' && runningCount > 0 && (
              <em className="ml-auto min-w-[17px] rounded-full bg-primary px-[5px] text-center text-[11px] font-bold not-italic leading-[17px] text-primary-foreground">
                {runningCount}
              </em>
            )}
          </button>
        ))}
        {activeArchive && view !== 'browse' && (
          <button className={cn(
            'mt-1.5 flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13px]',
            'text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]',
          )} onClick={() => onNav('browse')} title={activeArchive}>
            <IconFolderOpen className="size-[17px] shrink-0" />
            <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">回到「{activeArchive.replace(/\.\w+$/, '')}」</span>
          </button>
        )}

        {onToggleShelf && (
          <button
            type="button"
            onClick={onToggleShelf}
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setShelfOver(true); }}
            onDragLeave={() => setShelfOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setShelfOver(false);
              const files = Array.from(e.dataTransfer.files).map((f) => window.tz.pathForFile(f)).filter(Boolean);
              if (files.length) onDropShelf?.(files);
            }}
            title="文件盒 (Ctrl+Shift+B) · 支持拖入收集"
            className={cn(
              'mt-auto flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13.5px] transition-colors',
              shelfOpen ? 'bg-primary/[.12] font-semibold text-primary-text' : 'text-secondary-foreground hover:bg-accent hover:text-foreground',
              shelfOver && 'bg-primary/18 text-primary-text ring-1.5 ring-primary',
            )}
          >
            <IconTray className="size-[17px] shrink-0" />
            <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">文件盒</span>
            {shelfCount > 0 && (
              <em className="ml-auto min-w-[17px] rounded-full bg-primary px-[5px] text-center text-[11px] font-bold not-italic leading-[17px] text-primary-foreground">
                {shelfCount}
              </em>
            )}
          </button>
        )}
      </div>

      {/* 品牌名称与版本号:置于侧栏底部(图标仍在顶部) */}
      <div className={cn('shrink-0 px-1.5 pb-0.5 transition-opacity duration-150', fade)}>
        <div className="px-0.5">
          <b className="block text-[15px] font-bold leading-tight tracking-[.01em] text-foreground">TongZip</b>
          <span className="mt-[3px] block text-[11px] tracking-[.06em] text-muted-foreground">v{appVersion}</span>
        </div>
      </div>
    </nav>
  );
}
