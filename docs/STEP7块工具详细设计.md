# STEP7 块工具详细设计与维护契约

## 1. 文档目的

### 全工具日志文件

DB IO 注释同步、DET/UDT 数据块注释，以及 FC DET、EMO、LAU、GE、VG、PT/HT 处理工具均提供详细日志 TXT。桌面版记录页面现有处理日志与错误到应用用户数据目录 `logs/step7/<工具类别>`，并可从工具页面点击“打开详细日志”由系统默认文本程序查看；FC DET 侦测器处理块保留扩展日志目录 `logs/detector-fc`。浏览器模式将 TXT 下载并提供打开入口。日志用于诊断处理过程，不包含粘贴源码或 Excel 工作簿完整内容。

本文档是 IOTagGen 中全部 STEP7 DB/FC 块工具的专项设计说明，用于：

- 记录当前已经实现的功能、输入契约、生成规则、安全限制和失败条件。
- 明确 DB 编号、外层 FC 编号、内部调用 FC 编号、固定绝对地址与结构体引用的来源。
- 为后续修改 DB/FC 编号提供影响范围、代码入口和验证清单。
- 为后续根据 STEP7 通讯点表 C 列 `Interlock-VAVLE-Tagname`、D 列 `Interlock-LAU-Tagname` 自动填写 EMO、DET 等处理块的 GE/LAU 联动接口预留统一方案。

本文档中的内容分为两类：

- **当前实现**：源码已经具备，修改时必须保持兼容。
- **规划契约**：为后续开发确定的数据流和修改边界，当前版本尚未自动写入联锁接口。

DB/FC 编号以 `CS-GMS-PLC.asc` 的符号登记和第 4 节的扩展预留规则为准。其他业务规则按 `AGENTS.md` 和用户最新确认的约定执行。修复冲突时必须同时更新本文档、核心产品文档和前端帮助页。

## 2. 工具范围与代码入口

离开 STEP7 子工具、返回分类入口或切换页面时，当前会话保留已导入文件、粘贴源码与工具结果。工程师小工具页顶部「重置」确认后会清理全部子工具的会话数据。

STEP7 工具中的源码、通讯点表、IO-List 和辅助表格文件选择必须由独立导入按钮触发，输入行的空白区域不得触发文件选择。按钮悬停时显示手型光标。

### 2.1 多 PLC IO-List 选择

所有引用 IO-List 的 STEP7 工具在导入后都读取 `Config` 与 `IO点位统计` 的 PLC/盘柜归属。单 PLC 文件自动选择；多 PLC 文件显示 PLC 下拉框，生成前必须选择。选择后只扫描该 PLC 归属的盘柜工作表，固定工作表 `表格说明`、`Config`、`IO点位统计` 不参与点位解析。盘柜匹配使用公共名称规范化规则，兼容 `-`/`_` 差异及工作表末尾 `_IO` 后缀；Config 无法识别时页面明确提示并退回全部非固定盘柜。通讯点表筛选与 IO-List PLC 选择相互独立；DET_TAPE 通讯分支不读取 IO-List，不需要 PLC 选择。

适用工具：IO 注释同步、EMO、LAU、GE、VG、PT/HT、PIW符号生成，以及 DET 普通/O2 分支。各业务解析函数必须接收允许工作表集合，不能在多 PLC 文件中再次遍历整本 IO-List。

| 分组 | 工具 | 主实现文件 | 当前输入 | 当前输出 |
|---|---|---|---|---|
| DB | IO 注释同步 | `src/components/tools/IOSyncTool.tsx` | STL/TXT、IO-List | 更新 DI/DO 声明注释，可同步调整模块声明与初值 |
| DB | DET 块注释写入 | `src/components/tools/DETSyncTool.tsx` | DET DB 源码、通讯点表 | 更新非 UDT DET 注释，补齐已有 DB 内的结构体 |
| DB | UDT 数据块注释写入 | `src/components/tools/UDTSyncTool.tsx` | UDT DB 源码、通讯点表 | 更新 UDT 注释，补齐已有 DB 内的结构体 |
| FC | 侦测器处理块 | `src/components/tools/DetectorFCSyncTool.tsx` | STL/TXT、通讯点表、普通/O2 所需 IO-List、TAPE/隔离可选表 | 更新、删除、扩展 DET/DET_O2/DET_TAPE 网络和外层 FC |
| FC | EMO 处理块 | `src/components/tools/EMOSyncTool.tsx` | STL/TXT、通讯点表、IO-List | 更新、删除、扩展 EMO 网络 |
| FC | LAU 处理块 | `src/components/tools/LAUSyncTool.tsx` | STL/TXT、通讯点表、IO-List | 更新、删除、扩展 LAU 网络 |
| FC | GE 处理块 | `src/components/tools/GESyncTool.tsx` | STL/TXT、通讯点表、IO-List | 更新、删除、扩展 GE/风机/门禁/广播网络及所需外层 FC |
| FC | VG 处理块 | `src/components/tools/VGSyncTool.tsx` | STL/TXT、通讯点表、IO-List | 更新、删除、扩展 VG/PSG 网络 |
| FC | PT/HT 处理块 | `src/components/tools/PTHTSyncTool.tsx` | STL/TXT、通讯点表、IO-List | 更新、删除、扩展 PT 或 HT/TT 网络 |
| 符号 | PIW符号生成 | `src/components/tools/Step7PiwSymbolTool.tsx` | 完整符号表 ASC、IO-List | 全量符号表 ASC、生成日志 |

公共实现：

- `src/components/tools/Step7BlockTool.tsx`：DB/FC 工具入口和标签。
- `src/components/tools/Step7DeviceSheetUtils.ts`：GE 通讯 Sheet 关键字集合。
- `src/components/tools/Step7DbStructureCompletion.ts`：DET/UDT 已有 DB 内结构体声明和 BEGIN 初值补齐。
- `src/export/template/WorkbookTemplateContract.ts`：IO-List 列索引和模板契约。
- `src/export/tools/ExcelCellUtils.ts`：单元格取值、删除线检测与导入删除线恢复。
- `模板文件/STEP7/`：现有 STL、TXT 和 Excel 示例模板。

### 2.2 PIW符号生成

- 第一个英文逗号界定长度前缀，其值不参与字段解析。逗号分列源以 6 列变量和 7 列块记录区分行型。`CS-GMS-PLC.asc` 使用 126 字节定宽正文，按 24/12/10/80 字节分出符号名、地址、类型和注释。只识别变量行地址字段中的 PIW，名称为 PIW 的 VAT 不参与。原始记录按原顺序保留，非 PIW 条目的原字符串原样输出。
- 仅扫描所选 PLC 的盘柜 Sheet。L 列为 AI、P 列 Description 非空且 O:R 无删除线时，以 J 列 PIW 地址参与处理。与原表唯一 PIW 地址匹配时只更新注释，名称不同则记录差异并沿用原名称和类型。未匹配、无注释或取消点位保留原表记录。
- 由 IO-List 自动新增原表缺少的 PIW。名称取 O 列，空名称使用 `AI_PIW_<地址>`，类型为 INT。新增名称须符合 1–24 字符的 STEP7 命名约束，地址须为 0–8192 的偶数。按原表全量名称（忽略大小写）、整数绝对地址及有效 IO 点位排查冲突。日志列出新增数量、注释和名称差异、重复与冲突的工作表及行号；存在重复或冲突时整次停止导出。
- 每个新增项以 `126,` 开头。逗号分列源按六列无空格分隔输出，定宽源以原布局追加。新增及改写注释的英文逗号转为中文逗号，过长时按 GBK 截断至 80 字节并提示。全量文件统一输出无 BOM 的 GBK 和 CRLF。

