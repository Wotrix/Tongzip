/**
 * 快捷键总表 — 全局按 ? 或 F1 唤出。
 * 条目只写「代码里真的绑过」的键位,不做愿望清单;新增/修改快捷键时同步这里。
 */
import type { ReactNode } from 'react';
import { Modal } from './ui';
import { IconInfo } from './icons';

interface Row { label: string; keys: string[]; alt?: boolean }
interface Group { title: string; rows: Row[] }

const GROUPS: Group[] = [
  {
    title: '全局',
    rows: [
      { label: '新建压缩包', keys: ['Ctrl', 'N'] },
      { label: '打开压缩包(新标签)', keys: ['Ctrl', 'T'] },
      { label: '关闭当前标签', keys: ['Ctrl', 'W'] },
      { label: '切换标签', keys: ['Ctrl', 'Tab'] },
      { label: '直达第 N 个标签', keys: ['Ctrl', '1–9'] },
      { label: '页内搜索', keys: ['Ctrl', 'F'] },
      { label: '显示/隐藏侧边栏', keys: ['Alt', 'B'] },
      { label: '打开/收起文件盒', keys: ['Ctrl', 'Shift', 'B'] },
      { label: '打开快捷键总表', keys: ['?', 'F1'], alt: true },
    ],
  },
  {
    title: '压缩包浏览',
    rows: [
      { label: '解压(有选中=选中项)', keys: ['Ctrl', 'E'] },
      { label: 'Flow 情境轨道', keys: ['F'] },
      { label: '全选', keys: ['Ctrl', 'A'] },
      { label: '删除选中(暂存,保存后落盘)', keys: ['Delete'] },
      { label: '打开(文件夹=进入)', keys: ['Enter'] },
      { label: '重命名(选中条目 / 压缩包)', keys: ['F2'] },
      { label: '撤销一次暂存', keys: ['Ctrl', 'Z'] },
      { label: '重新载入列表', keys: ['F5'] },
      { label: '后退 / 前进', keys: ['Alt', '← / →'] },
      { label: '预览窗口', keys: ['Alt', 'D'] },
    ],
  },
  {
    title: '文件列表(三种视图通用)',
    rows: [
      { label: '进入列表', keys: ['Tab'] },
      { label: '逐行移动', keys: ['↑', '↓'], alt: true },
      { label: '首行 / 末行', keys: ['Home', 'End'], alt: true },
      { label: '勾选 / 取消', keys: ['Space'] },
      { label: '打开', keys: ['Enter'] },
      { label: '右键菜单', keys: ['Shift', 'F10'] },
      { label: '图标视图跨格', keys: ['←', '→'] },
    ],
  },
  {
    title: '目录树',
    rows: [
      { label: '逐行移动', keys: ['↑', '↓'], alt: true },
      { label: '展开 / 进入子项', keys: ['→'] },
      { label: '折叠 / 回到父级', keys: ['←'] },
      { label: '首项 / 末项', keys: ['Home', 'End'], alt: true },
      { label: '进入该目录', keys: ['Enter'] },
      { label: '右键菜单', keys: ['Shift', 'F10'] },
    ],
  },
  {
    title: '文件夹视图',
    rows: [
      { label: '打开', keys: ['Enter'] },
      { label: '移到回收站', keys: ['Delete'] },
      { label: '全选', keys: ['Ctrl', 'A'] },
      { label: '上一级', keys: ['Alt', '↑'] },
      { label: '后退 / 前进', keys: ['Alt', '← / →'] },
    ],
  },
  {
    title: 'Mini 小窗',
    rows: [
      { label: '预览选中文件', keys: ['Space'] },
      { label: '浮动操作轨道', keys: ['F'] },
      { label: '打开', keys: ['Enter'] },
      { label: '选择移动', keys: ['↑', '↓'] },
      { label: '上一级文件', keys: ['Ctrl', '↑'] },
      { label: '关闭浮层', keys: ['Esc'] },
    ],
  },
];

function Chip({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-[5px] border border-[color:var(--line-strong)] bg-background px-1.5 text-[12px] font-medium text-foreground shadow-[0_1px_0_0_var(--line-strong)]">{children}</kbd>
  );
}

export default function ShortcutsHelp({ onClose }: { onClose(): void }) {
  return (
    <Modal title="快捷键" icon={<IconInfo />} width={760} onClose={onClose}>
      <div className="grid grid-cols-2 gap-x-8 gap-y-5 pb-1">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h3 className="mb-1.5 text-[11px] font-semibold tracking-[.02em] text-muted-foreground">{g.title}</h3>
            <div className="flex flex-col">
              {g.rows.map((r) => (
                <div key={r.label} className="flex h-[27px] items-center justify-between gap-4">
                  <span className="truncate text-[13px] text-foreground">{r.label}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {r.keys.map((k, i) => (
                      <span key={`${k}${i}`} className="flex items-center gap-1">
                        {i > 0 && <span className="text-[11px] text-muted-foreground">{r.alt ? '/' : '+'}</span>}
                        <Chip>{k}</Chip>
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      <p className="mt-4 border-t border-border pt-3 text-[12px] leading-[1.7] text-muted-foreground">
        菜单打开后：<Chip>↑</Chip><Chip>↓</Chip> 选择、<Chip>Enter</Chip> 执行、<Chip>Esc</Chip> 退出，焦点会回到打开它的那一行。
      </p>
    </Modal>
  );
}
