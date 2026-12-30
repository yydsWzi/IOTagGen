# IOTagGen 版本与发布计划

## 发布起点

项目文档已有 `v1.0.0` 至 `v1.6.0` 的历史条目。沿用文档的版本序列，以 **v1.7.0** 作为首次统一编号的对外版本。历史条目保留原有记录，实际发布提交和日期从 v1.7.0 起登记。

## 路线图

| 版本 | 目标 | 验收 |
| --- | --- | --- |
| v1.7.0 | 发布工具介绍页及经验证的使用入口，整理脱敏示例、快速开始和更新日志。 | 用脱敏样表走通多 PLC 配置与导出、旧表新增、点位核对和配置恢复。按发布渠道验证网页版和 Windows 包的实际入口、版本号及主要流程。 |
| v1.7.x | 修复首发反馈中的导入、导出、核对或打包问题。 | 用用户场景复现并验证修复，记录影响范围和升级注意事项。 |
| v1.8.0 | 补齐信号拉线表 Excel 导出。 | 从 IO 详情表和设备接线配置生成可交付的 Excel，验证盘柜分组、线型、公共端、缺失配置和样表输出。 |
| v1.9.0 | 支持直接新增、编辑和拖动排序设备点位。 | 核对保存后的点数、配置名称及 IO 地址分配顺序，验证 DET 默认 A1 排在 A2 前。 |
| v1.12.0 | 增强备注设备信号接线配置，增加桌面窗口复位。 | 用含不同 VDB/VMB 备注组合的 IO 表验证线型确认、样表复用和容量阻断；验证窗口复位及越界窗口恢复。 |
| v1.13.0 | 支持 DCP 单电流负载表与全局线型列选择。 | 验证 DCP 和旧交流表导入、导出，校验盘柜列结构，核对 Windows x64 安装版与便携版。 |
| v1.14.0 | 提供 IO 端子对照表，并将 TB 编号写入信号拉线表。独立线型列导出时保留电力负载备注。 | 验证端子编号、DO 底座直连留空、十二列旧样表回导和电力备注合并。 |
| v1.15.0 | 增加本地事件浮层、反馈包导出和存储管理，修复电力拉线表导出异常。 | 验证工作页状态保留、按时间和跨页勾选导出、事件清理范围以及非法和重复工作表名称处理。 |
| v1.16.0 | 信号端子跨站槽匹配，统一 STEP7 标签列，更新氧气侦测器模板。 | 核对跨站续号、原公式 A 列引用、DB/FC 结构体和氧气侦测器两级报警，验证桌面入口与发布附件一致。 |
| v1.17.0 | GE 处理块按设备类型判断隔离，支持筛选后跨页批量指定。 | 验证非预设设备手动确认、混合编号回退、冲突处理、原选择保留和两种隔离接口写法。 |
| 后续次版本 | STEP7 EMO/DET 联锁接口从通讯表 C/D 列自动填入。 | 按专项设计确认分隔符、目标范围、LAU 实际 DB 来源和主 EMO 规则，再验证目标唯一性、删除线、接口容量和 DB/FC 冲突。 [STEP7 维护契约](./STEP7块工具详细设计.md#12-规划通讯-cd-列自动填入联锁接口) |

以上是交付顺序。对外更新日志在功能随版本发布后填写日期。

## Git 与版本号

源码发布使用 GitHub（`origin`）和国内镜像 Gitee（`gitee`）。两个仓库的 `main` 和版本标签同步至同一发布提交。Windows EXE 随版本发布，更新日志记在 [CHANGELOG.md](../CHANGELOG.md)。

- **补丁版本**（如 `1.7.1`）用于兼容现有配置和模板的修复。
- **次版本**（如 `1.8.0`）用于兼容的新功能。
- **主版本**（如 `2.0.0`）用于会使旧配置、旧模板或既有操作流程发生不兼容变化的发布，并随包提供迁移说明。

## 发布步骤

功能完整并通过相关验证后，收到用户明确要求发布到 GitHub 的指令才启动正式发布。

1. 核对首次纳入 Git 的文件，只暂存源码、依赖锁文件、必要资源和文档。将 `node_modules/`、`dist/`、`.uploads/`、`trash/`、日志及真实工程数据排除在提交范围之外。模板目录中的样表、联锁源码和组态底稿逐项核对，区分运行必需资源与工程资料。
2. 审核对外产物。Electron 打包使用应用代码和构建后的渲染资源。工程样表保存在本地 `模板文件/`，如有需要对外提供的样表，先脱敏再单独发布。Web 构建当前产出隐藏的 source map，上传静态站时检查发布文件清单。项目中的 Handsontable 使用非商业和评估密钥，公开分发前应核对重分发和使用场景的适用授权。
3. 在发布提交中同步 `package.json`、`package-lock.json` 及更新日志。执行 `npm.cmd run check` 与 `npm.cmd run build`；提供 Windows 版时再执行 `npm.cmd run electron:build`，核对安装版和便携版的实际文件名与版本，并用脱敏样表验证发布产物。
4. 每次发布均须完成[固定便携版更新与桌面入口验收](#固定便携版更新与桌面入口验收)。在经过验证的构建提交上创建对应版本的注释标签，通过 `publish` 远程向两个平台推送 `main` 和本次版本标签。通过 `git ls-remote` 核对两个远程的分支提交和标签目标。
5. 在 GitHub Releases 选择已推送的标签，上传同一构建的安装版、便携版 EXE 和发布说明文件，将更新摘要填入正文。核对附件 SHA-256 和公开下载入口。
6. 在 Gitee 对应版本的发行页上传同一构建的两个带版本号 EXE，按[下载入口验收](#gitee-下载入口验收)核对正文和附件。在 `CHANGELOG.md` 记录实际发布日期及已验收的发行页链接。

公开打包前，对 Vite 产物中的两份 STEP7 通讯点表模板副本执行 `node scripts/sanitize-step7-release-templates.cjs <渲染产物目录>`。脚本清理旧工程工作簿外链和文档属性，并核对工作表、公式及样式资源。

平时将用户可感知的变化写入更新日志的「未发布」区，按需使用「新增」「改进」「修复」「兼容性」。发布时将对应条目移到版本标题下，网站只摘取与用户操作相关的内容。

### Gitee 下载入口验收

Gitee 为国内用户提供直接下载。新版本必须同时满足以下要求。

1. 在 Gitee 本版本发行页实际上传 Windows x64 便携版和安装版 EXE。源码压缩包、文件名、校验值或 GitHub 外链均不能代替附件。
2. 首次发布时，从两个平台的附件列表读取各文件的 `browser_download_url`。Gitee 发行说明正文先列「Gitee 国内下载」，再列「GitHub 下载」。每个平台均提供「便携版（直接运行）」和「安装版」两个直链，共四个链接。保留文件名与 SHA-256。
3. 以未登录用户身份重新读取公开发行页，逐一核对正文中四个链接的平台、版本和文件名。从正文链接实际下载，核对同一文件在两个平台的 SHA-256 均与本地发布文件一致。仅检查上传接口返回值或附件列表不能通过验收。
4. 任一附件缺失、正文链接缺失或指向错误、下载失败或校验不符时，将 Gitee 镜像标记为未完成，分别说明两个平台的状态。配额不足时按下节处理，不得用 GitHub 链接替代新版 Gitee 附件。

### Gitee 附件配额不足

后续正式发布时，如果 Gitee 的仓库附件剩余额度不足以上传新版本，按发行日期从最早的仍有附件的版本开始处理：

1. 复用旧发行说明中已有的 GitHub 直链，确认对应版本的文件可公开下载且 SHA-256 一致，无需重新添加链接。仅当历史版本缺少对应链接或链接失效时，才补齐或修正并验证后再移除附件。
2. 以完整版本为清理单位，移除该版本全部手动上传的 Gitee 附件，包括便携版和安装版。即使接口需要逐个调用，也要核实该版本已无上传附件，再重试新版上传。若仍明确提示配额不足，按同一流程处理下一个最早版本。空间足够后停止。保留旧版发行页、Git 标签、源码、平台自动生成的源码压缩包和 GitHub 附件。正文只清理因本次移除而失效的 Gitee 直链，保留 GitHub 直链及其他有效链接。
3. 按[下载入口验收](#gitee-下载入口验收)复核新版。逐项检查受影响的旧发行页，确保保留的附件可从 Gitee 下载，已移除的附件可从 GitHub 下载，正文中没有失效的旧链接。

### 配置 GitHub 和 Gitee 双推送

国内镜像为 [Dreamslu/IOTagGen](https://gitee.com/Dreamslu/IOTagGen)。本地新检出可运行下面的命令配置双推送。Git 通过本机凭据管理器分别验证 GitHub 和 Gitee 的 HTTPS 写权限。首次向 Gitee 推送时，在 Git 的凭据提示中输入 Gitee 用户名和具备仓库写权限的私人令牌。

```powershell
git remote add gitee https://gitee.com/Dreamslu/IOTagGen.git
git remote add publish https://github.com/yydsWzi/IOTagGen.git
git remote set-url --add --push publish https://github.com/yydsWzi/IOTagGen.git
git remote set-url --add --push publish https://gitee.com/Dreamslu/IOTagGen.git
git remote get-url --push --all publish
```

双推送使用 `git push publish main <版本标签>`，仅同步源码时用 `git push publish main`。两边各自接受普通 Git 推送，遇到分支分叉或标签冲突时应先核对差异。两个平台独立处理推送，如果其中一侧失败，只需向失败一侧补推。发布页和 EXE 附件仍按各平台的发布流程处理。

### 固定便携版更新与桌面入口验收

桌面快捷方式长期指向 `D:\Dreamlu\Desktop\VibeCoding\IOTagGen\dist\electron\PLC IO工具.exe`，工作目录为其所在目录。每次发布均使用本次对外提供的便携版更新这个文件，保留其他版本产物。

1. 常规 `npm.cmd run electron:build` 在打包后自动更新。独立目录打包后必须执行 `npm.cmd run release:portable`，从 `dist/release-v<版本号>/publish/IOTagGen-<版本号>-Portable.exe` 读取本次附件。
2. 脚本先检查产品版本，原固定文件有变化时备份到 `trash/portable-before-v<版本号>/<旧文件 SHA-256>/`。同目录暂存并校验后替换，再核对 SHA-256。若旧程序占用文件，保留现有程序和工作状态，待其退出后重试。
3. 核对固定文件的 ProductVersion、SHA-256 与发布附件，确认快捷方式能解析到该文件。目标正确时沿用原快捷方式。需要修正时先备份，按项目外文件授权范围操作。固定名文件只在本机使用。

## 本地 EXE 路径

常规打包命令 `npm.cmd run electron:build` 默认输出到 `dist/electron/`。`PLC IO工具 <版本号>.exe` 是可直接运行的便携版，`PLC IO工具 Setup <版本号>.exe` 是安装程序。GitHub 上传后的本地文件仍位于该次构建的输出目录。

需要保留原目录产物时，可使用独立输出目录，交付时给出实际文件路径。v1.7.0 采用了独立目录，本地可直接运行 `dist/release-v1.7.0/publish/PLC IO工具 1.7.0.exe`，同目录的 `PLC IO工具 Setup 1.7.0.exe` 用于安装。

v1.8.0 的正式产物位于 `dist/release-v1.8.0/windows/`。其中 `PLC IO工具 1.8.0.exe` 是便携版，`PLC IO工具 Setup 1.8.0.exe` 是安装版。

v1.9.0 的正式产物位于 `dist/release-v1.9.0/windows/`。其中 `PLC IO工具 1.9.0.exe` 是便携版，`PLC IO工具 Setup 1.9.0.exe` 是安装版。

v1.9.1 的正式产物位于 `dist/release-v1.9.1/windows/`。其中 `PLC IO工具 1.9.1.exe` 是便携版，`PLC IO工具 Setup 1.9.1.exe` 是安装版。

v1.10.0 的正式产物位于 `dist/electron/`。其中 `PLC IO工具 1.10.0.exe` 是上传到 GitHub Release 的版本化便携版，`PLC IO工具 Setup 1.10.0.exe` 是安装版。每次本地构建还会额外生成固定名称的 `PLC IO工具.exe`，供桌面快捷方式长期指向。固定名称文件不上传到 GitHub Release。

v1.10.1 的正式产物位于 `dist/release-v1.10.1/publish/`。`PLC IO工具 1.10.1.exe` 是可直接运行的便携版，`PLC IO工具 Setup 1.10.1.exe` 是安装版。本地固定名称便携版位于 `dist/electron/PLC IO工具.exe`。

v1.11.0 的正式产物位于 `dist/release-v1.11.0/publish/`。`PLC IO工具 1.11.0.exe` 是可直接运行的便携版，`PLC IO工具 Setup 1.11.0.exe` 是安装版。固定名称的本地便携版不上传至 GitHub 或 Gitee。

v1.11.1 的正式产物位于 `dist/release-v1.11.1/publish/`。`PLC IO工具 1.11.1.exe` 为便携版，`PLC IO工具 Setup 1.11.1.exe` 为安装版。桌面快捷方式继续指向 `dist/electron/PLC IO工具.exe`。

v1.12.0 的正式产物位于 `dist/release-v1.12.0/publish/`。`PLC IO工具 1.12.0.exe` 为便携版，`PLC IO工具 Setup 1.12.0.exe` 为安装版。桌面快捷方式继续指向 `dist/electron/PLC IO工具.exe`。

v1.13.0 的正式产物位于 `dist/release-v1.13.0/publish/`。`IOTagGen-1.13.0-Portable.exe` 为便携版，`IOTagGen-1.13.0-Setup.exe` 为安装版。两个平台使用同一构建。桌面快捷方式继续指向 `dist/electron/PLC IO工具.exe`。

v1.13.1 的正式产物位于 `dist/release-v1.13.1/publish/`。`IOTagGen-1.13.1-Portable.exe` 可直接运行，`IOTagGen-1.13.1-Setup.exe` 用于安装。GitHub 提供两个 EXE。Gitee 提供同一构建的便携版，并链接到 GitHub 安装版。既有 `dist/electron/` 产物保留。

v1.14.0 的正式产物位于 `dist/release-v1.14.0/publish/`。`IOTagGen-1.14.0-Portable.exe` 可直接运行，`IOTagGen-1.14.0-Setup.exe` 用于安装。GitHub 和 Gitee 提供同一构建的两个 EXE。既有 `dist/electron/` 产物保留。

v1.15.0 的正式产物位于 `dist/release-v1.15.0/publish/`。`IOTagGen-1.15.0-Portable.exe` 可直接运行，`IOTagGen-1.15.0-Setup.exe` 用于安装。GitHub 和 Gitee 提供同一构建的两个 EXE。既有 `dist/electron/` 产物保留。

v1.16.0（2026-12-29）的正式产物位于 `dist/release-v1.16.0/publish/`。`IOTagGen-1.16.0-Portable.exe` 可直接运行，`IOTagGen-1.16.0-Setup.exe` 用于安装。固定入口 `dist/electron/PLC IO工具.exe` 已更新为同一便携版，版本和 SHA-256 均已核对，原桌面快捷方式继续使用。

v1.16.1（2026-12-29）的正式产物位于 `dist/release-v1.16.1/publish/`。`IOTagGen-1.16.1-Portable.exe` 可直接运行，`IOTagGen-1.16.1-Setup.exe` 用于安装。GitHub 和 Gitee 两个平台的四个公开下载均已核对 SHA-256。固定便携版已更新，原桌面快捷方式保留。Gitee 配额不足时已将 v1.12.0 的两个下载入口改为经过验证的 GitHub 直链，并移除该版全部 Gitee 上传附件。

v1.17.0（2026-12-30）的正式产物位于 `dist/release-v1.17.0/publish/`。`IOTagGen-1.17.0-Portable.exe` 可直接运行，`IOTagGen-1.17.0-Setup.exe` 用于安装。GitHub 和 Gitee 的四个公开下载均已核对 SHA-256。固定便携版已更新，原桌面快捷方式保留。Gitee 配额不足时已为 v1.13.0 补齐并验证两个 GitHub 下载链接，移除该版全部 Gitee 上传附件，保留发行页和源码。
