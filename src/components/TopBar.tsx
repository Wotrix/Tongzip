/**
 * 窗口顶栏 — 承载拖拽区、浏览态内嵌多标签栏、任务铃铛与原生窗口控制。
 * 侧栏隐藏时左侧自动补上原版 AppLogo 锚点。
 */
import { useState } from 'react';
import TaskCenter from './TaskCenter';
import TabBar, { type TabItem } from './TabBar';
import { IconMin, IconMax, IconClose, IconBell } from './icons';
import AppLogo from './AppLogo';
import { useTaskHub } from './ui';
import { cn } from '@/lib/utils';

export default function TopBar({
  archiveLabel = null,
  showBrandLogo = false,
  tabs,
  activeTabId = null,
  onSelectTab,
  onCloseTab,
  onNewTab,
  onNewFolderTab,
  openArchive,
}: {
  archiveLabel?: string | null;
  showBrandLogo?: boolean;
  tabs?: TabItem[];
  activeTabId?: string | null;
  onSelectTab?: (id: string) => void;
  onCloseTab?: (id: string) => void;
  onNewTab?: () => void;
  onNewFolderTab?: () => void;
  openArchive?: (path: string) => void;
}) {
  const { jobs } = useTaskHub();
  const running = jobs.filter((j) => j.status === 'running').length;
  const [tcOpen, setTcOpen] = useState(false);
  const hasTabs = !!(tabs && tabs.length > 0 && onSelectTab && onCloseTab && onNewTab);

  return (
    <header className="app-drag chrome-blur relative flex h-[40px] shrink-0 items-center pl-2">
      <div className="flex h-full min-w-0 flex-1 items-center gap-2">
        {(showBrandLogo || (archiveLabel && !hasTabs)) && (
          <span className="flex shrink-0 items-center pl-1.5">
            <AppLogo className="size-[22px]" />
          </span>
        )}
        {hasTabs ? (
          <TabBar
            tabs={tabs!}
            activeId={activeTabId}
            onSelect={onSelectTab!}
            onClose={onCloseTab!}
            onNew={onNewTab!}
            onNewFolder={onNewFolderTab}
          />
        ) : archiveLabel ? (
          <span className="truncate text-[13px] font-semibold text-foreground" title={archiveLabel}>
            {archiveLabel}
          </span>
        ) : null}
      </div>

      <div className="app-nodrag ml-auto flex h-full shrink-0 items-center gap-0.5 pl-3">
        <button
          type="button"
          aria-label="任务队列"
          title="任务队列"
          onClick={() => setTcOpen((v) => !v)}
          className={cn(
            'relative inline-flex size-[32px] items-center justify-center rounded-md',
            'text-muted-foreground transition-colors',
            'hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]',
            tcOpen && 'bg-primary/12 text-primary-text hover:bg-primary/12 active:bg-primary/20',
          )}
        >
          <BellGlyph running={running > 0} />
          {running > 0 && (
            <span className="absolute right-[3px] top-[3px] min-w-[15px] rounded-full bg-primary px-1 text-center text-[10px] font-bold leading-[15px] text-primary-foreground ring-2 ring-[var(--panel)]">
              {running}
            </span>
          )}
        </button>
        <span className="w-1" />
        <button type="button" aria-label="最小化" className="app-nodrag inline-flex h-[40px] w-[44px] items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" title="最小化" onClick={() => window.tz.winMinimize()}><IconMin className="size-3.5" /></button>
        <button type="button" aria-label="最大化" className="app-nodrag inline-flex h-[40px] w-[44px] items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" title="最大化 / 还原" onClick={() => window.tz.winMaximize()}><IconMax className="size-3.5" /></button>
        <button type="button" aria-label="关闭" className="app-nodrag inline-flex h-[40px] w-[44px] items-center justify-center text-muted-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground" title="关闭" onClick={() => window.tz.winClose()}><IconClose className="size-3.5" /></button>
      </div>

      {tcOpen && <TaskCenter onClose={() => setTcOpen(false)} openArchive={openArchive} />}
    </header>
  );
}

function BellGlyph({ running }: { running: boolean }) {
  return (
    <span style={running ? { animation: 'tcbreathe 1.6s ease-in-out infinite', display: 'inline-flex' } : { display: 'inline-flex' }}>
      <IconBell className="size-[16px]" />
      <style>{`@keyframes tcbreathe { 0%,100%{opacity:1} 50%{opacity:.55} }`}</style>
    </span>
  );
}
