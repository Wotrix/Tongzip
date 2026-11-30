/**
 * 任务中心浮层与共享任务行 — 完整归档文件名展示 + 对应格式高精度图标 + 一键快捷操作
 */
import { useEffect, useState, type MouseEvent } from 'react';
import type { JobKind } from '@shared/types';
import { ContextMenu, useTaskHub, useToast, type DoneJob, type TrackedJob } from './ui';
import FileGlyph from './FileGlyph';
import {
  IconClose, IconArchive, IconDelete, IconExtract, IconShield, IconRename,
  IconWarn, IconClock, IconPause, IconPlay, IconReveal,
  IconFolderOpen, IconCopy,
} from './icons';
import { basename, fmtBytes, parentDir } from '../lib/format';
import { cn } from '@/lib/utils';

const KIND_LABEL: Record<JobKind, { run: string; done: string; badge: string; icon: typeof IconArchive }> = {
  compress: { run: '压缩中', done: '压缩完成', badge: '压缩', icon: IconArchive },
  extract: { run: '解压中', done: '解压完成', badge: '解压', icon: IconExtract },
  test: { run: '校验中', done: '校验完好', badge: '校验', icon: IconShield },
  delete: { run: '删除中', done: '删除完成', badge: '删除', icon: IconDelete },
  edit: { run: '保存中', done: '保存完成', badge: '编辑', icon: IconRename },
};
export { KIND_LABEL };

function slope(job: TrackedJob): number | null {
  const s = job.samples;
  if (s.length < 2) return null;
  const last = s[s.length - 1];
  const prev = s[Math.max(0, s.length - 4)];
  const dt = (last.t - prev.t) / 1000;
  if (dt < 0.8) return null;
  const dp = last.p - prev.p;
  return dp > 0 ? dp / dt : null;
}

function fmtEta(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return '';
  if (sec < 60) return `${Math.round(sec)}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  return `${(sec / 3600).toFixed(1)}h`;
}

function fmtAgo(at: number): string {
  const d = Math.max(0, Date.now() - at);
  if (d < 60_000) return '刚刚';
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h`;
  return new Date(at).toLocaleDateString();
}
export { fmtAgo };

export function revealArchive(path: string, toast: (text: string, kind?: 'ok' | 'err' | 'info') => void) {
  void window.tz.exists(path).then((ok) => {
    if (ok) void window.tz.revealInExplorer(path);
    else toast('文件已不存在或被移除', 'err');
  });
}

export function useTaskMenu(path?: string) {
  const toast = useToast();
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const menu = anchor && (
    <ContextMenu
      x={anchor.x}
      y={anchor.y}
      onClose={() => setAnchor(null)}
      items={[
        { label: '打开文件位置', icon: <IconReveal />, disabled: !path, onClick: () => { if (path) revealArchive(path, toast); } },
      ]}
    />
  );
  const bind = {
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault(); e.stopPropagation();
      setAnchor({ x: e.clientX, y: e.clientY });
    },
  };
  return { menu, bind };
}

export function useDoneTaskMenu(h: DoneJob, onOpen?: (path: string) => void) {
  const toast = useToast();
  const { removeHistory } = useTaskHub();
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const [alive, setAlive] = useState<boolean>(!!h.path);
  useEffect(() => {
    let dead = false;
    if (!h.path) { setAlive(false); return undefined; }
    void window.tz.exists(h.path).then((ok) => { if (!dead) setAlive(ok); });
    return () => { dead = true; };
  }, [h.path]);
  const p = h.path;
  const close = () => setAnchor(null);
  const open = () => {
    if (!p || !onOpen) return;
    close();
    void window.tz.exists(p).then((ok) => {
      if (ok) onOpen(p);
      else toast('文件已不存在或被移除', 'err');
    });
  };
  const menu = anchor && (
    <ContextMenu
      x={anchor.x}
      y={anchor.y}
      onClose={close}
      items={[
        { label: '打开', icon: <IconFolderOpen />, disabled: !p || !alive || !onOpen, onClick: open },
        { label: '打开文件位置', icon: <IconReveal />, disabled: !p || !alive, onClick: () => { close(); if (p) revealArchive(p, toast); } },
        { label: '复制路径', icon: <IconCopy />, disabled: !p, onClick: () => { close(); if (p) void navigator.clipboard.writeText(p).then(() => toast('已复制路径')).catch(() => toast('复制失败', 'err')); } },
        { sep: true, label: '' },
        { label: '移除记录', icon: <IconDelete />, danger: true, onClick: () => { close(); removeHistory(h.taskId); } },
      ]}
    />
  );
  const bind = {
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault(); e.stopPropagation();
      setAnchor({ x: e.clientX, y: e.clientY });
    },
  };
  return { menu, bind };
}

