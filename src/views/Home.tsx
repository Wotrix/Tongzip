/**
 * Home 首页 — 分体主次动作条 + 无框双流工作区(最近归档 / 实时任务)
 * 零口号、零虚线教学框,空间主次与图标语义自解释。
 */
import { useEffect, useState } from 'react';
import {
  IconArchive, IconExtract, IconFolderOpen, IconFolder, IconOpen,
  IconClock, IconReveal, IconCopy, IconDelete, IconChevronRight, IconZap, IconUnlock,
} from '../components/icons';
import FileGlyph from '../components/FileGlyph';
import { ContextMenu, EmptyState, useTaskHub, useToast } from '../components/ui';
import { RunningCard, HistoryRow } from '../components/TaskCenter';
import { basename, fmtBytes, parentDir } from '../lib/format';
import { cn } from '@/lib/utils';

export function splitStemExt(filename: string): { stem: string; ext: string } {
  const tarMatch = filename.match(/^(.*?)(\.tar\.(?:gz|bz2|xz|zst))$/i);
  if (tarMatch && tarMatch[1]) return { stem: tarMatch[1], ext: tarMatch[2].toLowerCase() };
  const dot = filename.lastIndexOf('.');
  if (dot > 0) return { stem: filename.slice(0, dot), ext: filename.slice(dot).toLowerCase() };
  return { stem: filename, ext: '' };
}

