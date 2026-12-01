export interface TerminalData {
  raw: string;
  processed: string;
  isValid: boolean;
  error?: string;
  column: string;
  rowIndex: number;
}

export interface TerminalGroup {
  twentyFourV: string;
  zeroV: string;
  pairNumber: number;
}

export type PLCType = 'siemens' | 'ab';
export type SlaveType = '1756' | '1794' | 'ET200SP' | 'ET200SP-HA' | 'ET200M';
export type IOType = 'DI' | 'DO' | 'AI' | 'AO';

export const TERMINAL_RULES = `
===== 端子命名规则 =====

一、基础命名规则:
   - 24V供电端子表示为: X[x]:[y]:24V
     * [x]为24V供电端子排编号，必须为偶数
     * [y]为端子排的点位编号，取值范围为1-10，超出需使用新的一组

   - 对应0V端子表示为: X[x+1]:[y]:0V
     * [x+1]为0V供电端子排编号，必须为奇数
     * [y]为端子排的点位编号，允许超过10（同一模块使用多个0V时）

   - 关键规则：当24V使用新的一组时，0V也必须使用对应的新的一组
     * 例如：24V从X2换到X4时，对应的0V从X3换到X5
     * 但单独的0V点位超过10不需要换组

二、AB PLC规则：

   1. 1756从站：
      DI：X2:1:24V X2:2:24V依次后排（一个模块一个，模块不需要24V供电）
          对应X3:1:0V X3:2:0V（模块共0V，每个点位24V馈入）（一个模块一个）

      DO：X4:1:24V X4:2:24V依次后排（一个模块一个，为模块供电）
          对应X5:1:0V X5:3:0V（模块24V-0V有源可带载，输出继电器额外占用0V）
          * 0V点位计算：模块本身一个 + 每32点占用一个
          * 示例：32点模块占用2个0V（X5:1:0V, X5:2:0V），下一个模块从X5:3:0V开始

      AI：X6:1:24V X6:2:24V依次后排（一个模块一个，模块不需要24V供电）
          对应X7:1:0V X7:3:0V（模块共0V,每个点位额外使用24V供电）
          * 每个模块占用2个0V

      AO：不需要额外24V供电

   2. 1794从站：
      DI：X2:2:24V X2:4:24V依次后排（一个模块两个，奇数为模块用，偶数为端子用）
          对应X3:1:0V X3:2:0V（模块共0V，每个点位24V馈入）（一个模块一个）

      DO：X4:1:24V X4:2:24V依次后排（一个模块一个，为模块供电）
          对应X5:1:0V X5:3:0V（模块24V-0V有源可带载，输出继电器额外占用0V）
          * 0V点位计算：模块本身一个 + 每32点占用一个

      AI：X6:2:24V X6:4:24V依次后排（一个模块两个，奇数为模块用，偶数为端子用）
          对应X7:1:0V X7:3:0V（模块共0V,每个点位额外使用24V供电）
          * 每个模块占用2个0V

      AO：不需要额外24V供电

三、西门子PLC规则：

   1. ET200SP (HA)从站：（所有勾选新点位组的模块额外占用一组24V供电）
      DI：X2:1:24V X2:2:24V依次后排（一个模块一个，如果勾选新电位组，则先分配给模块一个，再分配给端子一个）
          无0V占用

      DO：X4:1:24V X4:2:24V依次后排（如果勾选新电位组，则分配给模块一个，否则不占用24V）
          对应X5:1:0V X5:2:0V（模块24V-0V有源可带载，输出继电器额外占用0V，一个模块一个，如果勾选新电位组，则先分配给模块一个，再分配给继电器端子一个）

      AI：X6:1:24V X6:2:24V依次后排（一个模块一个，如果勾选新电位组，则先分配给模块一个，再分配给端子一个）
          对应X7:1:0V X7:2:0V（每个点位额外使用24V供电）

      AO：不需要额外24V供电

   2. ET200M(300)从站：
      与ET200SP (HA)从站规则相同，但所有模块默认勾选新电位组

四、扩展规则：
   - 允许0V端子点位超过10
   - 当24V使用新的一组时，0V也必须使用对应的新的一组

五、模块类型起始端子组：
   - DI模块: X2: 开始
   - DO模块: X4: 开始
   - AI模块: X6: 开始
   - AO模块: 无24V占用

===== 供电逻辑关系 =====

1. X[x]:[y]:24V与X[x+1]:[y]:0V为对应IO模块的主供电
2. X[x]:[y+1]:24V与X[x+1]:[y+1]:0V为对应IO模块的外引端子排供电
3. 不同类型模块需使用独立的24V端子排组

===== 应用范围与限制 =====

1. 仅对E列、F列、G列中的数据应用此工具
2. 端子排编号[x]必须为偶数，点位编号[y]可超过10
3. 端子组分配采用全局管理，确保不重复、不冲突
`;

