# TongZip 1.0.0 · RC 剩余清单（仅未关闭项）

**基线（当前）**：**RC10 基线提交 `af9c8391d534decaf22a0e1a23e0f84b2db49248`**——在 RC9 基础上完成代码审查驱动的正确性修复后重新冻结：启动清扫不再删除可能为唯一副本的 `.tzbak`、临时副本删不净时保留 journal 线索；文件关联的 ProgID 创建范围补齐到全部登记格式、锁定判定前置、状态复核打开命令；独立冲突窗失败路径保证关窗与按钮复位；完整引擎负缓存可失效；构建素材 `engine/7z.exe` 不再进产物。功能面沿用 RC9：品牌化自有引擎 `TongZipEngine.exe`（7-Zip 25.01 完整版）+ `7z.dll`、文件关联 26 格式芯片、独立解压冲突窗、右键菜单分流直启、设置页六分类即时生效；ISS-04 / ISS-09 / ISS-15 已定档关闭。本机干净检出复验：gate 6/6、fmt-matrix 72 项 0 不一致、内容层 5 文件逐字节一致，证据见 §7。

**基线（RC9，已被 RC10 取代）**：`5b7c0aaab070fd5a349ab92affd593d14c8aeefa`。首轮干净检出复验通过（gate 6/6、fmt 72/0），随后代码审查发现 6 处真实缺陷（1 处会删除可能为唯一副本的 `.tzbak`、5 处功能/契约缺陷），修复后以 RC10 重新冻结；RC9 的复验日志与哈希保留不改写，但**不得再用 RC9 哈希作为发布判据**。

**基线（历史沿革，不改写）**：RC6 `59dc26a487206c80b94109dc19c006d448a14904`（任务窗完成态动画/绿色进度条，含 RC4 自动更新，已本地 + 干净检出 npm ci 双复验，哈希见 `docs/phase4/rc-freeze.json` files.rc6CleanRebuild + rc6CleanReverify）；历史 RC5 `2a6c5cd`、RC4 `c56a392`、RC3 `291e00b`、RC2 `33fd6c5` 与原冻结 `e7f9eda` 证据保留不改写。RC-D1、RC-B7 自动化腿、RC-C3/C4/C9/C10 UI 冒烟自动化腿、**ISS-11/ISS-14 修复回归、自动更新链路、任务窗自动关闭/完成态动画**、**ISS-04/ISS-09/ISS-15 定档关闭**已关闭（见《RC-验收工作表》§1/§3/§4 与矩阵文档 §8.1~§8.8）。
判定只用三态：**已验证通过 / 有条件接受 / 未验证**。本清单列全部未关闭项；已关闭项不重复收录。

## 1. 下一轮自动化（AI 执行，按此优先级）

| ID | 项 | 状态 | 证据路径 | 责任人 | 下一步 |
|---|---|---|---|---|---|
| RC-C3 | ZIP 中文密码预检拦截 + ASCII/7Z 出路的 **UI 冒烟自动化** | 已验证通过（自动化腿+截图辅助） | `docs/phase4/rcui-smoke.json`（UI-C3-01）+ `docs/phase4/rcui-shots/rc-c3-*.png` | AI（已完成） | 关闭；真机走查为可选加强项，不阻断 |
| RC-C4 | 压缩格式意图一致性 **UI 冒烟自动化**（明示可达/复合 token 识别/意图=产物/未知拒绝） | **已验证通过（自动化腿）**——曾实锤 ISS-11，经负责人定档发布阻断并例外解冻修复（提交 `33fd6c5`），四腿 UI-C4-01~04 全绿，含真实生成文件 gzip 魔数核验 | `docs/phase4/rcui-smoke.json`（UI-C4-01~04）+ 截图 rc-c4-*.png（含 unknown-token-error-toast）+ 矩阵文档 §8.3 | AI（已完成） | 关闭；真机 Explorer 菜单实测并入 §3 RC-B1/B3 |
| RC-C9 | 恶意包/炸弹 **UI 双击场景熔断呈现**冒烟 | 已验证通过（自动化腿：真实 `--extract-here` 命令链熔断，toast 与 IPC `UNSAFE_PATH` 一致、零落地） | `docs/phase4/rcui-smoke.json`（UI-C9-01）+ 截图 rc-c9-guard-toast.png | AI（已完成） | 关闭自动化腿；炸弹体积/超大样本仍归 C5/C7 人工项 |
| RC-C10 | 真实 UI 操作后密码零泄漏 grep 核验 | 已验证通过 | `docs/phase4/rcui-smoke.json`（UI-C10-01，哨兵词 0 命中） | AI（已完成） | 关闭 |

