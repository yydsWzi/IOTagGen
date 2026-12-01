# IOTagGen 项目协作说明

## 文档优先级

开始修改前，先阅读 `docs/README.md`、`docs/PRD.md`、`docs/TechnicalArchitecture.md`；涉及 STEP7 DB/FC 工具时还必须阅读 `docs/STEP7块工具详细设计.md`；涉及用户可见功能、操作流程或注意事项时，还必须阅读并同步维护 `src/pages/MainPage.tsx` 中的前端帮助文档 `HelpPage`。文档中的模板契约、已确认的业务规则和帮助页中的用户操作约定优先于旧代码中的注释或假设；发现实现与文档不一致时，应同时修复源码、对应技术文档和帮助文档。

## 项目概况

这是一个 React 18 + TypeScript + Vite 的 PLC IO 工具，使用 Zustand 管理配置，使用 `xlsx-js-style` 处理 Excel。主要功能包括 PLC、盘柜、站点、槽位配置，Config/IO 详情表导出，IO 新增，电力拉线表，以及 STEP7 DB IO 注释同步。

## 常用命令

```powershell
npm.cmd run dev
npm.cmd run check
npm.cmd run build
```

修改 TypeScript 或导出逻辑后至少运行 `npm.cmd run check`；涉及 Excel 导出的改动还应运行 `npm.cmd run build`，并尽量用实际模板或构造的最小工作簿验证结果。

## Excel 处理约定

- Excel 模板结构由 `src/export/template/WorkbookTemplateContract.ts` 定义，列索引和列名不得在业务代码中重复硬编码。
- 保留模板的工作表、合并单元格、公式、边框、字体、列宽和行高；只修改明确授权的单元格内容或样式。
- 非空判断统一使用 `src/export/tools/ExcelCellUtils.ts` 中的公共逻辑，不要用简单的 `!!value` 替代。
- 导入需要识别格式时启用 `cellStyles: true`；如果需要识别字体删除线，同时使用 `bookFiles: true` 和 `restoreImportedStrikethrough()`，因为 `xlsx-js-style` 不会完整还原导入单元格的字体样式。
- 任何导出都必须避免覆盖已占用业务单元格；计划写入数量与实际写入数量不一致时中止导出。

## 已确认的业务规则

