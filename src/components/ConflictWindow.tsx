/**
 * 独立冲突窗口 — 砍掉三段冗长导语与单选框二次点击,
 * 左右并排视觉差异高亮对比 + 底栏 1 次点击完成决策(跳过 / 保留两者 / 覆盖)。
 */
import { useEffect, useState } from 'react';
import type { ConflictChoice, ConflictRequest } from '@shared/types';
import AppLogo from './AppLogo';
import FileGlyph from './FileGlyph';
import { IconClose } from './icons';
import { basename, fmtBytes, parentDir } from '../lib/format';
import { cn } from '@/lib/utils';

function targetPath(dest: string, entry: string): string {
  return `${dest.replace(/[\\/]+$/, '')}\\${entry.replace(/\//g, '\\')}`;
}

export default function ConflictWindow() {
  const [req, setReq] = useState<ConflictRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    void window.tz.conflictContext().then(setReq);
  }, []);

  const first = req?.conflicts[0];
  const fullTarget = req && first ? targetPath(req.dest, first.entry) : '';
  const fileName = first ? basename(first.entry) : '—';
  const dirPath = fullTarget ? parentDir(fullTarget) : '';
  const totalCount = req?.conflicts.length ?? 0;

  const isBigger = !!(first && first.incomingSize > first.existingSize);
  const isNewer = !!(first && first.incomingMtime && first.existingMtime && first.incomingMtime > first.existingMtime);

  const submit = async (choice: ConflictChoice) => {
    if (busy || !req) return;
    setBusy(true);
    setErr('');
    try {
      const r = await window.tz.conflictSubmit(choice);
      if (!r.ok) { setErr(r.message); setBusy(false); }
    } catch (e) {
      setErr((e as Error).message ?? '提交失败');
      setBusy(false);
    }
  };

  return (
    <div className="flex h-screen select-none flex-col overflow-hidden bg-background text-foreground">
      <header className="app-drag flex h-[44px] shrink-0 items-center gap-2.5 bg-muted/65 pl-4 text-[13px] font-semibold">
        <AppLogo className="size-[20px] shrink-0" />
        <span>同名文件</span>
        {totalCount > 1 && (
          <span className="rounded-full bg-background px-2 py-0.5 text-[11.5px] font-medium tabular-nums text-secondary-foreground ring-1 ring-border/70">
            共 {totalCount} 项
          </span>
        )}
        <div className="app-nodrag ml-auto flex items-center">
          <button
            type="button"
            aria-label="关闭"
            title="取消并关闭"
            onClick={() => void window.tz.conflictCancel()}
            className="inline-flex h-[44px] w-[44px] items-center justify-center text-muted-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground"
          >
            <IconClose className="size-3.5" />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <FileGlyph name={fileName} isDir={false} size={22} />
          <div className="min-w-0 flex-1">
            <b className="block truncate text-[15px] font-bold text-foreground" title={fullTarget}>{fileName}</b>
            <span className="block truncate font-mono text-[11.5px] text-muted-foreground" title={dirPath}>{dirPath}</span>
          </div>
        </div>

        {/* 左右对称 PK 卡片 */}
        <div className="grid grid-cols-[1fr_20px_1fr] items-center gap-2 tabular-nums">
          <div className="flex flex-col gap-1 rounded-[10px] bg-muted/70 px-3.5 py-3">
            <span className="text-[11.5px] font-semibold text-muted-foreground">目标目录现有</span>
            <b className="text-[15px] font-bold text-foreground">{fmtBytes(first?.existingSize ?? 0)}</b>
            <span className="truncate text-[11.5px] text-muted-foreground">{first?.existingMtime || '—'}</span>
          </div>

          <span className="text-center font-bold text-muted-foreground">→</span>

          <div className="flex flex-col gap-1 rounded-[10px] bg-primary/[.08] px-3.5 py-3 ring-1.5 ring-primary">
            <span className="text-[11.5px] font-semibold text-primary-text">压缩包内</span>
            <b className="text-[15px] font-bold text-foreground">
              {fmtBytes(first?.incomingSize ?? 0)}
              {isBigger && <span className="ml-1 text-[12px] text-[color:var(--ok-ink)]">↑</span>}
            </b>
            <span className={cn('truncate text-[11.5px]', isNewer ? 'font-semibold text-[color:var(--ok-ink)]' : 'text-secondary-foreground')}>
              {first?.incomingMtime || '—'}
            </span>
          </div>
        </div>

        {err && (
          <div className="rounded-lg bg-destructive/10 px-3 py-1.5 text-[12px] text-destructive">
            {err}
          </div>
        )}
      </div>

      {/* 底栏:1 次点击直接决策 */}
      <footer className="mt-auto flex h-[54px] shrink-0 items-center justify-between border-t border-border/70 px-5">
        <span className="text-[12px] text-muted-foreground">
          {totalCount > 1 ? `应用到全部 ${totalCount} 项` : ''}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy || !req}
            onClick={() => void submit('skip')}
            className="h-8 rounded-lg px-3.5 text-[12.5px] font-medium text-secondary-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-45"
          >
            跳过
          </button>
          <button
            type="button"
            disabled={busy || !req}
            onClick={() => void submit('rename')}
            className="h-8 rounded-lg bg-muted px-3.5 text-[12.5px] font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-45"
          >
            保留两者
          </button>
          <button
            type="button"
            disabled={busy || !req}
            onClick={() => void submit('overwrite')}
            className="h-8 rounded-lg bg-primary px-4 text-[12.5px] font-semibold text-primary-foreground shadow-[0_4px_12px_-4px_color-mix(in_srgb,var(--primary)_45%,transparent)] transition-colors hover:bg-primary/90 disabled:opacity-45"
          >
            覆盖
          </button>
        </div>
      </footer>
    </div>
  );
}