纪律：§1 各项均为**测试新增**；发现缺陷只登记不定改，产品代码改动须经负责人定档批准例外解冻后方可执行（ISS-11 即此流程首例：定档→解冻→修复→回归→新 RC 提交）。

## 2. 需负责人决策后执行

| ID | 项 | 状态 | 证据路径 | 责任人 | 下一步 |
|---|---|---|---|---|---|
| RC-D9 | 第二台机器独立复核（**负责人已定档方案②**：不新增 CI workflow） | 未验证（RC10 基线已建立并完成本机干净检出复验；待负责人在第二台机器执行后回填结果与留痕方可关闭） | 本机各基线腿：`rc-verify-gate.log`（e7f9eda）+ `rc2-verify-gate.log`（33fd6c5）+ `rc3-verify-gate.log`（291e00b）+ `rc4-verify-gate.log`（c56a392）+ `rc6-verify-gate.log`（59dc26a,npm ci）+ RC9：`.tmp/rc9-clean-*.log/json`（5b7c0aa，已被取代）+ **RC10：`.tmp/rc10-clean-gate.log` / `.tmp/rc10-clean-fmt.log` / `.tmp/rc10-clean-hashes.json`（af9c839,npm ci,见 §7）**；预演：`rc-d9-dryrun-*.log` | 负责人 | 按 §6 在第二台 Windows 机器执行：独立目录 clone **af9c839**（不得复制工作树冒充）→ 记录环境版本 → `npm ci` → `npm run gate` + `npm run fmt-matrix` → 全留痕回填本清单 |
| 远程同步 | 冻结提交 `e7f9eda`、证据提交 `5741c16`、修复基线 `33fd6c5`、RC3 `291e00b`、RC4 `c56a392`、RC6 `59dc26a`、RC9 `5b7c0aa`、**RC10 `af9c839`** 尚未 push 至 origin | — | — | 负责人 | 与 RC-D9 同批决策（同一推送动作；RC-D9 操作单§6 依赖 origin 可达或改用 U 盘介质 clone） |

## 3. 真机人工验收（负责人执行，AI 不代判）

| ID | 项 | 状态 | 留痕要求 | 责任人 |
|---|---|---|---|---|
| RC-A1~A10 | Win10/Win11 全链路、长路径、网络盘、U 盘、普通权限、磁盘将满、注销恢复、独占锁、portable 受限目录 | 未验证 | 每项：系统版本/条件/结果/失败复现步骤/证据文件（工作表 §2） | 负责人 |
| RC-B1/B2/B3/B4 | Explorer 菜单**实际渲染**肉眼核对、双击/OpenWith 实开、卸载后菜单无死链肉眼复核、重装后功能全重跑（含 **RC-B7 人工腿**：升级前后菜单渲染） | 未验证（自动化腿已过，不代替肉眼） | 每后缀截图 + 注册表前后对照（工作表 §3） | 负责人 |
| RC-B5 | 卸载对 %APPDATA%\TongZip 实际处置 → **ISS-04 定档** | 未验证 | 卸载向导截图 + 目录核查 | 负责人 |
| RC-B6 | 升级安装后设置/历史/最近保留（userData 面；B7 只证注册表关联面） | 未验证 | 升级前后 userData 对比 | 负责人 |
| RC-C1/C2 | 真 RAR/RAR5/ISO 与 lzma/lzma86/zipx 真实样本可读性 → **ISS-09 定档** | 未验证 | 样本来源+结果（工作表 §4） | 负责人 |
| RC-C5~C8 | 损坏归档、错误密码 UI 三路、>4GB/>8GB 超大档（条件绑定不外推）、解压冲突各分支 | 未验证 | 条件表+逐例 journal | 负责人 |
| RC-D4~D8 | 发布说明终稿确认（NotSigned/格式边界/**自动更新仅安装版**/已知限制/x64-only 文案审查） | **草稿已覆盖全部披露项**（并补全密码参数可见性/>2GB 完整性策略/恢复语义 3 项），待终稿签署 | 《发布说明草稿-1.0.0.md》逐项核对签署 | 负责人 |