- I 区和 Q 区相互独立，地址范围均为 0 到 8192；DI/AI 使用 I 区，DO/AO 使用 Q 区。
- DET 设备类型支持单模拟量、二段干接、一二段干接、一二故障干接、预一二干接、预一二故障干接预设；一二故障干接在一二段基础上增加 DI `SF`（故障报警），预一二干接增加 DI `A0`（预报警），预一二故障干接同时增加两点。
- HA DO/AO 同时具有 Q 区和 I 区地址，两个区域必须使用独立的起止地址和独立的冲突判断。
- HA PROFINET 的两侧控制器及 IM 共用一个子网，旧配置跨网段的 IM 地址迁入共用子网。AB 通讯模块按从站系列 1756/1794 和所选协议筛选，CN2R 属于 ControlNet，AENTR 和 EN2TR 属于 EtherNet/IP。自动组态内置母版仅用于单子网 PROFINET，BUS 使用上传的 CFG 底稿。
- 模块地址按配置槽位顺序分配；拖动模块具有实际移动意义，并应同步槽位号、显示顺序和地址。
- 手工修改地址允许产生间隙，但不允许负数、小数、越界或区域内冲突。
- IO 详情表占用判断使用 O:T；删除线判断使用 O:R，S:T 列删除线不参与取消判定。
- IO 新增导出时，取消点位对应 O:S 应用删除线。
- IO详情表页面导出必须覆盖 Zustand `configs` 中的全部PLC；设备导入、容量校验和点位分配需在全部PLC中按盘柜归属处理。全部盘柜（包括仅CPU盘柜）名称标准化后必须跨PLC全局唯一，重名时中止配置写入或导出。
- IO新增必须解析旧表Config中的全部PLC区块，每套PLC独立恢复PLC信息、从站类型、模块点数、盘柜结构和旧点位；生成模块配置时以旧表PLC集合整套替换当前配置，保留匹配PLC已有的仅CPU盘柜，新增点位和最终导出必须覆盖全部PLC。
- 点位核对页面必须先导入设备点位表，以“设备名称”“设备类型”“所属盘柜”和“备注”为基准并跳过说明行。跨表比较设备名称及O/R/B列时，必须将`-`与`_`视为同一分隔符并忽略空格、制表符等空白字符，但结果保留原始单元格文本。IO阶段先遍历业务Sheet，按Q列Equipment分组并以R列Equipment ID正向核对设备：R唯一时直接通过，R重复时对应O列TagName-SCADA必须非空且唯一；O:R删除线点位不参与核对，缺失和所有重复行均须列出。设备备注必须复用IO详情生成规则：LAU“带测试按钮”派生的`Q=TEST`、`R=原设备名`、`O=原设备名_TEST`归属原LAU，VMB“带扩充口气动阀”及VDB/VDP/VMB“[X]进[Y]出”派生点位归属原设备。同时将“所属盘柜”与匹配IO点位所在Sheet比较，沿用盘柜名称标准化规则并兼容Sheet末尾`_IO`；不一致作为独立阻断项列出期望盘柜、实际Sheet和行号。正向核对须按Sheet与行号记录所有已匹配IO源行，完成后再反向遍历IO，未匹配行标记为“多余”，Q列Equipment为`Panel`的盘柜自身报警点位排除。备注含“非IO”的基准设备不参与IO阶段，但必须保留供PLC通讯B列回退匹配。只有IO阶段无缺失、无重复、无多余、无盘柜不符时才允许PLC阶段；PLC正向依次以B列匹配普通IO的O列、R列及非IO设备名称，PLC反向逐条先以普通IO R列匹配PLC B列、失败后再以普通IO O列匹配PLC B列，`Panel` 与 `Power` 盘柜点位在PLC正向、反向均跳过；任一方向独有的普通点位均标记为“多余”；PLC B重复、IO O不唯一和非IO名称不唯一标记为重复，R列允许匹配同一设备的多个IO点位。
- 点位核对的IO与PLC阶段必须上下全宽排列；未通过项按阶段分别使用只读Handsontable显示IO的Q/应属盘柜/R/O及拼接来源（Sheet｜J地址）列，或PLC双向结果的核对方向、拼接来源（通讯Sheet｜该点位行PLC-Tagname或IO Sheet｜J地址）、Q/R/O/B列，不得用含义混合的通用列名。通讯表解析必须按各 Sheet 表头动态定位 `IO-LIST-Tagname` 与 `PLC-Tagname`，PLC来源结构直接取该点位行对应的PLC-Tagname值（如DET003、GE0016）并拼接到来源列，不能使用Sheet首行标题代替，也不能再单独增加PLC-Tagname结果列。控件必须支持表头下拉筛选、多列排序、行号、列宽调整、表内滚动、区域选择和直接复制，不额外提供复制按钮或结果textarea；缺失/重复/盘柜不符使用明确状态色和行高亮。
- 设备信息/IO详情导入、IO表生成、IO新增解析与模块生成、点位核对、信号拉线生成和STEP7同步等长任务必须复用全局忙碌交互保护：处理期间使用Windows系统`wait`光标并以透明顶层保护层拦截鼠标点击，只保留鼠标移动；成功、失败或组件卸载时均必须可靠恢复，禁止只设置局部按钮的`disabled`状态。
- 工程师小工具使用两行顶级导航：第一行保留通用计算/STEP7工具，第二行承载InTouch等专项工具组。InTouch“动画条件”后缀下拉预设顺序固定为Alarm、UnAck、AlarmTotalCount、AlarmUnackCount、Name，不得自动排序；独立自定义后缀输入框非空时优先使用，切换下拉必须清空输入框。
- InTouch“动画条件”支持粘贴现有条件表达式，自动识别字段、后缀、行间运算符和`InTouch:`前缀并回填字段表；用户可继续添加字段后生成完整结果。混合配置时采用首行设置并提示。
- 表格工具的行合并工具默认仅显示一列，但继续支持粘贴多列；复制到 Excel 的数据单元格使用普通细边框（0.5pt）和 8 号字体，合并、对齐及其他格式保持不变。
- InTouch 工具组包含“动画条件”和“报警组”；报警组支持 CSV 导入及按钮打开的表格粘贴，自动识别 UTF-8、UTF-16、GB18030 编码；有 A 列 `:AlarmGroup` 时解析到下一个 `:MemoryDisc`，省略该标记时从首行解析到 `:MemoryDisc`，A/B/C 分别为组名、父组名和组注释，并使用 React Flow 树形展示层级，支持适配视图、全屏、子组折叠/展开和按指定层级批量折叠；可将完整树导出为 `.xmind`，Comment 写入节点备注且不受当前折叠状态影响。
- InTouch 驱动工具仅处理 SIDIR 与 OMRONFINS，粘贴完整 AAcfg XML 后自动识别 OI/DA Server 和驱动类型。Excel 每行对应一个 DeviceNode 且只允许一个 DeviceGroup；Excel 未列出的源码设备必须经页面二次确认后才从生成结果删除。DA 可先提取参数至样式化 Excel，补齐后转换为 OI；SIDIR 的 TSAPRack/TSAPSlot 分别表示远程机架号/远程插槽号，ConnectionResource 表示连接资源并允许为空，空值统一按 3 生成；OMRONFINS Unit ID 空值使用 0，Mode 空值优先取源码通道 String2，无源码时默认 CS1。无源码时可从 Excel 和目标 Server 类型生成内置完整配置，最终仅开放复制结果。
- 电力负载表删除线判断使用 K 列“设备”；电力拉线表导出时，对该设备展开后的全部行 A:K 应用删除线，包含合并区域的每一行。
- IO 注释同步中，取消点位仅清空对应 STL/TXT 声明的行尾注释；声明和 BEGIN 初值赋值必须保留。未使用点位同样保留空行尾注释 `//`；地址匹配失败保留空注释并记录警告。
- IO 注释同步支持 STL 文件导入和大文本粘贴，只修改行尾 `//` 注释内容，保留变量声明、BEGIN 初值、缩进和其他源码。
- 调整 STL 的 DI/DO 模块数量或模块点数时，必须同步修改 `STRUCT` 声明和 `BEGIN` 初值赋值；HA DI 还必须同步 QDI 声明与 `DI_n.QDI_n := FALSE;` 初值，不能留下孤立声明或赋值。
- 所有 DB 注释工具统一遵循删除线规则：删除线点位不写入注释；若对应源码声明原本已有行尾注释，必须清空为 `//`，不得保留旧注释，也不得删除声明或初值。
- DET 注释工具仅适用于非 UDT 结构体。通讯点表必须校验 DET Sheet 的 B2=`IO-LIST-Tagname`、E2=`PLC-Tagname`，并使用 E/F 列确定结构体名称和实际 DB；B:E 任一单元格带删除线时必须将对应源码注释清空。源码已有 DB 的结构体数量不足时，必须从同类型模板补齐缺失声明及全部 BEGIN 初值，且不得改动块首尾和其他 STL 文本；通讯表中的其他 DB 只记录跳过，完整 DB 扩展仍以每 DB 1 个 SPARE 加 80 个 DET 为单位。
- UDT 注释工具仅适用于 UDT 结构体。设备类型和编号宽度应联合分析整份源码中的多条结构体名称得到，编号不要求从 001 开始，并须支持设备类型自身以数字结尾；通讯点表必须校验匹配 Sheet 的 B2=`IO-LIST-Tagname`、C2=`PLC-Tagname`，并使用 C/D 列确定结构体名称和实际 DB，B:D 任一单元格带删除线时必须将对应源码注释清空。源码已有 DB 的结构体数量不足时，必须补齐缺失 UDT 声明及全部 BEGIN 初值且保留块边界文本；通讯表中的其他 DB 只记录跳过，新增完整 DB 仍走安全编号确认流程。
- FC EMO/LAU/GE 工具中，通讯点表对应设备的 `IO-LIST-Tagname` 为空或带删除线时必须删除对应网络，后续有效编号继续保留并允许按模板扩展。
- FC 侦测器工具中，普通 `DETxxx` 与 `DET_O2_xxx` 可在同一源码处理，`DET_TAPE_xxx` 必须独立生成；通讯表 B/E/F 列分别提供 IO TagName、结构体编号和 `DB号-起始字节`，外层 FC、DET/SPN 地址均以 F 列为准。DET 预设必须复用设备类型配置，IO-List 按 O 列精确匹配，`_PV` 仅接受 PIW，`_A0/_A1/_A2/_SF` 仅接受 I 位地址；O:R 删除线、缺失、重复或非法地址整次中止。TAPE 使用独立 A:F 对照表和模式2，不导入或匹配 IO-List，TITLE 注释直接使用通讯表 B 列值；区域隔离表为可选。TAPE与区域隔离下载模板均将数据Sheet置于第一位、说明Sheet置于第二位，数据Sheet第二行是带固定标记且导入时跳过的填写说明，侦测器名称列宽50、其余列宽15。
- LAU FC 工具按 `LAU := DB14.LAUxxx` 识别网络，全体 LAU 统一使用红蜂鸣合并、红黄蜂鸣或绿灯独立三种预设之一；点位后缀和 Description 排除文本复用设备类型配置，Q 点固定写入 DB4，DB14 的 G 点从 LAU001 的 X32.6 起每个设备递增 18 字节，结构体 BUZZER 点相对 G 偏移 12 bit。
- LAU FC 的 `TEST_DI` 必须优先读取 IO-List 中对应 LAU 的 TEST 点位 I 地址并转换为 DB3；没有 TEST 点位时使用 `DB5.DBX 0.0` 作为回退地址。
- LAU FC 工具提供“测试按钮常闭”选项；未勾选时测试输入网络使用 `A DB3.DBX...`，勾选时使用 `AN DB3.DBX...`，两种模式均写入 `L 0.5`。
- GE FC 工具允许一个 STL/TXT 包含多个外层 FC，网络内部固定 `CALL FC 211`。为避免单个 FC 存储器溢出，GE0001 起每 250 个依次使用 FC212、FC213 等外层 FC（GE0001–GE0250 为 FC212，GE0251–GE0500 为 FC213）；GE 使用到 FC219 后必须跳过风机、门禁、广播占用的 FC220、FC221、FC222，从 FC223 继续。风机、门禁、广播仍分别固定使用 FC220、FC221、FC222。通讯 Sheet 支持 GC/GR/BSGS/BSGR/VDB/VMB/VDP/VMP、风机、门禁、广播，B/C/D 列分别为 IO TagName、结构体编号和实际 DB（兼容 `DB100`、`DB100-8`）；UDT 的 GE Sheet 匹配必须复用同一关键字集合。VDP/VMP 与 VDB/VMB 一样自动归入阀箱隔离并使用 `DB5.DBX 4.4`。
- GE FC 工具的处理类别必须以导入 STL 源码为边界：源码中出现 GE、风机、门禁、广播中的哪些类别，才读取、校验、同步和扩展哪些类别；通讯表包含但源码未出现的类别不得生成对应网络或外层 FC。
- GE FC 的 GE/FAN 编号分别固定四位/三位连续，门禁保留 MJ/ACS、广播保留 GB/PA/PAS 原编号。IO-List 必须由通讯 B 列与 O 列 TagName 精确唯一匹配，J 列必须为有效 Q 绝对地址并转为 DB4，P 列完整 Description 写入 TITLE；缺失、重复、O:R 删除线或非 Q 地址均中止生成。无法从 GE TagName 判断设备类型时，必须逐条选择阀箱、气柜、风机、门禁或广播隔离类型，并提示特殊情况需手工复核。
- VG FC 工具将 VG/PSG 作为真空负压表别名，通讯表只能出现其中一类 Sheet；B/C/D 列分别读取 IO TagName、结构体编号和实际 DB，B 为空或删除线时删除网络。源码外层 FC 编号原样保留，支持多个均为 VG/PSG 延续的外层 FC，内部固定 `CALL FC 171`，缺失网络追加到最后一个 VG/PSG FC。IO-List 按 R 列精确唯一匹配，J 列有效 I 位地址转为 DB3 写入 L0.0，P 列必须以 `_报警` 结尾并排除该后缀写入 TITLE；缺失、重复、O:R 删除线、非 I 位地址或 Description 格式错误均中止生成。
- PT/HT FC 工具将 PT 与 HT/TT 作为互斥生成类型，不兼容 FM Sheet；每个上传外层 FC 按现有结构体 DB 对应一个通讯 Sheet，最多 200 个有效网络，外层 FC 从 FC160 起按源码保留并跳过内部 FC161。通讯 B/C/D 列分别为 IO TagName、结构体编号和 `DB号-起始字节`；SPN_HI/SPN_LO 固定为起始字节 +32/+36。IO-List 按 R 列精确唯一匹配，J 列必须为 PIW，P 列完整写入 TITLE；内部固定 CALL FC161 和 PT 接口，并强制 SIG_MODE=0、AI_IN=0.000000e+00。
- STEP7 编号和联锁扩展统一以 `docs/STEP7块工具详细设计.md` 为维护契约。EMO、DET 等以 E 列为 PLC-Tagname 的通讯 Sheet 后续计划使用 C2=`Interlock-VAVLE-Tagname`、D2=`Interlock-LAU-Tagname` 自动填入 GE/LAU 接口；当前实现仍统一写 SPARE。正式实现前必须确认多值分隔、目标设备范围、LAU 实际 DB 来源和主 EMO 规则，并通过目标唯一性、删除线、接口容量及 DB/FC 冲突校验。
- UDT 工具的页面说明必须列出已支持的常见设备类型、别名和特殊 Sheet 映射。

