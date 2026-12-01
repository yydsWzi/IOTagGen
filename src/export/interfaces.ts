import type { WorkBook, WorkSheet } from 'xlsx-js-style';
import type { PLCConfig } from '../types';

export interface SheetConfig {
  appConfig: PLCConfig;
  workbook: WorkBook;
  plcIndex?: number;
  totalPLCs?: number;
}

export interface GeneratedSheet {
  name: string;
  sheet: WorkSheet;
}

export interface SheetGenerator {
  getName(): string;
  generate(config: SheetConfig): GeneratedSheet;
}
