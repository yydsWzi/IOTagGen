/**
 * 线型解析引擎
 *
 * 解析电力负载表所选列的线型信息，提取芯数、线径、电缆类型，
 * 并根据空开P数判断规则，生成拉线表中对应的线型文本。
 *
 * 解析规则：
 * - "*" 前的数字为芯数，"*" 后方带 mm² 的数字为线径
 * - "+" 连接不同电缆段，各段芯数相加为总芯数
 * - "双拼"（位置不限，前/后均可）→ 两根单芯线并联给一相，物理芯数 = 逻辑芯数 * 2（不含接地）
 * - 3/4P空开 + 1芯主电缆（线径>=25mm²）自动展开 *4，接地线可选：
 *     有BVR等接地线段时直接拼接，无接地线段时自动添加"接地*1"
 *
 * 示例：
 * - "YJV 1*185mm²双拼" → 三相5芯时 → "YJV 1*185mm²双拼*4+接地*1"（逻辑5芯，物理9芯）
 * - "双拼YJV 1*185mm²" → 三相5芯时 → 同上（双拼位置不限）
 * - "YJV 4*25mm²+1*16mm²" → 4+1=5芯 → 直接使用原文本
 * - "YJV 1*70mm²+BVR 35mm²" → 三相时自动展开 → "YJV 1*70mm²*4+BVR 35mm²"（逻辑5芯）
 * - "YJV 1*70mm²" → 三相时自动展开 → "YJV 1*70mm²*4+接地*1"（无BVR，自动添加接地线）
 */

// ─── 类型定义 ─────────────────────────────────────────────

/** 单段线缆信息（由 + 号分隔的独立线缆段） */
export interface CableSegment {
  /** 电缆类型（如 YJV、BVR、NH-YJV 等） */
  cableType: string;
  /** 芯数（* 前的数字） */
  cores: number;
  /** 线径数值（* 后 mm² 前的数字，如 185、25、70） */
  diameterValue: number;
  /** 线径文本（如 185mm²、25mm²） */
  diameter: string;
  /** 是否为接地线（BVR 等独立接地线缆） */
  isGround: boolean;
  /** 是否为双拼 */
  isDoubleSplice: boolean;
  /** 原始文本片段 */
  rawText: string;
}

/** 线型解析结果 */
export interface CableTypeParseResult {
  /** 所有线缆段 */
  segments: CableSegment[];
  /** 总芯数（各段芯数之和） */
  totalCores: number;
  /** 是否包含双拼 */
  hasDoubleSplice: boolean;
  /** 格式化后的拉线表线型文本 */
  formattedType: string;
}

/** generatePullSheetLineType 的返回结果 */
export interface LineTypeResult {
  /** 最终的线型文本 */
  lineType: string;
  /** 逻辑总芯数（用于校验匹配） */
  totalCores: number;
  /** 是否需要用户手动确认（条件不满足时） */
  needsConfirmation: boolean;
  /** 确认原因描述 */
  confirmReason: string | null;
}

/** 空开类型 */
export type BreakerType = 'three-phase' | 'single-phase';

/** 已知的接地线电缆类型 */
const GROUND_CABLE_TYPES = ['BVR', 'BV', 'RVV', 'RV', 'PVC'];

/** 判断电缆类型是否为接地线 */
function isGroundCableType(cableType: string): boolean {
  return GROUND_CABLE_TYPES.includes(cableType.toUpperCase());
}

/** 判断电缆类型是否非BVR（非接地线） */
function isNonGroundCable(cableType: string): boolean {
  return !isGroundCableType(cableType);
}

// ─── 解析函数 ─────────────────────────────────────────────

/**
 * 从文本中提取电缆类型名（字母开头的连续字符串，可含连字符）
 * 例如 "YJV" → "YJV", "NH-YJV" → "NH-YJV", "BVR" → "BVR"
 */
function extractCableType(text: string): string {
  const match = text.match(/^([A-Za-z][A-Za-z\-]*(?:-[A-Za-z]+)*)/);
  return match ? match[1] : '';
}

