/**
 * 独立冲突窗口(参考 Bandizip「重复的文件」):右键解压遇到同名文件时单独弹出,
 * 不打开主界面。展示目标完整路径 + 现有/要解压文件的大小与时间对比,
 * 选择 跳过/覆盖/重命名 后由主进程直接启动解压任务。
 */
import { useEffect, useState } from 'react';
import type { ConflictChoice, ConflictRequest } from '@shared/types';
import AppLogo from './AppLogo';
import { IconClose } from './icons';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';

function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function targetPath(dest: string, entry: string): string {
  return `${dest.replace(/[\\/]+$/, '')}\\${entry.replace(/\//g, '\\')}`;
}

function FileCard({ title, size, mtime }: { title: string; size: number; mtime: string }) {
  return (
    <div className="min-w-0 flex-1 rounded-[10px] border border-border bg-secondary/40 px-4 py-3">
      <div className="text-[12px] font-semibold text-foreground">{title}</div>
      <div className="mt-2 text-[13px] font-medium tabular-nums text-foreground">{fmtSize(size)}</div>
      <div className="mt-1 truncate text-[11.5px] tabular-nums text-muted-foreground" title={mtime}>{mtime || '—'}</div>
    </div>
  );
}

export default function ConflictWindow() {
  const [req, setReq] = useState<ConflictRequest | null>(null);
  const [choice, setChoice] = useState<ConflictChoice>('overwrite');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    void window.tz.conflictContext().then(setReq);
  }, []);

  const first = req?.conflicts[0];
  const options: { v: ConflictChoice; label: string; hint?: string }[] = [
    { v: 'skip', label: '跳过已有' },
    { v: 'overwrite', label: '覆盖' },
    { v: 'rename', label: '重命名', hint: first ? `${first.entry.split('/').pop()} (2)` : undefined },
  ];

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      const r = await window.tz.conflictSubmit(choice);
      /* 成功时主进程会直接关窗;失败(引擎未就绪等)必须解锁按钮并说明原因,
         否则窗口留在原地且两个按钮都被 busy 禁用 = 点不动的僵尸窗 */
      if (!r.ok) { setErr(r.message); setBusy(false); }
    } catch (e) {
      setErr((e as Error).message ?? '提交失败');
      setBusy(false);
    }
  };

  return (
    <div className="flex h-screen select-none flex-col overflow-hidden bg-background text-foreground">
      <header className="app-drag flex h-[52px] shrink-0 items-center gap-2.5 border-b border-border/60 pl-5 text-[13px] font-semibold">
        <AppLogo className="size-[22px] shrink-0" />
        <span>TongZip</span>
        <div className="app-nodrag ml-auto flex items-center">
          <button className="inline-flex h-[52px] w-[46px] items-center justify-center text-muted-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground"
            title="关闭" onClick={() => void window.tz.conflictCancel()}><IconClose className="size-3.5" /></button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col px-7 pb-5 pt-5">
        <h1 className="text-[17px] font-bold">存在相同的文件</h1>
        <p className="mt-1.5 text-[12.5px] leading-[1.6] text-muted-foreground">
          {req && req.conflicts.length > 1 ? `目标位置已有 ${req.conflicts.length} 个同名文件,以下为第一个:` : '目标位置已有同名文件:'}
        </p>
        <p className="mt-1.5 break-all text-[12.5px] font-medium text-primary" title={req && first ? targetPath(req.dest, first.entry) : ''}>
          {req && first ? targetPath(req.dest, first.entry) : '—'}
        </p>

        <div className="mt-4 flex gap-3">
          <FileCard title="现有文件" size={first?.existingSize ?? 0} mtime={first?.existingMtime ?? ''} />
          <FileCard title="要解压的文件" size={first?.incomingSize ?? 0} mtime={first?.incomingMtime ?? ''} />
        </div>

        <div className="mt-4 text-[12px] text-muted-foreground">
          选择以下选项{req && req.conflicts.length > 1 ? `(应用到全部 ${req.conflicts.length} 个文件)` : ''}:
        </div>
        <div className="mt-2 flex flex-col gap-1">
          {options.map((o) => (
            <button
              key={o.v}
              type="button"
              onClick={() => setChoice(o.v)}
              className={cn(
                'flex h-[34px] items-center gap-2.5 rounded-lg px-2.5 text-left text-[12.5px] transition-colors',
                choice === o.v ? 'bg-primary/[.10] font-semibold text-primary' : 'text-foreground hover:bg-accent',
              )}
            >
              <span className={cn(
                'grid size-[15px] shrink-0 place-items-center rounded-full border',
                choice === o.v ? 'border-primary' : 'border-border',
              )}>
                {choice === o.v && <i className="size-[7px] rounded-full bg-primary" />}
              </span>
              {o.label}
              {o.hint && <span className="truncate text-[11.5px] font-normal text-muted-foreground">{o.hint}</span>}
            </button>
          ))}
        </div>

        {err && (
          <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/[.06] px-3 py-2 text-[12px] text-destructive">
            {err}
          </div>
        )}

        <div className="mt-auto flex justify-end gap-2 pt-5">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void window.tz.conflictCancel()}>取消</Button>
          <Button size="sm" disabled={busy || !req} onClick={() => void submit()}>确定</Button>
        </div>
      </div>
    </div>
  );
}
