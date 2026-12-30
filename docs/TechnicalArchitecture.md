## 1. Architecture Design

```mermaid
flowchart TD
    A[前端页面] --> B[状态管理]
    B --> C[本地存储]
    A --> D[Excel生成]
    
    subgraph Frontend[前端页面（MainPage 路由）]
        A1[模块配置 ConfigPage]
        A2[IO详情表 IOTablePage]
        A3[信号拉线表 SignalTablePage]
        A4[STEP7通讯点表 Step7CommunicationTablePage]
        A6[电力拉线表 PowerCablePage]
        A7[点位核对 PointCheckPage]
        A8[工程师小工具 EngineerToolsPage]
        A9[帮助文档 HelpPage]
        A10[意见反馈 FeedbackPage]
    end
    
    subgraph StateManagement[状态管理 Zustand]
        B1[项目列表状态]
        B2[PLC配置状态]
        B3[盘柜/站点/槽位状态]
        B4[设备类型配置状态]
        B5[剪贴板状态]
        B6[地址参数状态]
    end
    
    subgraph Data[本地存储 localStorage]
        C1[plcConfigs - PLC项目配置]
        C2[deviceTypes - 设备类型配置]
        C3[signalTableConfig - 信号拉线配置]
        C4[signalTableImport - 信号拉线导入数据]
        C5[powerCableImport - 电力拉线导入数据]
    end
    
    subgraph Utils[导出与工具]
        D1[SheetGenerator Excel生成策略]
        D2[TerminalProcessor 端子命名策略]
        D3[AddressConflictChecker 地址冲突检测]
        D4[TagNameGenerator 点位名称生成]
        D5[DeviceInfoImporter 设备信息导入]
        D6[IOSheetParser IO表解析]
        D7[PowerLoadParser 电力负载表解析]
        D8[PowerCableValidator 电力拉线校验]
        D9[CableTypeParser 线缆型号解析]
        D10[PowerCableExporter 电力拉线导出]
    end
```

## 2. Technology Description

| 类别 | 技术 | 说明 |
|------|------|------|
| 前端框架 | React 18 + TypeScript | SPA 单页应用，MainPage 路由切换 |
| 构建工具 | Vite | 开发服务器和生产构建 |
| 状态管理 | Zustand | 全局状态（configStore） |
| 样式 | Tailwind CSS 3 | 工具类优先的 CSS 框架 |
| Excel 处理 | SheetJS (xlsx-js-style) | Excel 读写 + 单元格样式支持 |
| 表格组件 | Handsontable | 电力拉线表校验结果编辑、点位核对只读结果与工程师工具表格 |
| 图标 | lucide-react | UI 图标库 |
| 流程图 | @xyflow/react | InTouch 报警组树形层级图、节点交互、子组折叠、按层级批量折叠、适配视图、全屏与 XMind 导出 |
| 思维导图导出 | xmind-generator + jszip | 将报警组完整父子关系和 Comment 节点备注打包为 `.xmind` 文件 |
| 桌面打包 | Electron | 可选，打包为 Windows EXE |

应用在 `src/main.tsx` 渲染前将 Handsontable 默认主题固定为浅色，避免系统切到深色时背景与业务文字不匹配。`src/index.css` 统一设置只读前景色和底色，校验状态及原表填充色由各表格单独指定。该设置不改变系统主题或导出文件的样式。

## 3. Route Definitions

应用为 SPA，通过 `MainPage` 组件内的 `activeTab` 状态切换页面，并未使用 URL 路由。`App.tsx` 仅负责加载 Zustand 持久化数据后渲染 `MainPage`。

主页面和工程师工具的各级导航使用 `SessionPanel`。首次访问时挂载，离开时隐藏，组件继续持有导入文件、输入和结果。页眉通过页面实例键重置当前页，IO 新增和电力拉线表继续调用既有的清理逻辑。工具菜单等附加浮层遵循所属面板的可见状态。临时工作数据存于当前渲染进程内存，配置文件导入在当前进程重新加载配置数据。

`SharedIOProvider` 在页面实例外持有源文件、恢复删除线样式后的工作簿及解析出的 IO 点位。三个共享页面使用同一导入控件和同一来源。信号拉线用共享点位处理接线，IO新增在页面激活时从共享工作簿按原有契约解析 Config、占用和模块结构。换表或清除后根据源文件身份作废派生状态，解析失败保留上次成功的来源。

| Route | 页面组件 | 功能说明 |
|-------|----------|----------|
| /#config | ConfigPage | PLC 模块配置（盘柜/站点/槽位/地址） |
| /#io-table | IOTablePage | IO 详情表预览与导出（含设备信息导入） |
| signal-table | SignalTablePage | 接线配置、共享 IO 详情、样表和成品 Excel |
| /#plc-table | Step7CommunicationTablePage | 共享 IO 表导入，STEP7通讯点表生成待开发 |
| /#power-cable | PowerCablePage | 电力拉线表导入/校验/导出 |
| /#point-check | PointCheckPage | 以设备点位表为基准，先正向核对 IO 并按 Sheet/行记录命中源行，再反向识别 IO 多余项（排除 Panel），同时核对“所属盘柜”与 IO Sheet；非IO基准设备仅用于 PLC 通讯回退匹配，通讯独有项标记为多余。跨表标识符统一执行 `-`/`_` 等价及空白字符清理，盘柜沿用项目标准化规则；结果按阶段使用全宽只读 Handsontable，来源采用 Sheet/J地址或通讯Sheet/结构体名拼接，支持表头筛选、多列排序、区域选择与原生复制 |
| /#tools | EngineerToolsPage | 第一行包含通用换算、寄存器字序核查、ASCII 码转换和表格等九个等宽工具。第二行依次为 410-5H PO计算、InTouch 工具和 STEP7 工具，两行共用九列网格。 |
| /#help | HelpPage（MainPage 内） | 帮助文档 |
| /#feedback | FeedbackPage（MainPage 内） | 意见反馈 |

## 4. API Definitions

无后端 API，纯前端应用。所有数据存储在浏览器 localStorage 中，Excel 导出通过 SheetJS 客户端生成。

## 5. Data Model

### 5.1 PLC 配置数据结构

```typescript
interface SlotConfig {
  id: string;
  slotNumber: number;        // 物理槽位；ET200SP HA 冗余 IM 为 0/1，I/O 从 2 开始
  startAddress: number;
  moduleType: string; // 'IM' | 'DI' | 'DO' | 'AI' | 'AO' | '1794-AENTR' | '1756-CN2R' | '1756-EN2TR'
  endAddress: number;    // 自动计算
  iStartAddress: number; // HA DO/AO诊断I区起始地址，其他模块为0
  iEndAddress: number;   // HA DO/AO诊断I区结束地址，其他模块为0
  newPotentialGroup: boolean;
}

interface StationConfig {
  id: string;
  name: string;         // 'Station#1', 'Station#2'...
  slots: SlotConfig[];
}

interface CabinetConfig {
  id: string;
  name: string;         // 盘柜名称
  location: string;     // 盘柜位置
  isCPUOnly: boolean;   // 是否为仅 CPU 盘柜
  stations: StationConfig[];
}

type SlaveType = 'ET200SP' | 'ET200SP-HA' | 'ET200M' | '1756' | '1794';

interface PLCConfig {
  id: string;
  plcType: 'siemens' | 'ab';
  plcModel: string;             // PLC 型号（显示用）
  slaveType: SlaveType;         // 从站类型（PLC 级别统一配置）
  projectName: string;
  // 模块容量
  diModuleSize: number;         // 默认 32
  doModuleSize: number;         // 默认 32
  aiModuleSize: number;         // 默认 16
  aoModuleSize: number;         // 默认 8
  // 地址策略
  addressStrategy: 'standard' | 'et200sp-ha';
  // 标准策略可配起始地址
  diStart: number;   doStart: number;   aiStart: number;   aoStart: number;
  // ET200SP HA 独立地址
  et200spHaDiStart: number;    // 默认 0
  et200spHaDoIStart: number;   // 默认 4000
  et200spHaDoQStart: number;   // 默认 0
  et200spHaAiStart: number;    // 默认 512
  et200spHaAoIStart: number;   // 默认 4500
  et200spHaAoQStart: number;   // 默认 512
  // 默认设备信息
  defaultFeature: string;      // 'NO'
  defaultDevice: string;       // 'DRY'
  defaultEquipment: string;    // 'Alarm'
  defaultLocation: string;     // '电气间'
  // 数据
  cabinets: CabinetConfig[];
  createdAt: number;
  updatedAt: number;
}

interface ClipboardItem {
  type: 'cabinet' | 'station' | 'slot';
  action: 'copy' | 'cut';
  plcId: string;                // 源 PLC ID，用于限制跨 PLC 粘贴
  cabinetId?: string;
  stationId?: string;
  slotId?: string;
  data: CabinetConfig | StationConfig | SlotConfig;
}
```

### 5.2 地址计算器接口

```typescript
interface AddressCalculator {
  calculateDIAddress(current, moduleSize): { start; end; next };
  calculateDOAddress(current, moduleSize): { start; end; next };
  calculateAIAddress(current, moduleSize): { start; end; next };
  calculateAOAddress(current, moduleSize): { start; end; next };
  getDiStart(): number;
  getDoStart(): number;
  getAiStart(): number;
  getAoStart(): number;
  isET200SPHA: boolean;
}
```

- `createStandardCalculator(config)`: 标准策略计算器，使用 `config.diStart/doStart/aiStart/aoStart` 作为起始地址
- `createET200SPHACalculator(config)`: ET200SP HA 计算器，DI/DO/AI/AO 均有独立起始地址，DO 和 AO 额外提供 Q 区地址计算
- `getAddressCalculator(strategy, config?)`: 工厂函数，根据策略返回对应计算器

### 5.3 设备类型配置

`DevicePresetRemark` 匹配当前设备类型的预设名称，接受独立名称或「预设：名称」。同台只选一个，不支持的显式预设及冲突中止处理。导入保存 `presetName`，容量和分配共用生效配置，阀数调整在预设之后应用。IO 表 T 列保留原备注。

LAU 三种内置预设按顺序生成 DO 点位。绿灯独立为 G（绿灯）、Y（黄灯）、R（红灯）、BZ（蜂鸣）。红黄蜂鸣为 Y（黄灯）、R（红灯）、BZ（蜂鸣）。红蜂鸣合并为 Y（黄灯）、R_BZ（红灯&蜂鸣）。旧配置的预设名与点数一致时，点位详情和生成器使用内置定义。

设备类型列表点击任一点数时，使用 `generateDevicePoints` 初始化 `CustomDevicePointsModal` 内全部 IO 类型的点位。弹窗可在任一类型末尾新增点位，包括当前为零点的类型。同类型点位可拖动序号调整顺序。点位内容变化后保存 `customPoints`、更新各类型点数并显示「自定义」。自定义点位按数组顺序生成，预设仅调整顺序时用 `pointOrder` 记录类型和点位后缀，继续由预设生成点位名称及注释。 自定义点位 Excel 模式支持最大化和还原，尺寸切换时保留未应用的编辑。

```typescript
interface DeviceTypeConfig {
  id: string;
  name: string;               // 'VDB', 'VDP', 'VMB', 'VMP' 等
  description: string;
  aliases: string[];           // 别名，如 Gas Cabinet: ['GC', 'GR', 'BSGS', 'BSGR']
  diPoints: number;
  doPoints: number;
  aiPoints: number;
  aoPoints: number;
  isCustom: boolean;
  presetConfigs: PresetPointConfig[];
  // 阀门设备特有
  inputValves?: number;        // 进阀数量
  outputValves?: number;       // 出阀数量
  secondPower?: 'E' | 'N' | null;  // 第二路电源
  // Panel 设备特有
  doorAlarm?: boolean;
  tempAlarm?: boolean;
  // EEF 设备特有
  statusFeedback?: boolean;
  // 配置类型
  currentConfigType?: 'static' | 'dry-contact' | 'ethernet';
  ptMode?: 'single' | 'mainOnly' | 'allValves';
  onlyPT?: boolean;            // 仅 PT 模式（仅 VDP/VMP）
  // 基础 DI 勾选项
  drivePressureLow?: boolean;
  exhaustInsufficient?: boolean;
  emo?: boolean;
  powerFault?: boolean;
  // 额外点位
  extraDi?: ExtraPoint[];
  extraDo?: ExtraPoint[];
  extraAi?: ExtraPoint[];
  extraAo?: ExtraPoint[];
  customPoints?: CustomDevicePoint[];  // 自定义设备点位
  selectedPresetName?: string;         // 区分点数相同但点位语义不同的预设（如 DET）
}
```

22 种预设设备类型：Panel、Power、Alarm、EMO、LAU、TEST、SEI、DET、Gas Cabinet、VDB、VDP、VMB、VMP、VG、Heater、PT、CO2、SCR、EEF、PA、ACS、FM。

FAN → EEF、EQ → SEI、PAS → PA 和 GC、Mixer → Gas Cabinet 为内置兼容别名。读取旧版设备类型配置时补齐内置兼容别名并保留已有别名，设备信息导入按主类型分配点位与排序，IO 点位核对与信号接线按主类型匹配。

