/**
 * 任务中心页 — 单行筛选胶囊顶栏 + 语义化任务流(零解释副标题)
 */
import { useState } from 'react';
import { EmptyState, useTaskHub } from '../components/ui';
import { RunningCard, HistoryRow } from '../components/TaskCenter';
import { IconDelete, IconTasks } from '../components/icons';
import { cn } from '@/lib/utils';

type TabKey = 'all' | 'running' | 'done' | 'failed';

export default function TasksPage({ openArchive }: { openArchive?: (path: string) => void }) {
  const { jobs, history, clearHistory } = useTaskHub();
  const [tab, setTab] = useState<TabKey>('all');

  const nDone = history.filter((h) => h.status === 'done').length;
  const nFailed = history.filter((h) => h.status !== 'done').length;

  const TABS: { k: TabKey; label: string; n: number }[] = [
    { k: 'all', label: '全部', n: jobs.length + history.length },
    { k: 'running', label: '进行中', n: jobs.length },
    { k: 'done', label: '历史', n: nDone },
    ...(nFailed > 0 ? [{ k: 'failed' as const, label: '异常 / 中断', n: nFailed }] : []),
  ];

  const shownHistory = tab === 'all' ? history
    : tab === 'done' ? history.filter((h) => h.status === 'done')
    : tab === 'failed' ? history.filter((h) => h.status !== 'done')
    : [];
  const showRunning = tab === 'all' || tab === 'running';

  return (
    <div className="min-h-0 flex-1 overflow-auto px-8 pt-6 pb-10">
      <div className="mb-4 flex items-center gap-3">
        <h1 className="mr-1 text-[19px] font-bold tracking-[-.01em]">任务中心</h1>
        <div className="inline-flex items-center gap-1 rounded-full bg-muted/75 p-[3px]" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.k}
              type="button"
              role="tab"
              aria-selected={tab === t.k}
              onClick={() => setTab(t.k)}
              className={cn(
                'inline-flex h-[26px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors',
                tab === t.k ? 'bg-background font-semibold text-foreground shadow-[0_1px_2px_rgba(0,0,0,.06)]' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span>{t.label}</span>
              {t.n > 0 && <span className="tabular-nums opacity-75">{t.n}</span>}
            </button>
          ))}
        </div>

        {history.length > 0 && (
          <button
            type="button"
            title="清空任务历史"
            aria-label="清空"
            onClick={clearHistory}
            className="ml-auto inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <IconDelete className="size-[15px]" />
            <span className="btn-lbl">清空</span>
          </button>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        {showRunning && jobs.map((j) => (
          <div key={j.taskId} className="rounded-[12px] bg-muted/65">
            <RunningCard job={j} />
          </div>
        ))}

        {shownHistory.length === 0 && !(showRunning && jobs.length > 0) && (
          <EmptyState icon={<IconTasks />} title="暂无任务" />
        )}

        {shownHistory.length > 0 && (
          <div className="flex flex-col gap-1">
            {shownHistory.map((h) => <HistoryRow key={h.taskId + h.at} h={h} onOpen={openArchive} detailed />)}
          </div>
        )}
      </div>
    </div>
  );
}
