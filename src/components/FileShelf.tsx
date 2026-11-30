/**
 * 文件盒 (Shelf) — 复刻 ArcZip 文件盒:
 * 随时收集磁盘各处文件或跨多个压缩包的内部条目,攒齐后一键打包压缩或批量提取。
 * 默认纯图标操作(跟随设置 .btn-lbl),零冗余说明书。
 */
import { useState } from 'react';
import type { ShelfItem } from '@shared/types';
import FileGlyph from './FileGlyph';
import { IconAdd, IconArchive, IconClose, IconDelete, IconExtract, IconTray } from './icons';
import { basename, fmtBytes } from '../lib/format';
import { useToast } from './ui';
import { cn } from '@/lib/utils';

export default function FileShelf({
  open,
  items,
  onClose,
  onAddFiles,
  onRemove,
  onClear,
  onCompressAll,
  onExtractAll,
}: {
  open: boolean;
  items: ShelfItem[];
  onClose(): void;
  onAddFiles(paths: string[]): void;
  onRemove(id: string): void;
  onClear(): void;
  onCompressAll(): Promise<void>;
  onExtractAll(): Promise<void>;
}) {
  const toast = useToast();
  const [dropOver, setDropOver] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const pickMore = async () => {
    const r = await window.tz.pickFiles();
    if (r.ok && r.data.length) onAddFiles(r.data);
  };

  const runAction = async (fn: () => Promise<void>) => {
    if (busy || !items.length) return;
    setBusy(true);
    try { await fn(); } catch (e) { toast((e as Error).message || '操作失败', 'err'); } finally { setBusy(false); }
  };

  return (
    <aside
      onDragOver={(e) => { e.preventDefault(); setDropOver(true); }}
      onDragLeave={() => setDropOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDropOver(false);
        const paths = Array.from(e.dataTransfer.files).map((f) => window.tz.pathForFile(f)).filter(Boolean);
        if (paths.length) onAddFiles(paths);
      }}
      className={cn(
        'fixed right-3 bottom-3 top-[46px] z-60 flex w-[308px] flex-col overflow-hidden rounded-[14px] border border-border bg-popover/96 text-popover-foreground shadow-[0_20px_50px_rgba(18,16,38,.18)] backdrop-blur-xl',
        dropOver && 'ring-2 ring-primary',
      )}
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border/70 px-3.5">
        <span className="grid size-6 place-items-center rounded-md bg-primary/12 text-primary-text">
          <IconTray className="size-3.5" />
        </span>
        <b className="text-[13.5px] font-semibold text-foreground">文件盒</b>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground">
          {items.length}
        </span>
        <div className="ml-auto flex items-center gap-0.5">
          <button
            type="button"
            title="添加本地文件"
            aria-label="添加"
            onClick={() => void pickMore()}
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <IconAdd className="size-4" />
          </button>
          {items.length > 0 && (
            <button
              type="button"
              title="清空文件盒"
              aria-label="清空"
              onClick={onClear}
              className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
            >
              <IconDelete className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            title="收起 (Ctrl+Shift+B)"
            aria-label="关闭"
            onClick={onClose}
            className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <IconClose className="size-3.5" />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto p-2">
        {items.length === 0 ? (
          <button
            type="button"
            onClick={() => void pickMore()}
            className="flex h-full min-h-[160px] w-full flex-col items-center justify-center gap-2 rounded-[10px] border border-dashed border-border/80 bg-muted/30 text-muted-foreground transition-colors hover:border-primary/45 hover:text-foreground"
          >
            <IconTray className="size-7 opacity-60" />
            <span className="text-[12.5px] font-medium">拖入或点击收集文件</span>
          </button>
        ) : (
          <div className="flex flex-col gap-1">
            {items.map((it) => (
              <div
                key={it.id}
                title={it.archive ? `${basename(it.archive)} / ${it.path}` : it.path}
                className="group flex items-center gap-2.5 rounded-[9px] px-2 py-1.5 transition-colors hover:bg-muted/70"
              >
                <FileGlyph name={it.name} isDir={!!it.isDir} size={20} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-medium text-foreground">{it.name}</div>
                  <div className="flex items-center gap-1.5 truncate font-mono text-[10.5px] text-muted-foreground">
                    <span>{it.archive ? basename(it.archive) : '本地'}</span>
                    {it.size != null && it.size > 0 && <span>· {fmtBytes(it.size)}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  title="移出文件盒"
                  aria-label="移出"
                  onClick={() => onRemove(it.id)}
                  className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-background hover:text-destructive group-hover:opacity-100"
                >
                  <IconClose className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <footer className="flex items-center gap-2 border-t border-border/70 bg-muted/35 p-2.5">
        <button
          type="button"
          disabled={!items.length || busy}
          title="将文件盒全部条目打包压缩"
          onClick={() => void runAction(onCompressAll)}
          className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground shadow-xs transition-opacity hover:opacity-92 disabled:opacity-45"
        >
          <IconArchive className="size-3.5" />
          <span>打包压缩</span>
        </button>
        <button
          type="button"
          disabled={!items.length || busy}
          title="批量提取到指定文件夹"
          aria-label="提取到"
          onClick={() => void runAction(onExtractAll)}
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-background px-2.5 text-[12.5px] font-medium text-foreground ring-1 ring-border transition-colors hover:bg-accent disabled:opacity-45"
        >
          <IconExtract className="size-3.5" />
          <span className="btn-lbl">提取到…</span>
        </button>
      </footer>
    </aside>
  );
}
