/**
 * 顶栏一体式多标签栏 — 直接嵌入 42px 窗口标题栏底部边缘,
 * 激活标签与下方纯白工作区无缝贯通,消除传统双层顶栏的高度浪费。
 */
import { useState } from 'react';
import { IconAdd, IconArchive, IconClose, IconFolder } from './icons';
import { basename } from '../lib/format';
import { ContextMenu } from './ui';
import { cn } from '@/lib/utils';

export interface TabItem { id: string; archive: string; dir?: string }

export default function TabBar({ tabs, activeId, onSelect, onClose, onNew, onNewFolder }: {
  tabs: TabItem[];
  activeId: string | null;
  onSelect(id: string): void;
  onClose(id: string): void;
  onNew(): void;
  onNewFolder?(): void;
}) {
  const [addMenu, setAddMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div className="app-nodrag flex h-full min-w-0 items-end gap-1 pt-1.5">
      <div className="flex h-full min-w-0 items-end gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((t) => {
          const on = t.id === activeId;
          return (
            <div
              key={t.id}
              className={cn(
                'group/tab relative flex h-[34px] max-w-[200px] min-w-[104px] shrink-0 cursor-pointer items-center gap-2 select-none rounded-t-[9px] pl-3 pr-1.5 text-[12.5px] transition-colors duration-120',
                on
                  ? 'bg-background font-semibold text-foreground shadow-[0_-1px_0_var(--border)]'
                  : 'text-muted-foreground hover:bg-background/55 hover:text-foreground',
              )}
              title={t.archive || t.dir}
              onClick={() => onSelect(t.id)}
              onAuxClick={(e) => { if (e.button === 1) onClose(t.id); }}
            >
              {t.dir
                ? <IconFolder className={cn('size-[14px] shrink-0', on ? 'text-[color:var(--fx-folder)]' : 'text-muted-foreground')} />
                : <IconArchive className={cn('size-[14px] shrink-0', on ? 'text-primary-text' : 'text-muted-foreground')} />}
              <span className="min-w-0 flex-1 truncate">{basename(t.archive || t.dir || '')}</span>
              <button
                type="button"
                aria-label="关闭标签"
                title="关闭标签 (Ctrl+W)"
                onClick={(e) => { e.stopPropagation(); onClose(t.id); }}
                className={cn(
                  'grid size-[18px] shrink-0 place-items-center rounded-md text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground',
                  on ? 'opacity-80 hover:opacity-100' : 'opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100',
                )}
              >
                <IconClose className="size-[11px]" />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        aria-label="新建标签"
        title="新建标签 (Ctrl+T)"
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setAddMenu({ x: r.left, y: r.bottom + 4 });
        }}
        className="mb-[3px] grid size-[28px] shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <IconAdd className="size-[14px]" />
      </button>
      {addMenu && (
        <ContextMenu
          x={addMenu.x}
          y={addMenu.y}
          onClose={() => setAddMenu(null)}
          items={[
            { label: '打开压缩包…', icon: <IconArchive />, onClick: onNew },
            ...(onNewFolder ? [{ label: '打开文件夹…', icon: <IconFolder />, onClick: onNewFolder }] : []),
          ]}
        />
      )}
    </div>
  );
}