export function RunningCard({ job }: { job: TrackedJob }) {
  const meta = KIND_LABEL[job.kind];
  const toast = useToast();
  const { menu, bind } = useTaskMenu(job.path);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const k = slope(job);
  const etaSec = job.percent >= 0 && k && !paused ? (100 - job.percent) / k : null;
  const speed = k && job.totalBytes && !paused ? (job.totalBytes * k) / 100 : null;
  const done = job.status === 'done';
  const failed = job.status === 'error' || job.status === 'cancelled';
  const running = job.status === 'running';
  const indet = job.percent < 0 && running;

  const displayName = job.label || (job.path ? basename(job.path) : '') || job.file || meta.run;
  const hasFile = !!(job.label || job.path);

  const togglePause = async () => {
    if (busy) return;
    setBusy(true);
    const r = await window.tz.taskPause(job.taskId);
    if (r.ok) setPaused(r.data);
    setBusy(false);
  };

  const etaStr = fmtEta(etaSec);
  const rightMetrics = [
    speed != null && running ? `${fmtBytes(speed)}/s` : '',
    running && !paused && etaStr ? etaStr : '',
    paused && running ? '已暂停' : '',
  ].filter(Boolean).join(' · ');

  return (
    <div className="rounded-[10px] px-3.5 py-3 transition-colors" {...bind}>
      {menu}
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[8px] bg-background shadow-2xs ring-1 ring-border/55">
          {failed ? <IconWarn className="size-4 text-destructive" />
            : hasFile ? <FileGlyph name={displayName} isDir={false} size={20} />
              : <meta.icon className="size-4 text-primary-text" />}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <b className="break-all text-[13.5px] font-semibold leading-snug text-foreground" title={job.path || displayName}>
              {displayName}
            </b>
            <span className="shrink-0 rounded bg-primary/10 px-1.5 py-[1px] text-[10.5px] font-semibold text-primary-text">
              {meta.badge}
            </span>
          </div>
          {(job.path || (job.file && job.file !== displayName)) && (
            <div className="mt-0.5 truncate font-mono text-[11.5px] text-muted-foreground" title={job.path || job.file}>
              {job.file && running && job.file !== displayName ? job.file : job.path ? parentDir(job.path) : ''}
            </div>
          )}
        </div>

        <span className="ml-auto flex shrink-0 items-center gap-1">
          {!running && job.path && (
            <button
              type="button"
              title="打开文件位置"
              aria-label="定位"
              onClick={() => revealArchive(job.path!, toast)}
              className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-[var(--bg-active)] hover:text-foreground"
            >
              <IconReveal className="size-3.5" />
            </button>
          )}
          {running && (
            <button
              type="button"
              disabled={busy}
              title={paused ? '继续' : '暂停'}
              aria-label={paused ? '继续' : '暂停'}
              onClick={() => void togglePause()}
              className="inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-md bg-background/80 px-1.5 text-[12px] text-secondary-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              {paused ? <IconPlay className="size-3.5" /> : <IconPause className="size-3.5" />}
              <span className="btn-lbl">{paused ? '继续' : '暂停'}</span>
            </button>
          )}
          {running && (
            <button
              type="button"
              title="取消任务"
              aria-label="取消"
              onClick={() => void window.tz.cancelTask(job.taskId)}
              className="inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded-md bg-destructive/10 px-1.5 text-[12px] text-[color:var(--danger-ink)] transition-colors hover:bg-destructive/18"
            >
              <IconClose className="size-3.5" />
              <span className="btn-lbl">取消</span>
            </button>
          )}
        </span>
      </div>

      {job.message && failed && (
        <div className="mt-1.5 text-[12px] text-destructive">{job.message}</div>
      )}

      <div className="relative my-2.5 h-[5px] overflow-hidden rounded-full bg-border/80">
        <i
          className={cn(
            'block h-full rounded-full bg-primary transition-[width] duration-[250ms] ease-out',
            indet && 'w-[34%] animate-[indet_1.2s_ease-in-out_infinite]',
            done && 'bg-[color:var(--ok)]',
            failed && 'bg-destructive',
          )}
          style={{ width: job.percent >= 0 ? `${job.percent}%` : undefined }}
        />
      </div>

      <div className="flex items-center justify-between text-[12px] tabular-nums text-muted-foreground">
        <span>
          {job.percent >= 0 ? `${job.percent}%` : running ? meta.run : ''}
          {job.totalBytes != null ? ` · ${fmtBytes(job.totalBytes)}` : ''}
        </span>
        {rightMetrics && <span>{rightMetrics}</span>}
      </div>
    </div>
  );
}

