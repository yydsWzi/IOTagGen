/**
 * TagName 生成器
 * 根据设备类型配置生成 SCADA Tag 名称和描述（comment）
 */

import type { DeviceTypeConfig, ExtraPoint, CustomDevicePoint } from '../../types';

// ===== 输出接口 =====

export interface GeneratedPoint {
  tagName: string;
  comment: string;
  ioType: 'DI' | 'DO' | 'AI' | 'AO';
  isNC?: boolean; // 是否NC触点，影响Excel Feature列
}

// Re-export CustomDevicePoint for convenience
export type { CustomDevicePoint };

// ===== 辅助函数 =====

/**
 * 获取注释标签前缀
 * 如果设备注释非空，使用设备注释；否则使用设备名称
 */
export function getCommentLabel(deviceName: string, deviceComment: string): string {
  return deviceComment && deviceComment.trim() ? deviceComment.trim() : deviceName;
}

/** 判断设备是否为 Gas Cabinet 类型（通过 name 或 aliases 匹配） */
export function isGasCabinetDevice(device: DeviceTypeConfig): boolean {
  const gasCabinetAliases = ['GC', 'GR', 'BSGS', 'BSGR'];
  if (device.name === 'Gas Cabinet') return true;
  return device.aliases.some((a) => gasCabinetAliases.includes(a));
}

/** 判断是否为 VDB/VMB 类型 */
function isValveBox(device: DeviceTypeConfig): boolean {
  return device.name === 'VDB' || device.name === 'VMB';
}

/** 判断是否为 VDP/VMP 类型（盘面设备） */
function isValvePanel(device: DeviceTypeConfig): boolean {
  return device.name === 'VDP' || device.name === 'VMP';
}

/** 判断是否为阀门类设备（VDB/VMB/VDP/VMP） */
function isValveDevice(device: DeviceTypeConfig): boolean {
  return isValveBox(device) || isValvePanel(device);
}

/** 将 extraDi/extraDo/extraAi/extraAo 转换为 GeneratedPoint 数组 */
function mapExtraPoints(points: ExtraPoint[] | undefined, ioType: 'DI' | 'DO' | 'AI' | 'AO', deviceName: string, cl: string): GeneratedPoint[] {
  if (!points || points.length === 0) return [];
  return points.map((p) => ({
    tagName: `${deviceName}_${p.name}`,
    comment: `${cl}_${p.comment}`,
    ioType,
  }));
}

// ===== 各设备类型生成函数 =====

function generatePanelPoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  const points: GeneratedPoint[] = [
    { tagName: `${deviceName}_U_FAULT`, comment: `${cl}_U电断电故障`, ioType: 'DI' },
    { tagName: `${deviceName}_24V_FAULT`, comment: `${cl}_24V断电故障`, ioType: 'DI' },
    { tagName: `${deviceName}_DO_ISOFB`, comment: `${cl}_DO卡隔离`, ioType: 'DI' },
  ];

  if (config.secondPower === 'N') {
    points.push({ tagName: `${deviceName}_N_FAULT`, comment: `${cl}_N电断电故障`, ioType: 'DI' });
  }
  if (config.secondPower === 'E') {
    points.push({ tagName: `${deviceName}_E_FAULT`, comment: `${cl}_E电断电故障`, ioType: 'DI' });
  }
  if (config.doorAlarm === true) {
    points.push({ tagName: `${deviceName}_DOOR_OPEN`, comment: `${cl}_开门报警`, ioType: 'DI' });
  }
  if (config.tempAlarm === true) {
    points.push({ tagName: `${deviceName}_Temp_ALM`, comment: `${cl}_温度报警`, ioType: 'DI' });
  }

  return points;
}

function generateAlarmPoints(deviceName: string, cl: string): GeneratedPoint[] {
  return [
    { tagName: `${deviceName}_Alarm`, comment: `${cl}_报警`, ioType: 'DI' },
  ];
}

function generatePowerPoints(deviceName: string, cl: string): GeneratedPoint[] {
  return [
    { tagName: `${deviceName}_FAULT`, comment: `${cl}_电源故障`, ioType: 'DI' },
  ];
}

function generateDETPoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  const points: GeneratedPoint[] = [
    { tagName: `${deviceName}_PV`, comment: `${cl}_当前值`, ioType: 'AI' },
  ];

  const addStageAlarms = () => {
    points.push({ tagName: `${deviceName}_A1`, comment: `${cl}_一段报警`, ioType: 'DI' });
    points.push({ tagName: `${deviceName}_A2`, comment: `${cl}_二段报警`, ioType: 'DI' });
  };
  const addFault = () => points.push({ tagName: `${deviceName}_SF`, comment: `${cl}_故障报警`, ioType: 'DI' });

  switch (config.selectedPresetName) {
    case '二段干接':
      points.push({ tagName: `${deviceName}_A2`, comment: `${cl}_二段报警`, ioType: 'DI' });
      break;
    case '一二段干接':
    case '预一二干接':
      addStageAlarms();
      break;
    case '一二故障干接':
    case '预一二故障干接':
      addStageAlarms();
      addFault();
      break;
    case '单模拟量':
      break;
    default:
      // 未保存预设名称的旧配置按现有报警点数上限兼容。
      if (config.diPoints === 1) {
        points.push({ tagName: `${deviceName}_A2`, comment: `${cl}_二段报警`, ioType: 'DI' });
      } else if (config.diPoints >= 2) {
        addStageAlarms();
        if (config.diPoints >= 3) addFault();
      }
  }

  return points;
}

function generateEMOPoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  const points: GeneratedPoint[] = [
    { tagName: `${deviceName}_NC`, comment: `${cl}_常闭触点`, ioType: 'DI' },
  ];

  if (config.diPoints === 2) {
    // 双触点
    points.push({ tagName: `${deviceName}_NO`, comment: `${cl}_常开触点`, ioType: 'DI' });
  }
  // diPoints === 1: 单触点，仅 NC

  return points;
}

function generateLAUPoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  if (config.doPoints === 2) {
    // 红蜂鸣合并
    return [
      { tagName: `${deviceName}_Y`, comment: `${cl}_黄灯`, ioType: 'DO' },
      { tagName: `${deviceName}_R_BZ`, comment: `${cl}_红灯&蜂鸣`, ioType: 'DO' },
    ];
  }
  if (config.doPoints === 3) {
    // 红黄蜂鸣
    return [
      { tagName: `${deviceName}_Y`, comment: `${cl}_黄灯`, ioType: 'DO' },
      { tagName: `${deviceName}_R`, comment: `${cl}_红灯`, ioType: 'DO' },
      { tagName: `${deviceName}_BZ`, comment: `${cl}_蜂鸣`, ioType: 'DO' },
    ];
  }
  // doPoints === 4: 绿灯独立
  return [
    { tagName: `${deviceName}_G`, comment: `${cl}_绿灯`, ioType: 'DO' },
    { tagName: `${deviceName}_Y`, comment: `${cl}_黄灯`, ioType: 'DO' },
    { tagName: `${deviceName}_R`, comment: `${cl}_红灯`, ioType: 'DO' },
    { tagName: `${deviceName}_BZ`, comment: `${cl}_蜂鸣`, ioType: 'DO' },
  ];
}

function generateTESTPoints(deviceName: string, cl: string): GeneratedPoint[] {
  return [
    { tagName: `${deviceName}_TEST`, comment: `${cl}_测试按钮`, ioType: 'DI' },
  ];
}

function generateSEIPoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  const points: GeneratedPoint[] = [
    { tagName: `${deviceName}_PV`, comment: `${cl}_当前值`, ioType: 'AI' },
    { tagName: `${deviceName}_A1`, comment: `${cl}_一段报警`, ioType: 'DI' },
    { tagName: `${deviceName}_A2`, comment: `${cl}_二段报警`, ioType: 'DI' },
    { tagName: `${deviceName}_A3`, comment: `${cl}_三段报警`, ioType: 'DI' },
  ];

  if (config.diPoints === 4) {
    // SW-74: 增加故障点
    points.push({ tagName: `${deviceName}_SF`, comment: `${cl}_故障`, ioType: 'DI' });
  }
  // diPoints === 3: SW-72

  return points;
}

function generateGasCabinetPoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  const points: GeneratedPoint[] = [
    { tagName: `${deviceName}_RSD`, comment: `${cl}_远程关断`, ioType: 'DO' },
  ];

  if (config.diPoints === 1) {
    // 带故障
    points.push({ tagName: `${deviceName}_PF`, comment: `${cl}_电源故障`, ioType: 'DI' });
  }
  // diPoints === 0: 仅关断

  return points;
}

// ===== 阀门设备（VDB/VMB/VDP/VMP）生成逻辑 =====