/**
 * 从单段文本中提取芯数和线径
 * 
 * 正则：数字*数字mm²
 * - 第一个捕获组：* 前的数字 = 芯数
 * - 第二个捕获组：* 后 mm² 前的数字 = 线径
 * 
 * 例如 "1*185mm²" → cores=1, diameter="185mm²", diameterValue=185
 * 例如 "4*25mm²" → cores=4, diameter="25mm²", diameterValue=25
 */
function extractCoreAndDiameter(
  text: string
): { cores: number; diameter: string; diameterValue: number } | null {
  // 匹配：数字 + * + 数字mm²
  const match = text.match(/(\d+)\*(\d+\.?\d*)mm²/);
  if (match) {
    const cores = parseInt(match[1], 10);
    const diameterValue = parseFloat(match[2]);
    const diameter = match[2] + 'mm²';
    return { cores, diameter, diameterValue };
  }
  return null;
}

/**
 * 判断文本是否包含双拼标记
 */
function hasDoubleSpliceMark(text: string): boolean {
  return text.includes('双拼');
}

/**
 * 解析单段线缆文本（不含 + 号连接的部分）
 *
 * 例如：
 * - "YJV 1*185mm²双拼" → YJV, 1芯, 185mm², 双拼
 * - "BVR 35mm²" → BVR, 1芯, 35mm², 接地线
 * - "YJV 4*25mm²" → YJV, 4芯, 25mm²
 */
function parseSingleSegment(text: string): CableSegment | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // 双拼检测（位置不限：可在前面如"双拼YJV 1*70mm²"，也可在后面如"YJV 1*70mm²双拼"）
  const isDoubleSplice = hasDoubleSpliceMark(trimmed);
  // 去除双拼关键字后再解析线缆参数，避免干扰电缆类型和尺寸提取
  const textForParse = trimmed.normalize('NFKC').replace(/双拼/g, '')
    .replace(/\s*[*×x]\s*(?=\d)/gi, '*').replace(/\s*mm\s*2\b/gi, 'mm²').trim();

  const cableType = extractCableType(textForParse);
  const isGround = isGroundCableType(cableType);

  // 尝试提取 芯数*线径mm²
  const coreDia = extractCoreAndDiameter(textForParse);

  if (coreDia) {
    return {
      cableType: cableType || '未知',
      cores: coreDia.cores,
      diameter: coreDia.diameter,
      diameterValue: coreDia.diameterValue,
      isGround,
      isDoubleSplice,
      rawText: trimmed,
    };
  }

  // 无 * 芯数标记的情况（如 "BVR 35mm²"）
  const diaMatch = textForParse.match(/(\d+\.?\d*)mm²/);
  if (diaMatch && cableType) {
    const diameterValue = parseFloat(diaMatch[1]);
    return {
      cableType,
      cores: 1,
      diameter: diaMatch[1] + 'mm²',
      diameterValue,
      isGround,
      isDoubleSplice,
      rawText: trimmed,
    };
  }

  return null;
}

/**
 * 解析完整线型文本
 *
 * 步骤：
 * 1. 按 + 号分割为多个段
 * 2. 每段提取电缆类型、芯数、线径
 * 3. 计算总芯数 = 各段芯数之和
 */
export function parseCableType(lineTypeText: string): CableTypeParseResult | null {
  const text = lineTypeText.trim();
  if (!text) return null;

  // 按 + 号分割为多段
  const parts = text.split('+').map(s => s.trim()).filter(s => s);

  const segments: CableSegment[] = [];
  let totalCores = 0;
  let hasDoubleSplice = false;

  for (const part of parts) {
    const seg = parseSingleSegment(part);
    if (seg) {
      segments.push(seg);
      totalCores += seg.cores;
      if (seg.isDoubleSplice) hasDoubleSplice = true;
    }
  }

  if (segments.length === 0) return null;

  return {
    segments,
    totalCores,
    hasDoubleSplice,
    formattedType: segments.map(s => s.rawText).join('+'),
  };
}

