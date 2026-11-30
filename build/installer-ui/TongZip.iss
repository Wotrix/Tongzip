; TongZip Inno Setup 外壳
; 只负责安装界面、安装目录与系统集成选项;真实安装仍由内嵌的 electron-builder NSIS 载荷以 /S 完成,
; 因此卸载器、自动更新、注册表清理、升级保留数据等链路保持不变。
; 参数: /S 或 --updated 会以静默模式重启自身,供 electron-updater 调用。

#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif
#ifndef PayloadPath
  #define PayloadPath "..\..\release\payload\TongZip-Setup-1.0.0.exe"
#endif
#ifndef OutputDir
  #define OutputDir "..\..\release"
#endif
#ifndef OutputName
  #define OutputName "TongZip-Setup-1.0.0"
#endif

[Setup]
AppId={{C6B0E5A2-7D41-4F3B-9A8E-2F5C1D7B6E90}
AppName=TongZip
AppVersion={#MyAppVersion}
AppVerName=TongZip {#MyAppVersion}
AppPublisher=TongZip
AppPublisherURL=https://github.com/Wotrix/Tongzip
AppSupportURL=https://github.com/Wotrix/Tongzip
DefaultDirName={localappdata}\Programs\TongZip
DefaultGroupName=TongZip
DisableDirPage=no
DisableProgramGroupPage=yes
DisableWelcomePage=no
DisableReadyPage=yes
AllowNoIcons=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename={#OutputName}
SetupIconFile=..\icon.ico
WizardSmallImageFile=..\installer-small.bmp
WizardImageFile=..\installer-sidebar.bmp
WizardStyle=modern
ShowLanguageDialog=no
Uninstallable=no
CreateUninstallRegKey=no
UsePreviousAppDir=no
CloseApplications=no
RestartApplications=no
ChangesAssociations=no
ChangesEnvironment=no
Compression=none
SolidCompression=no
SetupLogging=yes

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Default.isl"

[Messages]
SetupAppTitle=TongZip 安装程序
SetupWindowTitle=TongZip 安装程序
ButtonBack=上一步
ButtonNext=下一步
ButtonInstall=安装
ButtonFinish=完成
ButtonCancel=取消
ButtonOK=确定
ButtonYes=是
ButtonNo=否
ButtonBrowse=浏览…
ButtonWizardBrowse=浏览…
ClickNext=单击“下一步”继续，或单击“取消”退出安装。
WelcomeLabel1=安装 TongZip
WelcomeLabel2=现代 Windows 压缩包管理器。
WizardSelectDir=选择安装位置
SelectDirDesc=选择 TongZip 的安装位置。
SelectDirLabel3=安装程序将把 TongZip 安装到以下文件夹。
SelectDirBrowseLabel=单击“下一步”继续；如需选择其他文件夹，单击“浏览”。
DiskSpaceGBLabel=至少需要 [gb] GB 的可用磁盘空间。
DiskSpaceMBLabel=至少需要 [mb] MB 的可用磁盘空间。
DirExistsTitle=文件夹已存在
DirExists=文件夹：%n%n%1%n%n已经存在。仍要安装到这个文件夹吗？
WizardPreparing=正在准备安装
PreparingDesc=安装程序正在准备安装向导，请稍候。
WizardSelectTasks=选择附加任务
SelectTasksDesc=选择要启用的系统集成与快捷方式。
SelectTasksLabel2=选择后单击“下一步”。
WizardInstalling=正在安装
InstallingLabel=正在安装 TongZip，请稍候…
FinishedHeadingLabel=正在完成 TongZip 安装
FinishedLabel=TongZip 已安装到你的电脑。
FinishedLabelNoIcons=TongZip 已安装到你的电脑。
ClickFinish=单击“完成”关闭安装程序。
StatusExtractFiles=正在准备安装文件…
ExitSetupTitle=退出安装
ExitSetupMessage=安装尚未完成。如果现在退出，TongZip 将不会安装。%n%n确定要退出吗？

[Tasks]
Name: "shellmenu"; Description: "添加右键菜单（推荐）"; GroupDescription: "系统集成："; Flags: checkedonce
Name: "defaultapps"; Description: "关联常见压缩格式（推荐）"; GroupDescription: "系统集成："; Flags: checkedonce
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "快捷方式："; Flags: checkedonce
Name: "startmenu"; Description: "创建开始菜单快捷方式"; GroupDescription: "快捷方式："; Flags: unchecked

[Files]
Source: "{#PayloadPath}"; DestDir: "{tmp}"; DestName: "TongZip.Setup.exe"; Flags: dontcopy

[Registry]
Root: HKCU; Subkey: "Software\TongZip\Installer"; ValueType: string; ValueName: "InstallDir"; ValueData: "{app}"

[Run]
Filename: "{app}\TongZip.exe"; Description: "启动 TongZip"; Flags: nowait postinstall skipifsilent

[Code]
var
  IsUpdate: Boolean;
  PreviousDir: String;

function ReadPreviousDir(): String;
var
  V: String;
begin
  Result := '';
  { electron-builder 的安装位置键最可靠;旧版本没有下面的 Installer 键 }
  if RegQueryStringValue(HKCU, 'Software\4d2a2ef1-7e3f-536f-8026-c4f2ed240c13', 'InstallLocation', V) then
    if DirExists(V) then Result := V;
  if (Result = '') and RegQueryStringValue(HKCU, 'Software\TongZip\Installer', 'InstallDir', V) then
    if DirExists(V) then Result := V;
end;

procedure InitializeWizard();
begin
  WizardForm.Font.Name := 'Microsoft YaHei UI';
  WizardForm.Font.Size := 9;
  WizardForm.BorderStyle := bsDialog;
  WizardForm.BorderIcons := [biSystemMenu];
  if PreviousDir <> '' then
    WizardForm.DirEdit.Text := PreviousDir;
end;

function InitializeSetup(): Boolean;
var
  i: Integer;
  HasS, AlreadySilent: Boolean;
  Args: String;
  ResultCode: Integer;
begin
  IsUpdate := False;
  HasS := False;
  AlreadySilent := False;
  PreviousDir := ReadPreviousDir();

  for i := 1 to ParamCount do
  begin
    if CompareText(ParamStr(i), '--updated') = 0 then IsUpdate := True;
    if CompareText(ParamStr(i), '/UPDATED=1') = 0 then IsUpdate := True;
    if CompareText(ParamStr(i), '/S') = 0 then HasS := True;
    if CompareText(ParamStr(i), '/VERYSILENT') = 0 then AlreadySilent := True;
    if CompareText(ParamStr(i), '/SILENT') = 0 then AlreadySilent := True;
  end;

  { electron-updater 传的是 NSIS 风格的 /S 和 --updated;
    Inno 不认这两个参数，所以延迟重启自身，由第二个进程完成无界面安装。
    不能直接 ShellExec:父进程还持有安装器互斥量时，子进程会被静默挡掉。 }
  if (not AlreadySilent) and (HasS or IsUpdate) then
  begin
    Args := '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART';
    if IsUpdate then Args := Args + ' /UPDATED=1';
    if PreviousDir <> '' then Args := Args + ' /DIR="' + PreviousDir + '"';
    if not ShellExec('open', 'cmd.exe', '/c ping -n 2 127.0.0.1 >nul & start "" "' + ExpandConstant('{srcexe}') + '" ' + Args, '', SW_HIDE, ewNoWait, ResultCode) then
      ShellExec('open', ExpandConstant('{srcexe}'), Args, '', SW_SHOWNORMAL, ewNoWait, ResultCode);
    Result := False;
    Exit;
  end;

  Result := True;
end;

procedure CreateShortcut(const LnkPath: String);
var
  Shell, Link: Variant;
begin
  Shell := CreateOleObject('WScript.Shell');
  Link := Shell.CreateShortcut(LnkPath);
  Link.TargetPath := ExpandConstant('{app}\TongZip.exe');
  Link.WorkingDirectory := ExpandConstant('{app}');
  Link.IconLocation := ExpandConstant('{app}\TongZip.exe') + ',0';
  Link.Description := 'TongZip 压缩包管理器';
  Link.Save;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Args, IntegrationArgs, OldInstallLocation: String;
  ResultCode: Integer;
  WantShell, WantAssoc: Boolean;
begin
  if CurStep = ssInstall then
  begin
    ExtractTemporaryFile('TongZip.Setup.exe');
  end
  else if CurStep = ssPostInstall then
  begin
    if not WizardSilent then
    begin
      WizardForm.StatusLabel.Caption := '正在安装 TongZip…';
      WizardForm.ProgressGauge.Style := npbstMarquee;
      WizardForm.Update;
    end;

    { 不把路径塞进 /D:electron-builder 的 StdUtils.GetParameter 会在空格处截断,
      导致选 «E:\Development projects\...» 时被装进 «E:\Development»。
      改为预写它自己的 InstallLocation 键,multiUser.nsh 会按完整路径安装。 }
    OldInstallLocation := '';
    RegQueryStringValue(HKCU, 'Software\4d2a2ef1-7e3f-536f-8026-c4f2ed240c13', 'InstallLocation', OldInstallLocation);
    RegWriteStringValue(HKCU, 'Software\4d2a2ef1-7e3f-536f-8026-c4f2ed240c13', 'InstallLocation', ExpandConstant('{app}'));

    Args := '/S';
    if IsUpdate then Args := Args + ' --updated';

    if not Exec(ExpandConstant('{tmp}\TongZip.Setup.exe'), Args, '', SW_HIDE, ewWaitUntilTerminated, ResultCode) then
    begin
      if OldInstallLocation <> '' then
        RegWriteStringValue(HKCU, 'Software\4d2a2ef1-7e3f-536f-8026-c4f2ed240c13', 'InstallLocation', OldInstallLocation)
      else
        RegDeleteValue(HKCU, 'Software\4d2a2ef1-7e3f-536f-8026-c4f2ed240c13', 'InstallLocation');
      MsgBox('无法启动安装程序。', mbError, MB_OK);
      Abort;
    end;

    if ResultCode <> 0 then
    begin
      if OldInstallLocation <> '' then
        RegWriteStringValue(HKCU, 'Software\4d2a2ef1-7e3f-536f-8026-c4f2ed240c13', 'InstallLocation', OldInstallLocation)
      else
        RegDeleteValue(HKCU, 'Software\4d2a2ef1-7e3f-536f-8026-c4f2ed240c13', 'InstallLocation');
      MsgBox('安装失败，错误码 ' + IntToStr(ResultCode) + '。请关闭杀毒软件后重试。', mbError, MB_OK);
      Abort;
    end;

    if not IsUpdate then
    begin
      if WizardSilent then
      begin
        WantShell := True;
        WantAssoc := True;
      end
      else
      begin
        WantShell := WizardIsTaskSelected('shellmenu');
        WantAssoc := WizardIsTaskSelected('defaultapps');
      end;

      IntegrationArgs := '--install-integration';
      if WantShell then IntegrationArgs := IntegrationArgs + ' --with-shell-menu';
      if WantAssoc then IntegrationArgs := IntegrationArgs + ' --with-default-apps';

      if not WizardSilent then
      begin
        WizardForm.StatusLabel.Caption := '正在注册右键菜单与默认程序…';
        WizardForm.Update;
      end;

      if not Exec(ExpandConstant('{app}\TongZip.exe'), IntegrationArgs, ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode) then
      begin
        if not WizardSilent then
          MsgBox('右键菜单/默认程序注册未能启动，可在应用设置中重试。', mbInformation, MB_OK);
      end
      else if ResultCode <> 0 then
      begin
        if not WizardSilent then
          MsgBox('右键菜单/默认程序注册未完成，可在应用设置中重试。', mbInformation, MB_OK);
      end;

      if WizardSilent then
        CreateShortcut(ExpandConstant('{userdesktop}\TongZip.lnk'))
      else
      begin
        if WizardIsTaskSelected('desktopicon') then
          CreateShortcut(ExpandConstant('{userdesktop}\TongZip.lnk'));
        if WizardIsTaskSelected('startmenu') then
          CreateShortcut(ExpandConstant('{userprograms}\TongZip.lnk'));
      end;
    end;
  end;
end;