/** 生成阀门设备的 DO 点位（以太网/干接点共用） */
function generateValveDOPoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  const points: GeneratedPoint[] = [];
  const inputValves = config.inputValves ?? 0;
  const outputValves = config.outputValves ?? 0;

  // 主阀 DO（带 _RSD 后缀）
  if (inputValves === 1) {
    points.push({ tagName: `${deviceName}_MS_RSD`, comment: `${cl}_主阀_远程关断`, ioType: 'DO' });
  } else if (inputValves > 1) {
    for (let i = 1; i <= inputValves; i++) {
      points.push({ tagName: `${deviceName}_MS${i}_RSD`, comment: `${cl}_主阀${i}_远程关断`, ioType: 'DO' });
    }
  }

  // 支路阀 DO
  for (let i = 1; i <= outputValves; i++) {
    points.push({ tagName: `${deviceName}_S${i}_RSD`, comment: `${cl}_支路${i}_远程关断`, ioType: 'DO' });
  }

  // 额外 DO
  points.push(...mapExtraPoints(config.extraDo, 'DO', deviceName, cl));

  return points;
}

/** 生成阀门设备的 DI 勾选点位（干接点模式） */
function generateValveDICheckboxPoints(deviceName: string, config: DeviceTypeConfig, isPanel: boolean, cl: string): GeneratedPoint[] {
  const points: GeneratedPoint[] = [];

  if (config.drivePressureLow) {
    points.push({ tagName: `${deviceName}_IA_LOW`, comment: `${cl}_驱动压力低`, ioType: 'DI' });
  }
  // VDP/VMP 没有 排风不足 选项
  if (!isPanel && config.exhaustInsufficient) {
    points.push({ tagName: `${deviceName}_EXH_LOW`, comment: `${cl}_排风不足`, ioType: 'DI' });
  }
  if (config.emo) {
    points.push({ tagName: `${deviceName}_EMO`, comment: `${cl}_紧急停止`, ioType: 'DI' });
  }
  if (config.powerFault) {
    points.push({ tagName: `${deviceName}_PF`, comment: `${cl}_电源故障`, ioType: 'DI' });
  }

  return points;
}

/** 生成阀门设备的 DI 阀门点位（干接点模式，在勾选项之后） */
function generateValveDIValvePoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  const points: GeneratedPoint[] = [];
  const inputValves = config.inputValves ?? 0;
  const outputValves = config.outputValves ?? 0;

  // 主阀 DI（无 _RSD 后缀）
  if (inputValves === 1) {
    points.push({ tagName: `${deviceName}_MS`, comment: `${cl}_主阀`, ioType: 'DI' });
  } else if (inputValves > 1) {
    for (let i = 1; i <= inputValves; i++) {
      points.push({ tagName: `${deviceName}_MS${i}`, comment: `${cl}_主阀${i}`, ioType: 'DI' });
    }
  }

  // 支路阀 DI
  for (let i = 1; i <= outputValves; i++) {
    points.push({ tagName: `${deviceName}_S${i}`, comment: `${cl}_支路${i}`, ioType: 'DI' });
  }

  // 额外 DI
  points.push(...mapExtraPoints(config.extraDi, 'DI', deviceName, cl));

  return points;
}

/** 生成阀门设备的 AI 点位（干接点模式，基于 ptMode） */
function generateValveAIPoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  const points: GeneratedPoint[] = [];
  const inputValves = config.inputValves ?? 0;
  const outputValves = config.outputValves ?? 0;
  const ptMode = config.ptMode ?? 'single';

  if (ptMode === 'single' || (ptMode === 'mainOnly' && inputValves === 1)) {
    points.push({ tagName: `${deviceName}_HPT`, comment: `${cl}_主路压力`, ioType: 'AI' });
  } else if (ptMode === 'mainOnly' && inputValves > 1) {
    for (let i = 1; i <= inputValves; i++) {
      points.push({ tagName: `${deviceName}_HPT${i}`, comment: `${cl}_主路${i}压力`, ioType: 'AI' });
    }
  } else if (ptMode === 'allValves') {
    // 主路
    if (inputValves === 1) {
      points.push({ tagName: `${deviceName}_HPT`, comment: `${cl}_主路压力`, ioType: 'AI' });
    } else if (inputValves > 1) {
      for (let i = 1; i <= inputValves; i++) {
        points.push({ tagName: `${deviceName}_HPT${i}`, comment: `${cl}_主路${i}压力`, ioType: 'AI' });
      }
    }
    // 支路
    for (let i = 1; i <= outputValves; i++) {
      points.push({ tagName: `${deviceName}_LPT${i}`, comment: `${cl}_支路压力${i}`, ioType: 'AI' });
    }
  }

  // 额外 AI
  points.push(...mapExtraPoints(config.extraAi, 'AI', deviceName, cl));

  return points;
}

