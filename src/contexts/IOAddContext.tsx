import React, { createContext, useContext, useState, useCallback } from 'react';
import type {
  OccupiedRowMap,
  IOSheetValidation,
  ExistingSheetData,
  CabinetPointUsage,
} from '../export/tools/IOSheetParser';
import type { ImportedDevice } from '../export';
import type { CabinetModulePlan } from '../export/tools/ModuleConfigGenerator';
import type { ParsedConfigFromSheet } from '../export/tools/IOSheetParser';

export interface ParseOldIOResult {
  occupiedMap: OccupiedRowMap;
  existingData: ExistingSheetData;
  validation: IOSheetValidation;
  pointUsage: CabinetPointUsage;
  allCabinetNames: string[];
  parsedConfig: ParsedConfigFromSheet | null;
}

interface IOAddContextState {
  baseIOSheet: File | null;
  occupiedMap: OccupiedRowMap | null;
  existingData: ExistingSheetData | null;
  validation: IOSheetValidation | null;
  pointUsage: CabinetPointUsage | null;
  allCabinetNames: string[];
  parsedConfig: ParsedConfigFromSheet | null;
  importedDevices: ImportedDevice[];
  preview: CabinetModulePlan[] | null;
  moduleGenerated: boolean;
  isParsing: boolean;
}

interface IOAddContextValue extends IOAddContextState {
  setParsing: (value: boolean) => void;
  setParseResult: (result: ParseOldIOResult, file: File) => void;
  setImportedDevices: (devices: ImportedDevice[]) => void;
  setPreview: (preview: CabinetModulePlan[] | null) => void;
  setModuleGenerated: (generated: boolean) => void;
  clearAll: () => void;
}

const IOAddContext = createContext<IOAddContextValue | null>(null);

export const IOAddProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<IOAddContextState>({
    baseIOSheet: null,
    occupiedMap: null,
    existingData: null,
    validation: null,
    pointUsage: null,
    allCabinetNames: [],
    parsedConfig: null,
    importedDevices: [],
    preview: null,
    moduleGenerated: false,
    isParsing: false,
  });

  const setParsing = useCallback((value: boolean) => {
    setState((prev) => ({ ...prev, isParsing: value }));
  }, []);

  const setParseResult = useCallback((result: ParseOldIOResult, file: File) => {
    setState((prev) => ({
      ...prev,
      baseIOSheet: file,
      occupiedMap: result.occupiedMap,
      existingData: result.existingData,
      validation: result.validation,
      pointUsage: result.pointUsage,
      allCabinetNames: result.allCabinetNames,
      parsedConfig: result.parsedConfig,
      importedDevices: [],
      preview: null,
      moduleGenerated: false,
    }));
  }, []);

  const setImportedDevices = useCallback((devices: ImportedDevice[]) => {
    setState((prev) => ({
      ...prev,
      importedDevices: devices,
      // 设备导入发生在模块配置生成之后时，不应要求用户重复生成配置。
      preview: prev.moduleGenerated ? prev.preview : null,
      moduleGenerated: prev.moduleGenerated,
    }));
  }, []);

  const setPreview = useCallback((preview: CabinetModulePlan[] | null) => {
    setState((prev) => ({ ...prev, preview }));
  }, []);

  const setModuleGenerated = useCallback((generated: boolean) => {
    setState((prev) => ({ ...prev, moduleGenerated: generated }));
  }, []);

  const clearAll = useCallback(() => {
    setState({
      baseIOSheet: null,
      occupiedMap: null,
      existingData: null,
      validation: null,
      pointUsage: null,
      allCabinetNames: [],
      parsedConfig: null,
      importedDevices: [],
      preview: null,
      moduleGenerated: false,
      isParsing: false,
    });
  }, []);

  return (
    <IOAddContext.Provider
      value={{
        ...state,
        setParsing,
        setParseResult,
        setImportedDevices,
        setPreview,
        setModuleGenerated,
        clearAll,
      }}
    >
      {children}
    </IOAddContext.Provider>
  );
};

export const useIOAddContext = () => {
  const context = useContext(IOAddContext);
  if (!context) {
    throw new Error('useIOAddContext 必须在 IOAddProvider 内使用');
  }
  return context;
};
