/**
 * 任务中心页 — 顶部统计条 · 左侧五分类(全部/进行中/已完成/已取消/失败) · 右侧任务列表
 * 分类口径:中断与可重试不假定成败,归入「失败」档但保留各自文案(见 HistoryRow)。
 */
import { useState } from 'react';
import { useTaskHub } from '../components/ui';
import { RunningCard, HistoryRow } from '../components/TaskCenter';
import { Button } from '../components/ui/button';
import { cn } from '@/lib/utils';

type TabKey = 'all' | 'running' | 'done' | 'cancelled' | 'failed';

export default function TasksPage({ openArchive }: { openArchive?: (path: string) => void }) {
  const { jobs, history, clearHistory, removeHistory } = useTaskHub();
  const [tab, setTab] = useState<TabKey>('all');

  const nDone = history.filter((h) => h.status === 'done').length;
  const nCancelled = history.filter((h) => h.status === 'cancelled').length;
  const nFailed = history.filter((h) => h.status === 'error' || h.status === 'interrupted' || h.status === 'retryable').length;

  const TABS: { k: TabKey; label: string; n: number }[] = [
    { k: 'all', label: '全部', n: jobs.length + history.length },
    { k: 'running', label: '进行中', n: jobs.length },
    { k: 'done', label: '已完成', n: nDone },
    { k: 'cancelled', label: '已取消', n: nCancelled },
    { k: 'failed', label: '失败', n: nFailed },
  ];

  const doneHistory = history.filter((h) => h.status === 'done');
  const shownHistory = tab === 'all' ? history
    : tab === 'done' ? doneHistory
    : tab === 'cancelled' ? history.filter((h) => h.status === 'cancelled')
    : tab === 'failed' ? history.filter((h) => h.status === 'error' || h.status === 'interrupted' || h.status === 'retryable')
    : [];
  const showRunning = tab === 'all' || tab === 'running';
  /* 只清成功项:失败与取消的记录是用户排查问题的线索,不能顺手带走 */
  const clearDone = () => doneHistory.forEach((h) => removeHistory(h.taskId));

  const tabCls = (on: boolean) => cn(
    'relative flex h-[34px] items-center gap-[7px] rounded-[10px] px-2.5 text-left text-[12.5px]',
    'text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-[var(--bg-active)]',
    on && 'bg-primary/[.12] font-semibold text-primary hover:bg-primary/[.12] active:bg-primary/20 before:absolute before:left-0 before:top-1/2 before:h-4 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-primary',
  );

  const Empty = ({ text, hint }: { text: string; hint?: string }) => (
    <div className="flex flex-col items-center gap-2.5 py-16 text-center text-[13px] text-muted-foreground">
      {text}
      {hint && <small className="text-[11.5px]">{hint}</small>}
    </div>
  );

  return (
    <div className="min-h-0 flex-1 overflow-auto px-8 pt-[26px] pb-12">
      <div className="mb-4">
        <h2 className="text-[19px] font-bold">任务中心</h2>
        <p className="mt-1 text-[12.5px] text-muted-foreground">压缩 · 解压 · 测试 · 删除任务都在这里跟踪,可随时暂停或取消。</p>
      </div>

      {/* 统计条:四态一目了然;右侧只清理成功项 */}
      <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[12px] border border-border bg-card px-4 py-3">
        {([['进行中', jobs.length, 'text-primary'], ['已完成', nDone, 'text-[color:var(--ok)]'], ['已取消', nCancelled, 'text-muted-foreground'], ['失败', nFailed, nFailed ? 'text-destructive' : 'text-muted-foreground']] as const).map(([label, n, cls], i) => (
          <div key={label} className="flex items-center gap-4">
            {i > 0 && <span className="h-6 w-px bg-border" aria-hidden />}
            <div className="flex flex-col">
              <b className={cn('text-[17px] font-bold leading-tight tabular-nums', cls)}>{n}</b>
              <span className="text-[11.5px] text-muted-foreground">{label}</span>
            </div>
          </div>
        ))}
        {nDone > 0 && (
          <Button variant="ghost" size="sm" className="ml-auto h-[27px] gap-[7px] px-[9px] text-xs font-normal" onClick={clearDone}>
            清理已完成
          </Button>
        )}
      </div>

      <div className="grid grid-cols-[148px_minmax(0,1fr)] items-start gap-[22px]">
        <aside className="sticky top-0 flex flex-col gap-0.5">
          {TABS.map((t) => (
            <button key={t.k} className={tabCls(tab === t.k)} onClick={() => setTab(t.k)}>
              {t.label}
              <em className="ml-auto text-[11px] not-italic tabular-nums text-muted-foreground">{t.n}</em>
            </button>
          ))}
        </aside>

        <div className="flex min-w-0 flex-col gap-1.5">
          {showRunning && jobs.map((j) => (
            <div key={j.taskId} className="overflow-hidden rounded-[12px] border border-border bg-card">
              <RunningCard job={j} />
            </div>
          ))}

          {/* 空态只在「这一档确实没东西」时给:有进行中任务时不再旁边挂一句空白提示 */}
          {shownHistory.length === 0 && !(showRunning && jobs.length > 0) && (
            <Empty
              text={tab === 'running' ? '当前没有进行中的任务'
                : tab === 'all' ? '还没有任务记录'
                : `没有${TABS.find((t) => t.k === tab)?.label}的任务`}
              hint={tab === 'running' ? '从首页或浏览页发起的压缩/解压会出现在这里'
                : tab === 'all' ? '从首页或浏览页发起的任务会在这里跟踪'
                : undefined} />
          )}

          {shownHistory.length > 0 && (
            <div className="flex flex-col gap-0.5">
              {tab === 'all' && (
                <div className="mb-1.5 flex items-center justify-between gap-3 text-[11.5px] text-muted-foreground">
                  <span>最近 {history.length} 条记录(仅本次会话)</span>
                  <Button variant="ghost" size="sm" className="h-[27px] gap-[7px] px-[9px] text-xs font-normal" onClick={clearHistory}>清空</Button>
                </div>
              )}
              {shownHistory.map((h) => <HistoryRow key={h.taskId + h.at} h={h} onOpen={openArchive} />)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
