/// <reference types="vite/client" />

import type {
  AppAbout, ArchiveFile, ArchiveFormat, ArchiveInfo, AssociationStatus, CompatWarning, CompressJob, ConflictChoice, ConflictRequest, DirectEditEvent, EngineInfo, EntryEdit, EntryPreview, ExtractJob, ExtractStart, FileHashResult, FolderEntry,
  IpcResult, LaunchPayload, MiniPayload, OpenProgress, PasswordEntry, PersistedTask, PreviewPayload, ProgressEvent, ScanProgress, Settings, ShelfItem, ShellState, TxnRecoveryInfo, UpdateCheck,
} from '@shared/types';

declare global {
  interface Window {
    tz: {
      detectEngine(): Promise<IpcResult<EngineInfo>>;
      /** 完整引擎(解 rar/iso 用)状态:path=null 表示没找到 */
      fullEngine(): Promise<IpcResult<{ path: string | null }>>;
      /** 用资源管理器打开程序安装目录 */
      openAppDir(): Promise<IpcResult<void>>;
      listArchive(archive: string, password?: string): Promise<IpcResult<ArchiveInfo>>;
      /** 双击进入包中包:把内层归档条目解到稳定缓存,返回其绝对路径 */
      openInner(archive: string, entry: string, password?: string): Promise<IpcResult<string>>;
      scanArchives(): Promise<IpcResult<ArchiveFile[]>>;
      compress(job: CompressJob): Promise<IpcResult<{ taskId: string }>>;
      extract(job: ExtractJob): Promise<IpcResult<ExtractStart>>;
      test(archive: string, password?: string): Promise<IpcResult<{ taskId: string }>>;
      deleteEntries(archive: string, entries: string[], password?: string): Promise<IpcResult<{ taskId: string }>>;
      /** 包内编辑(重命名/删除)一次性保存 */
      editEntries(archive: string, edits: EntryEdit[], password?: string): Promise<IpcResult<{ taskId: string }>>;
      /** 一键格式转换 */
      convertArchive(archive: string, output: string, format: ArchiveFormat, level?: number, password?: string): Promise<IpcResult<{ taskId: string }>>;
      /** 跨平台压缩前兼容性体检 */
      checkCompat(sources: string[], purpose: 'general' | 'windows' | 'macos' | 'linux'): Promise<IpcResult<CompatWarning[]>>;
      /** 文件与包内条目哈希(SHA-256 / MD5 / CRC32) */
      hashFile(filePath: string): Promise<IpcResult<FileHashResult>>;
      hashEntry(archive: string, entry: string, password?: string): Promise<IpcResult<FileHashResult>>;
      /** 包内直接编辑自动写回 */
      directEditStart(archive: string, entry: string, password?: string): Promise<IpcResult<{ id: string; localFile: string }>>;
      directEditStop(id: string): Promise<boolean>;
      directEditList(): Promise<{ id: string; archive: string; entry: string }[]>;
      onDirectEditEvent(fn: (ev: DirectEditEvent) => void): () => void;
      /** 文件盒物化 */
      materializeShelf(items: ShelfItem[], destDir?: string): Promise<IpcResult<string[]>>;
      renameArchive(archive: string, newName: string): Promise<IpcResult<{ newPath: string }>>;
      cancelTask(taskId: string): Promise<IpcResult<boolean>>;
      taskPause(taskId: string): Promise<IpcResult<boolean>>;
      previewEntry(archive: string, entry: string, password?: string): Promise<IpcResult<EntryPreview>>;
      totalSize(paths: string[]): Promise<IpcResult<number>>;
      extractSingleToTemp(archive: string, entry: string, password?: string): Promise<IpcResult<string>>;
      dragEntry(archive: string, entry: string, password?: string): Promise<IpcResult<string>>;
      /** 缩略图 data URL(图片真实内容/其他文件系统图标);无缩略图返回 null */
      thumbnail(archive: string, entry: string, password?: string): Promise<IpcResult<string | null>>;
      pickFiles(): Promise<IpcResult<string[]>>;
      pickFolder(): Promise<IpcResult<string | null>>;
      saveAs(defaultPath: string, filters: { name: string; extensions: string[] }[]): Promise<IpcResult<string | null>>;
      revealInExplorer(p: string): Promise<IpcResult<void>>;
      openExternal(url: string): Promise<IpcResult<void>>;
      getSettings(): Promise<Settings>;
      setSettings(patch: Partial<Settings>): Promise<Settings>;
      shellStatus(): Promise<ShellState>;
      shellInstall(): Promise<IpcResult<void>>;
      shellUninstall(): Promise<IpcResult<void>>;
      shellRefresh(): Promise<IpcResult<void>>;
      openDefaultApps(): Promise<IpcResult<void>>;
      /** 默认程序关联状态(只读):已关联/未关联的扩展名 */
      assocStatus(): Promise<IpcResult<AssociationStatus>>;
      /** 单个格式设为默认(点芯片时调用);被他人 UserChoice 锁定时返回 locked */
      setAssoc(ext: string): Promise<IpcResult<{ locked: boolean; current?: string }>>;
      /** 取消单个格式关联(再点一次已关联的芯片) */
      clearAssoc(ext: string): Promise<IpcResult<void>>;
      setDefaultApp(): Promise<IpcResult<void>>;
      aboutInfo(): Promise<IpcResult<AppAbout>>;
      checkUpdate(): Promise<IpcResult<UpdateCheck>>;
      installUpdate(): Promise<IpcResult<void>>;
      /** 自动更新事件：checking/available/downloading/downloaded/error */
      onUpdateEvent(fn: (ev: UpdateCheck) => void): () => void;
      winMinimize(): void;
      winMaximize(): void;
      winClose(): void;
      /** 切换本窗口置顶,回传切换后的状态 */
      winPin(): Promise<boolean>;
      winPinStatus(): Promise<boolean>;
      /** 直启流程需要用户决策(密码/冲突/错误提示)时显示主窗 */
      showMainWindow(): Promise<boolean>;
      /** 解压冲突:交给主进程弹独立冲突窗口(不亮主界面) */
      openConflictWindow(req: ConflictRequest): Promise<boolean>;
      conflictContext(): Promise<ConflictRequest | null>;
      conflictSubmit(choice: ConflictChoice): Promise<IpcResult<void>>;
      conflictCancel(): Promise<boolean>;
      taskWindowOpen(): Promise<boolean>;
      taskSnapshot(): Promise<ProgressEvent[]>;
      taskPaths(): Promise<Record<string, { archive?: string; output?: string; dest?: string }>>;
      taskPathSet(taskId: string, p: { archive?: string; output?: string; dest?: string }): Promise<boolean>;
      /** Mini 快速浏览窗口:打开小窗并读取自身上下文 */
      miniWindowOpen(p: MiniPayload): Promise<boolean>;
      miniContext(): Promise<MiniPayload | null>;
      launchMiniWorkspace(archive: string, prefix?: string): Promise<boolean>;
      /** 右侧预览抽屉:主窗推送当前选中项;抽屉读取自身上下文/监听更新 */
      previewOpen(p: PreviewPayload): Promise<boolean>;
      previewClose(): Promise<boolean>;
      previewContext(): Promise<PreviewPayload | null>;
      onPreviewData(fn: (p: PreviewPayload) => void): () => void;
      onPreviewClosed(fn: () => void): () => void;
      /** 持久化任务历史(已过启动恢复状态机);清空同步落盘 */
      historyGet(): Promise<PersistedTask[]>;
      historyClear(): Promise<boolean>;
      historyRemove(taskId: string): Promise<boolean>;
      listDir(dir: string): Promise<IpcResult<FolderEntry[]>>;
      openPath(p: string): Promise<IpcResult<void>>;
      trash(paths: string[]): Promise<IpcResult<void>>;
      browseWindowOpen(dir: string): Promise<boolean>;
      getLaunchPayload(): Promise<LaunchPayload | null>;
      onLaunch(fn: (p: LaunchPayload) => void): () => void;
      onProgress(fn: (ev: ProgressEvent) => void): () => void;
      onScanProgress(fn: (p: ScanProgress) => void): () => void;
      /** 打开压缩包(列表加载)的阶段进度:复合归档要先解一层裸流 */
      onOpenProgress(fn: (p: OpenProgress) => void): () => void;
      /** 归档修改事务启动恢复通知(崩溃遗留的还原/清理结果) */
      onTxnRecovery(fn: (info: TxnRecoveryInfo) => void): () => void;
      pathForFile(file: File): string;
      defaultOutput(sources: string[]): Promise<string>;
      quickDest(archive: string): Promise<string>;
      /** 智能解压目标(主进程列目录判定):单个根目录/单文件→所在目录,散文件→同名文件夹 */
      smartDest(archive: string, password?: string): Promise<IpcResult<string>>;
      inferFormat(output: string): Promise<string>;
      exists(p: string): Promise<boolean>;
      pwbookList(): Promise<IpcResult<PasswordEntry[]>>;
      pwbookFind(archive: string): Promise<IpcResult<string | null>>;
      pwbookPut(key: string, label: string, password: string): Promise<IpcResult<boolean>>;
      pwbookRemove(key: string): Promise<IpcResult<boolean>>;
      pwbookClear(): Promise<IpcResult<boolean>>;
      onThemeChanged(fn: (dark: boolean) => void): () => void;
    };
  }
}

export {};