## 3. 全局处理原则

### 3.1 源码保护边界

- 工具只修改已识别的声明、初值、网络、参数或行尾注释。
- `DATA_BLOCK`、`FUNCTION FC`、`TITLE`、属性、`STRUCT`、`BEGIN`、`END_STRUCT`、`END_DATA_BLOCK`、`END_FUNCTION` 等块边界必须保持合法。
- 未被当前工具识别的网络和块间文本必须原样保留。
- 生成结果只提供复制或下载，不直接覆盖用户上传的原文件。
- 扩展必须复用源文件中已存在且通过校验的模板，不凭空构造未知接口。

### 3.2 Excel 导入与删除线

需要识别删除线的通讯点表和 IO-List 必须使用：

```ts
XLSX.read(buffer, {
  type: 'array',
  cellStyles: true,
  bookFiles: true,
});
restoreImportedStrikethrough(workbook);
```

统一规则：

- IO 详情表业务列为 O:T。
- IO 详情表取消判断范围为 O:R；S:T 删除线不参与取消判断。
- DB 注释工具遇到删除线时只清除行尾注释，保留声明和 BEGIN 初值。
- FC 工具中，通讯 B 列为空或带删除线通常表示取消设备并删除对应网络。
- FC 工具中，通讯设备有效但对应 IO 点位带删除线时，除 EMO 当前实现限制外，均应中止生成，防止把已取消点位重新写回网络。

### 3.3 匹配与唯一性

- STEP7 通讯设备 Sheet 在生成时把同一个 IO 标签写入 A 列 `SCADA-Tagname` 和 B 列 `IO-LIST-Tagname`，空设备行的两列均留空。模板中引用 A 列的公式保持原样。
- DB、FC 读取通讯表时始终从 B 列取 IO 标签，从各自支持的 C 或 E 列 `PLC-Tagname` 取结构体名。A 列不参与结构体识别、回退匹配或取消判断。TAPE 和区域隔离独立对照表仍以其 A 列匹配通讯表 B 列。
- PLC 结构体编号匹配不允许重复。
- 有效通讯 B 列 TagName 不允许重复。
- IO 匹配必须按各工具指定的 O 列 TagName 或 R 列 Equipment ID 精确匹配。
- 除工具明确允许的别名外，不进行模糊匹配、大小写纠正或自动猜测。
- 缺失、重复、非法地址、错误 Sheet、错误表头或超出容量时，应在写出结果前中止整次生成。

### 3.4 固定地址角色

下表是当前代码中的地址角色，不等同于所有项目永久固定值。后续改号应先确认 STEP7 程序中的实际镜像 DB 和公共信号 DB。

| 当前引用 | 当前角色 | 使用工具 | 修改风险 |
|---|---|---|---|
| `DB3.DBX` | I 区数字输入镜像 | EMO、LAU TEST、DET 数字报警、VG | 高；多个 FC 工具共用 |
| `DB4.DBX` | Q 区数字输出镜像 | LAU、GE | 高；多个 FC 工具共用 |
| `DB5.DBX` | 公共默认量、隔离量和设备类型隔离 | LAU、DET、GE | 高；不同位地址含义不同 |
| `DB201` | LAU 结构体及 LAU SPARE | LAU、EMO、DET | 高；结构体引用和 LAU 固定偏移算法同时依赖 |
| `DB16` | 旧工程的 VMB DB 号 | EMO、DET 当前统一使用 `DB221.SPARE` | 中；实际 GE 结构体 DB 由通讯表 D 列决定 |
| `DB221.SPARE` | GE 接口空引用 | DET、EMO | 中；实际 GE 结构体 DB 由通讯表 D 列决定 |

不得只对模板或单个组件做字符串替换。修改这些 DB 时必须按第 14 节检查所有调用方。

## 4. 编号与结构体来源总表

各工具固定引用、动态分配范围和 CS-GMS-PLC 符号登记详见 [STEP7 DB 与 FC 编号占用清单](./STEP7块编号占用清单.md)。

| 工具 | 外层块编号 | 内部调用 | 主结构体 DB 来源 | 其他固定引用 |
|---|---|---|---|---|
| IO 注释同步 | 不处理 FC | 无 | 源码已有 DB | 无固定结构体 DB |
| DET DB 注释 | 源码已有 DB；完整扩展由用户确认起始 DB | 无 | 通讯 F 列校验实际 DB | 每完整 DB 为 1 SPARE + 最多 80 DET |
| UDT DB 注释 | 源码已有 DB；完整扩展由用户确认起始 DB | 无 | 通讯 D 或 F 列校验实际 DB | 每 DB 容量从源模板动态识别 |
| 侦测器 FC | 普通 DB/FC60–99，氧气 DB/FC54–59；通讯 F 列 DB 号同时决定结构体 DB 和外层 FC | 下拉 FC101/102/103/104/106/107/108/110；氧气斜率 FC109 | 通讯 F 列 `DB号-起始字节` | LAU 默认 DB201.SPARE、GE 默认 DB221.SPARE、隔离默认 DB5 |
| EMO FC | FC121 | FC120 | DB121 | 输入 DB3；LAU/GE 空接口重置为 DB201.SPARE/DB221.SPARE |
| LAU FC | FC201 | FC200 | DB201 | 输出 DB4、TEST DB3、无 TEST 回退 DB5 |
| GE FC | GE 每 300 个按同号 DB/FC221–250 分组，预留上限 GE9000，FC220 为总控。风机/门禁/广播为 FC211/212/213 | FC210 | GE 取通讯 D 列实际 DB，风机/门禁/广播分别校验 DB211/212/213 | Q 使用 DB4；隔离使用 DB5 |
| VG FC | FC181–189，旧外层 FC170/180 → FC181 | FC180 | 通讯 D 列实际 DB | I 位输入写 DB3 |
| PT/HT FC | FC171–179，旧 FC160 → FC171 | FC170 | 通讯 D 列 `DB号-起始字节` | PIW 直接写入，不经 DB3 |