interface TerminalStrategy {
  generate24V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean): string;
  generate0V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean, moduleSize: number): string;
}

class AB1756Strategy implements TerminalStrategy {
  // 24V点位：超10换组，0V点位：允许超10，但组号与24V联动
  private diGroup = 0;
  private di24VIndex = 0;
  private di0VIndex = 0;
  private doGroup = 0;
  private do24VIndex = 0;
  private do0VIndex = 0;
  private aiGroup = 0;
  private ai24VIndex = 0;
  private ai0VIndex = 0;

  generate24V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean): string {
    switch (ioType) {
      case 'DI':
        this.di24VIndex++;
        if (this.di24VIndex > 10) {
          this.diGroup++;
          this.di24VIndex = 1;
        }
        return `X${2 + this.diGroup * 2}:${this.di24VIndex}:24V`;
      case 'DO':
        this.do24VIndex++;
        if (this.do24VIndex > 10) {
          this.doGroup++;
          this.do24VIndex = 1;
        }
        return `X${4 + this.doGroup * 2}:${this.do24VIndex}:24V`;
      case 'AI':
        this.ai24VIndex++;
        if (this.ai24VIndex > 10) {
          this.aiGroup++;
          this.ai24VIndex = 1;
        }
        return `X${6 + this.aiGroup * 2}:${this.ai24VIndex}:24V`;
      default:
        return '';
    }
  }

  generate0V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean, moduleSize: number): string {
    switch (ioType) {
      case 'DI':
        this.di0VIndex++;
        // 0V点位允许超过10，不换组，但组号与24V联动
        return `X${3 + this.diGroup * 2}:${this.di0VIndex}:0V`;
      case 'DO':
        const doZeroVCount = 1 + Math.ceil(moduleSize / 32);
        const doStartIndex = this.do0VIndex + 1;
        this.do0VIndex += doZeroVCount;
        // 0V点位允许超过10，不换组
        return `X${5 + this.doGroup * 2}:${doStartIndex}:0V`;
      case 'AI':
        const aiZeroVCount = 2;
        const aiStartIndex = this.ai0VIndex + 1;
        this.ai0VIndex += aiZeroVCount;
        // 0V点位允许超过10，不换组
        return `X${7 + this.aiGroup * 2}:${aiStartIndex}:0V`;
      default:
        return '';
    }
  }
}

class AB1794Strategy implements TerminalStrategy {
  private diGroup = 0;
  private di24VIndex = 0;
  private di0VIndex = 0;
  private doGroup = 0;
  private do24VIndex = 0;
  private do0VIndex = 0;
  private aiGroup = 0;
  private ai24VIndex = 0;
  private ai0VIndex = 0;