/**
 * 生成拉线表中最终使用的线型文本
 *
 * 根据空开类型和解析后的线型信息，生成正确的输出格式：
 *
 * - 多芯电缆（如 "YJV 4*25mm²+1*16mm²"）：直接使用原文本
 *
 * - 3/4P空开 + 1芯主电缆 + 接地线（如 "YJV 1*70mm²+BVR 35mm²"）：
 *   条件：非接地线段芯数=1 且 线径>=25mm²
 *   → 满足：自动展开为 "YJV 1*70mm²*4+BVR 35mm²"，逻辑5芯
 *   → 不满足：标记 needsConfirmation，原文本输出到校验表
 *
 * - 双拼（如 "YJV 1*185mm²双拼"）：
 *   → 三相5芯："YJV 1*185mm²双拼*4+接地*1"（物理9芯，逻辑5芯）
 *   → 单相3芯："YJV 1*185mm²双拼*2+接地*1"（物理5芯，逻辑3芯）
 *
 * - 普通单段（如 "YJV 5*16mm²"）：直接使用原文本
 *
 * @param lineTypeText 原始线型文本
 * @param breakerType 空开类型：三相 或 单相
 * @param poles 空开P数
 * @returns 最终的线型文本 + 逻辑总芯数 + 确认标记
 */
export function generatePullSheetLineType(
  lineTypeText: string,
  breakerType: BreakerType,
  poles: number | null
): LineTypeResult {
  const parsed = parseCableType(lineTypeText);
  if (!parsed) {
    return { lineType: lineTypeText, totalCores: 0, needsConfirmation: false, confirmReason: null };
  }

  const noConfirm = (lt: string, tc: number): LineTypeResult => ({
    lineType: lt, totalCores: tc, needsConfirmation: false, confirmReason: null,
  });

  // ── 多段非双拼 ──
  if (parsed.segments.length > 1 && !parsed.hasDoubleSplice) {
    // ── 3/4P空开 + 1芯主电缆 自动展开规则（接地线可选） ──
    if (breakerType === 'three-phase') {
      const mainSeg = parsed.segments.find(s => isNonGroundCable(s.cableType) && !s.isDoubleSplice);
      const groundSeg = parsed.segments.find(s => s.isGround);

      if (mainSeg && mainSeg.cores === 1) {
        if (mainSeg.diameterValue >= 25) {
          // 满足条件：展开为 *4
          const alreadyExpanded = /mm²\*\d/.test(mainSeg.rawText);
          const expandedMain = alreadyExpanded ? mainSeg.rawText : `${mainSeg.rawText}*4`;
          if (groundSeg) {
            // 有BVR等接地线段，直接拼接
            const lineType = [expandedMain, groundSeg.rawText].join('+');
            return noConfirm(lineType, 5);
          } else {
            // 无接地线段，自动添加接地*1（+后换行由导出器统一处理）
            const lineType = `${expandedMain}+接地*1`;
            return noConfirm(lineType, 5);
          }
        } else {
          // 芯数=1 但线径 < 25mm²，需要用户确认
          return {
            lineType: lineTypeText,
            totalCores: parsed.totalCores,
            needsConfirmation: true,
            confirmReason: `三相空开（${poles}P）1芯主电缆线径 ${mainSeg.diameter} < 25mm²，是否需要展开为 *4？当前解析为 ${parsed.totalCores} 芯，期望 5 芀`,
          };
        }
      }
      // 芯数≠1 的多段情况（如 4*25mm²+1*16mm²），正常计算
    }

    // 不满足展开条件的多段情况，或单相多段，直接使用
    return noConfirm(lineTypeText, parsed.totalCores);
  }

  // ── 多段有双拼（理论上不应出现，但防御性处理） ──
  if (parsed.segments.length > 1 && parsed.hasDoubleSplice) {
    return noConfirm(lineTypeText, parsed.totalCores);
  }

  // ── 双拼情况 ──
  if (parsed.hasDoubleSplice && parsed.segments.length === 1) {
    const seg = parsed.segments[0];
    // 检查原始文本是否已包含展开后缀（如 mm²双拼*4 或 mm²*4）
    const alreadyExpanded = /mm²(双拼)?\*\d/.test(seg.rawText);
    if (alreadyExpanded) {
      // 原始文本已展开，直接追加接地段
      const suffix = breakerType === 'three-phase' ? '+接地*1' : '+接地*1';
      const rawBase = seg.rawText.replace(/双拼\*\d+$/, ''); // 去掉尾部 双拼*N 以便统一格式
      return noConfirm(
        `${seg.cableType} ${rawBase}${breakerType === 'three-phase' ? '双拼*4' : '双拼*2'}+接地*1`,
        breakerType === 'three-phase' ? 5 : 3
      );
    }
    // 提取不含展开后缀的基础文本（如 "1*150mm²"）
    const basePart = `${seg.cores}*${seg.diameter}`;

    if (breakerType === 'three-phase') {
      // 三相 5 芯：4根双拼线（R/S/T/N 各一根双拼）+ 1根接地线
      return noConfirm(
        `${seg.cableType} ${basePart}双拼*4+接地*1`,
        5
      );
    } else {
      // 单相 3 芯：2根双拼线（L/N 各一根双拼）+ 1根接地线
      return noConfirm(
        `${seg.cableType} ${basePart}双拼*2+接地*1`,
        3
      );
    }
  }

  // ── 单段非双拼（如 "YJV 5*16mm²"） ──
  // 3/4P空开 + 单段1芯主电缆（无BVR接地线）自动展开
  if (breakerType === 'three-phase' && parsed.segments.length === 1) {
    const seg = parsed.segments[0];
    if (isNonGroundCable(seg.cableType) && seg.cores === 1 && seg.diameterValue >= 25) {
      const alreadyExpanded = /mm²\*\d/.test(seg.rawText);
      const expandedMain = alreadyExpanded ? seg.rawText : `${seg.rawText}*4`;
      const lineType = `${expandedMain}+接地*1`;
      return noConfirm(lineType, 5);
    }
  }

  return noConfirm(lineTypeText, parsed.totalCores);
}

