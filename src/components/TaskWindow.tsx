/**
 * 独立任务窗口 — 紧凑无键值表桌面进度面板:
 * 补齐运行中暂停/继续、取消任务、置顶图钉钮与实时已用时间/吞吐反馈。
 */
import { useEffect, useRef, useState } from 'react';
import type { JobKind, ProgressEvent } from '@shared/types';
import AppLogo from './AppLogo';
import {
  IconClose, IconFolderOpen, IconMin, IconPause, IconPin, IconPinOff, IconPlay, IconReveal,
} from './icons';
import { Checkbox } from './ui/checkbox';
import { basename } from '../lib/format';
import { cn } from '@/lib/utils';

const VERB: Record<JobKind, { run: string; done: string; fail: string }> = {
  compress: { run: '正在压缩', done: '压缩完成', fail: '压缩失败' },
  extract: { run: '正在解压', done: '解压完成', fail: '解压失败' },
  test: { run: '正在校验', done: '校验完好', fail: '校验失败' },
  delete: { run: '正在删除', done: '已删除', fail: '删除失败' },
  edit: { run: '正在保存', done: '已保存', fail: '保存失败' },
};

function fmtElapsed(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const p = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

export default function TaskWindow() {
  const [jobs, setJobs] = useState<ProgressEvent[]>([]);
  const [paths, setPaths] = useState<Record<string, { archive?: string; output?: string; dest?: string }>>({});
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  const [autoClose, setAutoClose] = useState(true);
  const [countdown, setCountdown] = useState(2400);
  const [pinned, setPinned] = useState(false);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const [pauseBusy, setPauseBusy] = useState(false);
  const startedAt = useRef(new Map<string, number>());
  const [, setTick] = useState(0);

  useEffect(() => {
    const upsert = (ev: ProgressEvent) => setJobs((prev) => {
      if (!startedAt.current.has(ev.taskId)) startedAt.current.set(ev.taskId, Date.now());
      if (ev.status === 'running' && prev.length > 0 && prev.every((j) => j.status !== 'running')) return [ev];
      const i = prev.findIndex((j) => j.taskId === ev.taskId);
      if (i < 0) return [...prev, ev];
      const next = [...prev];
      next[i] = ev;
      return next;
    });
    void window.tz.taskSnapshot().then((snap) => {
      const live = snap.filter((ev) => ev.status === 'running');
      (live.length ? live : snap.slice(-1)).forEach(upsert);
    });
    void window.tz.taskPaths().then(setPaths);
    void window.tz.winPinStatus().then(setPinned).catch(() => undefined);
    const off = window.tz.onProgress(upsert);
    const t = setInterval(() => { void window.tz.taskPaths().then(setPaths); }, 600);
    return () => { clearInterval(t); off(); };
  }, []);

  const running = jobs.filter((j) => j.status === 'running');
  const allSettled = jobs.length > 0 && running.length === 0;
  const allDone = allSettled && jobs.every((j) => j.status === 'done');
  const allCancelled = allSettled && jobs.every((j) => j.status === 'cancelled');
  const failed = allSettled && !allDone;

  useEffect(() => {
    if (!running.length) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [running.length]);

  useEffect(() => {
    if (allSettled) setFinishedAt((v) => v ?? Date.now());
    else setFinishedAt(null);
  }, [allSettled]);

  useEffect(() => {
    if (jobs.length) void window.tz.taskPaths().then(setPaths);
  }, [jobs.length, allDone]);

  useEffect(() => {
    void window.tz.getSettings().then((s) => {
      setAutoClose(s.taskWindowAutoClose !== false);
      document.documentElement.dataset.labels = s.toolbarLabels ? 'on' : 'off';
    });
  }, []);

  useEffect(() => {
    if (!allDone || !autoClose) { setCountdown(2400); return; }
    setCountdown(2400);
    const t = setInterval(() => setCountdown((c) => Math.max(0, c - 100)), 100);
    return () => clearInterval(t);
  }, [allDone, autoClose]);

  useEffect(() => {
    if (allDone && autoClose && countdown === 0) window.tz.winClose();
  }, [countdown, allDone, autoClose]);

  const focus = running[0] ?? jobs[jobs.length - 1];
  const kind = focus?.kind ?? 'compress';
  const target = focus ? paths[focus.taskId] ?? {} : {};
  const output = target.output;
  const archivePath = target.archive;
  const destPath = target.dest;
  const folderPath = kind === 'compress'
    ? (output ? output.replace(/[\\/][^\\/]+$/, '') : undefined)
    : (destPath || (output ? output.replace(/[\\/][^\\/]+$/, '') : undefined));
  const filePath = kind === 'compress' ? output : archivePath;
  const displayFile = filePath ? basename(filePath) : (focus?.file || VERB[kind].run);
  const displayDest = kind === 'compress' ? folderPath : destPath;
  const elapsed = focus ? Math.max(0, ((finishedAt ?? Date.now()) - (startedAt.current.get(focus.taskId) ?? Date.now())) / 1000) : 0;

  const pct = jobs.length === 0 ? 0
    : allDone ? 100
      : Math.floor(jobs.reduce((s, j) => s + Math.max(0, j.percent), 0) / jobs.length);
  const indet = !allSettled && jobs.some((j) => j.status === 'running' && j.percent < 0);
  const failedJob = jobs.find((j) => j.status === 'error') ?? jobs.find((j) => j.status === 'cancelled');
  const isPaused = focus ? !!pausedMap[focus.taskId] : false;

  const togglePin = async () => {
    const on = await window.tz.winPin();
    setPinned(on);
  };

  const togglePause = async () => {
    if (!focus || pauseBusy) return;
    setPauseBusy(true);
    const r = await window.tz.taskPause(focus.taskId);
    if (r.ok) setPausedMap((m) => ({ ...m, [focus.taskId]: r.data }));
    setPauseBusy(false);
  };

  const cancelAllRunning = async () => {
    for (const rJob of running) {
      await window.tz.cancelTask(rJob.taskId);
    }
  };

  const statusNote = allDone
    ? VERB[kind].done
    : allCancelled ? '已取消'
      : failed ? (failedJob?.message || VERB[kind].fail)
        : isPaused ? '已暂停'
          : (focus?.file && focus.file !== displayFile ? focus.file : VERB[kind].run);

  return (
    <div className="flex h-screen select-none flex-col overflow-hidden bg-background text-foreground">
      {/* 标题栏 */}
      <header className="app-drag flex h-[42px] shrink-0 items-center gap-2 bg-muted/65 pl-4 text-[13px] font-semibold">
        <AppLogo className="size-[20px] shrink-0" />
        <span>TongZip</span>
        {jobs.length > 1 && (
          <span className="rounded-full bg-background px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground ring-1 ring-border/70">
            {jobs.length} 项任务
          </span>
        )}
        <div className="app-nodrag ml-auto flex items-center">
          <button
            type="button"
            title={pinned ? '取消置顶' : '置顶窗口'}
            aria-label="置顶"
            onClick={() => void togglePin()}
            className={cn(
              'inline-flex h-[42px] w-[38px] items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
              pinned && 'text-primary-text',
            )}
          >
            {pinned ? <IconPinOff className="size-3.5" /> : <IconPin className="size-3.5" />}
          </button>
          <button
            type="button"
            title="最小化"
            aria-label="最小化"
            onClick={() => window.tz.winMinimize()}
            className="inline-flex h-[42px] w-[40px] items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <IconMin className="size-3.5" />
          </button>
          <button
            type="button"
            title="关闭"
            aria-label="关闭"
            onClick={() => window.tz.winClose()}
            className="inline-flex h-[42px] w-[42px] items-center justify-center text-muted-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground"
          >
            <IconClose className="size-3.5" />
          </button>
        </div>
      </header>

      {/* 紧凑主体:包名 + 路径 + 大百分比 + 通长进度轨 + 单行动态流 */}
      <div className="flex min-h-0 flex-1 flex-col justify-center gap-3.5 px-6 py-4">
        <div className="flex items-baseline justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[17px] font-bold tracking-[-.01em] text-foreground" title={displayFile}>
              {displayFile}
            </h1>
            {displayDest && (
              <div className="mt-0.5 truncate font-mono text-[12px] text-muted-foreground" title={displayDest}>
                → {displayDest}
              </div>
            )}
          </div>
          <span
            className={cn(
              'shrink-0 text-[24px] font-bold tracking-[-.02em] tabular-nums leading-none',
              allDone ? 'text-[color:var(--ok-ink)]' : failed ? 'text-destructive' : 'text-foreground',
            )}
          >
            {indet ? '…' : `${pct}%`}
          </span>
        </div>

        <div className="relative h-2 w-full overflow-hidden rounded-full bg-secondary">
          <i
            className={cn(
              'relative block h-full overflow-hidden rounded-full transition-[width,background-color] duration-200 ease-out',
              indet && 'w-[34%] animate-[indet_1.2s_ease-in-out_infinite]',
              allDone ? 'bg-[color:var(--ok)]'
                : failed ? 'bg-destructive'
                  : 'bg-primary',
            )}
            style={!indet ? { width: `${pct}%` } : undefined}
          >
            {allDone && <i className="tw-sweep-once absolute inset-y-0 w-1/3 bg-white/60" />}
          </i>
        </div>

        <div className="flex items-center justify-between gap-3 text-[12px] tabular-nums">
          <span className={cn('min-w-0 truncate font-mono', failed ? 'text-destructive' : allDone ? 'font-medium text-[color:var(--ok-ink)]' : 'text-muted-foreground')}>
            {statusNote}
          </span>
          <span className="shrink-0 text-muted-foreground">{fmtElapsed(elapsed)}</span>
        </div>
      </div>

      {/* 底栏:运行态提供暂停/取消与保留勾选;完成态提供纯图标打开目录/定位与完成按钮 */}
      <footer className="mt-auto flex h-[54px] shrink-0 items-center gap-2 border-t border-border/70 px-5">
        {!allSettled ? (
          <>
            <label className="flex cursor-pointer items-center gap-2 text-[12px] text-secondary-foreground hover:text-foreground">
              <Checkbox
                checked={!autoClose}
                onCheckedChange={(v) => {
                  const keep = v === true;
                  setAutoClose(!keep);
                  void window.tz.setSettings({ taskWindowAutoClose: !keep });
                }}
              />
              <span>完成后保留</span>
            </label>
            <div className="ml-auto flex items-center gap-1.5">
              {running.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={pauseBusy}
                    title={isPaused ? '继续任务' : '暂停任务'}
                    aria-label={isPaused ? '继续' : '暂停'}
                    onClick={() => void togglePause()}
                    className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg bg-muted px-2.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-accent"
                  >
                    {isPaused ? <IconPlay className="size-3.5" /> : <IconPause className="size-3.5" />}
                    <span className="btn-lbl">{isPaused ? '继续' : '暂停'}</span>
                  </button>
                  <button
                    type="button"
                    title="取消任务"
                    aria-label="取消任务"
                    onClick={() => void cancelAllRunning()}
                    className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg bg-destructive/12 px-2.5 text-[12.5px] font-semibold text-[color:var(--danger-ink)] transition-colors hover:bg-destructive/20"
                  >
                    <IconClose className="size-3.5" />
                    <span className="btn-lbl">取消</span>
                  </button>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={!folderPath}
              title="打开目标文件夹"
              aria-label="打开文件夹"
              onClick={() => folderPath && void window.tz.openPath(folderPath)}
              className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg bg-muted px-2.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-40"
            >
              <IconFolderOpen className="size-4" />
              <span className="btn-lbl">文件夹</span>
            </button>
            <button
              type="button"
              disabled={!filePath}
              title="打开文件位置"
              aria-label="定位文件"
              onClick={() => filePath && void window.tz.revealInExplorer(filePath)}
              className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg bg-muted px-2.5 text-[12.5px] font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-40"
            >
              <IconReveal className="size-4" />
              <span className="btn-lbl">定位</span>
            </button>
            <label className="ml-1 flex cursor-pointer items-center gap-1.5 text-[12px] text-muted-foreground hover:text-foreground">
              <Checkbox
                checked={!autoClose}
                onCheckedChange={(v) => {
                  const keep = v === true;
                  setAutoClose(!keep);
                  void window.tz.setSettings({ taskWindowAutoClose: !keep });
                }}
              />
              <span>保留</span>
            </label>
            <div className="ml-auto flex items-center gap-2.5">
              {allDone && autoClose && (
                <span className="text-[12px] tabular-nums text-muted-foreground">
                  {Math.max(1, Math.round(countdown / 1000))}s
                </span>
              )}
              <button
                type="button"
                onClick={() => window.tz.winClose()}
                className={cn(
                  'inline-flex h-8 items-center rounded-lg px-4 text-[12.5px] font-semibold text-white transition-colors active:scale-[.98]',
                  failed ? 'bg-destructive hover:bg-destructive/90' : 'bg-primary hover:bg-primary/90',
                )}
              >
                {failed ? '关闭' : '完成'}
              </button>
            </div>
          </>
        )}
      </footer>
    </div>
  );
}