  generate24V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean): string {
    switch (ioType) {
      case 'DI':
        this.di24VIndex += 2;
        if (this.di24VIndex > 10) {
          this.diGroup++;
          this.di24VIndex = 2;
        }
        return `X${2 + this.diGroup * 2}:${this.di24VIndex}:24V`;
      case 'DO':
        this.do24VIndex++;
        if (this.do24VIndex > 10) {
          this.doGroup++;
          this.do24VIndex = 1;
        }
        return `X${4 + this.doGroup * 2}:${this.do24VIndex}:24V`;
      case 'AI':
        this.ai24VIndex += 2;
        if (this.ai24VIndex > 10) {
          this.aiGroup++;
          this.ai24VIndex = 2;
        }
        return `X${6 + this.aiGroup * 2}:${this.ai24VIndex}:24V`;
      default:
        return '';
    }
  }

  generate0V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean, moduleSize: number): string {
    switch (ioType) {
      case 'DI':
        this.di0VIndex++;
        // 0V点位允许超过10，不换组
        return `X${3 + this.diGroup * 2}:${this.di0VIndex}:0V`;
      case 'DO':
        const doZeroVCount = 1 + Math.ceil(moduleSize / 32);
        const doStartIndex = this.do0VIndex + 1;
        this.do0VIndex += doZeroVCount;
        // 0V点位允许超过10，不换组
        return `X${5 + this.doGroup * 2}:${doStartIndex}:0V`;
      case 'AI':
        const aiZeroVCount = 2;
        const aiStartIndex = this.ai0VIndex + 1;
        this.ai0VIndex += aiZeroVCount;
        // 0V点位允许超过10，不换组
        return `X${7 + this.aiGroup * 2}:${aiStartIndex}:0V`;
      default:
        return '';
    }
  }
}

class SiemensET200SPStrategy implements TerminalStrategy {
  // 24V点位：超10换组，0V点位：允许超10，组号与24V联动
  private diGroup = 0;
  private di24VIndex = 0;
  private doGroup = 0;
  private do24VIndex = 0;
  private do0VIndex = 0;
  private aiGroup = 0;
  private ai24VIndex = 0;
  private ai0VIndex = 0;

  generate24V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean): string {
    switch (ioType) {
      case 'DI':
        this.di24VIndex++;
        if (newPotentialGroup) {
          this.di24VIndex++;
        }
        if (this.di24VIndex > 10) {
          this.diGroup++;
          this.di24VIndex = 1;
        }
        return `X${2 + this.diGroup * 2}:${this.di24VIndex}:24V`;
      case 'DO':
        if (newPotentialGroup) {
          this.do24VIndex++;
          if (this.do24VIndex > 10) {
            this.doGroup++;
            this.do24VIndex = 1;
          }
          return `X${4 + this.doGroup * 2}:${this.do24VIndex}:24V`;
        }
        return '';
      case 'AI':
        this.ai24VIndex++;
        if (newPotentialGroup) {
          this.ai24VIndex++;
        }
        if (this.ai24VIndex > 10) {
          this.aiGroup++;
          this.ai24VIndex = 1;
        }
        return `X${6 + this.aiGroup * 2}:${this.ai24VIndex}:24V`;
      default:
        return '';
    }
  }

  generate0V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean, moduleSize: number): string {
    switch (ioType) {
      case 'DO':
        this.do0VIndex++;
        if (newPotentialGroup) {
          this.do0VIndex++;
        }
        // 0V点位允许超过10，不换组，但组号与24V联动
        return `X${5 + this.doGroup * 2}:${this.do0VIndex}:0V`;
      case 'AI':
        this.ai0VIndex++;
        if (newPotentialGroup) {
          this.ai0VIndex++;
        }
        // 0V点位允许超过10，不换组，但组号与24V联动
        return `X${7 + this.aiGroup * 2}:${this.ai0VIndex}:0V`;
      default:
        return '';
    }
  }
}

class SiemensET200MStrategy extends SiemensET200SPStrategy {
  generate24V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean): string {
    return super.generate24V(ioType, moduleIndex, true);
  }

  generate0V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean, moduleSize: number): string {
    return super.generate0V(ioType, moduleIndex, true, moduleSize);
  }
}

export class TerminalProcessor {
  private strategy: TerminalStrategy;
  private processingHistory: TerminalData[] = [];

  constructor(plcType: PLCType, slaveType: SlaveType) {
    this.strategy = this.createStrategy(plcType, slaveType);
  }

