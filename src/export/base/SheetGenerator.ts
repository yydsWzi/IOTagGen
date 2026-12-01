import type { SheetConfig, GeneratedSheet } from '../interfaces';

export abstract class BaseSheetGenerator {
  protected name: string;

  constructor(name: string) {
    this.name = name;
  }

  getName(): string {
    return this.name;
  }

  abstract generate(config: SheetConfig): GeneratedSheet;
}