export default function Home({
  recents,
  onOpen,
  onCompress,
  onCompressFolder,
  onNewArchive,
  onExtract,
  onQuickExtract,
  onOpenPick,
  onSeeAllTasks,
  onSeeRecent,
  onRemoveRecent,
}: {
  recents: string[];
  onOpen(p: string): void;
  onCompress(): void;
  onCompressFolder(): void;
  onNewArchive(): void;
  onExtract(): void;
  onQuickExtract(p: string): void;
  onOpenPick(): void;
  onSeeAllTasks(): void;
  onSeeRecent(): void;
  onRemoveRecent(p: string): void;
}) {
  const { jobs, history } = useTaskHub();
  const toast = useToast();
  const [alive, setAlive] = useState<Set<string>>(new Set());
  const [sizes, setSizes] = useState(new Map<string, number>());
  const [unlocked, setUnlocked] = useState<Set<string>>(new Set());
  const [show, setShow] = useState({ recentOpen: true, recentTasks: true });
  const [pickMenu, setPickMenu] = useState<{ x: number; y: number } | null>(null);
  const [recentMenu, setRecentMenu] = useState<{ x: number; y: number; path: string } | null>(null);

  useEffect(() => {
    void window.tz.getSettings().then((v) => setShow({ recentOpen: v.showRecentOpen, recentTasks: v.showRecentTasks }));
  }, []);

  useEffect(() => {
    void (async () => {
      const rows = await Promise.all(recents.map(async (p) => {
        if (!(await window.tz.exists(p))) return null;
        const [s, pw] = await Promise.all([
          window.tz.totalSize([p]),
          window.tz.pwbookFind?.(p).catch(() => null),
        ]);
        return { p, size: s.ok ? s.data : 0, hasPw: !!(pw?.ok && pw.data) };
      }));
      const okSet = new Set<string>();
      const sizeMap = new Map<string, number>();
      const pwSet = new Set<string>();
      for (const r of rows) {
        if (!r) continue;
        okSet.add(r.p);
        sizeMap.set(r.p, r.size);
        if (r.hasPw) pwSet.add(r.p);
      }
      setAlive(okSet);
      setSizes(sizeMap);
      setUnlocked(pwSet);
    })();
  }, [recents]);

  const recentTasks = jobs.filter((j) => j.status === 'running').slice(0, 3);
  const doneTasks = history.slice(0, Math.max(0, 4 - recentTasks.length));
  const bothHidden = !show.recentOpen && !show.recentTasks;
  const single = show.recentOpen !== show.recentTasks;

  return (
    <div className={cn('min-h-0 flex-1 overflow-auto bg-background px-9 pt-8 pb-8 flex flex-col', bothHidden && 'justify-center')}>
      <div className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col gap-7">
        {/* 主次动作条:左侧分体主动作(选文件新建 / 右格直接压文件夹) + 解压 + 打开 */}
        <div className="grid grid-cols-[1.32fr_1fr_1fr] gap-3">
          <div className="flex h-[68px] items-stretch overflow-hidden rounded-[12px] bg-primary/[.09]">
            <button
              type="button"
              onClick={onCompress}
              onContextMenu={(e) => {
                e.preventDefault();
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setPickMenu({ x: r.left + 16, y: r.bottom + 4 });
              }}
              title="选择文件新建压缩包 (Ctrl+N)"
              className="flex flex-1 items-center gap-3.5 px-4.5 text-left transition-colors hover:bg-primary/[.14]"
            >
              <span className="grid size-[38px] shrink-0 place-items-center rounded-[10px] bg-primary text-primary-foreground shadow-[0_4px_12px_-4px_color-mix(in_srgb,var(--primary)_45%,transparent)]">
                <IconArchive className="size-[19px]" />
              </span>
              <span className="text-[15px] font-semibold text-foreground">新建压缩</span>
            </button>
            <button
              type="button"
              onClick={onCompressFolder}
              title="选择整个文件夹直接压缩"
              aria-label="压缩文件夹"
              className="inline-flex min-w-[52px] items-center justify-center gap-1.5 border-l border-primary/15 px-3.5 text-[13px] font-semibold text-primary-text transition-colors hover:bg-primary/[.15]"
            >
              <IconFolder className="size-[17px]" />
              <span className="btn-lbl">文件夹</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onExtract}
            title="选择压缩包解压"
            className="flex h-[68px] items-center gap-3.5 rounded-[12px] bg-muted/65 px-4.5 text-left transition-colors hover:bg-accent"
          >
            <span className="grid size-[38px] shrink-0 place-items-center rounded-[10px] bg-background text-primary-text shadow-[0_1px_2px_rgba(0,0,0,.04)]">
              <IconExtract className="size-[19px]" />
            </span>
            <span className="text-[15px] font-semibold text-foreground">解压</span>
          </button>

          <button
            type="button"
            onClick={onOpenPick}
            title="打开并浏览压缩包 (Ctrl+T)"
            className="flex h-[68px] items-center gap-3.5 rounded-[12px] bg-muted/65 px-4.5 text-left transition-colors hover:bg-accent"
          >
            <span className="grid size-[38px] shrink-0 place-items-center rounded-[10px] bg-background text-primary-text shadow-[0_1px_2px_rgba(0,0,0,.04)]">
              <IconOpen className="size-[18px]" />
            </span>
            <span className="text-[15px] font-semibold text-foreground">打开</span>
          </button>
        </div>

        {(show.recentOpen || show.recentTasks) && (
          <div className={cn('grid flex-1 min-h-0 gap-9', single ? 'grid-cols-1' : 'grid-cols-[1.24fr_1fr]')}>
            {show.recentOpen && (
              <section className="flex min-w-0 flex-col">
                <header className="mb-1.5 flex items-center justify-between border-b border-border/70 pb-2.5">
                  <h2 className="text-[13px] font-semibold text-secondary-foreground">最近</h2>
                  <button
                    type="button"
                    title="全部最近文件"
                    aria-label="全部最近文件"
                    onClick={onSeeRecent}
                    className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <IconChevronRight className="size-4" />
                  </button>
                </header>
                {recents.length === 0 ? (
                  <EmptyState compact icon={<IconClock />} title="暂无记录" />
                ) : (
                  <div className="flex flex-col gap-0.5">
                    {recents.slice(0, 6).map((p) => {
                      const ok = alive.has(p);
                      const { stem, ext } = splitStemExt(basename(p));
                      return (
                        <div
                          key={p}
                          className={cn(
                            'group flex h-[46px] cursor-pointer items-center gap-2.5 rounded-[9px] px-2 transition-colors hover:bg-muted/70 active:bg-[var(--bg-active)]',
                            !ok && 'cursor-default opacity-50',
                          )}
                          title={`${p}\n${parentDir(p)}`}
                          onClick={() => ok && onOpen(p)}
                          onContextMenu={(e) => { e.preventDefault(); setRecentMenu({ x: e.clientX, y: e.clientY, path: p }); }}
                        >
                          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted/70 group-hover:bg-background">
                            <FileGlyph name={basename(p)} isDir={false} size={18} />
                          </span>
                          <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
                            <span className="truncate text-[14px] font-medium text-foreground">{stem}</span>
                            {ext && <span className="shrink-0 font-mono text-[12px] font-semibold text-primary-text">{ext}</span>}
                            {unlocked.has(p) && (
                              <span className="inline-flex shrink-0 self-center text-[color:var(--ok-ink)]" title="已存密码本">
                                <IconUnlock className="size-3.5" />
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">
                            {ok ? fmtBytes(sizes.get(p) ?? 0) : '已移除'}
                          </span>
                          {ok && (
                            <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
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
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {show.recentTasks && (
              <section className="flex min-w-0 flex-col">
                <header className="mb-1.5 flex items-center justify-between border-b border-border/70 pb-2.5">
                  <h2 className="text-[13px] font-semibold text-secondary-foreground">任务</h2>
                  <button
                    type="button"
                    title="任务中心"
                    aria-label="任务中心"
                    onClick={onSeeAllTasks}
                    className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <IconChevronRight className="size-4" />
                  </button>
                </header>
                {recentTasks.length === 0 && doneTasks.length === 0 ? (
                  <EmptyState compact icon={<IconArchive />} title="暂无任务" />
                ) : (
                  <div className="flex flex-col gap-1">
                    {recentTasks.map((j) => (
                      <div key={j.taskId} className="rounded-[10px] bg-muted/65">
                        <RunningCard job={j} />
                      </div>
                    ))}
                    {doneTasks.map((h) => (
                      <HistoryRow key={h.taskId + h.at} h={h} onOpen={onOpen} />
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>

      {pickMenu && (
        <ContextMenu
          x={pickMenu.x}
          y={pickMenu.y}
          onClose={() => setPickMenu(null)}
          items={[
            { label: '空白新建…', icon: <IconArchive />, onClick: () => { setPickMenu(null); onNewArchive(); } },
            { label: '选择文件…', icon: <IconOpen />, onClick: () => { setPickMenu(null); onCompress(); } },
            { label: '选择文件夹…', icon: <IconFolder />, onClick: () => { setPickMenu(null); onCompressFolder(); } },
          ]}
        />
      )}

      {recentMenu && (() => {
        const p = recentMenu.path;
        const ok = alive.has(p);
        const close = () => setRecentMenu(null);
        return (
          <ContextMenu
            x={recentMenu.x}
            y={recentMenu.y}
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
