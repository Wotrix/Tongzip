/**
 * TongZip 预加载脚本 — 以安全的方式把主进程能力暴露给渲染层
 */
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AppAbout, ArchiveFile, ArchiveFormat, ArchiveInfo, AssociationStatus, CompatWarning, CompressJob, ConflictChoice, ConflictRequest, DirectEditEvent, EngineInfo, EntryEdit, EntryPreview, ExtractJob, ExtractStart, FileHashResult, FolderEntry,
  IpcResult, LaunchPayload, MiniPayload, OpenProgress, PasswordEntry, PersistedTask, PreviewPayload, ProgressEvent, ScanProgress, Settings, ShelfItem, ShellState, TxnRecoveryInfo, UpdateCheck,
} from '../shared/types';

type Unsub = () => void;

const api = {
  /* 引擎 */
  detectEngine: (): Promise<IpcResult<EngineInfo>> => ipcRenderer.invoke('tz:engine-detect'),
  /** 完整引擎(解 rar/iso 用)状态:path=null 表示没找到 */
  fullEngine: (): Promise<IpcResult<{ path: string | null }>> => ipcRenderer.invoke('tz:engine-full'),
  /** 用资源管理器打开程序安装目录 */
  openAppDir: (): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:open-app-dir'),

  /* 压缩包 */
  listArchive: (archive: string, password?: string): Promise<IpcResult<ArchiveInfo>> =>
    ipcRenderer.invoke('tz:archive-list', { archive, password }),
  /** 双击进入包中包:把内层归档条目解出到稳定缓存路径并返回其绝对路径 */
  openInner: (archive: string, entry: string, password?: string): Promise<IpcResult<string>> =>
    ipcRenderer.invoke('tz:open-inner', { archive, entry, password }),
  scanArchives: (): Promise<IpcResult<ArchiveFile[]>> => ipcRenderer.invoke('tz:scan-archives'),
  compress: (job: CompressJob): Promise<IpcResult<{ taskId: string }>> =>
    ipcRenderer.invoke('tz:compress', job),
  extract: (job: ExtractJob): Promise<IpcResult<ExtractStart>> =>
    ipcRenderer.invoke('tz:extract', job),
  test: (archive: string, password?: string): Promise<IpcResult<{ taskId: string }>> =>
    ipcRenderer.invoke('tz:test', { archive, password }),
  deleteEntries: (archive: string, entries: string[], password?: string): Promise<IpcResult<{ taskId: string }>> =>
    ipcRenderer.invoke('tz:delete-entries', { archive, entries, password }),
  /* 包内编辑一次性落盘 */
  editEntries: (archive: string, edits: EntryEdit[], password?: string): Promise<IpcResult<{ taskId: string }>> =>
    ipcRenderer.invoke('tz:edit-entries', { archive, edits, password }),
  /** 一键无损转换压缩包格式 */
  convertArchive: (archive: string, output: string, format: ArchiveFormat, level?: number, password?: string): Promise<IpcResult<{ taskId: string }>> =>
    ipcRenderer.invoke('tz:convert-archive', { archive, output, format, level, password }),
  /** 跨平台压缩前兼容性体检 */
  checkCompat: (sources: string[], purpose: 'general' | 'windows' | 'macos' | 'linux'): Promise<IpcResult<CompatWarning[]>> =>
    ipcRenderer.invoke('tz:check-compat', { sources, purpose }),
  /** 磁盘文件与包内条目哈希(SHA-256 / MD5 / CRC32) */
  hashFile: (filePath: string): Promise<IpcResult<FileHashResult>> => ipcRenderer.invoke('tz:hash-file', filePath),
  hashEntry: (archive: string, entry: string, password?: string): Promise<IpcResult<FileHashResult>> =>
    ipcRenderer.invoke('tz:hash-entry', { archive, entry, password }),
  /** 包内直接编辑自动写回 */
  directEditStart: (archive: string, entry: string, password?: string): Promise<IpcResult<{ id: string; localFile: string }>> =>
    ipcRenderer.invoke('tz:direct-edit-start', { archive, entry, password }),
  directEditStop: (id: string): Promise<boolean> => ipcRenderer.invoke('tz:direct-edit-stop', id),
  directEditList: (): Promise<{ id: string; archive: string; entry: string }[]> => ipcRenderer.invoke('tz:direct-edit-list'),
  onDirectEditEvent: (fn: (ev: DirectEditEvent) => void): Unsub => {
    const h = (_e: unknown, ev: DirectEditEvent) => fn(ev);
    ipcRenderer.on('tz:direct-edit-event', h);
    return () => ipcRenderer.off('tz:direct-edit-event', h);
  },
  /** 文件盒物化(磁盘文件 + 跨归档条目统一准备) */
  materializeShelf: (items: ShelfItem[], destDir?: string): Promise<IpcResult<string[]>> =>
    ipcRenderer.invoke('tz:materialize-shelf', { items, destDir }),
  renameArchive: (archive: string, newName: string): Promise<IpcResult<{ newPath: string }>> =>
    ipcRenderer.invoke('tz:archive-rename', { archive, newName }),
  cancelTask: (taskId: string): Promise<IpcResult<boolean>> =>
    ipcRenderer.invoke('tz:task-cancel', taskId),
  taskPause: (taskId: string): Promise<IpcResult<boolean>> =>
    ipcRenderer.invoke('tz:task-pause', taskId),
  previewEntry: (archive: string, entry: string, password?: string): Promise<IpcResult<EntryPreview>> =>
    ipcRenderer.invoke('tz:preview-entry', { archive, entry, password }),
  totalSize: (paths: string[]): Promise<IpcResult<number>> =>
    ipcRenderer.invoke('tz:total-size', paths),
  extractSingleToTemp: (archive: string, entry: string, password?: string): Promise<IpcResult<string>> =>
    ipcRenderer.invoke('tz:extract-single', { archive, entry, password }),
  dragEntry: (archive: string, entry: string, password?: string): Promise<IpcResult<string>> =>
    ipcRenderer.invoke('tz:drag-entry', { archive, entry, password }),

  /** 缩略图:图片用真实内容,其他文件用系统关联图标,返回 data URL */
  thumbnail: (archive: string, entry: string, password?: string): Promise<IpcResult<string | null>> =>
    ipcRenderer.invoke('tz:thumbnail', { archive, entry, password }),

  /* 系统对话 */
  pickFiles: (): Promise<IpcResult<string[]>> => ipcRenderer.invoke('tz:pick-files'),
  pickFolder: (): Promise<IpcResult<string | null>> => ipcRenderer.invoke('tz:pick-folder'),
  saveAs: (defaultPath: string, filters: { name: string; extensions: string[] }[]): Promise<IpcResult<string | null>> =>
    ipcRenderer.invoke('tz:save-as', { defaultPath, filters }),

  /* 外壳 */
  revealInExplorer: (p: string): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:reveal', p),
  openExternal: (url: string): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:open-external', url),

  /* 设置与集成 */
  getSettings: (): Promise<Settings> => ipcRenderer.invoke('tz:settings-get'),
  setSettings: (patch: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke('tz:settings-set', patch),
  shellStatus: (): Promise<ShellState> => ipcRenderer.invoke('tz:shell-status'),
  shellInstall: (): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:shell-install'),
  shellUninstall: (): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:shell-uninstall'),
  shellRefresh: (): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:shell-refresh'),
  openDefaultApps: (): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:open-default-apps'),
  /** 默认程序关联状态(只读):已关联/未关联的扩展名 */
  assocStatus: (): Promise<IpcResult<AssociationStatus>> => ipcRenderer.invoke('tz:assoc-status'),
  /** 单个格式设为默认(点芯片时调用);被他人 UserChoice 锁定时返回 locked */
  setAssoc: (ext: string): Promise<IpcResult<{ locked: boolean; current?: string }>> => ipcRenderer.invoke('tz:assoc-set', ext),
  /** 取消单个格式关联(再点一次已关联的芯片) */
  clearAssoc: (ext: string): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:assoc-clear', ext),
  setDefaultApp: (): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:shell-set-default'),

  /* 关于页 */
  aboutInfo: (): Promise<IpcResult<AppAbout>> => ipcRenderer.invoke('tz:about-info'),
  checkUpdate: (): Promise<IpcResult<UpdateCheck>> => ipcRenderer.invoke('tz:check-update'),
  installUpdate: (): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:update-install'),
  onUpdateEvent: (fn: (ev: UpdateCheck) => void): Unsub => {
    const h = (_e: unknown, ev: UpdateCheck) => fn(ev);
    ipcRenderer.on('tz:update-event', h);
    return () => ipcRenderer.off('tz:update-event', h);
  },

  /* 窗口 */
  winMinimize: () => ipcRenderer.invoke('tz:win-minimize'),
  winMaximize: () => ipcRenderer.invoke('tz:win-maximize'),
  winClose: () => ipcRenderer.invoke('tz:win-close'),
  /** 切换本窗口置顶,回读切换后的真实状态 */
  winPin: (): Promise<boolean> => ipcRenderer.invoke('tz:win-pin'),
  /** 只读查询本窗口是否置顶 */
  winPinStatus: (): Promise<boolean> => ipcRenderer.invoke('tz:win-pin-status'),
  /** 直启流程需要用户决策(密码/冲突/错误提示)时把主窗亮出来 */
  showMainWindow: (): Promise<boolean> => ipcRenderer.invoke('tz:win-show-main'),
  /* 解压冲突:独立小窗(不亮主界面),选完由主进程直接起任务 */
  openConflictWindow: (req: ConflictRequest): Promise<boolean> => ipcRenderer.invoke('tz:conflict-open', req),
  conflictContext: (): Promise<ConflictRequest | null> => ipcRenderer.invoke('tz:conflict-context'),
  conflictSubmit: (choice: ConflictChoice): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:conflict-submit', choice),
  conflictCancel: (): Promise<boolean> => ipcRenderer.invoke('tz:conflict-cancel'),

  /* 任务窗口:压缩启动时打开/唤回;晚开窗口用快照回放进行中任务 */
  taskWindowOpen: (): Promise<boolean> => ipcRenderer.invoke('tz:task-window-open'),
  taskSnapshot: (): Promise<ProgressEvent[]> => ipcRenderer.invoke('tz:task-snapshot'),
  /** 任务路径登记表快照:taskId → {archive输出/解压目标}(任务窗「打开位置」数据源) */
  taskPaths: (): Promise<Record<string, { archive?: string; output?: string; dest?: string }>> =>
    ipcRenderer.invoke('tz:task-paths'),
  /** 渲染层启动任务后登记路径(invoke 返回时才知道 taskId) */
  taskPathSet: (taskId: string, p: { archive?: string; output?: string; dest?: string }): Promise<boolean> =>
    ipcRenderer.invoke('tz:task-path-set', taskId, p),

  /* Mini 快速浏览窗口:主窗打开小窗 + 小窗读取自己的启动上下文 */
  miniWindowOpen: (p: MiniPayload): Promise<boolean> => ipcRenderer.invoke('tz:mini-window-open', p),
  miniContext: (): Promise<MiniPayload | null> => ipcRenderer.invoke('tz:mini-context'),
  /** Mini「打开工作区」:亮主窗并以浏览标签打开指定包 */
  launchMiniWorkspace: (archive: string, prefix?: string): Promise<boolean> =>
    ipcRenderer.invoke('tz:mini-open-workspace', archive, prefix),

  /* 右侧预览抽屉:主窗推送选中项,抽屉读取自身上下文 */
  previewOpen: (p: PreviewPayload): Promise<boolean> => ipcRenderer.invoke('tz:preview-open', p),
  previewClose: (): Promise<boolean> => ipcRenderer.invoke('tz:preview-close'),
  previewContext: (): Promise<PreviewPayload | null> => ipcRenderer.invoke('tz:preview-context'),
  onPreviewData: (fn: (p: PreviewPayload) => void): Unsub => {
    const h = (_e: unknown, p: PreviewPayload) => fn(p);
    ipcRenderer.on('tz:preview-data', h);
    return () => ipcRenderer.off('tz:preview-data', h);
  },
  /** 抽屉被用户关掉时通知主窗,把工具栏状态收回 */
  onPreviewClosed: (fn: () => void): Unsub => {
    const h = () => fn();
    ipcRenderer.on('tz:preview-closed', h);
    return () => ipcRenderer.off('tz:preview-closed', h);
  },

  /* 任务历史(3.4):主进程持久化+恢复状态机后的记录;清空同步落盘 */
  historyGet: (): Promise<PersistedTask[]> => ipcRenderer.invoke('tz:history-get'),
  historyClear: (): Promise<boolean> => ipcRenderer.invoke('tz:history-clear'),
  historyRemove: (taskId: string): Promise<boolean> => ipcRenderer.invoke('tz:history-remove', taskId),

  /* 文件夹浏览 */
  listDir: (dir: string): Promise<IpcResult<FolderEntry[]>> => ipcRenderer.invoke('tz:dir-list', dir),
  /** 用系统默认程序打开文件/文件夹(区别于 openExternal 只处理 URL) */
  openPath: (p: string): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:open-path', p),
  /** 移入回收站(非永久删除) */
  trash: (paths: string[]): Promise<IpcResult<void>> => ipcRenderer.invoke('tz:trash', paths),
  /** 新开独立文件夹浏览窗口 */
  browseWindowOpen: (dir: string): Promise<boolean> => ipcRenderer.invoke('tz:browse-window-open', dir),

  /* 启动事件(shell/双击传入的目标) */
  getLaunchPayload: (): Promise<LaunchPayload | null> => ipcRenderer.invoke('tz:get-launch-payload'),
  onLaunch: (fn: (p: LaunchPayload) => void): Unsub => {
    const h = (_e: unknown, p: LaunchPayload) => fn(p);
    ipcRenderer.on('tz:launch-event', h);
    return () => ipcRenderer.off('tz:launch-event', h);
  },

  /* 进度流 */
  onProgress: (fn: (ev: ProgressEvent) => void): Unsub => {
    const h = (_e: unknown, ev: ProgressEvent) => fn(ev);
    ipcRenderer.on('tz:progress', h);
    return () => ipcRenderer.off('tz:progress', h);
  },

  /** 打开压缩包(列表加载)的阶段进度:复合归档要先解一层裸流 */
  onOpenProgress: (fn: (p: OpenProgress) => void): Unsub => {
    const h = (_e: unknown, p: OpenProgress) => fn(p);
    ipcRenderer.on('tz:open-progress', h);
    return () => ipcRenderer.off('tz:open-progress', h);
  },

  /* 磁盘扫描进度流(「我的压缩包」页动画/进度数据源) */
  onScanProgress: (fn: (p: ScanProgress) => void): Unsub => {
    const h = (_e: unknown, p: ScanProgress) => fn(p);
    ipcRenderer.on('tz:scan-progress', h);
    return () => ipcRenderer.off('tz:scan-progress', h);
  },

  /* 归档修改事务启动恢复通知(阶段 3.1):崩溃遗留的还原/清理结果 */
  onTxnRecovery: (fn: (info: TxnRecoveryInfo) => void): Unsub => {
    const h = (_e: unknown, info: TxnRecoveryInfo) => fn(info);
    ipcRenderer.on('tz:txn-recovered', h);
    return () => ipcRenderer.off('tz:txn-recovered', h);
  },

  /* 拖拽文件 → 绝对路径 */
  pathForFile: (file: File): string => webUtils.getPathForFile(file),

  /* 辅助桥接 */
  defaultOutput: (sources: string[]): Promise<string> => ipcRenderer.invoke('tz:default-output', sources),
  quickDest: (archive: string): Promise<string> => ipcRenderer.invoke('tz:quick-dest', archive),
  /** 智能解压目标:主进程列目录判断包内结构后返回落点(加密包返回 NEED_PASSWORD) */
  smartDest: (archive: string, password?: string): Promise<IpcResult<string>> =>
    ipcRenderer.invoke('tz:smart-dest', archive, password),
  inferFormat: (output: string): Promise<string> => ipcRenderer.invoke('tz:infer-format', output),
  exists: (p: string): Promise<boolean> => ipcRenderer.invoke('tz:exists', p),
  /* 加密密码本(复刻 ArcZip PasswordBookManager) */
  pwbookList: (): Promise<IpcResult<PasswordEntry[]>> => ipcRenderer.invoke('tz:pwbook-list'),
  pwbookFind: (archive: string): Promise<IpcResult<string | null>> => ipcRenderer.invoke('tz:pwbook-find', archive),
  pwbookPut: (key: string, label: string, password: string): Promise<IpcResult<boolean>> =>
    ipcRenderer.invoke('tz:pwbook-put', { key, label, password }),
  pwbookRemove: (key: string): Promise<IpcResult<boolean>> => ipcRenderer.invoke('tz:pwbook-remove', key),
  pwbookClear: (): Promise<IpcResult<boolean>> => ipcRenderer.invoke('tz:pwbook-clear'),
  onThemeChanged: (fn: (dark: boolean) => void): Unsub => {
    const h = (_e: unknown, dark: boolean) => fn(dark);
    ipcRenderer.on('tz:theme-changed', h);
    return () => ipcRenderer.off('tz:theme-changed', h);
  },
};

contextBridge.exposeInMainWorld('tz', api);

export type TongZipApi = typeof api;