/** 生成阀门设备以太网模式点位 */
function generateValveEthernetPoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  return generateValveDOPoints(deviceName, config, cl);
}

/** 生成阀门设备干接点模式点位 */
function generateValveDryContactPoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  const isPanel = isValvePanel(config);
  const points: GeneratedPoint[] = [];

  // onlyPT 模式：仅 AI，无 DI/DO
  if (config.onlyPT) {
    points.push(...generateValveAIPoints(deviceName, config, cl));
    return points;
  }

  // DI: 勾选点位 -> 阀门点位 -> 额外 DI
  points.push(...generateValveDICheckboxPoints(deviceName, config, isPanel, cl));
  points.push(...generateValveDIValvePoints(deviceName, config, cl));

  // DO: 阀门 DO -> 额外 DO
  points.push(...generateValveDOPoints(deviceName, config, cl));

  // AI
  points.push(...generateValveAIPoints(deviceName, config, cl));

  return points;
}

/** 生成阀门设备所有点位 */
function generateValveDevicePoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  if (config.currentConfigType === 'ethernet') {
    return generateValveEthernetPoints(deviceName, config, cl);
  }
  // 默认干接点模式
  return generateValveDryContactPoints(deviceName, config, cl);
}

// ===== 简单设备类型 =====

function generateVGPoints(deviceName: string, cl: string): GeneratedPoint[] {
  return [
    { tagName: `${deviceName}_Alarm`, comment: `${cl}_报警`, ioType: 'DI' },
  ];
}

function generateHeaterPoints(deviceName: string, cl: string): GeneratedPoint[] {
  return [
    { tagName: `${deviceName}_PV`, comment: `${cl}_当前值`, ioType: 'AI' },
  ];
}

function generatePTPoints(deviceName: string, cl: string): GeneratedPoint[] {
  return [
    { tagName: `${deviceName}_PV`, comment: `${cl}_当前值`, ioType: 'AI' },
  ];
}

function generateCO2Points(deviceName: string, cl: string): GeneratedPoint[] {
  return [
    { tagName: `${deviceName}_Alarm`, comment: `${cl}_报警`, ioType: 'DI' },
    { tagName: `${deviceName}_Release`, comment: `${cl}_喷发`, ioType: 'DI' },
    { tagName: `${deviceName}_SF`, comment: `${cl}_故障`, ioType: 'DI' },
  ];
}

function generateSCRPoints(deviceName: string, cl: string): GeneratedPoint[] {
  return [
    { tagName: `${deviceName}_RUN`, comment: `${cl}_运行`, ioType: 'DI' },
    { tagName: `${deviceName}_Alarm`, comment: `${cl}_报警`, ioType: 'DI' },
    { tagName: `${deviceName}_SF`, comment: `${cl}_故障`, ioType: 'DI' },
  ];
}

function generateEEFPoints(deviceName: string, config: DeviceTypeConfig, cl: string): GeneratedPoint[] {
  const points: GeneratedPoint[] = [
    { tagName: `${deviceName}_RUN_CMD`, comment: `${cl}_远程启动`, ioType: 'DO' },
  ];

  if (config.statusFeedback === true) {
    points.push({ tagName: `${deviceName}_Running`, comment: `${cl}_启动中`, ioType: 'DI' });
  }

  return points;
}

function generatePAPoints(deviceName: string, cl: string): GeneratedPoint[] {
  return [
    { tagName: `${deviceName}_RUN_CMD`, comment: `${cl}_远程启动`, ioType: 'DO' },
  ];
}

function generateACSPoints(deviceName: string, cl: string): GeneratedPoint[] {
  return [
    { tagName: `${deviceName}_BYP_CMD`, comment: `${cl}_远程遮蔽`, ioType: 'DO' },
  ];
}

function generateFMPoints(deviceName: string, cl: string): GeneratedPoint[] {
  return [
    { tagName: `${deviceName}_PV`, comment: `${cl}_瞬时流量`, ioType: 'AI' },
  ];
}

// ===== 自定义设备 =====

