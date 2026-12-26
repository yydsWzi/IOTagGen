/**
 * 电力拉线表 - 类型定义
 *
 * 核心流程：导入电力负载表 → 解析各 Sheet 负载设备 → 生成电力拉线表 Excel（公式驱动）
 */

/** 电力负载表元信息（从每个 Sheet 的前几行提取） */
export interface PowerPanelMeta {
  /** 表头标题（如 "4P 380/220V UPS&Normal Power..."） */
  title: string;
  /** 盘柜名称（Power Panel Name） */
  panelName: string;
  /** 供电类型（Power Type） */
  powerType: string;
  /** 位置（Location） */
  location: string;
  /** 电源来源（部分新版负载表提供） */
  powerSource?: string;
  /** 盘柜编号（旧版/汇总型负载表可能提供） */
  panelNo?: string;
  /** 源表只有 R 电流列时，不按三相相位表处理。 */
  currentLayout?: 'single-current' | 'phase-columns';
}

/** 电力负载表中每行一条断路器/负载记录 */
export interface PowerLoadRow {
  /** 断路器编号（如 Q01） */
  name: string;
  /** 极数 */
  poles: number | null;
  /** 品牌 */
  brand: string;
  /** 分断能力 (kA) */
  breakingCapacity: number | null;
  /** 额定电流 (A) */
  ratedCurrent: number | null;
  /** KW */
  kw: number | null;
  /** R 相 */
  rPhase: string;
  /** S 相 */
  sPhase: string;
  /** T 相 */
  tPhase: string;
  /** 设备名称（下游设备） */
  device: string;
  /** 开关型号 */
  breakerModel: string;
  /** 开关参数 */
  breakerParams: string;
  /** 备注 */
  remark: string;
  /** 独立于线型的设备备注。空字符串表示合并后留空，缺省时沿用原备注列布局。 */
  outputRemark?: string;
  /** 确认的源线型列或用户修正值。 */
  cableLineType?: string;
  /** 输出线型覆盖（用户在预览中手动修改后的线型，导出时优先使用） */
  outputLineTypeOverride?: string;
  /** 原始行号 */
  sourceRow: number;
  /** 源表「设备」单元格是否带删除线。 */
  cancelled?: boolean;
}

/** 一个 Sheet 解析结果 */
export interface PowerPanelSheet {
  /** 元信息 */
  meta: PowerPanelMeta;
  /** 负载行数据（从数据表头下一行开始） */
  rows: PowerLoadRow[];
  /** 警告信息 */
  warnings: string[];
}

export interface PowerCableSourceColumn {
  index: number;
  letter: string;
  header: string;
  examples: string[];
}

export interface PowerCableSourceSheet {
  sheet: PowerPanelSheet;
  sourceName: string;
  headers: ReadonlyMap<number, string>;
  columnValues: ReadonlyMap<number, string[]>;
  remarkColumn?: number;
}

/** 完整导入结果 */
export interface PowerCableImportResult {
  /** 原始文件名 */
  fileName: string;
  /** 各 Sheet 解析结果 */
  sheets: PowerPanelSheet[];
  cableColumn?: { letter: string; header: string };
  /** 解析时间戳 */
  parsedAt: number;
}