DET 点位由 `TagNameGenerator.generateDETPoints()` 按 `selectedPresetName` 生成。包含两级报警的内置预设默认先生成 `A1`、再生成 `A2`，一二故障干接随后追加 `SF`（故障报警）。旧「预一二干接」和「预一二故障干接」分别迁移为「一二段干接」和「一二故障干接」。已有自定义点位继续使用。VMP 默认仅 PT（单 AI），设备列表显示「仅 PT」。

### 5.4 设备信息导入类型

```typescript
interface ImportedDevice {
  TagName: string;
  comment: string;
  deviceType: string;
  name: string;
  location: string;
  cabinetName: string;
  remark: string;
}

interface DevicePointAllocation {
  cabinetName: string;
  ioType: 'DI' | 'DO' | 'AI' | 'AO';
  device: ImportedDevice;
  startPoint: number;
  endPoint: number;
  ioAddresses: string[];
  isNC?: boolean;           // DO 点位是否使用 NC 触点
  emoNo?: boolean;           // 标记为 EMO NO 触点
}

// 设备类型写入优先级（数值越小越先写入）
DEVICE_TYPE_PRIORITY: Record<string, number>
// Panel:0 → Alarm:1 → EMO_NC:2 → EMO:2 → LAU:3 → ... → FM:20
```

### 5.5 电力拉线表类型

```typescript
interface PowerPanelMeta {
  title: string;          // 表头标题（如 "4P 380/220V UPS&Normal Power..."）
  panelName: string;      // 盘柜名称（Power Panel Name）
  powerType: string;      // 供电类型（Power Type）
  location: string;       // 位置（Location）
}

interface PowerLoadRow {
  sourceRow: number;           // 原始行号（Excel 1-based）
  name: string;                // 断路器编号（如 Q01）
  poles: number | null;        // 极数
  brand: string;               // 品牌
  breakingCapacity: number | null;  // 分断能力 (kA)
  ratedCurrent: number | null;     // 额定电流 (A)
  kw: number | null;               // KW
  rPhase: string;               // R 相负载
  sPhase: string;               // S 相负载
  tPhase: string;               // T 相负载
  device: string;               // 设备名称
  breakerModel: string;        // 开关型号
  breakerParams: string;       // 开关参数
  remark: string;              // 源备注
  outputRemark?: string;       // 需要按设备合并并导出的独立备注
  outputLineTypeOverride?: string;  // 输出线型覆盖（用户在预览中手动修改）
}

interface PowerPanelSheet {
  meta: PowerPanelMeta;
  rows: PowerLoadRow[];
  warnings: string[];
}

interface PowerCableImportResult {
  fileName: string;      // 原始文件名
  sheets: PowerPanelSheet[];
  parsedAt: number;      // 解析时间戳
}

type IssueCategory = 'phase-mismatch' | 'core-mismatch' | 'needs-confirmation' | 'empty-linetype' | 'duplicate-device';
```

### 5.6 从站类型配置

| PLC 类型 | 从站类型 | 说明 |
|---------|----------|------|
| 西门子 | ET200SP | 标准从站，新电位组可选勾选 |
| 西门子 | ET200SP-HA | 高可用性，DI/DO/AI/AO 独立地址配置 |
| 西门子 | ET200M | 与 ET200SP 规则相同，默认勾选新电位组 |
| AB | 1756 | ControlLogix 系列 |
| AB | 1794 | Flex 系列，DI/AI 端子奇偶分配 |

### 5.7 模块类型常量

| 类别 | 模块类型 |
|------|----------|
| 西门子 | IM, DI, DO, AI, AO |
| AB 1756 | EtherNet/IP：1756-EN2TR。ControlNet：1756-CN2R、1756-CNB、1756-CNBR |
| AB 1794 | EtherNet/IP：1794-AENTR。ControlNet：1794-ACN15、1794-ACNR15 |

### 5.8 默认配置值

| 参数 | 默认值 |
|------|--------|
| projectName | 'CS-GMS-TEST' |
| slaveType | 'ET200SP' |
| diModuleSize | 32 |
| doModuleSize | 32 |
| aiModuleSize | 16 |
| aoModuleSize | 8 |
| defaultFeature | 'NO' |
| defaultDevice | 'DRY' |
| defaultEquipment | 'Alarm' |
| defaultLocation | '电气间' |
| addressStrategy | 'standard' |
| diStart | 0 |
| doStart | 0 |
| aiStart | 512 |
| aoStart | 512 |
| et200spHaDiStart | 0 |
| et200spHaDoIStart | 4000 |
| et200spHaDoQStart | 0 |
| et200spHaAiStart | 512 |
| et200spHaAoIStart | 4500 |
| et200spHaAoQStart | 512 |

## 6. 组件结构

```
src/
├── App.tsx                          # 应用入口，加载 Zustand 持久化后渲染 MainPage
├── main.tsx                         # React 根挂载
├── index.css                        # 全局样式（Tailwind 指令）
├── components/
│   ├── ProjectSelector.tsx          # 项目选择器（新建/切换/复制/删除）
│   ├── PLCTypeSelector.tsx          # PLC 类型选择器（含从站类型下拉）
│   ├── ProjectConfig.tsx            # 项目信息配置
│   ├── CabinetPanel.tsx             # 盘柜管理面板（拖放/剪切/复制/粘贴）
│   ├── StationPanel.tsx             # 站点管理面板（拖放/剪切/复制/粘贴）
│   ├── SlotTable.tsx                # 槽位配置表格（地址输入、冲突检测）
│   ├── ParameterConfig.tsx          # 参数配置表单（模块容量、IO 地址配置）
│   ├── ConfigPreview.tsx            # Config 表格预览
│   ├── ConflictAlert.tsx            # 地址冲突自定义弹窗
│   ├── BusyInteractionGuard.tsx      # 长任务期间的全局点击拦截与系统忙碌光标
│   ├── ActionButtons.tsx            # 全局操作按钮组
│   ├── DeviceTypeConfig.tsx         # 设备类型配置面板
│   ├── ValveDeviceModal.tsx         # 阀门设备配置弹窗（VDB/VMB/VDP/VMP）
│   ├── CustomDevicePointsModal.tsx  # 自定义设备点位配置弹窗
│   ├── DeviceInfoImporter.tsx       # 设备信息导入组件
│   ├── IODetailImporter.tsx         # IO 详情表导入组件
│   ├── WiringDeviceConfig.tsx       # 信号拉线表设备接线配置
│   ├── powerCable/
│   │   └── ValidationTable.tsx      # 电力拉线表校验结果表格（Handsontable）
│   └── tools/
│       ├── ModbusCRC16.tsx           # Modbus CRC16 校验工具
│       ├── PressureConverter.tsx     # 压力单位换算器
│       ├── TemperatureConverter.tsx  # 温度单位换算器
│       ├── TableToolGroup.tsx        # 表格工具组容器
│       ├── MergeRowTool.tsx          # 行合并表格生成器（默认单列；剪贴板HTML使用0.5pt边框和8pt字号）
│       ├── FormulaGeneratorTool.tsx  # 后缀公式生成器
│       ├── PO415HCalculator.tsx      # 410-5H Code/Data 与 PO 资源估算
│       ├── InTouchAlarmGroupTool.tsx # InTouch报警组多编码CSV/表格解析与React Flow层级展示
│       ├── InTouchDriverTool.tsx     # AAcfg XML识别、Excel参数往返、DA转OI与安全同步
│       ├── InTouchPowerListTool.tsx  # 电力负载表解析、最终HTML内嵌预览/全屏及单文件导出
│       ├── Step7BlockTool.tsx        # STEP7 工具入口（DB、FC、自动组态）
│       ├── IOSyncTool.tsx            # IO-List与STEP7 DI/DO注释同步
│       ├── EMOSyncTool.tsx           # FC EMO网络地址同步与扩展
│       ├── LAUSyncTool.tsx           # FC LAU三预设网络地址同步与扩展
│       ├── DetectorFCSyncTool.tsx    # FC DET/DET_O2/DET_TAPE网络同步与扩展；数字报警点从IO J列映射到L输入，缺点回退DB5.DBX0.0并警告
│       ├── GESyncTool.tsx            # FC GE/风机/门禁/广播网络同步与扩展
│       ├── VGSyncTool.tsx            # FC VG/PSG网络同步与扩展
│       └── IOTableGenerator.tsx      # IO 表生成器工具
├── store/
│   └── configStore.ts               # Zustand 状态管理（含剪贴板、设备类型、地址配置）
├── export/
│   ├── index.ts                     # 导出入口（generateWorkbook、exportWorkbook）
│   ├── interfaces.ts                # SheetConfig、GeneratedSheet、SheetGenerator 接口
│   ├── base/
│   │   └── SheetGenerator.ts         # 抽象基类 BaseSheetGenerator
│   ├── sheets/
│   │   ├── TableInstructions.ts     # 表格说明 sheet
│   │   ├── ConfigSheet.ts           # Config 表生成
│   │   ├── IOPointStats.ts          # IO 点位统计 sheet
│   │   ├── IODetailSheet.ts         # IO 详情表生成（每盘柜独立 sheet）
│   │   ├── PowerCableTableInstructions.ts  # 电力拉线表说明 sheet
│   │   └── PowerCableOverview.ts    # 电力拉线表总览 sheet
│   ├── styles/
│   │   ├── index.ts                 # 样式导出汇总
│   │   └── common.ts                # 公共样式常量（边框、字体、对齐、填充色）
│   └── tools/
│       ├── TerminalProcessor.ts     # 端子命名处理器（策略模式）
│       ├── AddressConflictChecker.ts # 地址冲突检测器
│       ├── TagNameGenerator.ts      # 点位名称生成器（19 种设备类型）
│       ├── DeviceInfoImporter.ts   # 设备信息导入器
│       ├── IOSheetParser.ts        # IO 表解析器（已占用行检测）
│       ├── PowerLoadParser.ts      # 电力负载表 Excel 解析器（表头、合并标签、设备删除线）
│       ├── PowerListHtmlExporter.ts # 按PowerList模板结构生成可离线切换盘柜的单文件HTML，保留外部调用函数；盘柜名为合并标题行，元数据位于其下，cabinetData按盘柜集中保存meta与rows，SPARE行R/S/T仅原有数值转为0.00且空值保持为空，数值格式化为两位小数
│       ├── DetectorFCSyncTool.tsx    # DET/DET_O2按预设读取PV与报警点；A0/A1/A2/SF映射至FC的L输入，缺失报警点回退DB5.DBX0.0并记录日志警告
│       ├── PowerCableValidator.ts  # 电力拉线表校验器
│       ├── PowerCableExporter.ts   # 电力拉线表 Excel 导出器
│       └── CableTypeParser.ts      # 线缆型号解析器（芯数/双拼/自动展开）
├── lib/
│   ├── utils.ts                     # 通用工具函数
│   └── electronExport.ts            # Electron 环境导出适配
├── hooks/
│   └── useTheme.ts                  # 主题 hook
├── pages/
│   ├── MainPage.tsx                 # 主框架页面（侧边导航 + 路由 + 帮助文档 + 反馈）
│   ├── ConfigPage.tsx               # 模块配置页面
│   ├── IOTablePage.tsx              # IO 详情表页面
│   ├── SignalTablePage.tsx          # 信号拉线表页面
│   ├── PowerCablePage.tsx           # 电力拉线表页面
│   ├── PointCheckPage.tsx            # 设备点位、IO表、PLC通讯两阶段核对页面
│   └── EngineerToolsPage.tsx       # 工程师小工具页面
└── types/
    ├── index.ts                    # 核心类型（PLCConfig、DeviceTypeConfig、AddressCalculator）
    ├── import.ts                    # 设备信息导入类型（ImportedDevice、DevicePointAllocation）
    └── powerCable.ts               # 电力拉线表类型
```

## 7. 状态管理接口

### 7.1 Store 方法列表（configStore）