## 4. 未定档问题

| ID | 项 | 状态 | 关闭路径 |
|---|---|---|---|
| —— | **当前无未定档问题** | — | ISS-04 / ISS-09 / ISS-15 已于 RC9 定档关闭，见下 |

（**ISS-04 已定档关闭**：卸载**默认保留** `%APPDATA%\TongZip` 下的设置与任务历史，不静默删除、也不提供清理勾选项。实现为 `package.json` 的 `build.nsis.deleteAppDataOnUninstall=false` + `build/uninstall.nsh` 契约注释；卸载器唯一允许触碰的是 HKCU 的 shell 集成键。RC-B5 保留为人工核对「实际行为与该定档一致」的证据项，不再阻塞定档。）

（**ISS-09 已定档关闭**：`.lzma` / `.lzma86` / `.zipx` 严格限定为**仅可打开/解压**，文件关联芯片可正常使用；新建压缩包格式列表与 `CREATABLE_FORMATS` 均不含它们，并新增 `OPEN_ONLY_EXTS` 作为口径单一引用点。引擎报 `Unsupported Method` 时，任务窗给出「引擎不支持的私有压缩算法（附算法名）…文件本身没坏，可改用原打包软件打开」的可读提示，不再只丢裸退出码。selftest 新增 IP1f/IP1f2 两条断言锁死口径；RC9 干净检出 fmt-matrix 实测 lzma/lzma86 创建 `fail(status=2)`、zipx 创建 `unsupported`，读取侧正常。）

（**ISS-15 已定档关闭**：临时副本删除遇 `EBUSY`/`EPERM`/`EACCES`/`ENOTEMPTY` 转后台异步重试 **3 次 × 150ms**；`rmTxnTmp` 改为返回是否删净，未删净时保留 journal 记录交下次启动；新增 `sweepStaleTxnTmp`，启动后静默清扫临时目录、userData 与上次事务归档目录中 **>24h 且未被占用**的 `.tztmp` / `.tztmp.tmp`（RC10 起明确**不扫 `.tzbak`**，备份只由恢复流程按磁盘证据处置）。RC9/RC10 干净检出 gate 崩溃演练 C1/C2 均真实命中目标窗口并通过。）

（RC9 工程侧实锤缺陷（已修复，随基线关闭）：品牌化引擎改名后，`scripts/crash-test.ts` 的进程快检仍只认 `7za.exe`，导致 C1/C2「引擎永远不在场」全部超时假失败。修法：镜像名同时认 `TongZipEngine.exe` 与 `7za.exe`，快检保持单镜像过滤（主引擎优先、缺失才查兜底），避免全量 tasklist 的 200–300ms 延迟把捕捉推过提交点。同批把 gate 产物核查扩到 `TongZipEngine.exe` + `7z.dll` + `7za.exe` 三文件哈希，防止漏打包 dll 后静默退化成 7za 能力。）