## 修改原则

- 优先复用现有类型、解析器、校验器和导出器，避免新增重复实现。
- 涉及跨模块数据传递时，先扩展明确的类型字段，再贯穿解析、业务处理和导出流程。
- 不回滚用户已有修改；不要进行无关重构或格式化。
- 手工编辑使用 `apply_patch`，避免用脚本覆盖整个文件。
- 对复杂逻辑添加简短、面向原因的注释；不要添加无信息量的逐行注释。

## 文件操作与安全约束

- 禁止直接删除任何文件或目录。需要移除的内容必须移动到项目根目录的 `trash/` 下，并保留原文件名或足以追溯来源的目录结构。
- 如果 `trash/` 不存在，可以在项目根目录创建；不得使用系统回收站、项目外临时目录或其他位置代替。
- 禁止读取、修改、移动或删除项目文件夹 `D:\Dreamlu\Desktop\VibeCoding\IOTagGen` 以外的任何文件。工具运行所必需的只读系统依赖除外，但不得对其写入。
- 高危操作必须先说明操作内容、精确目标、影响范围和恢复方式，并取得用户明确确认后才能执行。
- 高危操作包括但不限于：批量移动或覆盖文件、清空数据、重置配置、修改构建或运行环境、执行可能破坏工作区的 Git 命令。
- 不得通过脚本、通配符或未解析的变量绕过上述范围限制；操作前必须确认目标的绝对路径位于项目目录内。

