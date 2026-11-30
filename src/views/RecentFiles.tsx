/**
 * 最近文件页 — 干净列表,无冗余说明副标题
 */
import { useEffect, useState } from 'react';
import FileGlyph from '../components/FileGlyph';
import { ContextMenu, EmptyState, useToast } from '../components/ui';
import { IconFolderOpen, IconReveal, IconCopy, IconDelete, IconZap, IconClock } from '../components/icons';
import { basename, parentDir, fmtBytes } from '../lib/format';
import { splitStemExt } from './Home';
import { cn } from '@/lib/utils';

export default function RecentFiles({ recents, onOpen, onQuickExtract, onRemoveRecent }: {
  recents: string[];
  onOpen(p: string): void;
  onQuickExtract(p: string): void;
  onRemoveRecent(p: string): void;
}) {
  const toast = useToast();
  const [sizes, setSizes] = useState(new Map<string, number>());
  const [alive, setAlive] = useState<Set<string>>(new Set());
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; path: string } | null>(null);

  useEffect(() => {
    void (async () => {
      const okSet = new Set<string>();
      const sizeMap = new Map<string, number>();
      await Promise.all(recents.map(async (p) => {
        if (!(await window.tz.exists(p))) return;
        okSet.add(p);
        const s = await window.tz.totalSize([p]);
        if (s.ok) sizeMap.set(p, s.data);
      }));
      setSizes(sizeMap);
      setAlive(okSet);
    })();
  }, [recents]);

  return (
    <div className="min-h-0 flex-1 overflow-auto px-8 pt-6 pb-10">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-[19px] font-bold tracking-[-.01em]">最近文件</h1>
        {recents.length > 0 && (
          <span className="text-[12px] tabular-nums text-muted-foreground">{recents.length} 项</span>
        )}
      </div>

      {recents.length === 0 ? (
        <EmptyState icon={<IconClock />} title="暂无最近文件" />
      ) : (
        <div className="flex flex-col gap-0.5">
          {recents.map((p) => {
            const ok = alive.has(p);
            const { stem, ext } = splitStemExt(basename(p));
            return (
              <div
                key={p}
                className={cn(
                  'group grid h-12 cursor-pointer grid-cols-[minmax(200px,1.4fr)_minmax(140px,1fr)_92px_64px] items-center gap-3 rounded-[9px] px-2.5 transition-colors hover:bg-muted/70 active:bg-[var(--bg-active)]',
                  !ok && 'cursor-default opacity-50',
                )}
                title={p}
                onClick={() => ok && onOpen(p)}
                onContextMenu={(e) => { e.preventDefault(); setRowMenu({ x: e.clientX, y: e.clientY, path: p }); }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileGlyph name={basename(p)} isDir={false} size={20} />
                  <span className="truncate text-[14px] font-medium text-foreground">{stem}</span>
                  {ext && <span className="shrink-0 font-mono text-[12px] font-semibold text-primary-text">{ext}</span>}
                </div>
                <span className="truncate font-mono text-[12px] text-muted-foreground">{parentDir(p)}</span>
                <span className="text-right text-[12px] tabular-nums text-muted-foreground">
                  {ok ? fmtBytes(sizes.get(p) ?? 0) : '已移除'}
                </span>
                <span className="flex justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  {ok && (
                    <>
                      <button
                        type="button"
                        title="智能解压"
                        aria-label="智能解压"
                        onClick={(e) => { e.stopPropagation(); onQuickExtract(p); }}
                        className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-[var(--bg-active)] hover:text-primary-text"
                      >
                        <IconZap className="size-[14px]" />
                      </button>
                      <button
                        type="button"
                        title="打开所在文件夹"
                        aria-label="定位"
                        onClick={(e) => { e.stopPropagation(); void window.tz.revealInExplorer(p); }}
                        className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-[var(--bg-active)] hover:text-foreground"
                      >
                        <IconReveal className="size-[14px]" />
                      </button>
                    </>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {rowMenu && (() => {
        const p = rowMenu.path;
        const ok = alive.has(p);
        const close = () => setRowMenu(null);
        return (
          <ContextMenu
            x={rowMenu.x}
            y={rowMenu.y}
            onClose={close}
            items={[
              { label: '打开', icon: <IconFolderOpen />, disabled: !ok, onClick: () => { close(); onOpen(p); } },
              { label: '智能解压', icon: <IconZap />, disabled: !ok, onClick: () => { close(); onQuickExtract(p); } },
              { label: '打开文件位置', icon: <IconReveal />, disabled: !ok, onClick: () => { close(); void window.tz.revealInExplorer(p); } },
              { label: '复制路径', icon: <IconCopy />, onClick: () => { close(); void navigator.clipboard.writeText(p).then(() => toast('已复制路径')).catch(() => toast('复制失败', 'err')); } },
              { sep: true, label: '' },
              { label: '移除记录', icon: <IconDelete />, danger: true, onClick: () => { close(); onRemoveRecent(p); } },
            ]}
          />
        );
      })()}
    </div>
  );
}