| 方法名 | 功能说明 | 参数 |
|--------|----------|------|
| setPLCType | 设置 PLC 类型 | plcType: 'siemens' \| 'ab' |
| setSlaveType | 设置从站类型 | slaveType: SlaveType |
| setProjectName | 设置项目名称 | name: string |
| setModuleSize | 设置模块容量 | type: 'di' \| 'do' \| 'ai' \| 'ao', size: number |
| setAddressStrategy | 设置地址策略 | strategy: 'standard' \| 'et200sp-ha' |
| setEt200spHaAddresses | 设置 ET200SP HA 地址 | addresses: object |
| addCabinet | 添加盘柜 | 无 |
| removeCabinet | 删除盘柜 | cabinetId: string |
| updateCabinetName | 更新盘柜名称 | cabinetId: string, name: string |
| updateCabinetLocation | 更新盘柜位置 | cabinetId: string, location: string |
| updateCabinetCPUOnly | 更新盘柜仅 CPU 属性 | cabinetId: string, isCPUOnly: boolean |
| moveCabinet | 移动盘柜位置 | fromIndex: number, toIndex: number |
| copyCabinet | 复制盘柜 | cabinetId: string |
| cutCabinet | 剪切盘柜 | cabinetId: string |
| pasteCabinet | 粘贴盘柜 | atIndex: number |
| addStation | 添加站点 | cabinetId: string |
| removeStation | 删除站点 | cabinetId: string, stationId: string |
| moveStationUp | 上移站点 | cabinetId: string, stationId: string |
| moveStationDown | 下移站点 | cabinetId: string, stationId: string |
| moveStation | 移动站点位置 | cabinetId: string, fromIndex: number, toIndex: number |
| copyStation | 复制站点 | cabinetId: string, stationId: string |
| cutStation | 剪切站点 | cabinetId: string, stationId: string |
| pasteStation | 粘贴站点 | cabinetId: string, atIndex: number |
| addSlot | 添加槽位 | cabinetId: string, stationId: string |
| removeSlot | 删除槽位 | cabinetId: string, stationId: string, slotId: string |
| updateSlotModuleType | 更新槽位模块类型 | cabinetId: string, stationId: string, slotId: string, type: string |
| updateSlotNewPotentialGroup | 更新新电位组勾选 | cabinetId: string, stationId: string, slotId: string, value: boolean |
| moveSlot | 移动模块位置 | cabinetId: string, stationId: string, fromIndex: number, toIndex: number |
| copySlot | 复制模块 | cabinetId: string, stationId: string, slotId: string |
| cutSlot | 剪切模块 | cabinetId: string, stationId: string, slotId: string |
| pasteSlot | 粘贴模块 | cabinetId: string, stationId: string, atIndex: number |
| reorderConfigs | 重新排序 PLC 配置 | fromIndex: number, toIndex: number |
| createNewConfig | 创建新项目 | projectName: string |
| selectConfig | 切换项目 | configId: string |
| saveConfigAs | 另存为新项目 | newName: string |
| deleteConfig | 删除项目 | configId: string |
| loadConfig | 加载配置 | config: PLCConfig |
| saveToLocalStorage | 保存到本地存储 | 无 |
| loadFromLocalStorage | 从本地存储加载 | 无 |
| resetConfig | 重置配置 | 无 |
| recalculateAllAddresses | 重新计算所有地址 | 无 |

## 8. 核心功能实现

### 8.1 地址计算逻辑

```
标准地址计算：
DI/DO地址计算：
1. 起始地址可配置（默认 0）
2. 每个模块占用地址数 = 模块点数 / 8
3. 结束地址 = 起始地址 + 占用地址数 - 1
4. 下一模块起始地址 = 当前模块结束地址 + 1

AI/AO地址计算：
1. 起始地址可配置（默认 512）
2. 每个点占用 2 个地址
3. 每个模块占用地址数 = 模块点数 × 2
4. 结束地址 = 起始地址 + 占用地址数 - 1
5. 下一模块起始地址 = 当前模块结束地址 + 1

IM/通信模块：
- 不占用地址。ET200SP 标准从站的 IM 使用槽位 0；ET200SP HA 的两个冗余 IM 依次使用物理槽位 0、1，普通 I/O 模块从槽位 2 开始。旧 Config 表导入时按同一规则归一化历史重复的 IM 槽位号
- 起始地址和结束地址显示为空(--)
- AB 通信模块按所选系列和协议筛选，旧表中的历史型号可读回并在配置中显示。

ET200SP HA IO模式地址计算：
1. DI 模块 I 区：起始地址（默认 0），占用 = 点数/8×2
2. DO 模块 I 区：起始地址（默认 4000），占用 = 点数/8
3. DO 模块 Q 区：起始地址（默认 0），占用 = 点数/8
4. AI 模块 I 区：起始地址（默认 512），占用 = 点数×2 + 点数/8
5. AO 模块 I 区：起始地址（默认 4500），占用 = ceil(点数/8)
6. AO 模块 Q 区：起始地址（默认 512），占用 = 点数×2
```

### 8.2 端子命名规则

```
基础规则：
- 24V 供电端子：X[x]:[y]:24V
- 0V 供电端子：X[x+1]:[y]:0V
- [x] 为端子排编号，偶数为 24V，奇数为 0V
- [y] 为点位编号，24V 最大 10，0V 允许超过 10
- 24V 换组时，0V 必须同步换组

AB PLC 1756 从站：
- DI: X2:1:24V, X2:2:24V... → X3:1:0V, X3:2:0V...
- DO: X4:1:24V, X4:2:24V... → X5:1:0V, X5:3:0V...（每 32 点+1 个 0V）
- AI: X6:1:24V, X6:2:24V... → X7:1:0V, X7:3:0V...
- AO: 不需要额外 24V 供电

AB PLC 1794 从站：
- DI: X2:2:24V, X2:4:24V...（奇数模块用，偶数端子用）→ X3:1:0V, X3:2:0V...
- DO: X4:1:24V, X4:2:24V... → X5:1:0V, X5:3:0V...
- AI: X6:2:24V, X6:4:24V... → X7:1:0V, X7:3:0V...
- AO: 不需要额外 24V 供电

西门子 ET200SP/ET200SP-HA 从站：
- DI: X2:1:24V, X2:2:24V...（勾选新电位组时额外占用）
- DO: X4:1:0V（勾选新电位组）或 空（不勾选）→ X5:1:0V, X5:2:0V...
- AI: X6:1:24V, X6:2:24V... → X7:1:0V, X7:2:0V...
- AO: 不需要额外 24V 供电

西门子 ET200M 从站：
- 规则与 ET200SP 相同
- 所有模块默认勾选新电位组
```

### 8.3 端子处理器架构

```
策略模式实现：
- TerminalProcessor: 主处理器，根据 PLC 类型和从站类型选择策略
- AB1756Strategy: AB PLC 1756 从站策略
- AB1794Strategy: AB PLC 1794 从站策略
- SiemensET200SPStrategy: 西门子 ET200SP/ET200SP-HA 策略
- SiemensET200MStrategy: 西门子 ET200M 策略（继承 ET200SP，强制新电位组）

核心方法：
- generate24V(ioType, moduleIndex, newPotentialGroup): 生成 24V 端子命名
- generate0V(ioType, moduleIndex, newPotentialGroup, moduleSize): 生成 0V 端子命名

点位超 10 处理：
- 24V 点位超过 10 时，切换到下一组端子排（x+2）
- 0V 点位允许超过 10，不换组
- 24V 换组时，0V 同步换组
```

### 8.4 站点编号规则

- 站点编号跨盘柜连续递增
- 第一个盘柜的站点编号从 1 开始
- 后续盘柜站点编号延续前一个盘柜的最大编号
- CPU 盘柜的站点不参与编号

### 8.5 Excel 导出架构（SheetGenerator 策略模式）

```
基类：BaseSheetGenerator（export/base/SheetGenerator.ts）
- 抽象方法 generate(config: SheetConfig): GeneratedSheet
- 子类实现 getName() 和 generate()

接口：SheetGenerator（export/interfaces.ts）
- getName(): string
- generate(config: SheetConfig): GeneratedSheet

SheetConfig：
- appConfig: PLCConfig
- workbook: WorkBook
- plcIndex?: number
- totalPLCs?: number

导出流水线（export/index.ts → generateWorkbooks）：
1. TableInstructions 生成表格说明 sheet
2. ConfigSheet 生成 Config 表（支持多 PLC 合并）
3. IOPointStats 生成 IO 点位统计 sheet
4. IODetailSheet.generateAllCabinetSheetsForAllPLCs() 生成各盘柜 IO 详情 sheet
5. IODetailSheet.injectDeviceData() 注入设备信息到 IO 详情 sheet

样式系统（export/styles/）：
- common.ts: 公共样式常量（边框、字体 SimSun/11pt、对齐方式、填充色）
- 支持合并单元格样式、新电位组高亮色
- 使用 xlsx-js-style 库实现单元格级样式

带设备信息的导出（单PLC兼容入口 `generateWorkbookWithDeviceData`，多PLC入口 `generateWorkbooksWithDeviceData`）：
1. IO详情表页面始终传入 Zustand 中的完整 `configs`，Config、IO点位统计和盘柜详情Sheet覆盖项目中的全部PLC
   - `generateWorkbookWithDeviceData` 仅作为单PLC兼容入口，内部代理到多PLC入口；IO新增使用 `generateWorkbooksWithDeviceData`
   - 多PLC导出前校验全部盘柜（包括仅CPU盘柜）的标准化名称唯一；重名时中止，防止设备归属和后续维护冲突
2. 先自动为每个盘柜生成 Panel 设备点位（盘柜报警/开门/温度）
   - 当基于已有 IO 表生成时，检测旧表已包含 Panel 点位的盘柜并跳过，避免重复
   - 新增盘柜（旧表中无 Panel 点位）仍正常生成 Panel 点位
3. 按设备类型配置顺序排序后注入 IO 详情表
   - 优先级映射包含设备别名（GC/GR/BSGS/BSGR → Gas Cabinet），确保别名设备排序正确
   - 同一盘柜内优先级相同的设备按设备点位表中的原始行顺序排序；辅助点位（如 LAU TEST、VMB AEXP、EMO NC/NO）继续沿用各自既有生成规则
4. 自动检测点位溢出
   - 未导入旧 IO 表时，按盘柜所属 PLC 的模块容量计算可用点数
   - 已导入旧 IO 表时，调用 DeviceInfoImporter.checkOldSheetOverflow()，按旧表各 IO 类型实际空余点位数校验新设备
5. 盘柜名称匹配使用标准化规则：统一转小写，并将连字符替换为下划线、合并连续下划线，实现忽略大小写与连字符/下划线差异的容错匹配
   设备点位表按每条记录填写的所属盘柜校验。旧 IO 工作表只从文件中的实际 Sheet 正向匹配当前配置，当前配置多出的盘柜可用于预留。
6. 备注包含"非IO"的设备跳过点位分配，不写入 IO 详情表
7. 如提供已有 IO 表数据（existingData），先通过 restoreExistingData 将旧数据回写到新模板
   - 旧数据按 IO 地址（J列）匹配定位，回写 O-T 列设备数据和 Feature 列（NC 标记）
   - 回写后 injectDeviceData 的 isRowOccupied 检查能识别已占用行，新设备写入真正的空位
```

### 8.6 Config 表格生成

每套 PLC 使用 `stationProtocol` 标记从站协议，通信槽使用 `imIpAddress` 或 `stationNumber` 保存地址。`StationCommunication` 统一解析协议、校验地址及生成 Config 标题。通讯行继续使用 end address 后的现有行，只填写通信槽对应列。行名由模板契约提供，站号写为数值且保留 0。旧 Config 先按标题或通讯行识别协议，缺少协议记录时 Siemens 默认 PROFINET，AB 仅含 ControlNet 适配器时推断 ControlNet，其余默认 EtherNet/IP。PROFINET 只有一个 `imIpStart`。旧 JSON 和旧 Config 的 HA 地址恢复到同一个 /24 子网，优先保留该子网内的手填地址。跨网段地址保留末段或使用空闲地址，地址耗尽时留空。导入的 PROFINET 地址按手填值恢复。

```
Excel 格式：
1. 单 sheet 命名为 "Config"（多 PLC 合并时也只有一个 Config sheet）
2. 盘柜名称在第一列，位置在第二列
3. 每个站点占用 6 行（站点名、Slot NO.、start address、Module Type、end address、空行）
4. 盘柜之间用空行分隔
5. 模块类型显示为 DI-01、DO-01、AI-01 等格式
6. 双地址模块（ET200SP HA 模式）在同一单元格显示 I 区地址和 Q 区地址
```

### 8.7 IO 详情表与设备信息

