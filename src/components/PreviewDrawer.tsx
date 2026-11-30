/**
 * 右侧独立预览抽屉 — 零键值表、纯内容视口 + 密码本自动透传。
 */
import { useEffect, useState } from 'react';
import type { EntryPreview, PreviewPayload } from '@shared/types';
import AppLogo from './AppLogo';
import FileGlyph from './FileGlyph';
import { IconClose, IconCopy, IconOpen } from './icons';
import { basename, fmtBytes, fmtRatio, FORMAT_LABEL } from '../lib/format';

export default function PreviewDrawer() {
  const [ctx, setCtx] = useState<PreviewPayload | null>(null);
  const [pv, setPv] = useState<EntryPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    let alive = true;
    void window.tz.previewContext().then((p) => { if (alive) setCtx(p); });
    const off = window.tz.onPreviewData((p) => setCtx(p));
    return () => { alive = false; off(); };
  }, []);

  useEffect(() => {
    let alive = true;
    const entry = ctx?.entry;
    if (!ctx || !entry || entry.isDir) {
      setPv(null);
      setBusy(false);
      setErr('');
      return () => { alive = false; };
    }
    setBusy(true);
    setErr('');
    setPv(null);
    void (async () => {
      try {
        const hit = entry.encrypted ? await window.tz.pwbookFind(ctx.archive).catch(() => null) : null;
        const pw = hit && hit.ok && hit.data ? hit.data : undefined;
        const res = await window.tz.previewEntry(ctx.archive, entry.path, pw);
        if (!alive) return;
        if (res.ok) setPv(res.data);
        else setErr(entry.encrypted ? '加密文件' : '暂不支持预览');
      } catch {
        if (alive) setErr('提取失败');
      } finally {
        if (alive) setBusy(false);
      }
    })();
    return () => { alive = false; };
  }, [ctx?.archive, ctx?.entry?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  const openEntry = async () => {
    if (!ctx?.entry || ctx.entry.isDir || opening) return;
    setOpening(true);
    setErr('');
    try {
      const hit = ctx.entry.encrypted ? await window.tz.pwbookFind(ctx.archive).catch(() => null) : null;
      const pw = hit && hit.ok && hit.data ? hit.data : undefined;
      const t = await window.tz.extractSingleToTemp(ctx.archive, ctx.entry.path, pw);
      if (!t.ok) { setErr('需要密码'); return; }
      const o = await window.tz.openPath(t.data);
      if (!o.ok) setErr('无法打开');
    } finally {
      setOpening(false);
    }
  };

  const copyPath = async () => {
    const text = ctx?.entry?.path ?? ctx?.archive ?? '';
    if (!text) return;
    try { await navigator.clipboard.writeText(text); } catch { /* 剪贴板失败时保持静默 */ }
  };

  const archiveName = ctx ? basename(ctx.archive) : '…';
  const entry = ctx?.entry;
  const multi = !entry && !!ctx && ctx.selectedCount > 1;
  const lines = pv?.kind === 'text' && pv.text != null ? pv.text.split(/\r?\n/).slice(0, 400) : [];
  const extLabel = entry?.name.includes('.') ? entry.name.slice(entry.name.lastIndexOf('.') + 1).toUpperCase() : 'FILE';

  return (
    <div className="h-screen w-screen overflow-hidden bg-transparent p-2">
      <div className="drawer-card flex h-full flex-col overflow-hidden rounded-[14px] border border-border bg-background shadow-[0_20px_48px_rgba(20,20,40,.22)]">
        <header className="flex h-10 flex-none items-center gap-2 border-b border-border/65 px-3">
          <AppLogo className="size-[18px] shrink-0 rounded-[4px]" />
          <b className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-foreground" title={entry?.path ?? ctx?.archive ?? ''}>
            {entry ? entry.name : multi ? `${ctx.selectedCount} 项` : archiveName}
          </b>
          {entry && !entry.isDir && (
            <button
              className="inline-flex h-6 shrink-0 items-center justify-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-45"
              title="打开"
              disabled={opening}
              onClick={() => void openEntry()}
            >
              <IconOpen className="size-3.5" />
              <span className="btn-lbl">打开</span>
            </button>
          )}
          <button
            className="inline-flex h-6 shrink-0 items-center justify-center gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title="复制路径"
            onClick={() => void copyPath()}
          >
            <IconCopy className="size-3.5" />
            <span className="btn-lbl">复制</span>
          </button>
          <button
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title="关闭 (Alt+D)"
            onClick={() => window.tz.winClose()}
          >
            <IconClose className="size-[13px]" />
          </button>
        </header>

        {!ctx ? (
          <div className="grid flex-1 place-items-center text-[11.5px] text-muted-foreground">…</div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {err ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
                  <FileGlyph name={entry?.name ?? archiveName} isDir={!!entry?.isDir} encrypted={!!entry?.encrypted} size={36} />
                  <span className="text-[11.5px] text-muted-foreground">{err}</span>
                </div>
              ) : busy ? (
                <div className="grid flex-1 place-items-center text-[11.5px] text-muted-foreground">读取中…</div>
              ) : !entry || entry.isDir ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
                  <FileGlyph name={entry?.name ?? archiveName} isDir={!!entry?.isDir} encrypted={!!ctx.hasEncrypted} size={40} />
                  <span className="text-[12px] font-medium text-foreground">
                    {entry?.isDir ? entry.name : multi ? `${ctx.selectedCount} 项 · ${fmtBytes(ctx.selectedSize)}` : `${FORMAT_LABEL[ctx.format] ?? ctx.format.toUpperCase()} · ${ctx.entryCount} 项`}
                  </span>
                  <span className="text-[11px] tabular-nums text-muted-foreground">{fmtBytes(ctx.archiveSize)}</span>
                </div>
              ) : pv?.kind === 'text' ? (
                <div className="min-h-0 flex-1 overflow-auto bg-muted/25 py-2 font-mono text-[11.5px] leading-[1.6]">
                  {lines.map((line, i) => (
                    <div key={i} className="flex px-2.5 hover:bg-muted/55">
                      <span className="w-7 shrink-0 select-none pr-2 text-right tabular-nums text-muted-foreground/55">{i + 1}</span>
                      <span className="min-w-0 flex-1 whitespace-pre-wrap break-all text-secondary-foreground">{line || ' '}</span>
                    </div>
                  ))}
                  {pv.truncated && <div className="px-3 pt-1.5 text-[11px] text-muted-foreground">…</div>}
                </div>
              ) : pv?.kind === 'image' ? (
                <div className="grid min-h-0 flex-1 place-items-center overflow-hidden bg-muted/25 p-3">
                  <img className="block max-h-full max-w-full rounded object-contain" src={pv.dataUrl} alt={pv.name} />
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
                  <FileGlyph name={entry.name} isDir={false} encrypted={entry.encrypted} size={40} />
                  <span className="text-[11.5px] text-muted-foreground">{fmtBytes(entry.size)}</span>
                </div>
              )}
            </div>

            <footer className="flex h-6 flex-none items-center justify-between gap-2 border-t border-border/55 bg-background px-3 text-[11px] tabular-nums text-muted-foreground">
              <span className="truncate">
                {pv?.kind === 'text' ? `${extLabel} · ${lines.length} 行`
                  : entry && !entry.isDir ? fmtBytes(entry.size)
                  : `${ctx.format.toUpperCase()} · ${ctx.entryCount} 项`}
              </span>
              <span className="shrink-0">
                {entry && !entry.isDir && entry.packed > 0 ? fmtRatio(entry.size, entry.packed) : fmtBytes(ctx.archiveSize)}
              </span>
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}