export function HistoryRow({ h, onOpen, detailed = false }: {
  h: DoneJob;
  onOpen?: (path: string) => void;
  /** 任务中心独立页开启两行完整展示,首页/浮层保持单行紧凑 */
  detailed?: boolean;
}) {
  const meta = KIND_LABEL[h.kind];
  const KindIcon = meta.icon;
  const interrupted = h.status === 'interrupted';
  const retryable = h.status === 'retryable';
  const failed = h.status === 'error' || h.status === 'cancelled';
  const toast = useToast();
  const { removeHistory } = useTaskHub();
  const { menu, bind } = useDoneTaskMenu(h, onOpen);
  const openable = h.status === 'done' && !!h.path && !!onOpen;
  const fullName = h.label || (h.path ? basename(h.path) : '') || meta.done;
  const hasArchiveName = !!(h.label || h.path);

  const openIt = () => {
    if (!openable) return;
    const p = h.path!;
    void window.tz.exists(p).then((ok) => (ok ? onOpen!(p) : toast('文件已不存在或被移除', 'err')));
  };

  if (interrupted && h.txnRolledBack) {
    return (
      <div
        className="flex min-h-9 items-center gap-2.5 rounded-[9px] bg-[var(--warn-soft)] px-3 py-1.5 text-[12.5px] font-medium text-[color:var(--warn-ink)]"
        {...bind}
        title="上次运行中断，已由事务日志安全还原原始压缩包"
      >
        {menu}
        <IconShield className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 break-all">{fullName} — 中断已安全回滚</span>
        <span className="shrink-0 tabular-nums opacity-80">{fmtAgo(h.at)}</span>
      </div>
    );
  }

  if (detailed) {
    return (
      <div
        className={cn(
          'group flex items-center gap-3 rounded-[10px] px-3 py-2.5 transition-colors hover:bg-muted/70 active:bg-[var(--bg-active)]',
          openable && 'cursor-pointer',
        )}
        onClick={openIt}
        {...bind}
        title={h.path || fullName}
      >
        {menu}
        {/* 匹配对应归档格式的高精度图标 + 左下/右下状态点 */}
        <span className="relative grid size-9 shrink-0 place-items-center rounded-[9px] bg-muted/75 group-hover:bg-background">
          {hasArchiveName ? (
            <FileGlyph name={fullName} isDir={false} size={22} />
          ) : (
            <KindIcon className="size-[17px] text-primary-text" />
          )}
          <span
            className={cn(
              'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background',
              failed ? 'bg-destructive' : interrupted || retryable ? 'bg-[color:var(--warn)]' : 'bg-[color:var(--ok)]',
            )}
          />
        </span>

        {/* 完整名称(允许自然换行不截断主名) + 动作胶囊 + 完整路径 */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('break-all text-[13.5px] font-semibold leading-snug text-foreground', failed && 'text-[color:var(--danger-ink)]')}>
              {fullName}
            </span>
            <span
              className={cn(
                'shrink-0 rounded px-1.5 py-[1px] text-[10.5px] font-semibold',
                failed ? 'bg-destructive/12 text-[color:var(--danger-ink)]'
                  : interrupted || retryable ? 'bg-[var(--warn-soft)] text-[color:var(--warn-ink)]'
                    : 'bg-[var(--ok-soft)] text-[color:var(--ok-ink)]',
              )}
            >
              {failed ? (h.status === 'cancelled' ? '已取消' : '失败') : interrupted ? '已中断' : meta.badge}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-muted-foreground">
            {h.path ? (
              <span className="min-w-0 truncate font-mono" title={h.path}>{parentDir(h.path)}</span>
            ) : h.message ? (
              <span className="min-w-0 truncate">{h.message}</span>
            ) : (
              <span>{meta.done}</span>
            )}
          </div>
        </div>

        <span className="w-14 shrink-0 text-right text-[12px] tabular-nums text-muted-foreground">{fmtAgo(h.at)}</span>

        <div className="flex w-[88px] shrink-0 items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          {openable && (
            <button
              type="button"
              title="打开压缩包"
              aria-label="打开"
              onClick={(e) => { e.stopPropagation(); openIt(); }}
              className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-background hover:text-primary-text"
            >
              <IconFolderOpen className="size-[14px]" />
            </button>
          )}
          {h.path && (
            <button
              type="button"
              title="在资源管理器中定位"
              aria-label="定位"
              onClick={(e) => { e.stopPropagation(); revealArchive(h.path!, toast); }}
              className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground"
            >
              <IconReveal className="size-[14px]" />
            </button>
          )}
          <button
            type="button"
            title="移除此记录"
            aria-label="移除"
            onClick={(e) => { e.stopPropagation(); removeHistory(h.taskId); }}
            className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <IconClose className="size-[13px]" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'group flex h-[42px] items-center gap-2.5 rounded-[9px] px-2 text-[13px] transition-colors hover:bg-muted/70 active:bg-[var(--bg-active)]',
        openable && 'cursor-pointer',
      )}
      onClick={openIt}
      {...bind}
      title={h.path ? `${fullName}\n${h.path}` : (h.message || fullName)}
    >
      {menu}
      <span className="relative grid size-7 shrink-0 place-items-center rounded-[7px] bg-muted/70 group-hover:bg-background">
        {hasArchiveName ? (
          <FileGlyph name={fullName} isDir={false} size={18} />
        ) : (
          <KindIcon className="size-[14px] text-primary-text" />
        )}
        <span
          className={cn(
            'absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-background',
            failed ? 'bg-destructive' : interrupted || retryable ? 'bg-[color:var(--warn)]' : 'bg-[color:var(--ok)]',
          )}
        />
      </span>

      <span className={cn('min-w-0 flex-1 truncate font-medium text-foreground', failed && 'text-[color:var(--danger-ink)]')}>
        {fullName}
      </span>

      <span className="shrink-0 rounded bg-muted/80 px-1.5 py-[1px] text-[10.5px] font-medium text-muted-foreground">
        {failed ? (h.status === 'cancelled' ? '取消' : '失败') : meta.badge}
      </span>

      <span className="w-10 shrink-0 text-right text-[11.5px] tabular-nums text-muted-foreground">{fmtAgo(h.at)}</span>

      {h.path && (
        <button
          type="button"
          title="打开文件位置"
          aria-label="定位"
          onClick={(e) => { e.stopPropagation(); revealArchive(h.path!, toast); }}
          className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-background hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
        >
          <IconReveal className="size-[13px]" />
        </button>
      )}
    </div>
  );
}