```
IO 详情表结构（每盘柜一个 sheet，27 列）：
- 基础信息：SN、盘柜、站点、模块类型、地址等
- 设备信息：TagName、注释、设备类型、设备名称、位置等
- 端子信息：24V/0V 端子命名
- 使用点位统计公式（SUMPRODUCT+LEN(TRIM)）

设备信息导入流程：
1. DeviceInfoImporter 读取 Excel（按 IMPORT_TEMPLATE_HEADERS 列映射）
2. 校验必填字段、设备类型是否已知，并在全部PLC中匹配盘柜；容量和分配参数取盘柜所属PLC配置
3. 备注包含"非IO"的设备跳过点位分配，不占用 PLC IO 点数
4. 按 DevicePointAllocation 分配点位到各盘柜
5. OverflowCheckResult 检测点位溢出
6. 按设备类型配置顺序写入，优先级映射包含别名（GC/GR/BSGS/BSGR → Gas Cabinet）；同一盘柜内同类型设备按设备点位表原始行顺序写入
7. 多PLC含设备导出要求全部盘柜（包括仅CPU盘柜）名称标准化后全局唯一，否则中止生成
8. 设备名称写入 IO 详情表 R 列作为 Equipment ID。同一设备名称归属于多个设备类型时中止导入并列出来源行；TEST 与 LAU、EMO_NC/EMO_NO 与 EMO 是允许的派生组合，其他组合均视为数据错误。

点位名称生成（TagNameGenerator）：
- 按设备类型分派生成函数（generateValveDevicePoints、generateEMOPoints 等）
- 阀门设备根据配置类型（干接点/以太网）和 PT 模式生成不同点位
- EMO 默认按 NC/NO 双触点规则分配；修改点位或将 NO 拖到 NC 前时，按已保存的点位配置和顺序分配。

IO 表解析（IOSheetParser）：
- 解析已导出的 IO 详情 Excel，提取已占用行
- 构建 OccupiedRowMap（按 IO 地址排序后的索引位图）和 ExistingSheetData（已占用行的设备列数据）
- `ParsedConfigFromSheet.plcs[]` 按Config中的每个PLC标题区块保存独立的 `plcInfo`、`cabinets` 和 `moduleSizes`；旧的单PLC字段仅作为兼容视图
- `parseModuleSizesForAllPLCsFromStats()` 结合IO点位统计与各PLC盘柜归属，分别解析每套PLC的DI/DO/AI/AO模块点数
- 固定 Sheet（表格说明、Config、IO点位统计）自动跳过，不产生未匹配警告
- 设备信息导入时跳过已占用行，实现追加写入
- Siemens IO 详情表的 STATION/SLOT、由其派生的接线编号和 DO 的 TB 编号按每站实际 I/O 模块顺序从 1 计数。Slot No. 和 Config 表仍显示物理槽位。
- restoreExistingData 优先按 STATION/SLOT、IO 类型和地址回写旧表数据；旧表的 STATION/SLOT 不一致时，唯一的 IO 类型+地址匹配可兼容恢复旧业务数据

IO新增多PLC配置恢复（ModuleConfigGenerator / ConfigFromIOPage）：
1. `ModuleConfigGenerator.buildPlansForAllPLCs()` 按 `ParsedConfigFromSheet.plcs[]` 拆分旧点位、设备和盘柜，优先按PLC名称匹配现有配置，再按顺序匹配
2. 每套PLC使用自己的从站类型、模块点数和Config槽位结构重建；ET200SP HA 的冗余 IM 槽位归一为 0、1，I/O 槽位从 2 起。匹配 PLC 中已有的仅 CPU 盘柜继续保存在配置中，旧表工作表匹配只检查参与 IO 的盘柜。
3. `configStore.loadConfigs()` 校验全部盘柜名称全局唯一后，原子替换Zustand中的整套 `configs`，并将第一套PLC设为当前活动配置
4. 旧表PLC数量与当前配置不同时，以旧表解析出的PLC集合为准；旧表外的PLC不会自动合并保留
5. 导入新增设备后调用 `generateWorkbooksWithDeviceData()`，旧点位恢复、新点位分配、容量校验和最终导出均覆盖全部PLC
6. IO 详情与 IO 新增共用 `checkIOReserve`，在完成旧点位恢复、新点位和 Panel 点位写入后、保存前检查成品工作簿。按工作表中的有效 IO 行计总量，O:T 任一非空计占用，已保留的删除线点位也计占用。仅 CPU 盘柜和零容量类型跳过。按剩余点数除以总点数与阈值比较，等于阈值即触发，中止优先。设置在当前会话共享，盘柜覆盖以 ID 关联，诊断写入 IO_RESERVE TXT。
7. 预留详情使用 Handsontable，每个盘柜一行，盘柜名称列只读。表格按容器实测高度调整，最大化时填充弹窗剩余空间，尺寸切换时复用同一编辑草稿。按表格位置复制粘贴阈值，保存时校验每个类型的警告与中止值。两格均为空时移除该类型的覆盖设置。
```

### 8.7.1 点位核对流程

```

### 8.7.2 STEP7 通讯点表生成

`Step7CommunicationTablePage` 使用共享 IO-List，并由 `Step7CommunicationTable.ts` 负责模板复制与设备结构体分配。

- 生成前选择 400H/STEP7 或 1500H/TIA 模板，再选择一套 PLC。IO-List 中识别出的 AB PLC 直接拒绝生成。
- 400H 基础 Sheet 为 `CPU`、`DP`、`Sation_FLT`、`全局变量`。1500H 基础 Sheet 为 `CPU及从站` 和从 400H 模板复制的 `全局变量`。
- 设备 Sheet 通过 `step7TagColumns` 校验 A 列 `SCADA-Tagname`、B 列 `IO-LIST-Tagname` 和 C 或 E 列唯一的 `PLC-Tagname`，兼容 EQ 的下划线表头。仅根据 PLC 列识别结构体行。普通设备按 R 列 Equipment ID 合并，GE 按每个有效 DO 的 O 列 TagName-SCADA 生成。
- 各类设备及扩展 Sheet 将同一标签作为文本写入 A、B 两列，未分配时均留空。允许替换 A 列与同一行 PLC 编号相同的模板占位文本，遇到其他已占用的目标格或写入数不符时中止。主 EMO 行按自身 B 列填 A，不占普通 EMO 编号。模板的 LEN 和 INDEX 公式保留 A 列引用，仅刷新已识别公式的缓存结果。基础 Sheet 不参与此处理。
- PT/HT/TT、PT 及当前设备配置为干接点的 VDB/VDP/VMB/VMP 归入 PT_TT。容量允许时统一使用 DB171 的一个 Sheet，设备按 `deviceTypes` 配置顺序、PLC 盘柜顺序和 IO-List 行顺序排列。容量不足时按 VDB/VDP/VMB、VMP、PT/HT/TT 三组依次分配 PT/TT 预留 DB，并在组内按一个 DB 的模板容量继续扩展。
- PT_TT 的结构体数量以有效 AI 点位计数。除 EQ、DET、DET_O2 外，每个有效 AI 点位独占一个结构体，通讯表 B 列写入该点的 `TagName-SCADA`，同一设备的多个 AI 点位以各自属性点位区分并分别占用结构体。
- DET_O2 识别兼容现有 IO 详情表的 `Equipment=DET` 写法。Equipment ID 或 TagName-SCADA 含独立 `_O2_` 段时归入 DET_O2，按 Equipment ID 合并后写入 `DET_O2_01`；普通 DET 写入 `DET01` 起始 Sheet。`O2` 仅按独立分隔字段识别，不会把 `SO2` 等气体名称误判为氧气 DET。
- 400H 和 1500H 的氧气侦测器表均沿用内置 `DET_O2_01` 的公式和样式。每张表 80 个结构体，每个结构体的 I/J 列通讯明细占 20 行（第 4–1603 行），名称取 A 列标签，地址按 F 列 62 字节步长计算。预报警和一段报警分别引用 `$L$19`（`.ALM0`）和 `$L$20`（`.ALM1`），取起始字节加 55 后的第 0、1 位。第 81 台接续到 `DET_O2_02` 的 DB58，扩展表仍使用氧气模板。
- 由于名称识别存在误判可能，STEP7 通讯点表生成前显示 O2 DET 候选确认弹窗。候选按来源 Sheet 和行号列出并显示总数，用户取消勾选的候选通过临时排除键回到普通 DET 池；确认后才执行工作簿生成。
- 每种已支持设备类型至少保留一张模板 Sheet。模板容量不足时按设备类型允许 DB 号段克隆 Sheet，并保留公式、样式、合并、列宽和行高。
- 主用 DB 以 `CS-GMS-PLC.asc` 为准。EQ/SEI 使用 DB131，普通 DET 按 DB60–99 扩展，DET_O2 从 DB59 向 DB54 递减。风机、门禁、广播分别使用 DB211/212/213，扩展只分配尚未使用的共享预留 DB214–219。
- 下载前将生成工作簿的业务数据按单元格合并回模板原始 XLSX 的对应工作表 XML。模板中未被 XLSX 写出器输出的空白样式单元格也会恢复，因此合并区域、联动列和功能列的边框不会断开。模板的单元格样式索引、字体、填充、边框、公式、合并、行列属性、工作表视图、扩展 XML 和 `<sheetPr><tabColor>` 均随模板保留；1500H 的 CPU 及从站样式表与 400H 设备样式表合并时同步保留全部样式资源。
- 未知设备类型一次性列出，页面可统一归类到已有设备类别或统一跳过。设备类型一致性冲突仍按共享校验规则中止。
- STEP7 通讯点表文件名从共享 IO 文件名提取 GMS/GDS 前的项目关键字，从 PLC 名称提取 GMS/GDS 及其后续编号，以 PLC 中的关键词为准，所有片段使用下划线连接，末尾追加 `通讯点表_YYYYMMDD_HHmm.xlsx`。
- 1500H `CPU及从站` 回写时除单元格样式外，还将模板 `<col style>` 和 `<row s>` 的 TIA 样式编号转换为合并样式表编号，保留列级默认格式、行级格式和边框。
PointCheckPage 数据流：
1. parseBaseline 保留全部有效设备行及原始备注，并通过 nonIo 标志区分备注为“非IO”的设备；非IO行不进入IO阶段
2. parseIo 遍历业务Sheet，按O:R删除线规则过滤取消点位，并保留Sheet名称、1-based源行号和标准契约 J 列 IO 绝对地址
   - 先按 Equipment ID 检查设备类型一致性。同一 Equipment ID 归属于多个设备类型时列为“设备类型不一致”并阻止 PLC 阶段；TEST 与 LAU、EMO_NC/EMO_NO 与 EMO 按派生规则兼容。
3. ioSummary 先按设备类型与设备名称执行正向核对；备注解析直接复用 DeviceInfoImporter 的“带测试按钮”“带扩充口气动阀”和“[X]进[Y]出”规则，其中 LAU 派生的 TEST 行按原 LAU 归集；凡进入匹配集合的IO行，其 Sheet+行号写入 matchedIoRows
4. 正向核对全部结束后再反向遍历IO；有R值、非Panel且不在matchedIoRows中的源行标记为extra，空R沿用missing且不重复报告
5. IO的missing、duplicate、extra、cabinetMismatch、typeMismatch任一非零都会阻止PLC阶段
6. plcSummary 先建立正向 B→IO O、B→IO R、B→非IO设备名称三层匹配；均未找到的通讯行标记为extra，唯一非IO匹配可通过，重复非IO名称标记为duplicate
7. parsePlc 在每个通讯 Sheet 的标题行动态查找 `IO-LIST-Tagname` 和 `PLC-Tagname` 列；保留该点位行 PLC-Tagname 原值、来源行号和 IO-LIST 点位，不假定 PLC-Tagname 固定为 C/E 列。PLC结果的结构体来源直接使用该行 PLC-Tagname，不使用 Sheet 首行标题代替
8. plcSummary 再逐条反向检查普通 IO 源行，先以 R→PLC B，未找到时再以 O→PLC B；`Panel` 与 `Power` 盘柜点位跳过，两次均失败的普通 IO 行标记为extra，并在结果中保留 io-to-plc 方向、IO J 地址、Q/R/O源值以及命中的通讯来源。来源统一拼接：PLC→IO 为 `通讯Sheet｜该点位行PLC-Tagname`，IO→PLC 为 `IO盘柜Sheet｜J列IO地址`。PLC正向索引同样不收录Panel/Power IO行；若通讯B只对应盘柜点位，则作为已忽略项处理
9. ResultDetails 使用只读 Handsontable；过滤器、表头下拉菜单和多列排序均启用。IO结果把来源拼接为 `Sheet｜J列IO地址`；PLC结果以核对方向区分通讯表源行与IO表源行，PLC→IO来源拼接为 `通讯Sheet｜该点位行PLC-Tagname`（如`DET01｜DET003`、`GC&VDB&VMB_1｜GE0016`），IO→PLC来源拼接为 `IO盘柜Sheet｜J列IO地址`，不再单独显示 PLC-Tagname 列

匹配键统一经过NFKC、空白清理、连字符转下划线和大写处理；IO反向核对使用源Sheet+行号身份，不以标准化点位文本去重，确保相同R/O值的不同Excel行仍可独立追踪。
```

### 8.8 信号拉线表

`SignalTablePage` 在 `xl` 及以上采用 3:2 双列布局，窄屏采用单列。

```
信号拉线表页面当前功能：
- WiringDeviceConfig 显示设备类型、建议线型、最小需求芯数、公共端和当前预设
- 支持添加自定义设备类型、导入导出接线配置 JSON
- 导入 IO 详情表 Excel，提取设备 IO 信息
- 展示盘柜数、设备数和 DI/DO/AI/AO 导入统计
- 根据接线配置和 IO 数据导出设备样表，回导修订后生成信号拉线表 Excel
- 通过 IO 端子对照表配置 DI、DO、AI、AO 的 TB 端子编号。接线标签只读，点数读取当前 PLC 的模块容量。样表和成品使用同一份配置查询起点接线。
```

接线列表合并 Zustand 中的设备类型、接线配置中预留的设备名称与导入 IO 表中的设备类型。按设备类型名称和别名归并，计算时使用 IO 详情表维护的点位定义。未找到定义的行保留并提示完善，Panel 自身报警不加入列表。

