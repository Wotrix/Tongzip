/**
 * 解压到指定目录对话框 — 零表单辅助标签(.label),自动接入密码本匹配
 */
import { useRef, useState } from 'react';
import type { ExtractConflict, ExtractJob } from '@shared/types';
import { ERR } from '@shared/types';
import { Modal, useToast, useModalCloseBridge, ModalCloseBinder } from './ui';
import { IconDelete, IconExtract, IconFolder, IconOpen } from './icons';
import FileGlyph from './FileGlyph';
import { basename, parentDir, fmtBytes } from '../lib/format';
import { cn } from '@/lib/utils';
import type { AppApi } from '../App';

export default function ExtractDialog({ archive, entries, api, totalBytes, onClose }: {
  archive: string;
  entries: string[];
  api: AppApi;
  totalBytes?: number;
  onClose: () => void;
}) {
  const toast = useToast();
  const [close, bindClose] = useModalCloseBridge(onClose);
  const pkgDir = parentDir(archive).replace(/\//g, '\\');
  const stem = basename(archive).replace(/(\.tar)?\.[^.]+$/i, '');
  const sameFolder = `${pkgDir}\\${stem}`;

  const [dest, setDest] = useState(() => sameFolder);
  const [overwrite, setOverwrite] = useState<ExtractJob['overwrite']>('ask');
  const [trashAfter, setTrashAfter] = useState(false);
  const [busy, setBusy] = useState(false);
  const [conflicts, setConflicts] = useState<ExtractConflict[] | null>(null);
  const [renames, setRenames] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [editVal, setEditVal] = useState('');
  const escRef = useRef(false);

  const destMode: 'same' | 'here' | 'custom' = dest === sameFolder ? 'same' : dest === pkgDir ? 'here' : 'custom';

  const extOf = (entry: string) => {
    if (/\/+\s*$/.test(entry)) return '';
    const n = basename(entry);
    const dot = n.lastIndexOf('.');
    return dot > 0 ? n.slice(dot) : '';
  };

  const commitRename = (entry: string) => {
    let clean = editVal.trim().replace(/[\\/:*?"<>|]/g, '');
    const ext = extOf(entry);
    if (clean && ext && !clean.includes('.')) clean += ext;
    const orig = basename(entry);
    setRenames((m) => {
      const n = { ...m };
      if (clean && clean !== orig) n[entry] = clean; else delete n[entry];
      return n;
    });
    setEditing(null);
  };

  const selectStem = (el: HTMLInputElement, entry: string) => {
    const ext = extOf(entry);
    const stemLen = ext && el.value.toLowerCase().endsWith(ext.toLowerCase())
      ? el.value.length - ext.length
      : el.value.length;
    el.setSelectionRange(0, stemLen > 0 ? stemLen : el.value.length);
  };

  const pickCustomDir = async () => {
    const r = await window.tz.pickFolder();
    if (r.ok && r.data) {
      setDest(entries.length === 1 ? r.data : `${r.data}\\${stem}`);
    }
  };

  const resolvePw = async (explicit?: string): Promise<string | undefined> => {
    if (explicit) return explicit;
    const mem = api.lastPassword(archive);
    if (mem) return mem;
    try {
      const found = await window.tz.pwbookFind?.(archive);
      if (found?.ok && found.data) return found.data;
    } catch { /* ignore */ }
    return undefined;
  };

  const start = async (password?: string, ov: ExtractJob['overwrite'] = overwrite) => {
    setBusy(true);
    const pw = await resolvePw(password);
    const job: ExtractJob = {
      archive,
      dest,
      entries,
      overwrite: ov,
      password: pw,
      renames: Object.keys(renames).length ? renames : undefined,
    };
    const r = await window.tz.extract(job);
    if (!r.ok) { setBusy(false); toast(r.message, 'err'); return; }
    if (r.data.conflicts?.length) { setBusy(false); setConflicts(r.data.conflicts); return; }
    if (!r.data.taskId) { setBusy(false); return; }
    void window.tz.taskPathSet(r.data.taskId, { archive, dest: dest.replace(/\\/g, '/') });
    api.trackTask(r.data.taskId, 'extract', async (j) => {
      setBusy(false);
      if (j.status === 'done') {
        if (pw) api.cachePassword(archive, pw);
        if (trashAfter && !entries.length) {
          const tr = await window.tz.trash([archive]);
          toast(tr.ok ? `已解压到 ${dest}，原包已移入回收站` : `已解压到 ${dest}`);
        } else {
          toast(`已解压到 ${dest}`);
        }
      } else if (j.status === 'error') {
        if (j.code === ERR.NEED_PASSWORD || j.message?.includes('密码')) {
          api.askPassword(archive, async (p) => {
            await start(p, ov);
            return true;
          });
        } else {
          toast(j.message ?? '解压失败', 'err');
        }
      }
    }, { label: basename(archive), path: archive, totalBytes });
    close();
  };

  return (
    <Modal
      title={`解压 ${basename(archive)}`}
      icon={<IconExtract />}
      onClose={onClose}
      width={496}
    >
      <ModalCloseBinder bind={bindClose} />
      <div className="flex flex-col gap-3.5">
        {/* 目标路径一体组块:上方快捷落点胶囊 + 下方路径输入与纯图标选择 */}
        <div className="flex flex-col gap-2 rounded-[11px] bg-muted/65 p-2.5">
          <div className="inline-flex self-start rounded-[8px] bg-background p-[3px] ring-1 ring-border/70">
            {([
              ['same', '同名文件夹'],
              ['here', '当前目录'],
              ['custom', '自定义…'],
            ] as const).map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  if (v === 'same') setDest(sameFolder);
                  else if (v === 'here') setDest(pkgDir);
                  else void pickCustomDir();
                }}
                className={cn(
                  'h-[26px] rounded-[6px] px-2.5 text-[12px] font-medium transition-colors',
                  destMode === v ? 'bg-primary font-semibold text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 rounded-[8px] bg-background py-1 pl-2.5 pr-1 ring-1 ring-border focus-within:ring-2 focus-within:ring-primary/45">
            <IconFolder className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              value={dest}
              onChange={(e) => setDest(e.target.value)}
              aria-label="目标文件夹"
              className="h-[26px] min-w-0 flex-1 border-0 bg-transparent font-mono text-[12px] text-foreground outline-none"
            />
            <button
              type="button"
              title="选择目标文件夹"
              aria-label="选择文件夹"
              onClick={() => void pickCustomDir()}
              className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <IconOpen className="size-3.5" />
            </button>
          </div>
        </div>

        {/* 部分解压条目芯片(点击可改名) */}
        {entries.length > 0 && (
          <div className="flex max-h-[84px] flex-wrap items-center gap-1.5 overflow-auto rounded-[11px] bg-muted/65 px-3 py-2">
            {entries.map((e) => (
              editing === e ? (
                <span className="chip editing" key={e}>
                  <input
                    className="chip-input"
                    autoFocus
                    value={editVal}
                    onFocus={(ev) => selectStem(ev.currentTarget, e)}
                    onChange={(ev) => setEditVal(ev.target.value)}
                    onKeyDown={(ev) => {
                      if (ev.nativeEvent.isComposing) return;
                      if (ev.key === 'Enter') { ev.preventDefault(); commitRename(e); }
                      else if (ev.key === 'Escape') { escRef.current = true; (ev.currentTarget as HTMLInputElement).blur(); }
                    }}
                    onBlur={() => { if (escRef.current) { escRef.current = false; setEditing(null); } else commitRename(e); }}
                  />
                </span>
              ) : (
                <span
                  key={e}
                  title="点击修改解压后的文件名"
                  onClick={() => { setEditing(e); setEditVal(renames[e] ?? basename(e)); }}
                  className={cn(
                    'inline-flex h-[27px] max-w-[220px] cursor-pointer items-center gap-1.5 rounded-full bg-background px-2.5 text-[12px] font-medium shadow-2xs ring-1 ring-border/60 transition-colors hover:ring-primary/45',
                    renames[e] ? 'text-primary-text' : 'text-foreground',
                  )}
                >
                  <FileGlyph name={basename(e)} isDir={/\/+\s*$/.test(e)} size={13} />
                  <span className="truncate">{renames[e] ?? basename(e)}</span>
                  {renames[e] && <em className="not-italic opacity-75">✎</em>}
                </span>
              )
            ))}
          </div>
        )}

        {/* 预检发现同名冲突时的一键决策条 */}
        {conflicts && (
          <div className="flex items-center justify-between gap-2 rounded-[10px] bg-[var(--warn-soft)] px-3 py-2 text-[12px] text-[color:var(--warn-ink)]">
            <span className="font-medium">发现 {conflicts.length} 个同名文件</span>
            <div className="flex items-center gap-1.5">
              {([
                ['skip', '跳过'],
                ['rename', '保留两者'],
                ['overwrite', '覆盖'],
              ] as const).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => { setConflicts(null); void start(undefined, v); }}
                  className={cn(
                    'h-7 rounded-md px-2.5 text-[12px] font-semibold transition-colors',
                    v === 'overwrite'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-background text-foreground ring-1 ring-border/70 hover:bg-accent',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 底栏:左侧同名策略分段 + 解压后移入回收站纯图标开关 + 右侧动作 */}
        <div className="mt-0.5 flex items-center justify-between gap-2 border-t border-border/70 pt-3.5">
          <div className="flex items-center gap-1.5">
            <div className="inline-flex rounded-[8px] bg-muted/75 p-[3px]" title="遇到同名文件时">
              {([
                ['ask', '询问'],
                ['overwrite', '覆盖'],
                ['skip', '跳过'],
                ['rename', '重命名'],
              ] as const).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setOverwrite(v)}
                  className={cn(
                    'h-[26px] rounded-[6px] px-2.5 text-[12px] font-medium transition-colors',
                    overwrite === v ? 'bg-background font-semibold text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            {!entries.length && (
              <button
                type="button"
                aria-pressed={trashAfter}
                aria-label="解压后移入回收站"
                title={trashAfter ? '已开启：解压成功后将原压缩包移入回收站' : '解压成功后将原压缩包移入回收站'}
                onClick={() => setTrashAfter((v) => !v)}
                className={cn(
                  'inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-[8px] px-2 text-[12px] font-medium transition-colors',
                  trashAfter ? 'bg-destructive/12 text-[color:var(--danger-ink)] ring-1 ring-destructive/30' : 'bg-muted/75 text-muted-foreground hover:text-foreground',
                )}
              >
                <IconDelete className="size-3.5" />
                <span className="btn-lbl">删原包</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button type="button" className="tbtn" onClick={close} disabled={busy}>取消</button>
            <button
              type="button"
              className="tbtn primary"
              disabled={busy || !dest}
              onClick={() => void start()}
            >
              {busy ? '解压中…' : `解压${totalBytes != null && !entries.length ? ` (${fmtBytes(totalBytes)})` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