当前编号以 [CS-GMS-PLC.asc](../模板文件/STEP7/CS-GMS-PLC.asc) 的符号登记为准。《DB与FC映射关系表.xlsx》「对应」A:F 列补充扩展预留号。已登记的设备块包括普通 DET 的 DB/FC60–79、O2 的 DB/FC59、GE 的 DB/FC221–240，以及 EQ/SEI 的 DB131、外层 FC131 和逻辑 FC130。普通 DET 可用 DB/FC60–99，O2 可用 DB/FC54–59，GE 可用 DB/FC221–250。旧 O2 DB89 迁移至 DB59。DET_TAPE 需在通讯 F 列提供工程确认的号位，旧 58 与 O2 保留段冲突。DB 工具按识别出的设备类型迁移明确的旧 DB 编号，结构体初值和容量算法按现有模板处理。

## 5. DB 工具详细契约

所有 DB 工具均要求导入或粘贴使用绝对地址格式的 STL 源文件，不支持符号地址源码；页面入口和帮助文档均显示此限制。

### 5.1 IO 注释同步

#### 功能

- 分析 STL 中 `DI_n : STRUCT`、`DO_n : STRUCT` 的真实数量和每模块 BOOL 点数。
- 按 IO-List J 列绝对地址与 P 列 Description 同步声明行尾 `//` 注释。
- 支持修改 DI/DO 模块数量和每模块点数。
- 调整模块时同时处理声明、BEGIN 初值和 HA DI 的 QDI 声明/初值。

#### IO-List 契约

- J 列：IO 绝对地址。
- P 列：Description。
- O:T 任一非空：点位已占用。
- O:R 任一删除线：点位取消，仅清空注释。
- S:T 删除线：不参与取消判断。

#### 修改范围

- 注释同步只修改 DI/DO BOOL 声明行的行尾注释。
- 模块扩展会修改 DI/DO `STRUCT` 声明和 `BEGIN` 初值。
- HA DI 的 `QDI_n` 不写入设备注释，但会参与地址偏移和模块扩展。
- 地址范围内完全没有匹配 IO 点位的预留模块仍保留声明和 `BEGIN` 初值，但必须清空其声明行尾已有注释；预留模块仅记录一条汇总日志，且不计入有效点位数量校验。

#### 限制与中止条件

- 必须能识别至少一个 DI 或 DO 结构体。
- 调整数量时必须存在相应类型的声明和初值模板。
- 缺少 `BEGIN`、缺少 `END_STRUCT` 或 HA QDI 初值模板不完整时中止。
- 地址匹配失败不删除声明，保留空注释并输出警告。

#### 改号影响

本工具按源码结构名和 IO 地址工作，不直接依赖 DB3/DB4/固定 FC。修改 DB 号通常无需改本工具，但修改 DI/DO 命名格式、地址镜像规则或 STL 结构格式时必须同步修改解析正则和验证样例。

### 5.2 DET 块注释写入

#### 功能

- 仅处理非 UDT 的 DET `STRUCT` 声明行注释。
- 联合通讯 E 列结构体名与 F 列实际 DB 校验映射。
- 源码已有 DB 内结构体不足时，补齐缺失声明及该结构体全部 BEGIN 初值。
- 支持普通 DET、DET_O2 和额外 DET 前缀人工分类。映射表未分配 DET_TAPE 的 DB 号段，通讯表跳过该类数据，源码含该类结构体时中止。
- 支持按完整 DB 扩展，每个 DB 固定 1 个 SPARE + 最多 80 个 DET。

#### 通讯点表契约

| 列 | 含义 |
|---|---|
| B | IO-LIST-Tagname，作为注释来源 |
| E | PLC-Tagname，DET 结构体名称 |
| F | 实际 DB 或 `DB号-起始字节` |

- B2 必须为 `IO-LIST-Tagname`。
- E2 必须为 `PLC-Tagname`。
- B:E 任一单元格带删除线时，目标声明保留但注释清空。

#### 修改范围与限制

- 只在源码已存在的 DB 内补齐缺失结构体。
- 通讯表中存在但源码没有对应 DB 的项只记录为跳过，不自动创建 DB。
- DET 与 UDT 均在明确的旧号迁移后校验源码及通讯表 DB。引用合法但源码未包含的 DB 时记入跳过日志，超出类型号段时中止并定位到源码行或通讯表单元格。
- 整块扩展在建议起点、确认起点、执行生成三个步骤校验类型号段和源码占用。超限时提示申请数量、允许号段和连续可用容量。起始号由用户对照目标 CPU 的完整块清单二次确认。
- DET/UDT 确认扩展后只暂存待执行参数，不克隆源码、不写入注释且不生成最终复制/下载结果；用户再次点击“写入注释”后才一次性完成 DB 扩展、声明、初值补齐、注释同步并输出最终文本。
- 同名结构体被分配到不同 DB、结构体模板不完整或块边界异常时中止。

### 5.3 UDT 数据块注释写入

#### 功能

- 仅处理 `名称 : UDT n;` 声明行注释。
- 联合分析整份源码推断设备类型、别名、数字结尾和编号宽度。
- 按通讯 C/D 列在源码已有 DB 内补齐缺失声明和完整 BEGIN 初值。
- 完整 DB 扩展按源 DB 的真实 UDT 数量动态克隆。

#### 通讯点表契约

| 列 | 含义 |
|---|---|
| B | IO-LIST-Tagname，作为注释来源 |
| C 或 E | PLC-Tagname，UDT 结构体名称 |
| D 或 F | PLC-Tagname 右侧的实际 DB 或 `DB号-起始字节` |

- B2 必须为 `IO-LIST-Tagname`。
- C2 或 E2 必须有唯一的 `PLC-Tagname`，兼容 EQ 的 `PLC_Tagname`。带联锁列的 EMO、UVIR 采用 E/F，旧版 C/D 仍可读取。
- 从 B 列到实际 DB 列（B:D 或 B:F）任一单元格带删除线时，目标声明保留但注释清空。

#### Sheet 映射

- GE：GC、GR、BSGS、BSGR、VDB、VMB、VDP、VMP。
- FAN/EEF：设备同名、同前缀或“风机”Sheet。
- ACS/MJ：设备同名、同前缀或“门禁”Sheet。
- PA/PAS/GB：设备同名、同前缀或“广播”Sheet。
- VG/PSG：同类别名 Sheet。
- EMO、EQ/SEI、UVIR、PT、HT、TT、LAU：设备同名或同前缀 Sheet。

GE 关键字必须统一复用 `Step7DeviceSheetUtils.ts`，不得在 UDT 和 GE FC 工具中维护两份不同列表。

#### 修改范围与限制