（**RC10 代码审查驱动修复（已随基线关闭）**：① 启动清扫不再删 `.tzbak`——备份由 rename 产生会继承原归档旧 mtime（常超 24h），恢复失败时可能是归档唯一副本，误删即等于永久丢用户文件；② 清扫目录只取归档所在目录，不再扫解压目标父目录（可能是桌面/下载）；③ 副本删不净时保留最小 journal 记录（提交/中止/新建三条路径），避免大体积 `.tztmp` 失去线索；④ 关联 ProgID 创建范围补齐到全部登记格式，并复核 `shell\open\command`——此前 rar/iso/zst/wim 被登记为可设默认却没有打开命令，用户设完双击打不开，芯片还谎报「已关联」；⑤ `setAssociation` 锁定判定前置，被他人 UserChoice 锁定时只读不写，不再覆盖第三方旧式关联；⑥ 冲突窗失败路径 `try/finally` 保证关窗 + 渲染层复位按钮并给出原因，消除点不动的僵尸窗。另修：完整引擎"确认没有"负缓存可失效、构建素材 `engine/7z.exe` 不再打进产物、崩溃演练不再误杀本机正在运行的真实任务引擎。）

（ISS-14 曾列于此：RC-D9 预演发现依赖审计阻断（vite 6.4.3）；经负责人批准最小修复（锁文件升 6.4.5），已关闭并建立 RC3 基线 `291e00b`，见矩阵文档 §8.5。）

（ISS-11 曾列于此:负责人定档为发布阻断→例外解冻修复→回归证据齐全,**已关闭**,见矩阵文档 §8.3 与 §1 RC-C4 行,不再收录。）

范围外功能候选（不进入 1.0 发布闸门，终裁前不实施）：**ISS-12 完整文件关联管理**（格式清单/逐格式关联状态/修复/重新检查）、**ISS-13 右键菜单「添加到现有压缩包」**。均已登记于矩阵文档问题清单，待解冻或 1.0 后由负责人定档排期。

## 5. 发布闸门现状（快照）

- 未关闭发布阻断项：**无**（ISS-11/ISS-14 已关闭；**ISS-04/ISS-09/ISS-15 于 RC9 定档关闭**；自动更新已接入；任务窗完成态动画+成功后自动关闭）。**RC10 基线 `af9c839`** 经独立目录 clone + `npm ci` 全新安装后：gate **6/6 PASS**（typecheck 3.7s / selftest 86 断言 19.7s / 打包 95.6s / 产物核查 0.1s / 崩溃演练 322.6s / 审计 9.6s，runtime 零 HIGH/CRITICAL）、fmt-matrix **72 项 0 不一致**、内容层 5 文件与主工作区逐字节一致（详见 §7）。主工作区同一内容 gate 6/6 + 格式矩阵 72/0 + 关联芯片探针 ALL PASS + 冲突窗探针 ALL PASS（探针跑在产品代码修复后的产物上）。
- 但按负责人执行顺序，**当前发布状态=暂不发布正式 1.0.0**：后续依次为 ②第二台机器复核 RC-D9（§6，目标已切至 `af9c839`）→ ③真机人工验收 RC-A/B/C（§3，尤其 Explorer 菜单、安装升级、真实归档样本、异常场景）→ ④发布终裁。RC-B1/B3 人工腿仍是硬门槛。
- 已关闭自动化项汇总：RC-C3/**C4**/C9/C10 UI 冒烟自动化腿（`docs/phase4/rcui-smoke.json` 8 条 records 全 ok + 截图 7 张，被测 exe 哈希命中 rc-freeze.json RC6/RC4/RC3/RC2 清单——内容层自 RC2 起相同）。
- ARM64 红线持续有效：任何对外文案不得承诺原生 ARM64。

**发布终裁五项条件（负责人定档，2026-10；须同时满足）**

