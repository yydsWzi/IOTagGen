export const GE_COMMUNICATION_SHEET_KEYWORDS = ['GC', 'GR', 'BSGS', 'BSGR', 'VDB', 'VMB', 'VDP', 'VMP'] as const;

export function isGECommunicationSheetName(sheetName: string): boolean {
  const normalized = sheetName.trim().toUpperCase();
  return GE_COMMUNICATION_SHEET_KEYWORDS.some((keyword) => normalized.includes(keyword));
}
