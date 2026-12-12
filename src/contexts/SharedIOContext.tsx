import { createContext, useCallback, useContext, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import * as XLSX from 'xlsx-js-style';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../components/BusyInteractionGuard';
import { parseIODetails } from '../export/tools/IODetailParser';
import { restoreImportedStrikethrough } from '../export/tools/ExcelCellUtils';
import { defaultReserveSettings, type ReserveSettings } from '../export/tools/IOReserve';

interface SharedIOSource extends ReturnType<typeof parseIODetails> {
  file: File;
  workbook: XLSX.WorkBook;
}

interface SharedIOValue {
  source: SharedIOSource | null;
  busy: boolean;
  error: string;
  importIO: (file: File) => Promise<void>;
  clearIO: () => void;
  reserveSettings: ReserveSettings;
  setReserveSettings: (settings: ReserveSettings) => void;
}

const SharedIOContext = createContext<SharedIOValue | null>(null);

export function SharedIOProvider({ children }: { children: ReactNode }) {
  const [source, setSource] = useState<SharedIOSource | null>(null);
  const [reserveSettings, setReserveSettings] = useState(defaultReserveSettings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reading = useRef(false);

  const importIO = useCallback(async (file: File) => {
    if (reading.current) return;
    reading.current = true;
    setBusy(true);
    setError('');
    try {
      await waitForBusyGuardPaint();
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(workbook);
      setSource({ file, workbook, ...parseIODetails(workbook) });
    } catch (cause) {
      setError(`无法导入 ${file.name}：${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      reading.current = false;
      setBusy(false);
    }
  }, []);

  const clearIO = useCallback(() => {
    if (reading.current) return;
    setSource(null);
    setError('');
  }, []);

  return (
    <SharedIOContext.Provider value={{ source, busy, error, importIO, clearIO, reserveSettings, setReserveSettings }}>
      <BusyInteractionGuard active={busy} />
      {children}
    </SharedIOContext.Provider>
  );
}

export function useSharedIO() {
  const value = useContext(SharedIOContext);
  if (!value) throw new Error('useSharedIO 必须在 SharedIOProvider 内使用');
  return value;
}