- 每个源 DB 必须以一个 SPARE 开始，并至少包含一个实际 UDT。
- 补齐只发生在源码已有 DB；其他通讯 DB 记录跳过。
- 源码和通讯表 D 或 F 列 DB 均须通过[按设备类型划分的号段校验](STEP7块编号占用清单.md#db-工具)。新增完整 DB 必须二次确认未占用编号，其中 DB214–219 为风机、门禁、广播共享预留。
- EQ/SEI 使用 DB131。源码和通讯 D 列中的旧 DB11、DB130 先按设备类型迁移至 DB131，再校验号段和冲突。
- 确认扩展后只暂存待执行参数，不克隆源码、不写入注释且不生成最终复制/下载结果；再次点击“写入注释”后才执行 DB 扩展、声明、初值补齐与注释同步。
- 修改 UDT 编号、结构体容量或初值格式时必须同时验证声明与全部初值都被克隆。

## 6. FC 侦测器处理块

所有 FC 工具均要求导入或粘贴绝对地址格式的 STL 源文件，不支持符号地址源码；使用符号地址时应先在 STEP7 中转换为绝对地址后再处理。

### 6.1 设备分支

- 普通：`DETxxx`。
- 氧气：`DET_O2_xxx`。
- TAPE：`DET_TAPE_xxx`。
- 普通与氧气可混合；TAPE 必须单独生成。

### 6.2 通讯点表契约

| 列 | 当前含义 | 未来联锁含义 |
|---|---|---|
| B | IO-LIST-Tagname | 不变 |
| C | 当前未读取 | `Interlock-VAVLE-Tagname` |
| D | 当前未读取 | `Interlock-LAU-Tagname` |
| E | PLC-Tagname | 不变 |
| F | `DB号-结构体起始字节` | 不变 |

- B2=`IO-LIST-Tagname`，E2=`PLC-Tagname`。
- 内置模板中的 `SPARE_DET` 是预留结构体，跳过该行。
- B 为空或带删除线时删除对应网络。
- F 列 DB 号同时驱动 DET 结构体引用和当前外层 FC 号。
- 普通/TAPE 结构体步长按 56 字节校验，氧气按 62 字节校验。有效 PLC-Tagname 的格式为 `DET编号`、`DET_O2_编号` 或 `DET_TAPE_编号`；取消行（B 列空白或删除线）不要求填写有效 F 列。
- 源码网络中的 `DET := DBx.结构体` 必须与外层 `FUNCTION FC x` 同号，普通和氧气网络还必须落在各自占用号段内。旧氧气 FC/DB89 按兼容规则迁移到 FC/DB59。

### 6.3 IO 与 TAPE 输入

- 普通/氧气按 IO-List O 列 TagName 精确匹配；DET 预设定义的数字报警点按 `_A0`→`ALM0_IN/L0.1`、`_A1`→`ALM1_IN/L0.2`、`_A2`→`ALM2_IN/L0.3`、`_SF`→`FLT_IN/L0.0` 映射，并将 J 列 I 位地址转换为 DB3 地址。
- 普通、氧气和 TAPE 的每个网络都按接口名核对 CALL 参数和对应 L 位。每个接口及其 L 位赋值必须唯一，赋值必须在调用前。只改写紧邻该赋值的 `A` 或 `AN` 指令中的 DBX 地址，允许间隔空行和整行注释，保留指令极性、缩进和行尾注释。禁止跨其他指令寻找输入。接口错位或输入段无法唯一确认时，中止并提示设备编号、接口名和 L 位。
- 未启用的数字接口统一复位为 `DB5.DBX 0.0`。二段干接只启用 L0.3，一二段干接启用 L0.2 和 L0.3，一二故障干接再启用 L0.0。普通/氧气的四个内置预设均不要求预报警点。TAPE 模式 2 从对照表分别读取四个数字输入。
- `_PV` 的 J 列必须为 PIW，P 列去除末尾 `_当前值` 后写入 TITLE。
- 已匹配的 `_A0/_A1/_A2/_SF` 的 J 列必须为 I 位地址并转换为 DB3；预设需要但 IO 表中未找到的数字报警点保留对应输入段，使用 `DB5.DBX 0.0` 并在结果日志中列为警告。普通和氧气 DET、所有内部 FC 选择均遵守此映射。
- 每次生成成功或失败均写入 UTF-8 `DET_FC_*.txt` 详细日志，记录来源文件名、PLC 选择、处理配置、统计及警告/错误，不写入源码或工作簿内容。Electron 版写入 `userData/logs/detector-fc` 并提供“打开详细日志”按钮，由系统默认文本程序打开；浏览器运行模式下载日志 TXT 并提供打开入口。
- O:R 删除线、重复或已匹配点位的地址非法时整次中止；PV 缺失仍中止。
- TAPE 不读取 IO-List；从独立 A:F 对照表读取 AI_IN、ALM0/1/2_IN、FLT_IN，TITLE 使用通讯 B 列值。
- 区域隔离表可选，空值恢复 DB5.DBX 46.0–46.3。

### 6.4 内部 FC 与接口容量

| 内部 FC | 名称 | LAU 接口数 | GE 接口数 |
|---|---|---:|---:|
| FC101 | DET_SUB_10_10 | 10 | 10 |
| FC102 | DET_SUB_8_3 | 8 | 3 |
| FC103 | DET_SUB_5_3 | 5 | 3 |
| FC104 | DET_SUB_3_3 | 3 | 3 |
| FC106 | DET_SUB_3_5 | 3 | 5 |
| FC107 | DET_SUB_3_8 | 3 | 8 |
| FC108 | DET_SUB_3_2 | 3 | 2 |
| FC110 | DET_SUB_5_5 | 5 | 5 |
| FC109 | 氧气带斜率专属 FC | 5 | 3 |

当前 DET 版本会按接口数量重建 LAU1.../GE1... 行，分别写为 `DB201.SPARE` 和 `DB221.SPARE`。内部 FC 调用值必须来自页面预设，氧气斜率模式强制调用 FC109。每个外层 FC 最多 80 个设备网络。通讯 F 列出现新的 DB/外层 FC 时允许从已有模板扩展整个 `FUNCTION FC`。

留在原 FC 的设备网络就地更新，其他网络保持原有顺序和内容。迁入或补齐的设备只生成一次，在目标 FC 原最后一个设备网络的位置之后插入，即使该设备已取消，也要保持后面的 `SAVE/BEC` 收尾网络位于末尾。非设备网络不占用 80 个设备的容量。

### 6.5 SIG_MODE

| 预设 | SIG_MODE |
|---|---:|
| 单模拟量 | 0 |
| TAPE 通讯模式 1 | 1 |
| TAPE 通讯模式 2 | 2 |
| 一二故障干接 | 3 |
| 二段干接 | 5 |
| 一二段干接 | 6 |

氧气 `ALM_MODE=1`，普通/TAPE `ALM_MODE=0`。勾选氧气斜率专属 FC 时内部调用强制 FC109。

### 6.6 改号影响

- 改内部 FC：修改 `INTERNAL_FCS`、FC109 分支、界面说明、帮助页和模板接口数量验证。
- 改外层 FC 规则：当前外层 FC 与通讯 F 列 DB 号相同，必须同时确认 DB/FC 同号是否仍是项目约定。
- 改 LAU/GE DB：修改 DET、EMO 的 SPARE 引用、未来联锁解析默认值和所有验证模板。
- 改 DB3/DB5：修改数字输入转换与区域隔离默认地址。

## 7. FC EMO 处理块

### 7.1 当前功能

- 处理包含 FC120 或旧 FC111 调用及 EMO 参数的网络，输出外层 FC121。
- 第一个 NETWORK 必须是 `GMS_GASRM_EMO_MASTER`。
- 当前源码必须且只能包含一个 `BEGIN` 和一个 `END_FUNCTION`，即只支持一个外层 FC。
- EMO001 起编号必须连续。
- 通讯 B 为空或带删除线时删除网络；有效但源码缺少时复制现有 EMO 网络模板扩展。
- NC/NO I 位地址转换为 DB3。
- EMO 结构体使用 DB121。
- 当前生成时会把全部 `LAU1...` 重置为 `DB201.SPARE`、`GE1...` 重置为 `DB221.SPARE`。
- 输出固定为外层 FC121、内部 FC120、EMO 结构体 DB121；旧内部调用 FC111 会迁移到 FC120。生成前后校验外层块、CALL 和结构体 DB 编号。
- 通讯表 E 列接受连续的 `EMO001...` 编号及唯一全厂主 EMO；以 EMO 开头但格式错误的标识会定位到单元格并中止。

### 7.2 通讯点表契约

| 列 | 当前含义 | 未来联锁含义 |
|---|---|---|
| B | IO-LIST-Tagname | 不变 |
| C | 当前未读取 | `Interlock-VAVLE-Tagname` |
| D | 当前未读取 | `Interlock-LAU-Tagname` |
| E | PLC-Tagname：EMOxxx 或 GMS_GASRM_EMO_MASTER | 不变 |

- B2=`IO-LIST-Tagname`，E2=`PLC-Tagname`。
- E 列 EMO 编号从 EMO001 连续。

### 7.3 IO-List 契约

- R 列 Equipment ID 与通讯 B 列精确匹配。
- Q 列设备类型识别 EMO、EMO_NC、EMO_NO。
- O 列 TagName 后缀 `_NC`/`_NO` 区分输入。
- J 列必须为 I 字节.位地址。
- P 列去除“常开触点/常闭触点”文本后写入 TITLE。

### 7.4 当前限制

- 当前 EMO IO 解析尚未像其他 FC 工具一样执行完整 O:R 删除线阻断，也未限制 I 地址字节不超过 8192；后续联锁改造时应一并补齐，但必须以独立测试证明未改变 NC/NO 分配逻辑。
- 缺少 NC 或 NO 时当前记录警告并保留模板值，不会整次中止。
- 当前工具总是清空已存在的联锁接口，因此在自动联锁功能完成前，生成后仍需在 STEP7 中人工补充。

### 7.5 改号影响

- 改内部 FC120：修改网络识别、校验、模板和帮助说明。
- 改 DB3：修改 NC/NO 地址转换。
- 改 EMO 结构体 DB 时同步更新 FC 参数和 DB 工具的迁移关系。
- 改 LAU/GE SPARE DB：修改共享编号配置并同步 DET、EMO 工具和未来联锁配置。

## 8. FC LAU 处理块

### 8.1 当前功能

- 识别 FC200 或旧 FC201 内部调用及 `LAU := DBx.LAUxxx`，输出唯一外层 FC201、内部 FC200 和 DB201 结构体引用；旧 DB 引用会统一改写为 DB201。
- 通讯 C 列必须从 LAU001 连续编号。
- 支持红蜂鸣合并、红黄蜂鸣、绿灯独立三种预设。
- 预设点位后缀来自设备类型配置和 `TagNameGenerator`。
- Q 输出由 IO J 列转换为 DB4。
- TEST_DI 优先读取 TEST I 地址并转为 DB3；找不到时回退 DB5.DBX 0.0。
- “测试按钮常闭”将 TEST 输入操作符 `A` 改为 `AN`。
- 通讯 B 为空或删除线时删除网络，缺失网络按现有模板扩展。

### 8.2 通讯点表契约

| 列 | 含义 |
|---|---|
| B | IO-LIST-Tagname |
| C | PLC-Tagname：LAUxxx |

- B2=`IO-LIST-Tagname`，C2=`PLC-Tagname`。
- 当前 LAU 工具不读取通讯 D 列结构体 DB，结构体固定写入 DB201。
- C 列必须为 `LAU` 加三位编号并从 LAU001 连续；`LAU` 开头但格式错误的值会指出工作表单元格并中止。

### 8.3 DB201 地址算法

- `LAU001.G = DB201.DBX 32.6`。
- 每个 LAU 递增 18 字节。
- BUZZER 相对 G 偏移 12 bit。

这不是普通字符串替换规则。修改 LAU DB 或 UDT 布局时必须同时修改 `getStructureAddress()` 的基址、步长、BUZZER 位偏移和源模板。

### 8.4 限制

- 所有有效 LAU 必须使用同一个预设。
- 所选预设要求的 Q 点缺失、重复、删除线或非法地址时中止。
- TEST 点缺失只警告并回退，不阻断。
- 源码必须且只能包含一个外层 FUNCTION FC。结果固定为外层 FC201、内部 FC200、DB201 结构体引用，并在生成后校验这三个编号；旧内部 CALL FC201 会迁移到 FC200。

## 9. FC GE 处理块

### 9.1 设备与 Sheet

- GE 类：GC、GR、BSGS、BSGR、VDB、VMB、VDP、VMP Sheet。
- 风机：中文“风机”Sheet，结构体 FANxxx。
- 门禁：中文“门禁”Sheet，结构体 MJxxx/ACSxxx。
- 广播：中文“广播”Sheet，结构体 GBxxx/PAxxx/PASxxx。
- GE 关键字统一定义于 `Step7DeviceSheetUtils.ts`。

### 9.2 通讯点表契约

| 列 | 含义 |
|---|---|
| B | IO-LIST-Tagname |
| C | PLC-Tagname/结构体编号 |
| D | 实际结构体 DB，接受 `DB100` 或 `DB100-8` |

- B2=`IO-LIST-Tagname`，C2=`PLC-Tagname`。
- C 列设备编号必须符合对应类别格式；以 GE/FAN/MJ/ACS/GB/PA/PAS 开头但格式错误时定位到单元格并中止。
- B 为空或删除线时删除网络，此类取消行不要求填写 D 列。有效设备的 D 列必须为新版类别 DB 号或兼容的旧号。
- GE/FAN 编号必须从 1 连续；门禁和广播按各自前缀连续校验。
- GE 编号所属外层 FC 由每 300 个分组确定，D 列经旧号映射后必须与该外层 FC 同号。风机、门禁、广播的 FC 工具分别校验 DB211、DB212、DB213，通讯点表生成和 UDT DB 工具可使用共享预留 DB214–219。

### 9.3 外层 FC 分配

- 每个 GE 外层 FC 对应同号 DB 中的 300 个结构体。STEP7 实际编译容量以目标 CPU 为准。
- GE0001–GE0300：FC221。
- GE0301–GE0600：FC222。
- 依次按每 300 个递增到 FC250（GE8701–GE9000）。
- ASC 登记 FC221–240，对应 GE0001–GE6000。FC241–250 为扩展预留，对应 GE6001–GE9000。
- FC220 为 GE 总控，由工程维护。
- FAN 固定 FC211，门禁固定 FC212，广播固定 FC213。
- 每个设备网络必须且只能包含一个 `CALL FC 210`；旧内部 FC211 允许读取并在输出中迁移到 FC210。

### 9.4 IO 与网络

- IO-List O 列 TagName 与通讯 B 列区分大小写精确唯一匹配。
- J 列必须为 Q0.0–Q8192.7，并转换为 DB4。
- P 列完整 Description 写入 TITLE。
- L0.0 固定 DB5.DBX 3.6。
- L0.1 按设备类型写入：阀箱 4.4、气柜 4.2、风机 3.2、门禁 3.0、广播 3.4。
- 模板直接传入 DBX 地址时，按相同规则填写 ISO1 和 ISO2，不改 ISO3–ISO5。
- 只对当前 PLC 中已匹配的有效点位判断隔离。优先用 IO-List Q 列 Equipment 的完整类型名称或内置别名匹配，忽略大小写和空白。阀箱为 VDB、VMB、VDP、VMP，气柜为 Gas Cabinet、GC、GR、BSGS、BSGR、Mixer，风机为 EEF、FAN，门禁为 ACS，广播为 PA、PAS。
- **Q 非空且未命中上述预设时直接手动选择**，包括自定义类型、字面值“非预设”和没有隔离映射的其他类型。即使标签或专用表能识别，也不自动代选。
- Q 为空时，GE 在通讯 B 列按非字母数字字符分段，匹配独立的阀箱或气柜代码，或代码加数字开头的字母数字编号，如 VMB02A-05、GC01A。风机、门禁、广播专用表使用表类别回退。Q 与标签或专用表冲突、标签同时包含多类或缺少判断依据时均交由用户确认。
- 待确认列表展示结构体、标签、IO 位置、设备类型原文和原因。允许逐条选择，或按筛选条件跨页批量填写未选择的点位。仍有未选项时中止。手动选择仅影响隔离地址，不改变结构体、外层 FC 或 DB。更换输入或 PLC 后重新判断。

### 9.5 生成范围

- 先从源码识别 GE、风机、门禁、广播类别。
- 只读取、校验和生成源码已出现的类别。
- 通讯表存在但源码完全未出现的类别不得新增网络或外层 FC。
- 已进入处理范围后，缺少的目标外层 FC 可从源码模板追加。
- 输出后复核每个设备网络的外层 FC、内部 FC210 和 `GE := DBx.设备编号` 与通讯表分配一致；GE 使用同号 DB/FC221–250，超出 GE9000 时中止，其他类别按其固定外层 FC 和 D 列映射 DB。

### 9.6 改号影响

- 改每 FC 容量：修改 `GE_STRUCTURES_PER_FC`、分组测试、帮助说明和存储器容量验证。当前每块 300 个结构体，GE 预留范围为 GE0001–GE9000。
- 改起始/保留 FC：更新共享编号配置中的 GE 号段和各类别固定 FC 映射。
- 改内部 FC210：修改网络校验和模板。
- 改 DB4/DB5：修改 Q 地址和隔离地址生成。
- 改 GE 实际 DB：优先修改通讯 D 列，不应恢复为固定 DB100。

## 10. FC VG 处理块

### 10.1 当前功能

- VG 与 PSG 是同一设备的别名。
- 通讯点表只能使用 VG 或 PSG 一类 Sheet，同时存在时中止；同类别名 Sheet 可有多个。
- 通讯 B/C/D 分别为 IO TagName、结构体编号、实际 DB。
- D 列允许 `DB号` 或 `DB号-偏移`，活动点位应使用 DB181–189；旧 DB17 映射至 DB181。B 为空或带删除线时取消网络，取消行无需 D 列。
- 外层使用 FC181–189，旧外层 FC170/180 迁移至 FC181；每个设备网络必须且只能调用 FC180，旧内部 FC171/181 会迁移。
- 源码限使用一个或多个不重复的外层 FUNCTION FC。输出前校验外层 FC 在允许范围内、内部调用为 FC180，并将结构体引用写成通讯 D 列映射后的 DB。
- B 为空或删除线、源码孤立网络均删除。
- 通讯有效但源码缺少的网络追加到最后一个 VG/PSG 外层 FC，不新建外层 FC。

### 10.2 IO 契约

- R 列 Equipment ID 与通讯 B 列区分大小写精确唯一匹配。
- J 列必须为 I0.0–I8192.7并转换为 DB3。
- P 列必须以 `_报警` 结尾，去除后写入 TITLE。
- O:R 删除线、缺失、重复、非法地址或空 Description 时中止。

### 10.3 改号影响

- 改内部 FC180：修改 CALL 校验、兼容旧调用列表、输出复核和帮助说明。
- 改 DB3：修改 I 地址转换。
- 改结构体 DB：只需更新通讯 D 列；源码网络会被同步为对应 DB。
- 改外层 FC 范围：修改有效范围检查、旧 FC170/180 迁移和输出校验；保留缺失网络追加到最后一个现有 VG/PSG 外层 FC 的规则。

## 11. FC PT/HT 处理块

### 11.1 类型与外层 FC

- 单次生成只处理 PT 或 HT/TT 一类，同一 STL 源文件不能混合两类网络。工具从 STL 结构体前缀识别本次类型，只读取匹配类型的通讯 Sheet；项目两类都有时应分别用各自的 STL 运行两次。
- HT 与 TT 是别名，但一次 HT/TT 生成的通讯点表不能同时包含 HT 和 TT Sheet。
- 不兼容旧 FM Sheet。
- 外层使用 FC171–179，旧 FC160 迁移至 FC171。
- 每个上传外层 FC 通过已有 `PT := DBx.结构体` 绑定一个通讯 Sheet/DB；经旧号映射后，外层 FC 编号必须与结构体 DB 同号。
- 每个 FC 最多 200 个有效网络。
- 不为源码未包含的 DB 创建新外层 FC。

### 11.2 通讯点表契约

| 列 | 含义 |
|---|---|
| B | IO-LIST-Tagname |
| C | PT/HT/TT 结构体编号 |
| D | `DB号-结构体起始字节` |

- B2=`IO-LIST-Tagname`，C2=`PLC-Tagname`。
- 同一 Sheet 只能对应一个 DB，同一 DB 不能由两个 Sheet 重复声明。
- B 为空或删除线时删除网络，此类取消行无需 D 列；活动设备仍必须提供 DB 号和结构体起始字节。

### 11.3 网络生成

- 每个设备网络必须且只能包含一个 `CALL FC 170`；旧内部 FC161 会迁移至 FC170。
- 接口左侧固定使用 `PT`，HT/TT 也写为 `PT := DBx.HTxxx/TTxxx`。
- `SIG_MODE := 0`。
- `AI_IN := 0.000000e+00`。
- `SPN_HI = 起始字节 + 32`。
- `SPN_LO = 起始字节 + 36`。
- IO R 列精确匹配，J 列必须为 PIW0–PIW8192，P 列完整写入 TITLE。

### 11.4 改号影响

- 改内部 FC170：还必须修改外层 FC 跳过规则、兼容调用列表和输出复核，避免外层占用新的内部 FC。
- 改外层起始号时同步调整源码校验、旧号迁移及帮助说明。
- 改单 FC 容量 200：修改 `MAX_NETWORKS_PER_FC` 和容量测试。
- 改结构体布局：修改 `+32/+36` 偏移和真实通讯样例验证。

## 12. 规划：通讯 C/D 列自动填入联锁接口

### 12.1 当前状态

该功能**尚未实现**。当前行为是：

- EMO：无条件把 LAU/GE 接口恢复为 SPARE。
- DET/DET_O2/DET_TAPE：根据内部 FC 数量重建 LAU/GE 接口，但全部写为 SPARE。
- LAU、GE、VG、PT/HT 工具不读取这两列作为上游联锁来源。

因此在功能正式开发前，C/D 列内容不会影响生成结果，用户仍需人工补充联锁。

### 12.2 适用 Sheet

规划中的列契约只适用于当前以 E 列作为 PLC-Tagname 的“联锁源设备”Sheet，例如 EMO、DET、DET_O2、DET_TAPE：

| 列 | 表头 | 用途 |
|---|---|---|
| B | IO-LIST-Tagname | 当前源设备 TagName |
| C | `Interlock-VAVLE-Tagname` | 需要联动的阀门/GE 类设备 TagName |
| D | `Interlock-LAU-Tagname` | 需要联动的 LAU 设备 TagName |
| E | PLC-Tagname | 当前源设备结构体编号 |
| F | PLC-DB点位或同义表头 | DET 类的 DB号-起始字节；EMO 可无此列 |

`VAVLE` 是现有业务表头中的拼写，后续实现不得未经兼容处理直接改成 `VALVE`。推荐解析器同时接受：

- `Interlock-VAVLE-Tagname`：主兼容表头。
- `Interlock-VALVE-Tagname`：规范拼写别名。

但导出模板是否改名必须另行确认。

LAU Sheet 当前 C 列已经是 PLC-Tagname，因此不能把同一列重新解释为联锁列。任何其他 Sheet 要启用联锁列，都必须先明确其 PLC-Tagname 和 DB 列位置，不能只按绝对列号全表读取。

### 12.3 目标结构体解析

后续应先建立整份通讯点表的“结构体引用索引”，再处理源设备：

```ts
interface Step7StructureReference {
  sourceSheet: string;
  tagName: string;       // 目标 Sheet B 列
  plcTagName: string;    // 目标 Sheet C/E 列
  dbNumber: number;      // 目标 Sheet D/F 列
  category: 'lau' | 'ge';
  cancelled: boolean;
}
```

解析规则：

1. C 列联锁值到 GE 类目标 Sheet 的 B 列精确查找。
2. 允许的 GE 类目标 Sheet为 GC、GR、BSGS、BSGR、VDB、VMB、VDP、VMP；是否扩展到风机、门禁、广播必须另行确认，不能默认加入。
3. GE 目标引用由目标行 C 列结构体编号和 D 列实际 DB 组成：`DBx.GExxxx`。
4. D 列联锁值到 LAU Sheet 的 B 列精确查找。
5. LAU 目标引用由目标行 C 列 LAUxxx 和结构体 DB 组成。为支持以后修改 LAU DB，推荐优先读取 LAU Sheet D 列实际 DB；旧表没有 D 列 DB 时，可在明确启用“旧版 DB14 回退”后使用 `DB14.LAUxxx` 并记录警告。
6. 目标 B 列为空、删除线、重复、结构体编号重复、DB 缺失或非法时中止。
7. 源设备本身已取消时直接删除网络，不再校验其联锁目标。

### 12.4 单元格多值格式

后续实现前仍需用实际通讯表确认一个单元格是否可能包含多个 TagName。推荐契约为：

- 单值：直接填写一个完整 TagName。
- 多值：优先使用换行分隔；解析器可兼容英文逗号、中文逗号和分号。
- 去除每项首尾空格，保留原始顺序。
- 同一单元格内重复值去重并提示；跨接口类别不得互相转换。
- 不允许范围表达式、通配符、模糊前缀或自动补零。

在取得真实样例前，该分隔规则只作为设计建议，不应直接上线。

### 12.5 接口填入规则

#### DET

- C 列解析结果按原顺序写入 `GE1...GEn`。
- D 列解析结果按原顺序写入 `LAU1...LAUn`。
- 接口容量由所选内部 FC 决定；氧气斜率 FC109 固定 LAU 5、GE 3。
- 数量不足时剩余接口写入可配置 SPARE 引用。
- 数量超过接口容量时中止，并列出源设备、实际数量和允许上限。

#### EMO

- C 列解析结果写入源码 `CALL FC 120` 已有的 `GE1...` 接口。
- D 列解析结果写入已有的 `LAU1...` 接口。
- 接口容量必须从网络模板实际接口行识别，不能假设永远是 10+10。
- 数量不足时剩余接口写 SPARE；超过模板接口容量时中止。
- 全厂主 EMO 也使用同一规则；如果业务要求主 EMO 永远 SPARE，必须由通讯表留空表达，不能在代码中另设隐式例外。

#### 其他处理块

只有源网络实际存在 LAU/GE 类型接口，并且通讯 Sheet 已明确 C/D 联锁列位置时才能加入。不得因为工具名称属于 FC 就自动处理联锁。

### 12.6 SPARE 引用配置

为支持以后修改 DB 编号，后续实现不应继续散落硬编码：

```ts
interface Step7InterlockDefaults {
  lauSpareRef: string; // 当前 DB201.SPARE
  geSpareRef: string;  // 当前 DET/EMO 均为 DB221.SPARE
}
```

推荐将默认值集中到独立配置模块，并由 EMO 与 DET 共用校验逻辑、分别配置默认值。修改默认 DB 时同步更新对应工具，同时由校验器确认格式为 `DB<number>.<identifier>`。

### 12.7 推荐模块边界

后续开发建议新增公共模块，而不是继续在 EMO/DET 组件内复制解析逻辑：

- `Step7CommunicationContract.ts`：按工具定义 Sheet 表头和列位置。
- `Step7StructureReferenceIndex.ts`：扫描通讯工作簿，建立 B TagName 到 DB/结构体引用的唯一索引。
- `Step7InterlockResolver.ts`：解析 C/D 多值、容量和 SPARE 补位。
- `Step7StlCallEditor.ts`：只更新 CALL 参数，不触碰网络其他文本。

UI 组件只负责文件选择、用户选项、错误展示和下载，不应承担业务解析。

### 12.8 规划功能的失败策略

以下情况必须整次中止，不能静默写 SPARE：

- 源 Sheet C2/D2 表头错误。
- 联锁 TagName 在目标 Sheet 中找不到。
- 联锁 TagName 命中多个目标。
- 目标已删除线或 B 为空。
- 目标 C/E 结构体编号非法。
- 目标 D/F DB 信息缺失或非法。
- 联锁数量超过 FC 接口容量。
- STL 网络缺少所需 LAU/GE 参数行。
- 同一源设备重复出现或同一网络被多个通讯行绑定。

只有 C/D 单元格为空时才表示“无联锁”，此时对应接口全部使用 SPARE。

## 13. 建议的统一编号配置方向

设备编号和旧号迁移规则集中在 `Step7BlockNumbers.ts`。若后续将镜像 DB、固定引用和容量也集中维护，配置应沿用当前编号与布局。

```ts
interface Step7NumberingProfile {
  ioInputMirrorDb: number;       // 当前 3
  ioOutputMirrorDb: number;      // 当前 4
  commonSignalDb: number;        // 当前 5
  lauStructureDb: number;        // 当前 201
  lauSpareRef: string;           // 当前 DB201.SPARE
  geSpareRef: string;            // 当前 DET/EMO 均为 DB221.SPARE
  emoInternalFc: number;         // 当前 120
  lauInternalFc: number;         // 当前 200
  geInternalFc: number;          // 当前 210
  vgInternalFc: number;          // 当前 180
  pthtInternalFc: number;        // 当前 170
  geFirstOuterFc: number;        // 当前 221
  geStructuresPerFc: number;     // 当前 300
  fanOuterFc: number;            // 当前 211
  accessOuterFc: number;         // 当前 212
  broadcastOuterFc: number;      // 当前 213
}
```

配置化不代表允许用户任意输入。必须先提供预设、校验冲突和生成前摘要，特别是：

- 内部 FC 不能与外层 FC 重号。
- GE 自动分配不能占用风机/门禁/广播 FC。
- DB3/DB4/DB5 改号必须全工具一致。
- LAU DB 改号必须同时更新结构体引用和位偏移算法。
- 通讯表已经提供实际 DB 的工具不得被全局默认值覆盖。

## 14. 修改 DB/FC 编号的影响范围

### 14.1 修改 DB3

检查：

- `EMOSyncTool.tsx` 的 NC/NO 地址转换。
- `LAUSyncTool.tsx` 的 TEST 地址转换。
- `DetectorFCSyncTool.tsx` 的数字报警输入转换。
- `VGSyncTool.tsx` 的 I 位输入转换。
- 帮助页、示例模板和实际生成结果。

### 14.2 修改 DB4

检查：

- `LAUSyncTool.tsx` 的 G/Y/R/BUZZER Q 地址。
- `GESyncTool.tsx` 的 Q 参数地址。
- IO 地址合法性仍只接受 Q 区。

### 14.3 修改 DB5

检查：

- LAU TEST 缺失回退地址。
- DET 四个默认输入和区域隔离默认地址。
- GE 固定隔离地址。
- 每个位地址的业务含义是否仍一致，不能只换 DB 号而忽略位偏移。

### 14.4 修改 DB201

检查：

- LAU 网络结构体引用。
- `getStructureAddress()` 的 G/BUZZER 地址。
- EMO/DET 的 LAU SPARE。
- 未来联锁目标索引和旧版回退。
- LAU DB 源模板和 UDT 布局。

### 14.5 修改 GE SPARE DB

检查：

- EMO 的 GE1...重置。
- DET 的 GE1...重建（当前使用 DB221.SPARE）。
- 未来 `geSpareRef` 公共配置。
- 注意实际 GE 结构体仍由通讯 D 列决定，不要把实际引用统一改成新的 SPARE DB。

### 14.6 修改内部 FC

每个内部 FC 修改至少需要同步：

- 网络识别正则或 CALL 校验。
- 网络更新逻辑。
- 外层 FC 冲突/跳过规则。
- 选择下拉与接口容量。
- STL 模板。
- README、PRD、技术架构、帮助页和本专项文档。

### 14.7 修改外层 FC

- EMO、LAU 使用 ASC 登记的外层号。VG、PT/HT 使用各自号段，明确的旧主块编号可迁移。
- DET 当前外层 FC 与通讯 F 列 DB 号绑定，改动会同时影响 DB/FC 对应关系。
- GE 由结构体编号自动计算，必须修改分组公式和保留号段。

## 15. 验证矩阵

### 15.1 所有 STEP7 修改

- `npm.cmd run check` 通过。
- 实际模板至少成功处理一次。
- CRLF/LF 两种换行保持合法。
- 块首尾数量与预期一致。
- 非目标网络和块间文本未改变。
- 输出可被 STEP7 重新导入，不出现块长度、接口、语法或存储器错误。

### 15.2 DB 工具

- 有效注释写入。
- 删除线清除旧注释但保留声明和初值。
- 已有 DB 内缺失结构体声明和全部初值补齐。
- 通讯中的其他 DB 不被误创建。
- 完整 DB 扩展编号需二次确认。
- 块开头、外层 END_STRUCT、BEGIN、END_DATA_BLOCK 保持合法。

### 15.3 FC 网络工具

- 有效网络更新。
- 通讯 B 为空和删除线网络删除。
- 源码孤立网络删除。
- 通讯有效但源码缺失网络按正确目标 FC 扩展。
- IO 缺失、重复、删除线、非法地址时按各工具策略中止或警告。
- 内部 CALL FC、结构体 DB、外层 FC、TITLE 和绝对地址均符合当前编号配置。

### 15.4 未来联锁功能

至少覆盖：

- EMO 单个/多个 LAU 和 GE 联锁。
- DET 每种内部 FC 容量。
- 氧气 FC109 的 5 LAU + 3 GE 限制。
- C/D 为空全部 SPARE。
- 多值顺序保持。
- 重复值、目标缺失、目标删除线、DB 缺失和容量溢出中止。
- 修改 LAU/GE DB 后对应的固定引用和迁移规则同步更新。
- 源网络其他参数、地址段和 TITLE 不被联锁编辑器误改。

## 16. 尚需在联锁功能开发前确认的业务问题

以下问题不影响当前工具使用，但在真正实现 C/D 自动联锁前必须用实际通讯表和 FC 接口样例确认：

1. C/D 单元格多目标的正式分隔符。
2. `Interlock-VAVLE-Tagname` 是否只允许阀门/GE 类，还是也允许风机、门禁、广播。
3. LAU Sheet D 列是否会正式提供实际 DB；没有时是否允许 DB14 旧版回退。
4. EMO 全厂主网络是否也读取 C/D，还是固定 SPARE。
5. 联锁目标顺序是否严格按单元格填写顺序，还是需要按结构体编号排序。
6. 同一目标是否允许在一个源设备的多个接口中重复出现。
7. 是否需要在页面展示“源设备 → 目标结构体引用”的预览表并由用户确认后生成。

在这些规则确认前，开发者可以完成公共类型和只读解析器设计，但不应发布会改写实际 LAU/GE 接口的版本。
