import { useState } from 'react';
import type { ReactNode } from 'react';
import { Modal, useModalCloseBridge, ModalCloseBinder } from './ui';
import { IconEye, IconEyeOff, IconKey, IconLock } from './icons';
import { basename } from '../lib/format';
import { cn } from '@/lib/utils';

/** 密码请求对话框:内嵌显隐切换与存入密码本钥匙开关,无冗余说明文字 */
export default function PasswordDialog({ target, error, onSubmit, onClose }: {
  target: string;
  error?: string | null;
  onSubmit: (password: string, saveToBook?: boolean) => void;
  onClose: () => void;
}) {
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [saveBook, setSaveBook] = useState(true);
  const [close, bindClose] = useModalCloseBridge(onClose);
  return (
    <Modal title={basename(target) || '输入密码'} icon={<IconLock />} onClose={onClose} width={388}>
      <ModalCloseBinder bind={bindClose} />
      <form
        onSubmit={(e) => { e.preventDefault(); if (pw) onSubmit(pw, saveBook); }}
        className="flex flex-col gap-3.5"
      >
        <div className="flex h-9 items-center gap-1.5 rounded-lg border border-input bg-muted/40 px-2.5 focus-within:border-primary focus-within:bg-background focus-within:ring-2 focus-within:ring-ring/30">
          <input
            className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
            type={show ? 'text' : 'password'}
            autoFocus
            placeholder="密码"
            aria-label="解压密码"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
          <button
            type="button"
            title={show ? '隐藏密码' : '显示密码'}
            aria-label="切换密码可见性"
            onClick={() => setShow((v) => !v)}
            className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            {show ? <IconEyeOff className="size-3.5" /> : <IconEye className="size-3.5" />}
          </button>
          <button
            type="button"
            title={saveBook ? '将同步保存到本机密码本（点击关闭）' : '保存到本机密码本'}
            aria-label="保存到密码本"
            aria-pressed={saveBook}
            onClick={() => setSaveBook((v) => !v)}
            className={cn(
              'grid size-6 shrink-0 place-items-center rounded-md transition-colors',
              saveBook ? 'bg-primary/15 text-primary-text' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            <IconKey className="size-3.5" />
          </button>
        </div>
        {error && <div role="alert" className="text-[12px] text-[color:var(--danger-ink)]">{error}</div>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="tbtn" onClick={close}>取消</button>
          <button type="submit" className="tbtn primary" disabled={!pw}>解锁</button>
        </div>
      </form>
    </Modal>
  );
}

export function ConfirmDialog({ title, body, danger, onOk, onClose }: {
  title: string; body: ReactNode; danger?: boolean; onOk: () => void; onClose: () => void;
}) {
  const [close, bindClose] = useModalCloseBridge(onClose);
  return (
    <Modal title={title} onClose={onClose} width={368}>
      <ModalCloseBinder bind={bindClose} />
      <div className="flex flex-col gap-4">
        <div className="text-[13px] text-secondary-foreground">{body}</div>
        <div className="flex justify-end gap-2">
          <button className="tbtn" onClick={close}>取消</button>
          <button className={`tbtn ${danger ? 'danger primary' : 'primary'}`} onClick={() => { onOk(); close(); }}>
            {danger ? '删除' : '确定'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
