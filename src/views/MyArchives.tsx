/**
 * 我的压缩包页 — 单行筛选搜索顶栏 + 干净数据表(零解释说明文案)
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ArchiveFile, ScanProgress } from '@shared/types';
import FileGlyph from '../components/FileGlyph';
import { ContextMenu, EmptyState, useToast } from '../components/ui';
import {
  IconReveal, IconSpinner, IconFolderOpen, IconCopy, IconRefresh, IconAdd, IconSearch, IconZap, IconArchive,
} from '../components/icons';
import { fmtBytes, parentDir } from '../lib/format';
import { splitStemExt } from './Home';
import { cn } from '@/lib/utils';

let scanCache: ArchiveFile[] | null = null;

type FmtFilter = 'all' | '7z' | 'zip' | 'rar' | 'tar';

function matchFmt(name: string, f: FmtFilter): boolean {
  if (f === 'all') return true;
  const n = name.toLowerCase();
  if (f === '7z') return n.endsWith('.7z') || n.endsWith('.001');
  if (f === 'zip') return n.endsWith('.zip') || n.endsWith('.zipx');
  if (f === 'rar') return n.endsWith('.rar') || n.endsWith('.iso') || n.endsWith('.cab') || n.endsWith('.wim');
  return /\.(tar(\.(gz|bz2|xz|zst))?|tgz|tbz2?|txz|gz|xz|bz2|zst)$/i.test(n);
}

export default function MyArchives({ onOpen, onQuickExtract, onNew }: {
  onOpen(p: string): void;
  onQuickExtract(p: string): void;
  onNew(): void;
}) {
  const toast = useToast();
  const [files, setFiles] = useState<ArchiveFile[] | null>(scanCache);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fmt, setFmt] = useState<FmtFilter>('all');
  const [q, setQ] = useState('');
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; path: string } | null>(null);
  const [sortKey, setSortKey] = useState<'name' | 'size' | 'mtime'>('mtime');
  const [asc, setAsc] = useState(false);

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    const list = (files ?? []).filter((f) => matchFmt(f.name, fmt) && (!kw || f.name.toLowerCase().includes(kw)));
    list.sort((a, b) => {
      const r = sortKey === 'name' ? a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true })
        : sortKey === 'size' ? a.size - b.size
        : a.mtime.localeCompare(b.mtime);
      return asc ? r : -r;
    });
    return list;
  }, [files, fmt, q, sortKey, asc]);

  const head = (k: 'name' | 'size' | 'mtime', label: string) => (
    <button
      type="button"
      className={cn(
        'flex min-w-0 items-center gap-1 truncate text-left text-[12px] transition-colors hover:text-foreground',
        sortKey === k && 'font-semibold text-foreground',
      )}
      title={`按${label}排序`}
      onClick={() => { if (sortKey === k) setAsc(!asc); else { setSortKey(k); setAsc(k === 'name'); } }}
    >
      {label}{sortKey === k ? (asc ? ' ↑' : ' ↓') : ''}
    </button>
  );

  const rescan = useCallback(() => {
    setScanning(true); setErr(null); setProgress(null);
    void window.tz.scanArchives().then((r) => {
      setScanning(false); setProgress(null);
      if (r.ok) { scanCache = r.data; setFiles(r.data); }
      else { setErr(r.message); setFiles(scanCache ?? []); }
    });
  }, []);
  useEffect(rescan, [rescan]);

  useEffect(() => {
    const off = window.tz.onScanProgress?.((p) => setProgress(p));
    return () => off?.();
  }, []);

  const totalCount = files?.length ?? 0;

  return (
    <div className="min-h-0 flex-1 overflow-auto px-8 pt-6 pb-10">
      {/* 单行紧凑顶栏:标题 + 格式胶囊 + 搜索框 + 纯图标扫描/新建 */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="mr-1 text-[19px] font-bold tracking-[-.01em]">我的压缩包</h1>

        <div className="inline-flex items-center gap-1 rounded-full bg-muted/75 p-[3px]" role="group" aria-label="格式筛选">
          {([
            ['all', `全部${totalCount ? ` ${totalCount}` : ''}`],
            ['7z', '7Z'],
            ['zip', 'ZIP'],
            ['rar', 'RAR'],
            ['tar', 'TAR'],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFmt(k)}
              className={cn(
                'h-[26px] rounded-full px-2.5 text-[12px] font-medium transition-colors',
                fmt === k ? 'bg-background font-semibold text-foreground shadow-[0_1px_2px_rgba(0,0,0,.06)]' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <div className="flex h-8 w-[184px] items-center gap-1.5 rounded-lg bg-muted/70 px-2.5 text-muted-foreground transition-colors focus-within:bg-background focus-within:ring-2 focus-within:ring-ring/35">
            <IconSearch className="size-3.5 shrink-0" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setQ(''); }}
              placeholder="过滤"
              aria-label="过滤压缩包"
              className="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>
          <button
            type="button"
            disabled={scanning}
            onClick={rescan}
            title="重新扫描目录"
            aria-label="重新扫描"
            className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg bg-muted/70 px-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
          >
            <IconRefresh className={cn('size-[14px]', scanning && 'spin')} />
            <span className="btn-lbl">扫描</span>
          </button>
          <button
            type="button"
            onClick={onNew}
            title="新建压缩包 (Ctrl+N)"
            aria-label="新建压缩包"
            className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg bg-primary px-2.5 text-[12.5px] font-semibold text-primary-foreground shadow-[0_4px_12px_-4px_color-mix(in_srgb,var(--primary)_45%,transparent)] transition-colors hover:bg-primary/90"
          >
            <IconAdd className="size-[15px]" />
            <span className="btn-lbl">新建</span>
          </button>
        </div>
      </div>

      {scanning && !files?.length && (
        <div className="mb-4">
          <div className="mb-2 flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <IconSpinner className="spin size-[14px]" />
            <span>{progress?.current ? `${progress.current}…` : '扫描中…'}</span>
          </div>
          <div className="h-[3px] w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
              style={{ width: `${progress && progress.rootsTotal ? Math.max(10, Math.round((progress.rootsDone / progress.rootsTotal) * 100)) : 12}%` }}
            />
          </div>
        </div>
      )}

      {!scanning && files && !filtered.length && (
        <EmptyState icon={<IconArchive />} title={files.length ? '无匹配项' : '未发现压缩包'} />
      )}
      {err && <div className="text-xs text-destructive">{err}</div>}

      {!!filtered.length && (
        <div className="flex flex-col gap-0.5">
          <div className="sticky -top-6 z-[1] grid h-8 grid-cols-[minmax(200px,1.4fr)_minmax(140px,1.1fr)_88px_132px_64px] items-center gap-3 border-b border-border bg-background px-2.5 text-[12px] font-semibold text-muted-foreground">
            {head('name', '名称')}
            <span>位置</span>
            {head('size', '大小')}
            {head('mtime', '修改时间')}
            <span />
          </div>
          {filtered.map((f) => {
            const { stem, ext } = splitStemExt(f.name);
            return (
              <div
                key={f.path}
                className="group grid h-12 cursor-pointer grid-cols-[minmax(200px,1.4fr)_minmax(140px,1.1fr)_88px_132px_64px] items-center gap-3 rounded-[9px] px-2.5 transition-colors hover:bg-muted/70 active:bg-[var(--bg-active)]"
                title={f.path}
                onClick={() => onOpen(f.path)}
                onContextMenu={(e) => { e.preventDefault(); setRowMenu({ x: e.clientX, y: e.clientY, path: f.path }); }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileGlyph name={f.name} isDir={false} size={20} />
                  <span className="truncate text-[14px] font-medium text-foreground">{stem}</span>
                  {ext && <span className="shrink-0 font-mono text-[12px] font-semibold text-primary-text">{ext}</span>}
                </div>
                <span className="truncate font-mono text-[12px] text-muted-foreground">{parentDir(f.path)}</span>
                <span className="truncate text-[12.5px] tabular-nums text-secondary-foreground">{fmtBytes(f.size)}</span>
                <span className="truncate text-[12px] tabular-nums text-muted-foreground">{f.mtime}</span>
                <span className="flex justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <button
                    type="button"
                    title="智能解压"
                    aria-label="智能解压"
                    onClick={(e) => { e.stopPropagation(); onQuickExtract(f.path); }}
                    className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-[var(--bg-active)] hover:text-primary-text"
                  >
                    <IconZap className="size-[14px]" />
                  </button>
                  <button
                    type="button"
                    title="打开所在文件夹"
                    aria-label="定位"
                    onClick={(e) => { e.stopPropagation(); void window.tz.revealInExplorer(f.path); }}
                    className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-[var(--bg-active)] hover:text-foreground"
                  >
                    <IconReveal className="size-[14px]" />
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      )}

      {rowMenu && (() => {
        const p = rowMenu.path;
        const close = () => setRowMenu(null);
        return (
          <ContextMenu
            x={rowMenu.x}
            y={rowMenu.y}
            onClose={close}
            items={[
              { label: '打开', icon: <IconFolderOpen />, onClick: () => { close(); onOpen(p); } },
              { label: '智能解压', icon: <IconZap />, onClick: () => { close(); onQuickExtract(p); } },
              { label: '打开文件位置', icon: <IconReveal />, onClick: () => { close(); void window.tz.revealInExplorer(p); } },
              { label: '复制路径', icon: <IconCopy />, onClick: () => { close(); void navigator.clipboard.writeText(p).then(() => toast('已复制路径')).catch(() => toast('复制失败', 'err')); } },
            ]}
          />
        );
      })()}
    </div>
  );
}
