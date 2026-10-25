/**
 * 独立任务窗口 — 压缩/解压统一进度与完成态
 * 版式沿用完成页:大标题 + 任务插图 + 通长进度条 + 信息卡 + 底部操作。
 * 状态只用文案与配色表达(绿=完成 / 红=失败),不再堆叠对勾徽标、角落徽章等状态符号。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { JobKind, ProgressEvent } from '@shared/types';
import AppLogo from './AppLogo';
import {
  IconArchive, IconClock, IconClose, IconFile, IconFolderOpen,
  IconMax, IconMin, IconReveal,
} from './icons';
import { Checkbox } from './ui/checkbox';
import { basename } from '../lib/format';
import { cn } from '@/lib/utils';

const LABEL: Record<JobKind, { run: string; done: string; fail: string; verb: string }> = {
  compress: { run: '正在压缩', done: '压缩完成', fail: '压缩失败', verb: '压缩' },
  extract: { run: '正在解压', done: '解压完成', fail: '解压失败', verb: '解压' },
  test: { run: '正在测试', done: '测试完成', fail: '测试失败', verb: '测试' },
  delete: { run: '正在删除', done: '删除完成', fail: '删除失败', verb: '删除' },
};

function fmtElapsed(sec: number): string {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  const p = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

function InfoRow({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3 text-[13px]">
      <span className="grid size-5 shrink-0 place-items-center text-muted-foreground [&_svg]:size-4">{icon}</span>
      <span className="w-[76px] shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 truncate font-medium text-foreground" title={value}>{value || '—'}</span>
    </div>
  );
}

export default function TaskWindow() {
  const [jobs, setJobs] = useState<ProgressEvent[]>([]);
  const [paths, setPaths] = useState<Record<string, { archive?: string; output?: string; dest?: string }>>({});
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  /* 完成后自动关闭:默认开;勾选「完成后不要关闭此窗口」会写回设置,后续任务同样保留窗口 */
  const [autoClose, setAutoClose] = useState(true);
  const [countdown, setCountdown] = useState(2400);
  const startedAt = useRef(new Map<string, number>());
  const [, setTick] = useState(0);

  /* 快照回放 + 订阅实时进度流 */
  useEffect(() => {
    const upsert = (ev: ProgressEvent) => setJobs((prev) => {
      if (!startedAt.current.has(ev.taskId)) startedAt.current.set(ev.taskId, Date.now());
      /* 新一批任务:上一批已全部终态时从这条 running 重新开始 */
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
    /* 路径登记可能在任务启动后才写入(且不再有进度事件):轻量轮询补拉,保证完成页能显示源/目标路径 */
    const off = window.tz.onProgress(upsert);
    const t = setInterval(() => { void window.tz.taskPaths().then(setPaths); }, 600);
    return () => { clearInterval(t); off(); };
  }, []);

  const running = jobs.filter((j) => j.status === 'running');
  const allSettled = jobs.length > 0 && running.length === 0;
  const allDone = allSettled && jobs.every((j) => j.status === 'done');
  const allCancelled = allSettled && jobs.every((j) => j.status === 'cancelled');
  const failed = allSettled && !allDone;

  /* 运行中每秒刷新已用时间;全部终态后停表并冻结完成时间 */
  useEffect(() => {
    if (!running.length) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [running.length]);
  useEffect(() => {
    if (allSettled) setFinishedAt((v) => v ?? Date.now());
    else setFinishedAt(null);
  }, [allSettled]);

  /* 路径登记可能晚于首事件:每次任务落定补拉 */
  useEffect(() => { if (jobs.length) void window.tz.taskPaths().then(setPaths); }, [jobs.length, allDone]);

  /* 读取自动关闭偏好(任务窗可能在任意时刻被打开,以设置为准) */
  useEffect(() => { void window.tz.getSettings().then((s) => setAutoClose(s.taskWindowAutoClose !== false)); }, []);

  /* 全部成功且自动关闭开启 → 2.4s 倒计时;失败/取消保留窗口不关闭 */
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
    ? (output ? output.replace(/\/[^/]+$/, '') : undefined)
    : (destPath || (output ? output.replace(/\/[^/]+$/, '') : undefined));
  const filePath = kind === 'compress' ? output : archivePath;
  const displayFile = filePath ? basename(filePath) : (focus?.file || '—');
  const displayPath = kind === 'compress' ? folderPath : destPath;
  const elapsed = focus ? Math.max(0, ((finishedAt ?? Date.now()) - (startedAt.current.get(focus.taskId) ?? Date.now())) / 1000) : 0;
  const pct = jobs.length === 0 ? 0
    : allDone ? 100
      : Math.floor(jobs.reduce((s, j) => s + Math.max(0, j.percent), 0) / jobs.length);
  const indet = !allSettled && jobs.some((j) => j.status === 'running' && j.percent < 0);
  /* 失败原因取第一条出错/取消的任务,而不是 focus(批量里 focus 可能是一条成功的) */
  const failedJob = jobs.find((j) => j.status === 'error') ?? jobs.find((j) => j.status === 'cancelled');

  const phase: 'idle' | 'run' | 'ok' | 'bad' = allDone ? 'ok' : failed ? 'bad' : running.length ? 'run' : 'idle';
  const statusTitle = allDone
    ? (jobs.length > 1 ? '全部任务已完成' : LABEL[kind].done)
    : allCancelled ? '已取消'
      : failed ? (jobs.length > 1 ? '部分任务未完成' : LABEL[kind].fail)
        : running.length ? LABEL[kind].run
          : '等待任务…';
  const subtitle = allDone
    ? (jobs.length > 1 ? `已成功完成 ${jobs.length} 个任务` : `已成功完成 ${displayFile}`)
    : failed ? (failedJob?.message ?? '任务未完成')
      : running.length ? `正在处理 ${displayFile}` : '任务开始后会在这里显示进度';
  const statusWord = allDone ? '全部完成' : failed ? '未完成' : jobs.length ? '正在处理' : '等待中';
  const statusHint = allDone
    ? `文件已${LABEL[kind].verb}到指定目录`
    : failed ? (failedJob?.message ?? '任务未完成')
      : jobs.length ? '请稍候，完成后会显示结果' : '暂无可显示的任务';

  return (
    <div className="flex h-screen select-none flex-col overflow-hidden bg-background text-foreground">
      {/* 标题栏:品牌 + 窗控 */}
      <header className="app-drag flex h-[52px] shrink-0 items-center gap-2.5 border-b border-border/60 pl-5 text-[13px] font-semibold">
        <AppLogo className="size-[22px] shrink-0" />
        <span>TongZip</span>
        <div className="app-nodrag ml-auto flex items-center">
          <button className="inline-flex h-[52px] w-[46px] items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]"
            title="最小化" onClick={() => window.tz.winMinimize()}><IconMin className="size-3.5" /></button>
          <button className="inline-flex h-[52px] w-[46px] items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]"
            title="最大化" onClick={() => window.tz.winMaximize()}><IconMax className="size-3.5" /></button>
          <button className="inline-flex h-[52px] w-[46px] items-center justify-center text-muted-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground"
            title="关闭" onClick={() => window.tz.winClose()}><IconClose className="size-3.5" /></button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-auto px-8 pb-5 pt-7">
        {/* 状态切换时整块淡入一次 */}
        <div key={phase} className="tw-fade-up">
          {/* 完成/进度标题 + 右侧任务插图 */}
          <div className="flex items-start justify-between gap-6">
            <div className="min-w-0 pt-0.5">
              <h1 className={cn(
                'truncate text-[24px] font-bold tracking-[-.01em]',
                phase === 'ok' && 'text-emerald-600 dark:text-emerald-400',
                phase === 'bad' && 'text-destructive',
              )}>{statusTitle}</h1>
              <p className="mt-1.5 truncate text-[13px] text-muted-foreground">{subtitle}</p>
            </div>
            <div className={cn(
              'hidden shrink-0 rounded-[22px] p-[22px] sm:block',
              phase === 'ok' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : phase === 'bad' ? 'bg-destructive/10 text-destructive'
                  : 'bg-primary/[.08] text-primary',
            )}>
              {kind === 'extract' ? <IconFolderOpen className="size-12" /> : <IconArchive className="size-12" />}
            </div>
          </div>

          {/* 通长进度条 + 百分比 */}
          <div className="mt-7 flex items-center gap-4">
            <div className="relative h-[10px] flex-1 overflow-hidden rounded-full bg-secondary">
              {/* 只按真实百分比从左到右推进:没有百分比时保持空条,不做来回滑动的伪进度 */}
              <i
                className={cn(
                  'relative block h-full overflow-hidden rounded-full transition-[width,background-color] duration-200 ease-out',
                  phase === 'ok' ? 'bg-emerald-500'
                    : phase === 'bad' ? 'bg-destructive'
                      : 'bg-[linear-gradient(90deg,var(--accent-hover),var(--accent))]',
                )}
                style={{ width: `${pct}%` }}
              >
                {phase === 'ok' && <i className="tw-sweep-once absolute inset-y-0 w-1/3 bg-white/60" />}
              </i>
            </div>
            <span className={cn(
              'w-[44px] shrink-0 text-right text-[13px] font-semibold tabular-nums',
              phase === 'ok' ? 'text-emerald-600 dark:text-emerald-400'
                : phase === 'bad' ? 'text-destructive' : 'text-muted-foreground',
            )}>{indet ? '—' : `${pct}%`}</span>
          </div>

          {/* 信息卡:左列明细 + 右侧纯文字状态 */}
          <div className="mt-6 grid grid-cols-1 overflow-hidden rounded-[14px] border border-border/70 bg-secondary/40 sm:grid-cols-[1fr_200px]">
            <div className="flex min-w-0 flex-col gap-3.5 px-5 py-4">
              <InfoRow icon={<IconFile />} label={kind === 'compress' ? '压缩文件' : '解压文件'} value={displayFile} />
              <InfoRow icon={<IconFolderOpen />} label={kind === 'compress' ? '保存位置' : '解压路径'} value={displayPath ?? ''} />
              <InfoRow icon={<IconClock />} label="已用时间" value={fmtElapsed(elapsed)} />
              <InfoRow icon={<IconArchive />} label="任务数" value={`${jobs.length} 个`} />
            </div>
            <div className="flex flex-col items-center justify-center gap-1.5 border-t border-border/70 px-5 py-5 text-center sm:border-l sm:border-t-0">
              <b className={cn(
                'text-[14px]',
                phase === 'ok' && 'text-emerald-600 dark:text-emerald-400',
                phase === 'bad' && 'text-destructive',
              )}>{statusWord}</b>
              <span className="text-[12px] leading-[1.5] text-muted-foreground">{statusHint}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 完成后底部:打开文件夹 / 打开文件位置 / 完成后不关闭 / 完成 */}
      {allSettled && (
        <footer className="flex h-[64px] shrink-0 items-center gap-2 border-t border-border/70 px-5">
          <button className="grid size-9 place-items-center rounded-lg border border-border/80 bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)] disabled:cursor-default disabled:opacity-40"
            title="打开文件夹" disabled={!folderPath} onClick={() => folderPath && void window.tz.openPath(folderPath)}>
            <IconFolderOpen className="size-[17px]" />
          </button>
          <button className="grid size-9 place-items-center rounded-lg border border-border/80 bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)] disabled:cursor-default disabled:opacity-40"
            title="打开文件位置" disabled={!filePath} onClick={() => filePath && void window.tz.revealInExplorer(filePath)}>
            <IconReveal className="size-[17px]" />
          </button>
          {/* 取消自动关闭并写回设置:之后所有任务都在完成后保留窗口(取消勾选即恢复自动关闭) */}
          <label className="ml-2 flex cursor-pointer select-none items-center gap-2 text-[12px] text-muted-foreground transition-colors hover:text-foreground">
            <Checkbox checked={!autoClose} onCheckedChange={(v) => {
              const keep = v === true;
              setAutoClose(!keep);
              void window.tz.setSettings({ taskWindowAutoClose: !keep });
            }} />
            完成后不要关闭此窗口
          </label>
          <div className="ml-auto flex items-center gap-3">
            {allDone && autoClose && (
              <span className="text-[12px] tabular-nums text-muted-foreground">
                {Math.max(1, Math.round(countdown / 1000))} 秒后自动关闭
              </span>
            )}
            <button className={cn(
              'inline-flex h-9 items-center rounded-lg px-4 text-[12.5px] font-medium text-white transition-colors active:scale-[.98]',
              failed ? 'bg-destructive hover:bg-destructive/90' : 'bg-primary hover:bg-primary/90',
            )} onClick={() => window.tz.winClose()}>
              {failed ? '关闭' : '完成'}
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}