芯数计算复用 `generateDevicePoints`，阀门点数按实际阀数、通讯方式和附加点位派生。DI 与 DO 分别配置公共端，各自按「点数 × 2」或启用公共端后的「点数 + 1」计算。VDB、VDP、VMB 默认开启 DI、关闭 DO。LAU 默认使用一根 24V 加各路输出。黄灯存在且绿灯没有独立 DO 时，再计一芯连接黄灯继电器的常闭触点。AI 接法可按点位后缀配置，AO 每点两芯且必须屏蔽。纯 DI/DO 使用 KVVR。按信号分缆时，同一设备的多支 PT 与其他需屏蔽的线芯可以合用一根多芯 KVVRP。芯数使用实际需求，不按采购档位取整、预加备用芯或按芯数自动拆缆。接线参数以 `signalCableSizingConfig` 保存在本机。导入旧共享开关时，VDB、VDP、VMB、LAU 套用现行公共端默认值，其他设备将旧值分别应用到 DI 和 DO。 [线型计算对照](./SignalCableSizing.md)

#### 信号拉线表设计约定

网页下载和桌面保存使用同一成品默认文件名。根据当前共享 IO 表的文件名替换 `IO_List`，以本地时间更新末尾的 `YYYYMMDD_HHmm`，缺少表名标记或时间戳时补齐，文件扩展名为 `.xlsx`。

网页端、桌面端和全量示例通过同一个 XLSX 写入函数导出。在工作簿 XML 中启用自动计算和打开时完整重算，公式及缓存结果中的换行写成 Excel 使用的 XML 字符引用。

修订样表公式回导失败时，日志列出原工作表、原单元格、列名、样例设备、目标盘柜及单元格、目标设备及适用点位、失败原因和原公式。

引用面板表的样表和成品保留导入工作表的单元格、合并区域与格式。导入按首行表头识别「设备名称」和「侦测器面板/箱体」，两个表头均须唯一。G 列公式按识别出的列匹配设备，并取匹配行及其上方最近的非空面板/箱体。回导兼容 Excel 保存后省略面板表名单引号的默认公式，也会更新旧样表中引用辅助列的默认公式。

DET 的面板终点查找与热裂解单独供电分别配置。启用终点查找时必须导入「侦测器面板详细表」。未找到的终点写入「未找到」并记入日志。关闭终点查找时，G 列公式引用 C 列设备名。启用热裂解单独供电时，面板表名称含「裂解器」的记录或 IO-List T 列 Remark 的「带裂解器」标记用于识别 DET，生成紧随设备的两芯 KVVR `_TC` 电缆。X10/X11 与 LAU、SEI 共用同柜序号，无容量上限，由现场复核。

成品工作簿首张为「表格说明」，上方保留参考模板的「线号说明」，下方说明线型、芯号、端子和复核事项。

拉线工作表 A1 标题使用 26 号字，首行高 40 磅。其余单元格使用 8 号字及紧凑列宽。仅 M 列备注数据开启自动换行，备注公式在引号内直接写入换行符，末尾无空行。A、B、D、H、K、M 列的数据居中。A 列序列宽 4，B 列拉线编号宽 7，D 列线型宽 12，H 列线缆颜色/编号宽 10，J 列起点接线宽 12，K 列端子编号宽 12，L 列终点接线宽 10，M 列备注宽 16。

E 列同缆连续的同一点位自动合并，号码管引用合并首格，后缀用空格分隔。成品的 A、B、D 列按物理电缆分组，C、F、G 可跨缆合并。LAU 固定保留 G、Y、R 或 R_BZ、BZ、0V 五个位置，合并蜂鸣时 BZ 行留空，0V 行取 4 或 5 号芯；合并备注引用 0V 行和各路起点接线生成。LAU 与 SEI 在同盘柜共享 X10/X11 配对供电端子序号，SEI 的供电芯强制分配到 KVVR。

信号拉线从同一设备的 T 列识别预设、阀门数量和扩充口。校验实际 IO 后，将备注要求的信号类型与后缀集合和原设备类型比较。不同才按设备类型、规范化备注规则及有效点位集合建立备注组。附属 TEST 独立按 TEST 点位及线型出线，不参与备注配置。

样表导出、回导和成品生成共用确认流程。先收集差异组，再检查继承线型的容量，避免原配置不足时无法调整。各组继承原设置，仅覆盖使用线型。弹窗单组默认展开，多组默认折叠。折叠只隐藏明细，保留线型输入、校验及确认状态。逐组确认后重新规划，取消则中止当前操作。确认结果在页面内复用，更换 IO、设备配置或接线设置时失效。样表区块以设备类型、预设及备注组为键，回导时按同一组合派生。

样表导出、回导和成品导出的运行结果均由信号拉线页直接从校验结果生成 UTF-8 TXT，复用 STEP7 的日志入口及浏览器下载逻辑。日志记录文件名、设备通过数、按设备类型汇总的异常、具体源行、跨盘柜冲突和警告。桌面版使用 `userData/logs/signal-cable/SIGNAL_CABLE_*.txt`，经 Electron 主进程打开。

继电器底座默认双组触点，第一组 COM=3、NC=2、NO=4，第二组 COM=6、NC=7、NO=5。首次载入两组均为空的旧版底座预设时补入新默认值，保留接线模式；已有触点编号的配置保留组数和原值。

继电器示意图的触点输入框直接绑定 COM、NC、NO，NC 和 NO 在上方，COM 在下方，触点通过虚线与右侧线圈示意连接。图示为线圈未励磁状态。线圈端子 8、1 仅用于示意。

「使用线型」默认显示计算值，手工填写时解析成型号、芯数和线径的分段数组，随设备接线配置保存。先以 KVVRP 芯数校验必须屏蔽的需求，再用剩余 KVVRP 芯与全部 KVVR 芯核对其余接线。全局线径替换规则同样应用于手工线型的各段。全局 DO 与设备接线弹窗采用相同的宽度和视口居中对齐。

全局 DO 接线位置通过全局线径旁的固定宽度按钮显示当前模式，详细配置在原生模态弹窗中完成，避免触点组切换带动设备列表。数据保存为 `signalCableSizingConfig.doConnection`，包含模式、启用触点组数及两组 COM/NO/NC 编号。缺少该字段的旧配置按外引端子排载入。底座模式校验启用组中漏填或重复的触点编号。导出按每个 DO 一组触点使用第 1 组。

#### IO 端子对照表

「全屏」将同一原生弹窗扩展到应用视口，「还原」恢复原尺寸。Handsontable 监测容器大小并刷新可视区域，切换时保留当前 IO 类型和编辑内容。

对照表按相邻接线行的点位索引绘制分隔线。跨点位时在上一行的行号和两列下方加粗边框，组内保留细网格线。

DI、DO、AI、AO 分别使用当前 PLC 的 `diModuleSize`、`doModuleSize`、`aiModuleSize`、`aoModuleSize`，不累计已安装模块。默认标签使用 X、Y、A、B 区分四种信号。DI、DO 每个点位依次列出正端和负端。AI、AO 每个点位依次列出 `24V`、`+`、`-`、`0V`，接线标识与基号之间留一格空格。IO 序列按点位递增，同一 IO 点的接线行共用基号。TB 序列默认从 `TB1-1` 按接线行递增。编辑或粘贴时，先校验整批变更，再提交编号规则并重新生成表格。配置使用 `localStorage` 键 `signalTerminalBlockTemplates`，支持 JSON 导入导出。版本 6 的 AI、AO 模板保留 TB 起始编号，后续手动设置的 TB 编号定位到原点位的对应正端或负端。

IO 列固定为 T1S1 的标准序列，只允许选择和复制。仅 TB 列接受编辑及粘贴，单填 TB2 时保留原端子序号及后缀。JSON 仍使用版本 7，旧配置中自定义的 IO 序列不再参与匹配，保留 TB 设置并导出标准 IO 序列。

`parseIODetails` 在过滤设备前逐柜统计 IO-List 中各站最大 S 号，优先读取 I 列 STATION/SLOT，无法解析时取 H 列标签。空点、取消点和其他类型模块均计入。按 T 数值排序，累加前面各站的最大 S 号作为本站偏移。站槽使用外部接线编号，不读取物理槽号。样表与成品按设备盘柜、J 列实际站槽、IO 类型、模块内点位和接线端查询。在对应模板的 TB 数字排号上加本站偏移和 S 减一，保留端子排号补零宽度、排内序号及后缀。例如 TB2-1 从 T1S1 到 T1S8 变为 TB9-1，若该站止于 S8，则 T2S1 对应 TB10-1。

匹配归一化大小写、接线端前的空格、全角字符和负号。非数字排号仅在首模块保留原值，无法确定后续排号时留空。DO 直连底座、LAU 继电器常闭触点、X10/X11 独立供电、空行及无唯一匹配时均留空。成品用各目标设备的 J 列接线和当前配置重算 K 列。IO 详情表导出保持原规则。

- 以 IO 详情的设备类型配置和预设为基准，同一 `Equipment ID` 的各类点位归入同一设备，默认使用同一根电缆。用 `Equipment` 匹配设备类型，用 `TYPE` 及从 `TagName-SCADA` 去掉完整设备名称后得到的后缀核对预设点位。点位不符、未知设备或线型、可用线芯不足时列出源 Sheet、行号及需补充的配置，并中止导出。
- 设备类型仅配置一个 IO 点且设备只有一个同类型有效点时允许后缀不匹配。接线设置和样表映射使用配置的点位角色，E 列公式保留实际 IO TagName。
- LAU 与附属 TEST 先按同一 `Equipment ID` 检查盘柜归属，再分别核对点位和计算芯数。默认红黄蜂鸣及绿灯独立各用 5 芯，红蜂鸣合并用 4 芯。TEST 独用 2 芯，样表与 LAU 同页，成品以「设备名_TEST」单独编号。
- VDB、VDP、VMB 复用设备点位表的「X进Y出」解析规则，从 IO-List T 列 `Remark` 读取单台设备阀数并套用当前通讯或干接点预设。同设备多个阀数备注须一致。VMB 的「带扩充口气动阀」可匹配 DO `_AEXP`、`_AEXP<n>` 及其 `_RSD` 写法，单个扩充点可使用设备任一行的备注，多个扩充点按各自的行备注确认。自动线型按通过校验的有效点重算，手填线型仍校验总芯和屏蔽芯。异常按设备类型折叠汇总，展开后显示设备、来源和原因。
- 跳过盘柜自身报警、空点和 O:R 带删除线的取消点。能由取消点解释的预设缺项在日志高亮，记录源 Sheet、行号及点位，按剩余有效点重新核算线芯并继续生成。其他配置不符仍阻断。跨盘柜设备列出所有相关源行并中止，用户可显式跳过该设备后重新生成，并自行制作该设备的拉线。
- 由程序按本次 IO-List 和接线配置生成前置示例模板，每种设备类型及备注预设组合生成一个样例。用户可修订 L 列终点接线及其他可编辑列，回导后按同一组合派生成品。派生时按目标设备的有效点位和线芯角色匹配可复用的接线内容，L 列允许留空。按成品行组保留适用的合并和样式，并按复制位置迁移公式。J 列默认按目标设备在 IO-List 中的实际地址计算。样表和成品的 E 列 `IO LIST TAGNAME`、G 列「终点」、I 列「号码管」均使用 Excel 公式，设备点位相关后缀从设备配置读取。
- `SignalCablePlan` 核对有效点位并分配芯线，`SignalCableWorkbook` 输出样表或成品。同类型选择有效线芯最多的设备做样例。支持修改 E、G、H、I、L、M 的内容并复制适用的格式和合并。K 列逐行生成，样表内容不复制到成品，也不能参与手工合并。样例缺少的线芯角色使用生成值，L 列留空。旧版十二列样表继续回导，原 K/L 列的修订内容和公式引用迁移到新 L/M 列。表头、样例 Sheet 名及行位置用于回导匹配。公式引用限本设备组及表头。
- 样表和成品首行合并居中 A1:M1。第二行依次为序列、拉线编号、设备名称、线型、IO LIST TAGNAME、起点、终点、线缆颜色/编号、号码管、起点接线、端子编号、终点接线、备注。
- 样表和全量示例共用分组规则。LAU 包含 TEST，DET 包含热裂解器供电，阀箱/盘面包含 VDB、VDP、VMB、VMP，VG/Heater 包含 VG 和 Heater，Alarm 包含 Power 和 Alarm，其他设备包含 CO2（别名 ECO2）和 SCR，EEF_PAS_ACS 包含 EEF、PAS（PA）、ACS，PT/FM 包含 PT 和 FM。其余类型独立分页。Sheet 标签中的斜杠以 `_` 表示。样表回导按设备类型、预设和区块行范围定位，区块内修订公式随目标行迁移。
- 成品每个盘柜输出一张 Sheet。成品 B 列从 A1 标题开头的盘柜名称取编号，分组样表从各设备区块 F 列的盘柜名称取编号。两者均将盘柜末尾数字补至至少两位，再拼接 `R` 和 A 列三位序列。旧版分 Sheet 样表及其固定前缀编号公式可继续回导。
- DI 和 DO 外引端子排各点默认两芯，使用 H 列 `PANL_Wire No-` 的端子基号拼接 `+`、`-`。例如 Q351.3 的 H 列 `T1S4Y27` 生成 `T1S4Y27+` 和 `T1S4Y27-`。若基号已带末尾极性，先去掉已有极性再拼接。
- 各点先按独立接线核算芯数。芯数不足时仅尝试用户已启用的公共端，先考虑 DI，仍不足时再考虑独立的 DO 公共端。公共端取该设备在 IO-List 原始行序中对应信号类型最后一条点位的负端。三个 DI 点 `T1S1X01`、`T1S1X02`、`T1S1X03` 共用负端后对应三根 `+` 和一根 `T1S1X03-`。DI 与 DO 各用独立公共端，AI 和 AO 各自独立接线。芯数仍不足时中止导出并提示手工制作。
- EMO 禁用 DI 和 DO 公共端，导入旧配置时也按独立接线处理。
- DO 全局默认使用外引端子排。直接继电器底座时，每个 DO 点独占一个继电器及底座，按 IO-List K 列 `Power No.+` 得到底座地址，M 列 `Feature` 选择 NO 或 NC。每组预设填写 COM、NO、NC 编号。独立接线使用本点底座的 COM 和选中触点。普通 DO 使用公共端时，拉线表 M 列合并相关接线行，公式引用 J 列生成柜内短接清单。外引端子短接各点负端，直连底座短接各点 COM，各 DO 的 NO/NC 仍分别出线。报警灯直连底座时，供电备注引用相应底座 COM。
- AI 与 AO 均由 H 列端子基号拼接端子后缀。普通 AI 按点位后缀读取配置，未设置时默认勾选独立 `0V`。取消后保存 `powered`，使用三芯 `24V/+/-`。勾选时使用 `four-wire`，固定接 `24V/+/-/0V`，与两线制互斥。手填线型的余芯不自动补位。每个 AI 点可勾选两线制变送器，固定使用两芯屏蔽线接 `24V/+`。有非屏蔽线分缆时，普通 AI 的 `24V/0V` 可用非屏蔽芯，`+/-` 必须屏蔽。AO 每点两芯屏蔽。
- SEI（EQ）的 AI 固定使用两芯屏蔽线接 `+/-`。独立的 `24V/0V` 使用非屏蔽芯，分别接 X10/X11，在 DI 和 AI 之间输出。
- VDB、VMB、VDP 的每个 AI 固定使用两芯屏蔽线接 `+/-`，余芯保留，拉线表不生成 `24V/0V` 供电芯。
- VMP 按设备类型配置及显式预设确定模式。仅 PT 的单 AI 使用同一根 KVVRP 的三芯接 `24V/+/-`。常规 VMP 沿用 VMB 的公共端默认值及 AI 接线规则，按 VMP 的实际配置核对点位。
- 全量示例由 `scripts/generate-signal-examples.ts` 调用生产计划与工作簿生成函数。默认配置与等效预设合并并标注默认，继电器底座仅展示实际使用的第一组接线。

