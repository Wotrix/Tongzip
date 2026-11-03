/// <reference types="vite/client" />

import type {
  AppAbout, ArchiveFile, ArchiveInfo, AssociationStatus, CompressJob, ConflictChoice, ConflictRequest, EngineInfo, EntryPreview, ExtractJob, ExtractStart, FolderEntry,
  IpcResult, LaunchPayload, OpenProgress, PersistedTask, ProgressEvent, ScanProgress, Settings, ShellState, TxnRecoveryInfo, UpdateCheck,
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
      renameArchive(archive: string, newName: string): Promise<IpcResult<{ newPath: string }>>;
      cancelTask(taskId: string): Promise<IpcResult<boolean>>;
      taskPause(taskId: string): Promise<IpcResult<boolean>>;
      previewEntry(archive: string, entry: string, password?: string): Promise<IpcResult<EntryPreview>>;
      totalSize(paths: string[]): Promise<IpcResult<number>>;
      extractSingleToTemp(archive: string, entry: string, password?: string): Promise<IpcResult<string>>;
      dragEntry(archive: string, entry: string, password?: string): Promise<IpcResult<string>>;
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
      onThemeChanged(fn: (dark: boolean) => void): () => void;
    };
  }
}

export {};