function generateCustomDevicePoints(deviceName: string, config: DeviceTypeConfig, deviceComment?: string): GeneratedPoint[] {
  const customPoints = config.customPoints;
  if (!customPoints || customPoints.length === 0) return [];
  return customPoints.map((p) => ({
    tagName: `${deviceName}_${p.tagName}`,
    comment: `${getCommentLabel(deviceName, deviceComment || '')}_${p.comment}`,
    ioType: p.ioType,
    isNC: p.ioType === 'DO' ? p.isNC : undefined,
  }));
}

// ===== 主生成函数 =====

/**
 * 根据设备名称和设备类型配置生成所有 IO 点位的 TagName、Comment 和 IOType
 * @param deviceName 设备名称（如 "VDB-01"）
 * @param config 设备类型配置
 * @param deviceComment 设备注释（可选，用于 comment 字段前缀）
 * @returns 生成的点位数组
 */
export function generateDevicePoints(deviceName: string, config: DeviceTypeConfig, deviceComment?: string): GeneratedPoint[] {
  // 如果设备有自定义点位配置（包括预设设备被手动修改点位后的情况），优先使用
  if (config.customPoints && config.customPoints.length > 0) {
    return generateCustomDevicePoints(deviceName, config, deviceComment);
  }

  // 自定义设备
  if (config.isCustom) {
    return generateCustomDevicePoints(deviceName, config, deviceComment);
  }

  const points = generatePresetPoints(deviceName, config, deviceComment);
  if (!config.pointOrder?.length) return points;
  const rank = new Map(config.pointOrder.map((point, index) => [point.ioType + ':' + deviceName + '_' + point.tagName, index]));
  const order = (point: GeneratedPoint) => rank.get(point.ioType + ':' + point.tagName) ?? rank.size;
  const byType = new Map<GeneratedPoint['ioType'], GeneratedPoint[]>();
  for (const point of points) {
    const group = byType.get(point.ioType) ?? [];
    group.push(point);
    byType.set(point.ioType, group);
  }
  for (const group of byType.values()) group.sort((a, b) => order(a) - order(b)).reverse();
  return points.map(point => byType.get(point.ioType)!.pop()!);
}

function generatePresetPoints(deviceName: string, config: DeviceTypeConfig, deviceComment?: string): GeneratedPoint[] {
  const cl = getCommentLabel(deviceName, deviceComment || '');
  const name = config.name;

  switch (name) {
    case 'Panel':
      return generatePanelPoints(deviceName, config, cl);
    case 'Alarm':
      return generateAlarmPoints(deviceName, cl);
    case 'Power':
      return generatePowerPoints(deviceName, cl);
    case 'DET':
      return generateDETPoints(deviceName, config, cl);
    case 'EMO':
      return generateEMOPoints(deviceName, config, cl);
    case 'EMO_NC':
      // 拆分后的 EMO NC 虚拟设备，只生成 NC 点
      return [{ tagName: `${deviceName}_NC`, comment: `${cl}_常闭触点`, ioType: 'DI' }];
    case 'EMO_NO':
      // 拆分后的 EMO NO 虚拟设备，只生成 NO 点
      return [{ tagName: `${deviceName}_NO`, comment: `${cl}_常开触点`, ioType: 'DI' }];
    case 'LAU':
      return generateLAUPoints(deviceName, config, cl);
    case 'TEST':
      return generateTESTPoints(deviceName, cl);
    case 'SEI':
      return generateSEIPoints(deviceName, config, cl);
    case 'Gas Cabinet':
    case 'GC':
    case 'GR':
    case 'BSGS':
    case 'BSGR':
      return generateGasCabinetPoints(deviceName, config, cl);
    case 'VDB':
    case 'VMB':
    case 'VDP':
    case 'VMP':
      return generateValveDevicePoints(deviceName, config, cl);
    case 'VG':
      return generateVGPoints(deviceName, cl);
    case 'Heater':
      return generateHeaterPoints(deviceName, cl);
    case 'PT':
      return generatePTPoints(deviceName, cl);
    case 'CO2':
      return generateCO2Points(deviceName, cl);
    case 'SCR':
      return generateSCRPoints(deviceName, cl);
    case 'EEF':
      return generateEEFPoints(deviceName, config, cl);
    case 'PA':
      return generatePAPoints(deviceName, cl);
    case 'ACS':
      return generateACSPoints(deviceName, cl);
    case 'FM':
      return generateFMPoints(deviceName, cl);
    default:
      return [];
  }
}