export default function TaskCenter({ onClose, openArchive }: { onClose: () => void; openArchive?: (path: string) => void }) {
  const { jobs, history, clearHistory } = useTaskHub();
  return (
    <>
      <div className="fixed inset-0 z-70" onMouseDown={onClose} />
      <div className="absolute right-[138px] top-[42px] z-80 flex max-h-[calc(100vh-64px)] w-[360px] flex-col overflow-hidden rounded-[12px] border border-border bg-popover p-2.5 text-popover-foreground shadow-[var(--shadow-sheet)]">
        <div className="mb-1.5 flex items-center justify-between px-1.5 text-[13px] font-semibold">
          <span>队列</span>
          {history.length > 0 && (
            <button
              type="button"
              title="清空历史记录"
              aria-label="清空"
              onClick={clearHistory}
              className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <IconDelete className="size-3.5" />
            </button>
          )}
        </div>
        <div className="flex flex-col gap-1 overflow-auto">
          {jobs.length === 0 && history.length === 0 && (
            <div className="py-6 text-center text-[12.5px] text-muted-foreground">空闲</div>
          )}
          {jobs.map((j) => (
            <div key={j.taskId} className="rounded-[9px] bg-muted/65">
              <RunningCard job={j} />
            </div>
          ))}
          {history.map((h) => (
            <HistoryRow key={h.taskId + h.at} h={h} onOpen={openArchive && ((p) => { openArchive(p); onClose(); })} />
          ))}
        </div>
      </div>
    </>
  );
}
