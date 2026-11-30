/**
 * 应用内浮动预览卡 — 不新开窗口,固定/拖动在主窗右下角,像 ArcZip 的 quick-look。
 * 只读:打开文件、复制路径;加密或不支持的类型给出说明。
 */
import { useEffect, useRef, useState } from 'react';
import type { ArchiveEntry, ArchiveInfo, EntryPreview } from '@shared/types';
import FileGlyph from './FileGlyph';
import AppLogo from './AppLogo';
import { IconClose, IconCopy, IconOpen } from './icons';
import { basename, fmtBytes, fmtMtime, fmtRatio, FORMAT_LABEL } from '../lib/format';
import { cn } from '@/lib/utils';

function fileType(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]{1,8})$/);
  return m ? `${m[1].toUpperCase()} 文件` : '文件';
}

const CARD_W = 320;
const MARGIN = 12;

export default function PreviewCard({ archive, entry, info, selectedCount, selectedSize, onClose }: {
  archive: string;
  entry: ArchiveEntry | null;
  info: ArchiveInfo;
  selectedCount: number;
  selectedSize: number;
  onClose(): void;
}) {
  const [pv, setPv] = useState<EntryPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [opening, setOpening] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ sx: number; sy: number; ox: number; oy: number; w: number; h: number } | null>(null);

  /* Esc 关闭浮卡;不抢输入框的 Esc(搜索框自己会清空) */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === 'Escape' && !t?.closest('input, textarea')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const multi = !entry && selectedCount > 1;
  const title = entry ? entry.name : multi ? `已选 ${selectedCount} 项` : basename(archive);

  /* 选中项变化时重新取预览;目录/多选不提取 */
  useEffect(() => {
    let alive = true;
    if (!entry || entry.isDir) {
      setPv(null);
      setBusy(false);
      setErr('');
      return () => { alive = false; };
    }
    setBusy(true);
    setErr('');
    setPv(null);
    void window.tz.previewEntry(archive, entry.path).then((res) => {
      if (!alive) return;
      if (res.ok) setPv(res.data);
      else setErr(entry.encrypted ? '这个文件已加密，暂时无法预览。' : '这个文件暂时无法预览。');
    }).catch(() => {
      if (alive) setErr('预览提取失败。');
    }).finally(() => {
      if (alive) setBusy(false);
    });
    return () => { alive = false; };
  }, [archive, entry?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  const openEntry = async () => {
    if (!entry || entry.isDir || opening) return;
    setOpening(true);
    setErr('');
    try {
      const t = await window.tz.extractSingleToTemp(archive, entry.path);
      if (!t.ok) { setErr('打开失败，文件可能需要密码。'); return; }
      const o = await window.tz.openPath(t.data);
      if (!o.ok) setErr('无法用默认程序打开这个文件。');
    } finally {
      setOpening(false);
    }
  };

  const copyPath = async () => {
    const text = entry?.path ?? archive;
    try { await navigator.clipboard.writeText(text); } catch { /* 剪贴板失败时保持静默 */ }
  };

  const startDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const card = cardRef.current;
    const parent = card?.parentElement;
    if (!card || !parent) return;
    const cr = card.getBoundingClientRect();
    const pr = parent.getBoundingClientRect();
    drag.current = { sx: e.clientX, sy: e.clientY, ox: cr.left - pr.left, oy: cr.top - pr.top, w: cr.width, h: cr.height };
    setPos({ left: cr.left - pr.left, top: cr.top - pr.top });
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moveDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    const parent = cardRef.current?.parentElement;
    if (!d || !parent) return;
    const { width, height } = parent.getBoundingClientRect();
    const left = Math.min(Math.max(MARGIN, d.ox + e.clientX - d.sx), Math.max(MARGIN, width - d.w - MARGIN));
    const top = Math.min(Math.max(MARGIN, d.oy + e.clientY - d.sy), Math.max(MARGIN, height - d.h - MARGIN));
    setPos({ left, top });
  };
  const endDrag = () => { drag.current = null; setDragging(false); };

  return (
    <div
      ref={cardRef}
      className={cn('preview-card absolute z-30 flex max-h-[calc(100%-24px)] w-[320px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-xl border border-border bg-background shadow-[0_18px_48px_rgba(20,20,40,.18)]', dragging && 'select-none')}
      style={pos ? { left: pos.left, top: pos.top, width: CARD_W } : { right: MARGIN, bottom: MARGIN, width: CARD_W }}
    >
      <div
        className="flex h-9 flex-none cursor-grab items-center gap-2 border-b border-border/65 bg-muted/25 pl-2.5 pr-1.5 active:cursor-grabbing"
        title="拖动移动 · 双击复位"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => setPos(null)}
      >
        <AppLogo className="size-[18px] shrink-0 rounded-[5px]" />
        <b className="min-w-0 flex-1 truncate text-[11.5px] font-semibold" title={entry?.path ?? archive}>{title}</b>
        <button className="app-nodrag inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" title="关闭预览" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}>
          <IconClose className="size-[13px]" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-start gap-2.5 px-3 pb-2 pt-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-[9px] border border-border bg-primary/10">
            <FileGlyph name={entry?.name ?? basename(archive)} isDir={!!entry?.isDir} encrypted={!!entry?.encrypted} size={22} />
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <b className="block break-all text-[12px] font-semibold leading-[1.35]">{title}</b>
            <span className="mt-0.5 block truncate text-[10.5px] text-muted-foreground">
              {entry ? `${entry.isDir ? '文件夹' : fileType(entry.name)} · ${entry.isDir ? '-' : fmtBytes(entry.size)}` : `${FORMAT_LABEL[info.type] ?? `${info.type.toUpperCase()} 压缩包`} · ${fmtBytes(info.physSize)}`}
            </span>
          </div>
        </div>

        {(entry && !entry.isDir) && (
          <div className="flex gap-1.5 px-3 pb-2">
            <button className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[10.5px] text-foreground/85 transition-colors hover:bg-muted disabled:opacity-45" disabled={opening} onClick={() => void openEntry()}>
              <IconOpen className="size-[12px]" />{opening ? '打开中…' : '打开文件'}
            </button>
            <button className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-[10.5px] text-foreground/85 transition-colors hover:bg-muted" onClick={() => void copyPath()}>
              <IconCopy className="size-[12px]" />复制路径
            </button>
          </div>
        )}

        <div className="flex flex-col gap-[4px] border-y border-border/55 bg-muted/20 px-3 py-1.5 text-[10.5px]">
          {entry ? (
            <>
              <InfoRow label="大小" value={entry.isDir ? '-' : fmtBytes(entry.size)} />
              {!entry.isDir && entry.packed > 0 && <InfoRow label="压缩后" value={`${fmtBytes(entry.packed)} (${fmtRatio(entry.size, entry.packed)})`} />}
              <InfoRow label="修改时间" value={entry.mtime ? fmtMtime(entry.mtime) : '-'} />
              <InfoRow label="位置" value={entry.path} title={`${archive}/${entry.path}`} />
              {entry.encrypted && <InfoRow label="加密" value="已加密" warn />}
            </>
          ) : multi ? (
            <>
              <InfoRow label="选中" value={`${selectedCount} 项`} />
              <InfoRow label="合计" value={fmtBytes(selectedSize)} />
            </>
          ) : (
            <>
              <InfoRow label="格式" value={info.type.toUpperCase()} />
              <InfoRow label="项目数" value={`${info.entries.filter((e) => !e.isDir).length}`} />
              <InfoRow label="压缩大小" value={fmtBytes(info.physSize)} />
              <InfoRow label="加密状态" value={info.hasEncrypted ? '包含加密内容' : '无'} warn={info.hasEncrypted} />
            </>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-3 pb-2.5 pt-1.5">
          {err ? (
            <div className="py-4 text-center text-[10.5px] leading-[1.55] text-muted-foreground">{err}</div>
          ) : busy ? (
            <div className="py-4 text-center text-[10.5px] text-muted-foreground">正在提取预览…</div>
          ) : !entry ? (
            <div className="py-4 text-center text-[10.5px] leading-[1.55] text-muted-foreground">{multi ? '多选状态下不显示预览。' : '选择文件后，预览会显示在这里。'}</div>
          ) : entry.isDir ? (
            <div className="py-4 text-center text-[10.5px] text-muted-foreground">文件夹不支持预览</div>
          ) : pv?.kind === 'text' ? (
            <pre className="m-0 max-h-[190px] overflow-auto rounded-md border border-border bg-background px-2 py-1.5 font-mono text-[10.8px] leading-[1.5] whitespace-pre-wrap break-all text-secondary-foreground">{pv.text}{pv.truncated ? '\n…(内容过大,已截断)' : ''}</pre>
          ) : pv?.kind === 'image' ? (
            <img className="mx-auto mt-0.5 block h-auto max-h-[190px] max-w-full rounded-md border border-border bg-background" src={pv.dataUrl} alt={pv.name} />
          ) : (
            <div className="py-4 text-center text-[10.5px] text-muted-foreground">该文件类型暂不支持内置预览，可直接打开查看。</div>
          )}
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value, title, warn }: { label: string; value: string; title?: string; warn?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <b className={cn('min-w-0 truncate font-medium', warn && 'text-[color:var(--warn)]')} title={title ?? value}>{value}</b>
    </div>
  );
}