### 8.9 电力拉线表校验逻辑

PowerLoadParser 按表头识别负载明细，优先读取 Power Panel Name。R/S/T 齐全时为三相列结构，只有 R 时为单电流结构。删除线按“设备”表头定位，分别从 XLSX 样式和 XLS 的 BIFF8 字体记录还原。电力拉线导入按 Excel 绝对列号比较各盘柜表头，一致时汇总样例并推荐一个全局来源列。确认后将所选列的值写入各负载的 `cableLineType`，与 `remark` 分开保存。备注可手动选用，空值保持为空。

若选用独立线型列且源表有备注列，确认线型时将备注写入各负载的 `outputRemark`，随校验修正及直接导出传递。读取文本时保留原始空格和换行，其他非空值使用 Excel 的显示文本。导出用设备名称列相同的行范围纵向合并 K 列，只在合并首格写入备注文本并启用换行。单行无须合并，空备注也保留对应设备范围。缺少备注列或将备注列选为线型来源时不设置该字段，K 列保持原有空白布局。取消设备的删除线继续应用于整组 A:K。

单电流结构保留源空开编号，优先按选定线型的芯数展开。无线型或芯数无法解析时，按空开 1P/2P 展开 3 行、3P/4P 展开 5 行，P 数也无法识别时保留 1 行。SPARE 的线型留空，按同一 P 数规则展开并生成接线。校验仍不套用交流相数、期望芯数或双拼自动展开规则。导出保持 A:K 布局，G:J 复用交流表的颜色和接线生成逻辑。设备名称包含当前盘柜名、DCP/UMP/UDP 编号或盘柜标记时，只有含独立 DC、DC24V 等直流标记才使用直流后缀。普通设备默认使用直流后缀。DCP 本身只表示盘柜标识。

直流后缀按现有芯线顺序写为 P/N/PE，颜色和接线公式使用对应的交流单相规则。单电流表的起点接线使用 E 列原空开编号，N/PE 母排编号兼容 Q、QU 前缀。实际芯线多于可识别的接线角色时，额外行保留并留空 G:J。

导出时为公式单元格同时写入公式和初始计算结果。序列使用数字缓存，线号、终点和交流表的起点及接线等公式使用文本缓存。这样无需预览程序先重算也能显示结果，Excel 中仍可编辑和重算公式。

校验表向页面提供全局导出回调；校验表卸载或导入数据清除时必须同步清空该回调，避免后续全局导出复用上一份数据。

```
交流表校验流程：
1. PowerLoadParser 解析 Excel，每个 Sheet 对应一个配电盘柜
2. 遍历所有 Panel 的所有行
3. 跳过 Q01（盘柜总空开）和 SPARE（预留点位）
4. 设备名称重复检测（STS/UPS/MP 豁免）
5. 线型为空检测（STS/UPS/MP 盘柜跳线允许为空）
6. 空开 P 数与 R/S/T 相列一致性校验
   - 三相（3P/4P）：R/S/T 应恰好 3 个非空值
   - 单相（1P/2P）：R/S/T 应恰好 1 个非空值
   - P 数异常或为空：直接报错
7. 线缆芯数与空开类型匹配校验
   - 三相空开期望 5 芯（3 相+1 零+1 地）
   - 单相空开期望 3 芯（1 相+1 零+1 地）
   - CableTypeParser 解析线型，支持多段拼接和双拼线
8. 自动展开逻辑：三相 3/4P 空开 + 1 芯主电缆（非接地线）且线径 ≥ 25mm² 时自动展开为 *4，无接地线段时自动添加「+接地*1」
9. 线径 < 25mm² 时的 1 芯主电缆：标记为「待确认」（needs-confirmation），不阻断导出，建议用户确认是否需要展开为 *4

校验结果处理：
- 同种类型合并分组（category + poles + lineType）
- ValidationTable 使用 Handsontable 展示，支持类别标签筛选
- 修正后重新校验（revalidateAfterFix）
- 跳过校验导出仅由未修正的空线型阻断；页面的直接导出入口不执行校验

输出预览：
- generateOutputPreview() 筛选双拼/自动展开条目
- 相同原始线型合并为一行，可编辑输出线型
- 修改同步到所有合并条目
```

### 8.10 拖放功能实现

```
拖放支持层级：
1. PLC 层级：PLC 下拉弹窗中拖动排序
2. 盘柜层级：拖动盘柜 grip 图标重新排序
3. 站点层级：拖动站点 grip 图标重新排序
4. 模块层级：拖动模块 grip 图标重新排序

交互规则：
- 拖动仅响应 grip 图标位置（GripVertical 图标）
- 拖动过程中显示半透明效果
- 目标位置显示高亮边框提示
- 拖动完成后自动重新计算地址
```

### 8.11 剪切/复制/粘贴功能实现

```
功能范围：
1. 模块级：支持复制、剪切、粘贴单个模块
2. 站点级：支持复制、剪切、粘贴整个站点（含所有模块）
3. 盘柜级：支持复制、剪切、粘贴整个盘柜（含所有站点和模块）

跨层级规则：
- 模块：支持跨站点、跨盘柜粘贴
- 站点：支持跨盘柜粘贴
- 盘柜：仅支持同一 PLC 内粘贴

跨 PLC 限制：
- 剪切/复制的对象记录源 PLC ID
- 粘贴时检查目标 PLC 是否与源 PLC 相同
- 不同 PLC 之间禁止粘贴

粘贴位置规则：
- 粘贴到右键点击位置的后一行
- 剪切操作会在粘贴时删除原位置对象
- 粘贴后自动重新计算地址
- 复制后可多次粘贴，直到下次复制/剪切

右键菜单规则：
- 仅在对应行区域响应右键点击
- 菜单选项根据剪贴板内容动态禁用/启用
- 剪切操作后对象仍保留，直到粘贴完成
```

### 8.12 配置导入导出

```
JSON 格式：
- 包含完整 PLCConfig 对象
- 包含所有盘柜、站点、槽位信息
- 包含创建时间和更新时间

导入流程：
1. 用户选择 JSON 文件
2. 解析文件内容
3. 验证数据结构
4. 添加到项目列表

导出流程：
1. 获取当前项目配置
2. 序列化为 JSON 字符串
3. 创建 Blob 对象
4. 触发文件下载
```

### 8.13 STEP7 DB 注释同步工具

```
IO注释同步：
- IO详情表O:T任一非空视为占用；O:R任一单元格带删除线视为取消，S:T删除线不参与取消判断
- 取消点位仅清空对应DI/DO声明的行尾注释；STRUCT声明和BEGIN初值赋值保持不变，未使用点位同样保留声明及空行尾注释
- Excel以cellStyles和bookFiles模式读取，并通过restoreImportedStrikethrough恢复导入文件中的字体删除线

DET/UDT注释写入：
- `Step7BlockNumbers.ts` 统一维护设备类型允许的 DB 号段和连续扩展校验。对迁移后的源码、通讯表实际 DB 和补齐结果校验类型号段。确认和执行整块扩展时重新校验起始号、连续容量及源码占用。
- DET 通讯 Sheet 按 B:E 判断，UDT 按 B:D 或 B:F 判断。范围内任一单元格带删除线时将该 PLC-Tagname 映射为空注释。
- DET 和 UDT 均校验 B2=IO-LIST-Tagname。DET 校验 E2=PLC-Tagname，UDT 校验 C2 或 E2 为唯一 PLC-Tagname，兼容 EQ 的 PLC_Tagname。A 列不参与匹配。
- DET 使用 E/F 列、UDT 使用 C/D 或 E/F 列确定结构体名称及实际 DB。源码中对应已有 DB 数量不足时，从同结构模板复制缺失声明和该结构体的全部 BEGIN 初值。
- 缺失声明只插入对应DB的外层END_STRUCT之前，缺失初值只插入END_DATA_BLOCK之前；DATA_BLOCK、TITLE、属性、STRUCT、BEGIN、END_DATA_BLOCK及块间文本保持原样
- 补齐范围以源码已有DB为边界；通讯表中的其他DB不创建、不修改并记录为跳过，新增完整DB仍走带编号确认的安全扩展流程
- DET/UDT 确认扩展后只保存待执行的扩展参数，不克隆源码、不执行注释写入，也不展示可复制/下载结果；再次点击“写入注释”后才一次性执行 DB 扩展、声明/初值补齐与注释同步并生成最终文本
- 所有DB工具的删除线点位均输出空行尾注释`//`，以清除源码旧注释；删除线结构体的声明及初值仍保留，其他有效映射按PLC-Tagname精确匹配
```

### 8.14 410-5H PO 资源估算工具

工程师工具导航两行共用 `grid-cols-9`，第一行九个工具等宽，第二行依次为 410-5H PO、InTouch、STEP7。PO 沿用原计算基数及内部组件文件名，仅更正展示名称。

`AsciiConverter.tsx` 保存当前输入源及原文，派生其他四个字段；`parseAscii` 严格校验完整数位及标准 ASCII 0–127 范围，拒绝 Unicode、非法数位和越界值，空输入清空全部结果。文本空白参与编码；数值空白/逗号/分号作为分隔符，二/八/十六进制输出分别补齐 8/3/2 位，解码保留控制字符。

`RadixConverter.tsx` 的十进制、八进制、十六进制和自定义进制均共享同一个整数值。二进制字段额外提供 8、16、32、64、128、256 位显示宽度，高/低字节在左，以及字节内 bit7→bit0 或 bit0→bit7 顺序。显示位宽是最小宽度，数值超出时保留完整数值所需的字节，不截断；二进制输入先按当前字节及位序还原，再参与数值转换。字节和位序只影响二进制字符串的呈现，不改变整数值。

寄存器字序核查的运算集中在 `src/lib/registerOrder.ts`。输入按地址递增组成字节数组，候选排列保存各解码位置的源字节索引，解码顺序统一从最高有效字节到最低有效字节。反推按同一组索引把期望值的字节放回原位置。浮点使用 IEEE 754，整数比较使用 BigInt。每个样本可按精确整数、带绝对误差的浮点期望值或闭区间比较，全部已填条件同时成立时标为匹配。位图的显示方向与实际逐字节位反转分别设置。

`PO415HCalculator.tsx` 为纯前端计算组件，不修改项目配置或 Excel 文件。计算流程如下：

组件内置完整的 A1:S19 工作表数据，与项目模板 `模板文件/PO数量对照表.xlsx` 一致，不在运行时加载外部工作簿。查看按钮在“PO 估算结果”标题行；点击后以模态浮层使用项目内 Handsontable 展示，只读且不联动/高亮当前计算数据，不改变底层页面布局。显示范围保留 Code/Data 双层轴标题、1–16索引、两侧 Mbyte/Kbyte 单位、所有16×16数值和空白单元格。A1:S19 每格样式按源 Excel 样式 ID 映射：粗体灰色表头、灰色行索引、白色未填充单元格，以及 `#F5B482` 橙色、`#C8E5B3` 绿色、`#D4F4F2` 青色矩阵区域；字体按视口缩放，弹窗列宽自适应且一次显示完整表格。