/**
 * 判断空开类型和期望芯数
 *
 * @param poles P数
 * @param rPhase R相值
 * @param sPhase S相值
 * @param tPhase T相值
 * @returns { breakerType, expectedCores, phaseCount, error }
 */
export function getBreakerInfo(
  poles: number | null,
  rPhase: string,
  sPhase: string,
  tPhase: string,
  deviceName: string = ''
): {
  breakerType: BreakerType | null;
  expectedCores: number | null;
  phaseCount: number;
  error: string | null;
} {
  // 计算非空相数
  const phaseCount = [rPhase, sPhase, tPhase].filter(v => v && v.trim() !== '').length;

  // STS/UPS/MP 盘柜跳线：允许 R/S/T 相列全部为空
  if (deviceName && /STS|UPS|MP/i.test(deviceName) && phaseCount === 0) {
    if (poles === 3 || poles === 4) {
      return { breakerType: 'three-phase', expectedCores: 5, phaseCount, error: null };
    }
    if (poles === 1 || poles === 2) {
      return { breakerType: 'single-phase', expectedCores: 3, phaseCount, error: null };
    }
  }

  if (poles === null) {
    return { breakerType: null, expectedCores: null, phaseCount, error: 'P数为空，无法判断空开类型' };
  }

  // 三相空开（3P/4P）
  if (poles === 3 || poles === 4) {
    if (phaseCount === 3) {
      return { breakerType: 'three-phase', expectedCores: 5, phaseCount, error: null };
    } else {
      return {
        breakerType: 'three-phase',
        expectedCores: 5,
        phaseCount,
        error: `三相空开（${poles}P）但 R/S/T 相列中有 ${phaseCount} 个非空，应为 3 个`,
      };
    }
  }

  // 单相空开（1P/2P）
  if (poles === 1 || poles === 2) {
    if (phaseCount === 1) {
      return { breakerType: 'single-phase', expectedCores: 3, phaseCount, error: null };
    } else {
      return {
        breakerType: 'single-phase',
        expectedCores: 3,
        phaseCount,
        error: `单相空开（${poles}P）但 R/S/T 相列中有 ${phaseCount} 个非空，应为 1 个`,
      };
    }
  }

  return {
    breakerType: null,
    expectedCores: null,
    phaseCount,
    error: `未知的P数：${poles}，仅支持 1/2/3/4P`,
  };
}