| # | 条件 | 当前状态 |
|---|---|---|
| 1 | RC-D9 完成并有可复核证据 | **未满足**——RC10 `af9c839` 已建立并完成本机 clone + npm ci 复验（§7）；待第二台机器按 §6 执行 |
| 2 | 所有强制人工验收项关闭 | **未满足**——RC-A/B/C 人工项未全部走完（RC-B1/B3 为硬门槛） |
| 3 | 不存在未关闭的发布阻断缺陷 | **已满足**——ISS-11/ISS-14 已关闭，ISS-04/ISS-09/ISS-15 于 RC9 定档关闭，无其他已确认阻断 |
| 4 | 剩余有条件接受项均有明确风险说明与接受记录 | **部分满足**——发布说明草稿待 RC-D4~D8 终稿确认签署 |
| 5 | 最终发布包与冻结提交对应关系可复核，发布说明与实际能力一致 | **待终裁前复核**——RC-D1 已关闭；RC9 内容层哈希已留痕（§7）；发布说明需按「TongZipEngine 25.01 完整引擎」重核格式边界与 lzma/zipx 口径 |

终裁前纪律：不引入新的产品代码变更（修复、探针、文档证据除外）；任何新发现缺陷按三态登记，未经负责人定档不得改代码。

## 6. RC-D9 操作单 · 第二台 Windows 机器独立复核（负责人执行）

**目标**：在与开发机隔离的环境独立验证 **RC10 基线提交 `af9c839`** 的可复现构建与全部自动化门禁，产出可复核留痕。**不得复制当前工作树冒充独立检出**；本仓库不新增 CI workflow（负责人定档）。

**目标提交与证据提交的关系（执行前必读）**
- **被测目标：`af9c8391d534decaf22a0e1a23e0f84b2db49248`**（RC10 = RC9 功能面 + 审查驱动的正确性修复；含品牌化引擎 TongZipEngine 25.01 + 7z.dll、关联芯片、独立冲突窗、菜单分流直启、设置六分类即时生效、ISS-04/ISS-09/ISS-15）。
- **`5b7c0aa`（RC9）与 `59dc26a`（RC6）及更早已不是 D9 目标**：RC9 缺 `.tzbak` 保护、ProgID 范围、冲突窗失败路径等修复；RC6 无品牌化引擎与关联/冲突能力。均作为历史证据保留，不改写。
- **哈希基准**：见本清单 §7（由 `af9c839` 独立目录 clone + `npm ci` 重建）。内容层硬基准：`TongZip.exe`=`EB957EE8…`（189116928B）、`app.asar`=`625D21BD…`（39011112B）、`TongZipEngine.exe`=`DCD9BE63…`（575488B）、`7z.dll`=`5BD20FB3…`（1906176B）、`7za.exe`=`B0CFDEAF…`（1231360B）；容器层为 NSIS 非确定性，参考值见 §7。
- 若改在证据提交检出（HEAD≠`af9c839`），必须在留痕表注明"HEAD=证据提交，产品代码 diff vs `af9c839` = 0"；**默认目标仍为 `af9c839`**。

**前置条件**
- 第二台 Windows x64 机器（建议 Win10/11，管理员可选但非必需——gate 含真实安装卸载演练，若环境受限跑不动某步，按"未验证"登记而非判失败）。
- 网络可达 origin 仓库；不可达时改为在开发机 `git bundle create tongzip-rc2.bundle --all` 走 U 盘介质，异机 `git clone tongzip-rc2.bundle tongzip` 后同样 checkout 指定提交（bundle 方式须在留痕表注明介质与传递路径）。