- 先计入固定 CS 预留 Code 312382 byte、Data 154236 byte；侦测器按所选 `DET_SUB_5_3`、`DET_SUB_5_5` 或 `DET_SUB_10_10` 取 Code 基数 482、526、746，Data 基数固定为 57。
- 每满 80 个侦测器增加 1 个 DET 资源单元；EMO、报警灯、阀门输出、VG、PT/HT 分别按组件内定义的 Code/Data 基数累加。
- 设备资源与 CS 资源合计后应用 CFC 预留：Code ×1.30、Data ×1.40；结果分别除以 1024 并向上取整为 Kbyte。
- Code/Data 使用 `PO数量对照表.xlsx` 的 16×16 双维度档位（1024~16384 Kbyte）查矩阵 PO；IO 模块增加 `ceil(模块数/5)` 个 PO，通讯从站每个增加 4 个 PO。数学模型参考 PO 加上这两项额外预留后，与矩阵 PO 比较取较大值作为最终预估 PO，不再将额外预留直接叠加到矩阵 PO。
- 同时按数学模型计算独立参考值：`许可 PO 数 ≈ 51 × (Code_MB + Data_MB) − 12`，其中 MB 使用 CFC 预留后的实际 Code/Data byte 换算，不替代矩阵查表结果。
- 超过对照表最大档位时使用最大档位并提示人工复核；CFC 预留误差较大，页面明确要求以实际编译与授权结果为准。

### 8.15 STEP7 FC 处理工具

所有读取 IO-List 的 STEP7 工具共用 PLC 选择上下文：导入后解析 Config/IO点位统计，单 PLC 自动选择，多 PLC 必须选择；解析器只扫描所选 PLC 的盘柜 Sheet，兼容 `_IO` 后缀和 `-`/`_` 规范化。通讯表与 IO-List 的选择相互独立，DET_TAPE 不读取 IO-List。

全部 STEP7 DB/FC 工具的详细列契约、固定编号、源码修改范围、改号影响和未来联锁解析架构见 [`docs/STEP7块工具详细设计.md`](./STEP7块工具详细设计.md)。本节保留功能摘要；涉及 DB/FC 编号、SPARE 引用、通讯 C/D 联锁列或接口容量的改动时，以专项文档作为实施检查表。

主用 DB/FC 以 `CS-GMS-PLC.asc` 登记为准，未登记的项目预留见 [编号占用清单](./STEP7块编号占用清单.md)。EQ/SEI 数据使用 DB131，工程符号中 FC131 为外层处理、FC130 为内部逻辑。UDT 工具会将 EQ/SEI 的旧 DB11 或 DB130 迁移到 DB131。

STEP7 工具主页将 DB、FC 和自动组态作为同级入口。`AutoConfigTool` 从 Zustand 读取目标 PLC。内置 `Step7AutoHw.cfg` 用于 410-5H + ET200SP HA 单子网 PROFINET。BUS 项目使用上传的 CFG 底稿。上传后按 IOSUBSYSTEM 和 IOADDRESS 选择从站母版，沿用 CPU、子网及非目标从站记录，校验 HA PROFINET 的 IM 共用同一子网。模块优先在所选从站中按类型和点数匹配，也可来自同一 I/O 系统同型号、同版本的从站。生成前校验地址范围，复制原参数与子槽并迁移 I/Q 地址。导出前回读检查生成的从站、物理槽位及 I/Q 地址冲突。完整契约见 [STEP 7 CFG 工作流](./STEP%207%20CFG.txt)。

```
侦测器处理块：

- DET FC 每次生成成功或失败后，Electron 主进程将日志以 UTF-8 TXT 写入 `app.getPath('userData')/logs/detector-fc`；页面提供打开按钮，交由系统默认文本程序查看。浏览器开发模式会下载日志文件并提供打开链接。日志包含输入文件名、所选 PLC、处理配置、统计以及警告/错误，不包含粘贴的源码或工作簿内容。

STEP7 DB/FC 其他处理工具由 `Step7ToolLogBridge` 观察工具页面的处理日志和错误信息，汇总后通过 Electron IPC 写入 `app.getPath('userData')/logs/step7/<category>`，页面提供系统默认程序打开入口；浏览器模式下载 TXT 并提供打开链接。按 DB IO、DET、UDT 和 FC DET、EMO、LAU、GE、VG、PT/HT 分目录管理，Electron 主进程仅接受白名单类别和匹配类别的文件名。
- 解析一个或多个 FUNCTION FC ... END_FUNCTION；普通 DET 与 DET_O2 可混合，DET_TAPE 必须独立处理
- 通讯表 B/E/F 列提供 IO TagName、结构体名称和 DB-起始字节；外层 FC、DET 引用、SPN_LO/SPN_HI 均由 F 列驱动
- 普通 DET/DET_O2 从 IO-List O/J/P 列读取 PIW、I 位和 _PV Description；`_A0/_A1/_A2/_SF` 分别映射到 `ALM0_IN/ALM1_IN/ALM2_IN/FLT_IN` 的 L 输入。预设所需数字报警点缺失时使用 `DB5.DBX 0.0` 并记录警告；PV 缺失、O:R 删除线、重复或已匹配地址非法整次中止
- 侦测器网络按 CALL 接口校验 FLT_IN、ALM0_IN、ALM1_IN、ALM2_IN 分别绑定 L0.0、L0.1、L0.2、L0.3。每个 L 位只替换其独立输入指令的 DBX 地址，未启用的接口清回默认值。扩展 FC 时独立保存网络列表，避免新增设备重复追加。使用 `node scripts/check-detector-fc.cjs` 验证实际模板及错误输入。
- 内部 FC 下拉同步 CALL 接口数量；氧气可使用 FC109；网络按每个外层 FC 80 个容量上限扩展
- TAPE 额外使用 A:F 对照表和模式2切换，不读取 IO-List，TITLE 注释直接使用通讯表 B 列；区域隔离表可选且空值恢复 DB5.DBX 46.0–46.3。两个下载模板均将格式化数据Sheet置于第一位、说明Sheet置于第二位，数据Sheet第二行使用固定标记并由解析器跳过

EMO处理块：
- 识别 CALL FC 111/120 的 EMO 参数网络，统一输出外层 FC121、内部 FC120 和结构体 DB121；LAU/GE 空接口分别写 DB201.SPARE/DB221.SPARE
- 从通讯点表和IO-List读取NC/NO地址并固定转换为DB3绝对地址
- 通讯表IO-LIST-Tagname为空或带删除线时删除对应网络，缺失有效编号按模板扩展

LAU处理块：
- 识别 CALL FC200/旧 CALL FC201 与 LAU 结构体引用，统一输出唯一外层 FC201、内部 FC200、结构体 DB201；校验调用、结构体和外层编号一致
- 通讯点表严格校验B2=IO-LIST-Tagname、C2=PLC-Tagname，C列必须为 LAU 三位编号并从001连续，错误格式定位到单元格
- 红蜂鸣合并、红黄蜂鸣、绿灯独立三种预设来自LAU设备类型配置；点位TagName和Description后缀由TagNameGenerator生成
- Q点地址从IO详情表J列读取并固定转换为DB4；TITLE使用排除预设点位后缀后的Description
- TEST_DI优先从IO详情表对应LAU的TEST点位J列读取I地址并转换为DB3；找不到TEST点位时使用DB5.DBX 0.0
- 提供测试按钮常闭选项；默认测试输入使用`A DB3.DBX...`，勾选后改为`AN DB3.DBX...`，并保持后续`= L 0.5`不变
- DB201结构体地址按LAU编号计算：LAU001.G=DB201.DBX32.6，每个LAU递增18字节；BUZZER结构体点相对G偏移12bit
- 通讯表B列为空或带删除线时删除网络；缺失有效网络复用源码模板扩展，所选预设要求的Q点不完整时中止生成

GE处理块：
- 同时解析 STL/TXT、STEP7 通讯点表和 IO-List。源码可包含多个外层 FC，设备网络调用 FC210
- 先从源码网络结构体编号识别GE、风机、门禁、广播类别，只读取和处理源码已出现类别的通讯Sheet；源码未出现类别不得新增网络或外层FC
- 通讯Sheet支持GC/GR/BSGS/BSGR/VDB/VMB/VDP/VMP、风机、门禁、广播；严格校验B2=IO-LIST-Tagname、C2=PLC-Tagname
- 通讯B/C/D列分别读取IO TagName、结构体编号和实际DB引用；D列兼容DB100与DB100-8格式，只提取DB号用于GE := DBx.结构体
- GE编号固定为GE0001起四位连续，每 300 个结构体分配同号 DB/FC221–250，预留上限为 GE9000。FC220 为总控，FAN、MJ/ACS 和 GB/PA/PAS 分别使用 FC211、FC212、FC213，设备网络仅允许一个 FC210 调用；旧 FC211 调用会迁移到 FC210
- B列为空或带删除线时删除对应网络且无需D列，后续编号继续保留；有效设备的 D 列 DB 号按类型和编号校验，生成后复核外层 FC、内部调用和 GE 结构体 DB 引用一致。隔离类型在匹配所选 PLC 的 IO 点位后判定，详见 [GE 隔离规则](./STEP7块工具详细设计.md#94-io-与网络)。
- `readGEIoWorkbook` 保留来源单元格、Equipment 和判断结果。Q 列使用内置隔离预设及别名，非预设类型直接进入手动列表。空值允许按 GE 标签或专用表类别回退。冲突、歧义及无结果也进入列表。手动值仅用于当前输入中待确认的结构体，修改选择后旧结果失效。
- L 0.0固定读取DB5.DBX 3.6；L 0.1按阀箱、气柜、风机、门禁、广播分别写入DB5.DBX 4.4、4.2、3.2、3.0、3.4。模板直接使用 ISO1/ISO2 绝对地址时改写对应接口。
- IO-List优先按O列TagName归一化匹配（NFKC、去除空白、`-`与`_`视为相同、忽略大小写）；O列无匹配时仅允许回退到唯一R列设备名称行，J列Q绝对地址转换为DB4，P列完整Description写入TITLE
- 目标 TagName 缺失或重复、J 列非 Q0.0 至 Q8192.7、O:R 带删除线时中止。保留非目标网络，缺失外层 FC 按源码模板追加，已迁移且腾空的旧外层从结果移除

VG处理块：
- VG与PSG作为真空负压表别名；通讯表按VG或PSG前缀Sheet匹配，同时存在两类Sheet时视为配置冲突并中止
- 通讯Sheet严格校验B2=IO-LIST-Tagname、C2=PLC-Tagname，B/C/D列读取IO TagName、VG/PSG结构体编号和实际DB；D列兼容DB17与DB17-6格式，取消行不要求D列，活动点位映射后须落在DB181–189
- B列为空或带删除线时取消对应结构体；源码孤立网络删除，通讯有效但源码缺失的网络复用现有模板并追加到最后一个VG/PSG外层FC，不新建外层FC
- 源码可包含多个不重复 VG/PSG 外层 FC，输出限制在 FC181–189，旧外层 FC170/180 迁移到 FC181；每个设备网络恰有一个内部调用，旧 FC171/181 迁移至 FC180，输出后复核外层、调用和DB引用
- IO-List按R列Equipment ID区分大小写精确唯一匹配，J列仅接受I0.0至I8192.7位地址并转换为DB3，P列必须以`_报警`结尾，排除后写入TITLE
- IO目标缺失或重复、O:R删除线、非I位地址、Description为空或后缀不符时立即中止生成

PT/HT处理块：
- 单次生成只处理PT或HT/TT一类，STL中混合两类会中止；根据STL类型读取对应通讯Sheet，项目两类都需生成时分别用对应STL运行。HT与TT互为别名，同一次HT/TT运行不能同时存在两类Sheet，不兼容FM Sheet
- 源码可含多个FUNCTION FC块；目标外层 FC171–179，内部 FC170，旧 FC160/DB30 分别迁移为 FC171/DB171。每个目标FC通过现有`PT := DBx.结构体`引用绑定同号通讯DB，最多200个有效网络，不为源码未上传的DB创建外层FC
- 通讯Sheet严格校验B2=IO-LIST-Tagname、C2=PLC-Tagname；B列为空或删除线时取消网络且无需D列，C列保留PT/HT/TT结构体编号，活动行D列必须为`DB号-结构体起始字节`且同一Sheet只能包含一个DB
- 每个设备网络唯一调用CALL FC 170，旧调用FC161迁移；输出校验外层FC、内部调用与结构体DB一致。网络强制使用PT接口、SIG_MODE为0、AI_IN为0.000000e+00；SPN_HI和SPN_LO分别按D列起始字节+32和+36生成DBx.DBD地址
- IO-List按R列Equipment ID区分大小写精确唯一匹配，J列仅接受PIW0至PIW8192并写入PIW_IN，P列完整Description写入TITLE
- 源码孤立/取消网络删除，通讯有效但源码缺失的网络在其对应外层FC内复用模板扩展；IO缺失或重复、O:R删除线、地址非法、Description为空、单FC超过200个网络时中止

UDT说明：
- UDT 说明区域列出映射表分配了 DB 号段的设备类型，并说明别名及特殊 Sheet 映射规则。FM 暂无分配号段。
```