  private createStrategy(plcType: PLCType, slaveType: SlaveType): TerminalStrategy {
    if (plcType === 'ab') {
      if (slaveType === '1756') return new AB1756Strategy();
      if (slaveType === '1794') return new AB1794Strategy();
    } else {
      if (slaveType === 'ET200SP' || slaveType === 'ET200SP-HA') return new SiemensET200SPStrategy();
      if (slaveType === 'ET200M') return new SiemensET200MStrategy();
    }
    return new SiemensET200SPStrategy();
  }

  reset(): void {
    this.processingHistory = [];
  }

  generate24V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean): string {
    return this.strategy.generate24V(ioType, moduleIndex, newPotentialGroup);
  }

  generate0V(ioType: IOType, moduleIndex: number, newPotentialGroup: boolean, moduleSize: number): string {
    return this.strategy.generate0V(ioType, moduleIndex, newPotentialGroup, moduleSize);
  }

  getHistory(): TerminalData[] {
    return [...this.processingHistory];
  }

  getSummary(): {
    totalProcessed: number;
    validCount: number;
    invalidCount: number;
    errors: TerminalData[];
  } {
    const valid = this.processingHistory.filter(d => d.isValid);
    const invalid = this.processingHistory.filter(d => !d.isValid);
    
    return {
      totalProcessed: this.processingHistory.length,
      validCount: valid.length,
      invalidCount: invalid.length,
      errors: invalid,
    };
  }

  validateTerminal(input: string): { isValid: boolean; error?: string } {
    if (!input || typeof input !== 'string') {
      return { isValid: true, error: undefined };
    }

    const t1sPattern = /^T\d+S\d+[XYAB]\d+$/;
    if (t1sPattern.test(input)) {
      return { isValid: true, error: undefined };
    }

    const patterns = [
      /^X(\d+):(\d+):24V$/,
      /^X(\d+):(\d+):0V$/,
      /^X(\d+):(\d+):P$/,
      /^X(\d+):(\d+):N$/,
    ];

    for (const pattern of patterns) {
      const match = input.match(pattern);
      if (match) {
        const x = parseInt(match[1], 10);
        const y = parseInt(match[2], 10);
        
        if (y < 1) {
          return { isValid: false, error: `点位编号${y}超出范围(≥1)` };
        }
        
        const hasSuffix = input.includes('24V') || input.includes('P');
        if (hasSuffix && x % 2 !== 0) {
          return { isValid: false, error: `24V端子排编号${x}应为偶数` };
        }
        
        const hasZeroSuffix = input.includes('0V') || input.includes('N');
        if (hasZeroSuffix && x % 2 === 0) {
          return { isValid: false, error: `0V端子排编号${x}应为奇数` };
        }
        
        return { isValid: true, error: undefined };
      }
    }

    return { isValid: false, error: `格式不符合端子命名规则: ${input}` };
  }

  processTerminal(input: string, column: string, rowIndex: number): TerminalData {
    const validation = this.validateTerminal(input);
    
    const result: TerminalData = {
      raw: input,
      processed: input,
      isValid: validation.isValid,
      error: validation.error,
      column,
      rowIndex,
    };

    this.processingHistory.push(result);
    return result;
  }

  processRow(row: (string | number)[], rowIndex: number): TerminalData[] {
    const results: TerminalData[] = [];
    
    const columns = ['E', 'F', 'G'];
    const indices = [4, 5, 6];
    
    indices.forEach((index, idx) => {
      const value = row[index];
      if (value && typeof value === 'string') {
        const result = this.processTerminal(value, columns[idx], rowIndex);
        results.push(result);
      }
    });
    
    return results;
  }

  getTerminalGroup(pairNumber: number): TerminalGroup {
    const x = 2 + (pairNumber - 1) * 2;
    return {
      twentyFourV: `X${x}:1:24V`,
      zeroV: `X${x + 1}:1:0V`,
      pairNumber,
    };
  }
}