**执行步骤（PowerShell 7，全部命令建议原样使用并保留完整输出）**
1. 独立工作目录：`New-Item -ItemType Directory -Path D:\rc-d9 -Force; Set-Location D:\rc-d9`
2. 拉取指定提交：`git clone <origin-url> tongzip; Set-Location tongzip; git checkout af9c8391d534decaf22a0e1a23e0f84b2db49248`
3. 校验提交：`git rev-parse HEAD`（必须逐字符等于上述 SHA）+ `git status`（应干净）
4. 登记环境版本（写入留痕表）：`node -v; npm -v; $env:PROCESSOR_ARCHITECTURE; systeminfo | Select-String 'OS Name|OS Version'; git rev-parse HEAD`
5. 全新安装依赖（不许从别处拷贝 node_modules）：`npm ci`（记录退出码与耗时）
5b. **依赖审计预检**：`npm audit --omit=dev --audit-level=high --registry=https://registry.npmjs.org`（记录退出码与报告）。RC10 `af9c839` 预期 **runtime 0 漏洞**（dev 工具链告警不阻断门禁）；若出现 runtime HIGH/CRITICAL，停止并登记（不得以镜像 registry 的 audit 端点错误视为通过，必须用官方源取得明确结果）。
6. 门禁：`npm run gate *>&1 | Tee-Object -FilePath d9-gate.log`；`Write-Output $LASTEXITCODE`（预期 6/6 PASS、退出码 0；gate 含真实安装→崩溃→卸载演练与依赖审计，预计 6–8 分钟）
7. 格式矩阵：`npm run fmt-matrix *>&1 | Tee-Object -FilePath d9-fmt-matrix.log`；`Write-Output $LASTEXITCODE`（预期 72 项 0 不一致、退出码 0）
8. 产物哈希：`Get-FileHash release\win-unpacked\TongZip.exe,release\win-unpacked\resources\app.asar,release\win-unpacked\resources\engine\TongZipEngine.exe,release\win-unpacked\resources\engine\7z.dll,release\win-unpacked\resources\engine\7za.exe,'release\TongZip Setup 1.0.0.exe','release\TongZip 1.0.0.exe' -Algorithm SHA256`（连同文件字节数一并登记）

**判读规则（负责人指令原文则）**
- 内容层基准（RC10 独立目录 clone + npm ci 已证逐字节可复现，见 §7）：win-unpacked `TongZip.exe`=`eb957ee8ca7729b7f3a9aff16872a8ca1d3953b1641526974eef94084c536b29`（189116928B）、`app.asar`=`625d21bd9a4883ac0b786142bf3f297a3b89c2553b5e83370568e1299d9f6625`（39011112B）、`TongZipEngine.exe`=`dcd9be63fa7bb7716b4e0965a7c87feb106b4e8265ae9f2dd4ffe62cb895f3dd`（575488B）、`7z.dll`=`5bd20fb38499d95c39594f41d4781b6181b3304b7f1f4d06b0182f514e7eaa74`（1906176B）、`7za.exe`=`b0cfdeaf429f5cc53f85123dd8f5a5feb92c19d31aa34df257edf9a26be05f95`（1231360B）。**内容层不一致=实质异常，须停下分析**（先核对 node/npm 版本与提交 SHA，再排查工具链差异），不得直接判通过。
- Setup/portable 容器层哈希预期与开发机不同（NSIS 非确定性,见 rc-freeze.json determinism 说明）——RC10 本机重建参考值：Setup `686adcad15edc4c9…`(81817604B)、portable `6b2ec1b3bdd6bc42…`(81513242B)；如实登记差异即可,不判失败。
- 格式矩阵结果与 `docs/phase4/format-matrix.json` 对比时,忽略 `generatedAt`、`engine` 绝对路径、临时目录随机后缀三类环境痕迹字段,只比 72 项实质结果。
- 任何一步因缺依赖/环境不一致无法执行：该项登记**"未验证"**并注明原因，**不得用开发机旧日志补位**；RC-D9 仅在全部步骤完成且可复核时关闭。

**留痕回填表**（结果贴回《RC-剩余清单》§2 与本表,日志文件建议随证据提交入库）

| 字段 | 值 |
|---|---|
| 机器/系统版本 | |
| Node.js / npm 版本 | |
| 架构 (PROCESSOR_ARCHITECTURE) | |
| clone 来源（origin URL 或 bundle 介质） | |
| HEAD SHA（须=af9c8391d534decaf22a0e1a23e0f84b2db49248） | |
| 权威清单来源（RC10 §7 内容层五哈希 + 容器层参考值；若改用证据提交检出须注明产品 diff=0） | |
| npm ci 退出码 / 耗时 | |
| gate 退出码 / 各步耗时 / 日志文件 | |
| fmt-matrix 退出码 / 项数 / 不一致数 / 日志文件 | |
| 内容层五哈希对比结果（exe/asar/TongZipEngine/7z.dll/7za，逐一 一致/不一致） | |
| Setup / portable 哈希与字节数 | |
| 与冻结证据差异分析（如有） | |
| 未验证项及原因（如有） | |
| 执行人 / 日期 | |

