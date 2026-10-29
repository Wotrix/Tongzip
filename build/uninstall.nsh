; TongZip NSIS 自定义卸载脚本(经 package.json build.nsis.include 注入)
;
; 目的(ISS-03):electron-builder 默认卸载只删程序文件,不动应用运行期写入的
; HKCU\Software\Classes shell 集成键(RC-14 实测:卸载后残留 ~73 个键 + 38 个
; OpenWithProgids 值,其 command 指向已删除的 exe = 死链菜单/文件类型)。
;
; 做法:在卸载器 un.onInit 阶段(此时 $INSTDIR\TongZip.exe 尚在),无头调用应用自身的
; uninstallShell —— 单一数据源,只删 TongZip 自写的键(shell\TongZip、TongZip.* ProgID、
; 自己写过的 open\command/DefaultIcon、默认应用登记),绝不触碰用户 UserChoice。
; 更新场景(isUpdated)跳过:新版本装好会由应用重新按需注册,卸载钩子不该抹掉。
;
; 用户数据(ISS-04 定档):卸载**不删除** %APPDATA%\TongZip 下的设置与任务历史。
; package.json build.nsis.deleteAppDataOnUninstall=false 已显式固化该契约,本脚本
; 也不得添加任何 RemoveFolderEx/DeleteRegKey 指向 userData 的语句——升级重装后
; 设置、历史、最近列表必须保留。卸载器唯一允许触碰的是 HKCU 的 shell 集成键。
;
; 安装向导首页:启用标准欢迎页(带左侧品牌栏 installerSidebar)。
; 不配置 nsis.license —— 7-Zip 许可全文仍随包在 resources\licenses\ 与
; THIRD-PARTY-NOTICES 中披露,向导首屏留给品牌欢迎页。
!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customUnInit
  ${ifNot} ${isUpdated}
    DetailPrint "TongZip: cleaning shell integration (HKCU)..."
    ExecWait '"$INSTDIR\TongZip.exe" --uninstall-shell"' $0
    DetailPrint "TongZip shell cleanup exit code: $0"
  ${endIf}
!macroend