## 偏好积累（持续更新）

- 用户明确确认的长期业务规则、操作偏好、风险限制和验收标准，应在完成当前修改时同步补充到本文件或 `docs/` 下最相关的规范文档。
- 新规则与旧规则冲突时，以用户最新确认的规则为准，并同步修正文档中的旧表述，避免同时保留互相矛盾的要求。
- 仅记录可复用、长期有效的偏好；一次性的调试要求、临时文件名和当前会话状态不写入长期规则。
- 每次开始较大修改前检查本节和相关业务文档，完成后检查是否产生了需要沉淀的新偏好。

## 重点文件

- `src/export/template/WorkbookTemplateContract.ts`：Excel 模板契约和列定义。
- `src/export/tools/ExcelCellUtils.ts`：Excel 单元格通用判断与样式工具。
- `src/export/tools/IOSheetParser.ts`、`src/export/sheets/IODetailSheet.ts`：旧 IO 表解析和 IO 详情表生成。
- `src/export/tools/PowerLoadParser.ts`、`src/export/tools/PowerCableExporter.ts`：电力负载表解析和电力拉线表导出。
- `src/components/tools/IOSyncTool.tsx`：STEP7 DB IO 注释同步。
- `docs/STEP7块工具详细设计.md`：全部 STEP7 DB/FC 工具的详细契约、改号影响与未来联锁设计。

## 验证重点

Excel 相关改动至少覆盖：模板结构保持不变、合并单元格未被破坏、删除线范围正确、空点位与取消点位行为不同、地址冲突和容量校验仍生效。构建中的 CSS 选择器和大 chunk 警告属于已知非阻断警告，除非本次改动直接影响它们。