## 7. RC10 本机干净检出复验证据（开发机执行，本基线自证）

**对象**：`af9c8391d534decaf22a0e1a23e0f84b2db49248`（`feat/shadcn-migration`），工作树干净。
**方式**：独立目录 `git clone` **本仓库本地路径** → 检出同一提交 → `npm ci` 全新安装（未复制任何 node_modules）→ `npm run gate` → `npm run fmt-matrix` → 产物哈希与主工作区逐文件比对。取证目录 `.tmp/rc10-clean`（`.tmp/` 不入库，日志与哈希 JSON 为本地证据）。

| 字段 | 值 |
|---|---|
| 机器/系统版本 | 开发机，Windows 10.0.28000（Win11 26H1），x64 |
| Node.js / npm 版本 | v24.18.0 / 11.16.0 |
| 架构 | AMD64 |
| clone 来源 | 本仓库本地路径（非 origin，origin 尚未 push） |
| HEAD SHA | `af9c8391d534decaf22a0e1a23e0f84b2db49248` |
| `npm ci` | 572 packages，10s，退出码 0 |
| gate | **6/6 PASS**，退出码 0；typecheck 3.7s / selftest 86 断言 19.7s / 打包 95.6s / 产物核查 0.1s / 崩溃演练 322.6s（CRASH DRILL ALL PASSED）/ 审计 9.6s（runtime 零 HIGH/CRITICAL，dev 工具链 16 条仅告警） |
| fmt-matrix | **72 项 0 不一致、失败 0**，退出码 0，用时 4.4s；lzma/lzma86 创建 `fail(status=2)`、zipx 创建 `unsupported`（符合 ISS-09 口径） |
| 内容层哈希对比 | 5/5 **逐字节一致**（见下表） |
| 容器层 | Setup/portable 与主工作区不同（NSIS 非确定性，字节数差约 20B），按既有定档如实登记、不判失败 |
| 未验证项 | 无（本机腿全项完成）；异机 RC-D9 仍待负责人执行 |

**内容层权威哈希（RC10 干净重建，2026-10）**

| 文件 | SHA-256 | 字节 |
|---|---|---|
| `win-unpacked/TongZip.exe` | `eb957ee8ca7729b7f3a9aff16872a8ca1d3953b1641526974eef94084c536b29` | 189116928 |
| `resources/app.asar` | `625d21bd9a4883ac0b786142bf3f297a3b89c2553b5e83370568e1299d9f6625` | 39011112 |
| `resources/engine/TongZipEngine.exe` | `dcd9be63fa7bb7716b4e0965a7c87feb106b4e8265ae9f2dd4ffe62cb895f3dd` | 575488 |
| `resources/engine/7z.dll` | `5bd20fb38499d95c39594f41d4781b6181b3304b7f1f4d06b0182f514e7eaa74` | 1906176 |
| `resources/engine/7za.exe` | `b0cfdeaf429f5cc53f85123dd8f5a5feb92c19d31aa34df257edf9a26be05f95` | 1231360 |

**容器层参考值（非确定性，仅供差异判读）**：Setup `686adcad15edc4c99513452021bd048f0d6c8b3ccfb40f531be8554b6fb20473`（81817604B）；portable `6b2ec1b3bdd6bc42ed74f84bc6fb0bb264a704cdfbd6770cffc30c2801f9f550`（81513242B）。

**本机跑过、异机需重跑的自动化腿**：格式矩阵（72 项）、崩溃演练（C1/C2/C3a/C3b/C4）、selftest（86 断言）、UI 冒烟（关联芯片切换 ALL PASS、独立冲突窗 ALL PASS）。以上自动化结果**不替代** RC-A/B/C 真机人工验收。

