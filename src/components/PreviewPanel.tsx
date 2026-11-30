/**
 * 右侧内容预览栏 — Content-First Inspector:
 * 零冗余键值表,把空间全留给带行号代码/图片内容本身;
 * 内置一键 SHA-256 / MD5 / CRC32 哈希校验与归档压缩率体检条;
 * 完整透传已解锁密码,未解锁加密文件提供一键解锁按钮。
 */
import { useEffect, useMemo, useState } from 'react';
import type { ArchiveEntry, ArchiveInfo, EntryPreview, FileHashResult } from '@shared/types';
import FileGlyph from './FileGlyph';
import { IconClose, IconCopy, IconHash, IconOpen, IconUnlock } from './icons';
import { basename, fmtBytes, fmtRatio } from '../lib/format';
import { useToast } from './ui';
import { cn } from '@/lib/utils';

export default function PreviewPanel({
  archive,
  password,
  entry,
  info,
  selectedCount,
  selectedSize,
  open,
  onClose,
  onUnlock,
}: {
  archive: string;
  password?: string;
  entry: ArchiveEntry | null;
  info: ArchiveInfo;
  selectedCount: number;
  selectedSize: number;
  open: boolean;
  onClose(): void;
  onUnlock?(): void;
}) {
  const toast = useToast();
  const [pv, setPv] = useState<EntryPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [opening, setOpening] = useState(false);
  const [hash, setHash] = useState<FileHashResult | null>(null);
  const [hashing, setHashing] = useState(false);

  const multi = !entry && selectedCount > 1;

  useEffect(() => {
    let alive = true;
    setHash(null);
    setHashing(false);
    if (!entry || entry.isDir) {
      setPv(null);
      setBusy(false);
      setErr('');
      return () => { alive = false; };
    }
    setBusy(true);
    setErr('');
    setPv(null);
    void window.tz.previewEntry(archive, entry.path, password).then((res) => {
      if (!alive) return;
      if (res.ok) setPv(res.data);
      else setErr(entry.encrypted && !password ? '需要密码解锁' : '无法预览此文件');
    }).catch(() => {
      if (alive) setErr('提取预览失败');
    }).finally(() => {
      if (alive) setBusy(false);
    });
    return () => { alive = false; };
  }, [archive, entry?.path, password]); // eslint-disable-line react-hooks/exhaustive-deps

  const openEntry = async () => {
    if (!entry || entry.isDir || opening) return;
    setOpening(true);
    setErr('');
    try {
      const t = await window.tz.extractSingleToTemp(archive, entry.path, password);
      if (!t.ok) { setErr(t.message || '打开失败'); return; }
      const o = await window.tz.openPath(t.data);
      if (!o.ok) setErr('无法调用系统程序打开');
    } finally {
      setOpening(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`已复制 ${label}`);
    } catch { /* ignore */ }
  };

  const calcHash = async () => {
    if (hashing) return;
    if (hash) { setHash(null); return; }
    setHashing(true);
    try {
      const r = entry && !entry.isDir
        ? await window.tz.hashEntry(archive, entry.path, password)
        : await window.tz.hashFile(archive);
      if (r.ok) setHash(r.data);
      else toast(r.message || '校验失败', 'err');
    } finally {
      setHashing(false);
    }
  };

  const textLines = useMemo(() => {
    if (pv?.kind !== 'text' || pv.text == null) return null;
    const raw = pv.text.replace(/\r\n/g, '\n');
    return raw.split('\n').slice(0, 400);
  }, [pv]);

  const extLabel = useMemo(() => {
    const n = entry?.name ?? '';
    const dot = n.lastIndexOf('.');
    return dot > 0 ? n.slice(dot + 1).toUpperCase() : 'FILE';
  }, [entry?.name]);

  const archiveStats = useMemo(() => {
    const files = info.entries.filter((e) => !e.isDir);
    const totalRaw = files.reduce((s, e) => s + e.size, 0);
    const savedPct = totalRaw > 0 ? Math.max(0, Math.min(99, Math.round((1 - info.physSize / totalRaw) * 100))) : 0;
    return { count: files.length, totalRaw, savedPct };
  }, [info]);

  return (
    <aside
      aria-hidden={!open}
      className={cn(
        'preview-panel detail-pane relative h-full shrink-0 overflow-hidden',
        'transition-[width] motion-reduce:transition-none',
        open ? 'duration-[260ms] ease-[var(--ease-out)]' : 'duration-[200ms] ease-[var(--ease-in)]',
      )}
      style={{ width: open ? 264 : 0 }}
    >
      <div
        className={cn(
          'flex h-full w-[264px] shrink-0 flex-col border-l border-border bg-muted/35',
          'transition-opacity motion-reduce:transition-none',
          open ? 'duration-[260ms] ease-[var(--ease-out)]' : 'duration-[200ms] ease-[var(--ease-in)]',
          !open && 'pointer-events-none opacity-0',
        )}
      >
        {/* 顶栏:当前文件名 + 纯图标动作 */}
        <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border/70 px-3">
          <FileGlyph
            name={entry?.name ?? basename(archive)}
            isDir={!!entry?.isDir}
            encrypted={!!entry?.encrypted}
            size={18}
          />
          <b className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-foreground" title={entry?.path ?? archive}>
            {entry ? entry.name : multi ? `${selectedCount} 项` : basename(archive)}
          </b>
          {(!entry || !entry.isDir) && (
            <button
              type="button"
              disabled={hashing}
              title="计算 SHA-256 / MD5 / CRC32 校验值"
              aria-label="计算哈希"
              aria-pressed={!!hash}
              onClick={() => void calcHash()}
              className={cn(
                'grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40',
                hash && 'bg-primary/12 text-primary-text',
              )}
            >
              <IconHash className="size-[13px]" />
            </button>
          )}
          {entry && !entry.isDir && (
            <>
              <button
                type="button"
                disabled={opening}
                title="用外部程序打开"
                aria-label="打开文件"
                onClick={() => void openEntry()}
                className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
              >
                <IconOpen className="size-[13px]" />
              </button>
              <button
                type="button"
                title="复制路径"
                aria-label="复制路径"
                onClick={() => void copyText(entry.path, '路径')}
                className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <IconCopy className="size-[13px]" />
              </button>
            </>
          )}
          <button
            type="button"
            title="关闭预览 (Space / Alt+D)"
            aria-label="关闭预览"
            onClick={onClose}
            className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <IconClose className="size-[13px]" />
          </button>
        </header>

        {/* 哈希指纹折叠卡(按需展开,点任一行即复制) */}
        {(hash || hashing) && (
          <div className="shrink-0 border-b border-border/70 bg-background/85 px-3 py-2">
            {hashing ? (
              <div className="text-[11.5px] text-muted-foreground">正在计算哈希…</div>
            ) : hash && (
              <div className="flex flex-col gap-1 font-mono text-[10.5px]">
                {([
                  ['SHA256', hash.sha256],
                  ['MD5', hash.md5],
                  ['CRC32', hash.crc32],
                ] as const).map(([k, v]) => (
                  <button
                    key={k}
                    type="button"
                    title={`点击复制 ${k}: ${v}`}
                    onClick={() => void copyText(v, k)}
                    className="group flex items-center gap-2 rounded px-1 py-0.5 text-left transition-colors hover:bg-muted"
                  >
                    <span className="w-11 shrink-0 font-semibold text-primary-text">{k}</span>
                    <span className="min-w-0 flex-1 truncate text-secondary-foreground">{v}</span>
                    <IconCopy className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 主视口:100% 聚焦内容本身 */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {err ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-4 text-center">
              <div className="text-[12px] text-muted-foreground">{err}</div>
              {entry?.encrypted && onUnlock && (
                <button
                  type="button"
                  onClick={onUnlock}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-primary/10 px-3 text-[12px] font-semibold text-primary-text transition-colors hover:bg-primary/16"
                >
                  <IconUnlock className="size-3.5" />
                  <span>解锁</span>
                </button>
              )}
            </div>
          ) : busy ? (
            <div className="grid flex-1 place-items-center text-[12px] text-muted-foreground">读取中…</div>
          ) : !entry ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 text-center">
              <FileGlyph name={basename(archive)} isDir={false} size={46} tag />
              <div className="text-[13px] font-semibold text-foreground">
                {multi ? `${selectedCount} 项 · ${fmtBytes(selectedSize)}` : `${info.type.toUpperCase()} · ${fmtBytes(info.physSize)}`}
              </div>
              {!multi && (
                <div className="w-full max-w-[210px] space-y-1.5">
                  <div className="flex items-center justify-between text-[11.5px] tabular-nums text-muted-foreground">
                    <span>{archiveStats.count} 个文件</span>
                    <span>{archiveStats.savedPct > 0 ? `省 ${archiveStats.savedPct}%` : fmtBytes(archiveStats.totalRaw)}</span>
                  </div>
                  {archiveStats.totalRaw > 0 && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-border/80">
                      <i
                        className="block h-full rounded-full bg-primary"
                        style={{ width: `${Math.max(6, Math.min(100, 100 - archiveStats.savedPct))}%` }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : entry.isDir ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
              <FileGlyph name={entry.name} isDir size={44} />
              <div className="text-[12.5px] text-muted-foreground">文件夹</div>
            </div>
          ) : pv?.kind === 'text' && textLines ? (
            <div className="pv-text min-h-0 flex-1 overflow-auto px-3 py-2.5 font-mono text-[12px] leading-[1.6]">
              {textLines.map((ln, idx) => (
                <div key={idx} className="grid grid-cols-[26px_minmax(0,1fr)] gap-2.5">
                  <span className="select-none text-right tabular-nums text-muted-foreground/65">{idx + 1}</span>
                  <span className="whitespace-pre-wrap break-all text-foreground">{ln || ' '}</span>
                </div>
              ))}
              {pv.truncated && (
                <div className="mt-2 text-center text-[11.5px] text-muted-foreground">… 已截断 (64 KB)</div>
              )}
            </div>
          ) : pv?.kind === 'image' && pv.dataUrl ? (
            <div className="grid flex-1 place-items-center overflow-auto p-3">
              <img className="block max-h-full max-w-full rounded-md object-contain shadow-xs" src={pv.dataUrl} alt={pv.name} />
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
              <FileGlyph name={entry.name} isDir={false} encrypted={entry.encrypted} size={46} tag />
              <button
                type="button"
                disabled={opening}
                onClick={() => void openEntry()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-background px-3 text-[12px] font-medium text-foreground shadow-xs ring-1 ring-border transition-colors hover:bg-accent"
              >
                <IconOpen className="size-3.5" />
                <span>{opening ? '打开中…' : '用默认程序打开'}</span>
              </button>
            </div>
          )}
        </div>

        {/* 底边微状态栏 */}
        {entry && !entry.isDir && (
          <footer className="flex h-[26px] shrink-0 items-center justify-between border-t border-border/60 px-3 text-[11.5px] tabular-nums text-muted-foreground">
            <span>{extLabel}{textLines ? ' · UTF-8' : ''}</span>
            <span>
              {textLines ? `${textLines.length} lines` : fmtBytes(entry.size)}
              {!textLines && entry.packed > 0 ? ` (${fmtRatio(entry.size, entry.packed)})` : ''}
            </span>
          </footer>
        )}
      </div>
    </aside>
  );
}