### 8.16 STEP7 联锁接口规划边界

- 当前 DET 和 EMO FC 工具均将 LAU/GE 接口写为 `DB201.SPARE`/`DB221.SPARE`，尚未读取通讯表 C/D 列自动建立联锁。
- 规划表头为 C2=`Interlock-VAVLE-Tagname`、D2=`Interlock-LAU-Tagname`；`VAVLE` 为现有业务拼写，后续解析应兼容规范拼写 `VALVE`，但不得直接破坏旧模板。
- C 列目标应通过目标设备 Sheet 的 B 列 TagName 唯一匹配，再由目标 C/D 列组成实际 GE 结构体引用；D 列目标应通过 LAU Sheet 的 B 列唯一匹配，再由 LAU 结构体编号和实际 DB 组成引用。
- 接口容量必须从所选内部 FC 或源 CALL 参数识别；超出容量、目标缺失/重复/删除线、DB 缺失或接口行缺失时整次中止。
- 该规划的公共解析器、SPARE 默认值配置和待确认项详见专项文档第 12–16 节；在业务格式确认前不得发布会自动改写联锁接口的实现。

### 8.17 STEP7 PIW符号生成

`Step7PiwSymbolTool` 复用 STEP7 IO-List PLC 选择与全局忙碌保护。`Step7PiwSymbols` 识别定宽与 6/7 列记录，按 J/L/O/P 列筛选 AI 点位并生成全量符号表，同一次处理汇总新增数量、重复、冲突和变更。冲突或重复时保留日志并禁用 ASC 下载。导出沿用源布局，使用无 BOM GBK 和 CRLF。详见 STEP7 专项契约第 2.2 节。

## 9. 数据存储方案

### 9.1 localStorage 存储

| 键名 | 格式 | 加载时机 |
|------|------|----------|
| `plcConfigs` | JSON 数组，包含所有 PLC 项目配置 | 应用启动时自动加载 |
| `deviceTypes` | JSON 数组，设备类型配置（含自定义） | 应用启动时自动加载 |
| `signalTableConfig` | JSON 对象，信号拉线表接线配置 | 信号拉线表页面手动加载 |
| `signalTableImport` | JSON 对象，信号拉线导入数据 | 信号拉线表页面手动保存 |
| `signalTerminalBlockTemplates` | 版本化 JSON 对象，保存 DI、DO、AI、AO 的 TB 序列，IO 标签固定并保留兼容字段 | 信号拉线表页面自动保存 |
| `powerCableImport` | JSON 对象（fileName, parsedAt, sheets, cableColumn） | 电力拉线表页面手动保存 |

### 9.2 存储结构

```json
[
  {
    "id": "config-xxx",
    "projectName": "CS-GMS-TEST",
    "plcType": "siemens",
    "cabinets": [...],
    "createdAt": 1700000000,
    "updatedAt": 1700000000
  }
]
```

### 9.3 系统事件

系统用统一事件结构记录会话 ID、功能区、开始和结束时间、状态、摘要及有序处理步骤。应用会话记录导航、用户按钮请求、输入文件名称/大小/类型/修改时间、复制粘贴元数据、下载请求、运行时异常、未处理拒绝和工具详细报告。电力拉线专用处理事件记录负载表解析数据、线型来源、校验结果、输出工作表名和异常堆栈。桌面主进程另记录应用生命周期、主进程错误、界面崩溃、下载保存、保存对话框及文件写入。

桌面版单事件为 JSON 文件，由 Electron 主进程存入应用用户数据目录 logs/events。事件列表只读取每个文件的第一行摘要，用户选中后才读取完整明细；随机临时文件写完后原子改名。页面支持按状态/功能筛选、文本搜索、分页浏览、大事件按需展开及手动选择 JSON 文件。浏览器版以 IndexedDB 分别保存摘要和 Blob 明细，按需读取；浏览器存储由用户浏览器配置管理。桌面主进程目录 IPC 严格验证事件 ID。

事件查看器通过页眉按钮用 Portal 浮层挂到 document.body，保持现有 SessionPanel 和功能页组件继续挂载。关闭浮层时不改变当前导航页或其状态；覆盖层隐藏事件查看器交互期间的底层页面，退出时将记录区域还原到原功能区。

处理报告正文完整附加到其事件。渲染进程记录步骤和生成反馈包时，对象字段名完整匹配 password、passwd、token、cookie、authorization、secret、apiKey 或 privateKey 时遮蔽其值，忽略大小写，后两者允许下划线或连字符分隔。自由文本、问题说明、搜索词和路径仍可能含敏感内容。输入工作簿原件不附入事件，专用导入/处理事件会记录解析后的业务单元格值。普通按钮请求不记录键盘输入，复制/粘贴仅记录 MIME 类型。

事件导出使用 `src/lib/eventExport.ts`。先按本地起止分钟（结束分钟包含在内）、功能、状态、关键词求交集，再与跨页勾选 ID 集合求交，分页只影响显示。导出时固定目标快照，按开始时间依次读取并校验编号及摘要。明细损坏、缺失或摘要改变时停止打包并报告文件。手动打开的外部文件不加入列表。ZIP32 反馈包的 `manifest.json` 标记 `iotaggen-event-export-v1`，包含导出时间、时区、筛选条件、范围、问题说明、起止事件时间、数量及逐条路径、摘要和步骤数。另附 `timeline.txt` 和 `events/<id>.json`，后者可单独回读。仅本机另存或请求下载，无自动上传。

事件容量统计以 JSON 字节数为准，桌面端读取文件属性，浏览器摘要记录 Blob 大小，旧记录从 Blob 补读，不计索引和文件系统开销。清理以全部可识别的本地摘要为范围，与筛选、分页及勾选无关。三天、七天和一个月按本地日历回退，月末裁到上月最后一天，仅清除开始时间严格早于界限的条目。确认前固定 ID 和文件属性快照，桌面主进程限定事件目录、合法编号和普通文件，复核大小与修改时间。浏览器在同一事务内复核摘要并清理摘要及明细。跳过已变化或无法处理的记录，刷新容量，另记清理事件。

## 10. 构建与部署

### 10.1 构建命令

```bash
npm run build    # 生产构建
npm run dev      # 开发服务器
```

### 10.2 输出目录

- `dist/` - 生产构建产物
- 包含 index.html、CSS、JS 文件
- 可直接部署到静态服务器或打包为桌面应用

### 10.3 桌面应用打包（EXE）

#### 10.3.1 推荐方案：Electron

**安装依赖：**
```bash
npm install electron electron-builder --save-dev
```

**package.json 配置：**
```json
{
  "scripts": {
    "build": "vite build",
    "dev": "vite",
    "electron:start": "electron .",
    "electron:build": "electron-builder"
  },
  "build": {
    "appId": "com.example.plc-io-tool",
    "productName": "PLC IO工具",
    "directories": {
      "output": "dist/electron"
    },
    "win": {
      "target": "nsis",
      "icon": "build/icon.ico"
    }
  }
}
```

**Electron 入口文件 (main.js)：**
```javascript
const { app, BrowserWindow } = require('electron');
const path = require('path');

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });
  
  win.loadFile(path.join(__dirname, 'dist', 'index.html'));
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
```

#### 10.3.2 打包产物

- Windows 可执行文件: `dist/electron/win-unpacked/PLC IO工具.exe`
- 安装包: `dist/electron/PLC IO工具 Setup <版本号>.exe`
- 免安装程序: `dist/electron/PLC IO工具 <版本号>.exe`，版本号随 `package.json` 变化。Windows 打包目标同时包含 NSIS 与 portable。
- 默认发布输出与独立构建目录的约定见 [版本与发布计划](./ReleasePlan.md#本地-exe-路径)。
- Electron 首次启动时最大化。正常退出时在应用用户数据目录写入 `window-state.json`，保存普通窗口边界及最大化状态。启动时若没有单个显示器工作区能完整包含旧窗口，则重新计算主屏居中边界，保留最大化偏好。
- 「视图 → 复位窗口页面」（Ctrl + Alt + Home）退出全屏和最大化，按主屏工作区原点居中，普通窗口默认 1200 × 800 逻辑像素，小屏每侧至少预留 16。页面缩放恢复为 100%，立即保存窗口状态，不重载页面。

#### 10.3.3 数据存储适配

当打包为 EXE 时，配置数据存储方式需要适配：

| 存储方式 | 路径 | 说明 |
|----------|------|------|
| 用户数据目录 | `%APPDATA%/PLC-IO-Tool/config.json` | 用户配置文件 |
| localStorage | 仍可使用 | Electron 支持 localStorage |

#### 10.3.4 打包流程图

```mermaid
flowchart TD
    A[npm run build] --> B[vite 构建静态资源]
    B --> C[npm run electron:build]
    C --> D[electron-builder 打包]
    D --> E[生成 EXE 可执行文件]
    D --> F[生成安装包]
```

#### 10.3.5 备选方案：Tauri

**安装依赖：**
```bash
npm install @tauri-apps/cli @tauri-apps/api --save-dev
```

**优点：** 打包体积小（约 10MB+）
**缺点：** API 限制较多，需额外配置文件系统权限

### 10.4 Electron 架构扩展

#### 10.4.1 Electron 项目结构

```
electron/
├── main.js          # 主进程入口
└── preload.js       # 预加载脚本（IPC 桥接）
```

#### 10.4.2 主进程功能

- 创建和管理浏览器窗口
- 处理 IPC 通信（文件保存对话框、文件写入）
- 管理应用生命周期

#### 10.4.3 IPC 通信接口

| API 方法 | 功能说明 | 参数 | 返回值 |
|---------|----------|------|--------|
| `showSaveDialog` | 显示系统保存对话框 | options: Electron.SaveDialogOptions | Promise<{canceled, filePath?}> |
| `writeFile` | 写入文件到磁盘 | filePath: string, data: Buffer \| string | Promise<boolean> |
| `getAppPath` | 获取应用相关路径 | type: string | Promise<string> |

#### 10.4.4 预加载脚本（preload.js）

```javascript
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  showSaveDialog: (options) => ipcRenderer.invoke('showSaveDialog', options),
  writeFile: (filePath, data) => ipcRenderer.invoke('writeFile', filePath, data),
  getAppPath: (type) => ipcRenderer.invoke('getAppPath', type),
  isElectron: true
});
```

#### 10.4.5 渲染进程工具模块

**文件位置**: `src/lib/electronExport.ts`

| 函数名 | 功能 |
|--------|------|
| `isElectron()` | 判断是否在 Electron 环境运行 |
| `showSaveDialog(options)` | 显示保存对话框 |
| `writeFile(filePath, data)` | 写入文件 |
| `downloadFile(blob, filename)` | 浏览器下载文件 |

全局 JSON 配置导出在 Electron 中将 JSON 文本作为 UTF-8 字符串经 IPC 写入，避免依赖渲染进程未提供的 Node `Buffer` 全局对象；写入失败时显示错误提示。Excel 二进制导出仍按工作簿格式传递二进制数据。

#### 10.4.6 导出流程

全局“保存”除写入 localStorage 外，还会生成一份包含 `configs`、`projectInfo` 和 `deviceTypes` 的 JSON 快照。Electron 主进程将文件按本地时间戳命名后写入 EXE 同级 `config-backups` 目录，并返回文件路径；同一毫秒内发生重名时追加序号，避免覆盖旧备份。浏览器版生成带时间戳的 JSON 下载。快照结构与全局“导入配置”兼容，用户可从备份目录或下载目录手动选择恢复。桌面端通过预加载 IPC 传递 JSON 字符串并以 UTF-8 写入。

顶部“导入配置”使用独立按钮触发隐藏的 JSON 文件输入框。全局样式会禁用包含文件输入框的 `label` 的鼠标事件，因此不能用这类标签作为导入按钮。

```mermaid
flowchart TD
    A[用户点击导出按钮] --> B{是否 Electron 环境?}
    B -->|是| C[调用 electronAPI.showSaveDialog]
    B -->|否| D[使用浏览器原生下载]
    C --> E[用户选择保存位置和文件名]
    E --> F{用户取消?}
    F -->|否| G[调用 electronAPI.writeFile]
    F -->|是| H[取消导出]
    G --> I[文件写入成功]
    D --> I
```

### 10.5 部署方式

| 部署方式 | 说明 |
|----------|------|
| Web 部署 | 部署到静态服务器，通过浏览器访问 |
| 桌面应用 | 打包为 EXE，双击运行 |
| 离线使用 | 完全本地化，无需网络连接 |
