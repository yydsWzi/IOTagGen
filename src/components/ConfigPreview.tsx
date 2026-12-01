import React, { useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import { Eye } from 'lucide-react';
import { useConfigStore } from '../store/configStore';
import { isCommunicationModule, type PLCConfig } from '../types';
import { formatConfigPlcTitle, getCommunicationCellValue, getStationCommunication } from '../export/tools/StationCommunication';

export interface ConfigPreviewRef {
  scrollToCabinet: (plcId: string, cabinetIndex: number) => void;
}

const ConfigPreview = forwardRef<ConfigPreviewRef>((_, ref) => {
  const { configs, activeConfigId } = useConfigStore();
  const previewRef = useRef<HTMLDivElement>(null);

  useImperativeHandle(ref, () => ({
    scrollToCabinet: (plcId: string, cabinetIndex: number) => {
      if (!previewRef.current) return;
      
      const plcContainer = previewRef.current.querySelector(`[data-plc-id="${plcId}"]`);
      if (plcContainer) {
        const cabinetElement = plcContainer.querySelector(`[data-cabinet-index="${cabinetIndex}"]`);
        if (cabinetElement) {
          const previewElement = previewRef.current;
          const elementTop = cabinetElement.getBoundingClientRect().top;
          const previewTop = previewElement.getBoundingClientRect().top;
          const offset = elementTop - previewTop;
          
          previewElement.scrollTop = previewElement.scrollTop + offset - previewElement.clientHeight / 2;
          
          cabinetElement.classList.add('ring-2', 'ring-orange-500');
          setTimeout(() => {
            cabinetElement.classList.remove('ring-2', 'ring-orange-500');
          }, 2000);
        }
      }
    }
  }));

  useEffect(() => {
    const scrollToPLC = () => {
      if (!previewRef.current) return;

      const activePLC = configs.find(c => c.id === activeConfigId);
      if (!activePLC) return;

      let targetCabinetIndex = 0;
      if (activePLC.cabinets.length > 0) {
        const firstCabinet = activePLC.cabinets[0];
        if (firstCabinet.isCPUOnly && activePLC.cabinets.length > 1) {
          targetCabinetIndex = 1;
        }
      }

      const plcContainer = previewRef.current.querySelector(`[data-plc-id="${activeConfigId}"]`);
      if (plcContainer) {
        const cabinetElement = plcContainer.querySelector(`[data-cabinet-index="${targetCabinetIndex}"]`);
        if (cabinetElement) {
          const previewElement = previewRef.current;
          const elementTop = cabinetElement.getBoundingClientRect().top;
          const previewTop = previewElement.getBoundingClientRect().top;
          const offset = elementTop - previewTop;
          
          previewElement.scrollTop = previewElement.scrollTop + offset - previewElement.clientHeight / 2;
        }
      }
    };

    const timer = setTimeout(scrollToPLC, 100);
    return () => clearTimeout(timer);
  }, [activeConfigId, configs]);

  const headerRowStyle = {
    backgroundColor: '#4A4A4A',
    color: '#FFFFFF',
    fontWeight: 'bold' as const,
    fontSize: '11px',
    textAlign: 'center' as const,
    border: '1px solid #000000',
    minWidth: '100px',
    padding: '4px 8px',
    boxSizing: 'border-box' as const,
  };

  const titleStyle = {
    backgroundColor: '#1E4D8C',
    color: '#FFFFFF',
    fontWeight: 'bold' as const,
    fontSize: '11px',
    textAlign: 'center' as const,
    border: '1px solid #000000',
    minWidth: '100px',
    padding: '4px 8px',
    boxSizing: 'border-box' as const,
  };

  const locationStyle = {
    backgroundColor: '#C0C0C0',
    color: '#333333',
    fontWeight: 'normal' as const,
    fontSize: '11px',
    textAlign: 'left' as const,
    border: '1px solid #000000',
    minWidth: '100px',
    padding: '4px 8px',
    boxSizing: 'border-box' as const,
  };

  const headerCellStyle = {
    backgroundColor: '#D9E1F2',
    color: '#000000',
    fontWeight: 'bold' as const,
    fontSize: '10px',
    textAlign: 'center' as const,
    border: '1px solid #000000',
    minWidth: '100px',
    padding: '4px 8px',
    boxSizing: 'border-box' as const,
  };

  const slotNoDataStyle = {
    backgroundColor: '#C0C0C0',
    color: '#333333',
    fontWeight: 'normal' as const,
    fontSize: '10px',
    textAlign: 'center' as const,
    border: '1px solid #000000',
    minWidth: '60px',
    padding: '4px 8px',
    boxSizing: 'border-box' as const,
  };

  const addressDataStyle = {
    backgroundColor: '#EDF2F7',
    color: '#000000',
    fontWeight: 'normal' as const,
    fontSize: '10px',
    textAlign: 'center' as const,
    borderLeft: '1px solid #000000',
    borderRight: '1px solid #000000',
    borderTop: 'none' as const,
    borderBottom: 'none' as const,
    minWidth: '60px',
    padding: '4px 8px',
    boxSizing: 'border-box' as const,
  };

  const endAddressDataStyle = {
    ...addressDataStyle,
    borderBottom: '1px solid #000000',
  };

  const newPotentialGroupStyle = {
    backgroundColor: '#90EE90',
    color: '#000000',
    fontWeight: 'normal' as const,
    fontSize: '10px',
    textAlign: 'center' as const,
    borderLeft: '1px solid #000000',
    borderRight: '1px solid #000000',
    borderBottom: '1px solid #000000',
    minWidth: '60px',
    padding: '4px 8px',
    boxSizing: 'border-box' as const,
  };

  const getModuleStyle = (moduleType: string | undefined, isEndRow: boolean = false) => {
    if (!moduleType) {
      return isEndRow ? endAddressDataStyle : addressDataStyle;
    }
    let bgColor = '#EDF2F7';
    if (isCommunicationModule(moduleType) || moduleType.startsWith('IM-')) {
      bgColor = '#D2691E';
    } else if (moduleType.startsWith('DI-')) {
      bgColor = '#FFA500';
    } else if (moduleType.startsWith('DO-')) {
      bgColor = '#ADD8E6';
    } else if (moduleType.startsWith('AI-')) {
      bgColor = '#DFD0E8';
    } else if (moduleType.startsWith('AO-')) {
      bgColor = '#8BA88B';
    }
    return {
      backgroundColor: bgColor,
      color: '#000000',
      fontWeight: 'normal' as const,
      fontSize: '10px',
      textAlign: 'center' as const,
      borderLeft: '1px solid #000000',
      borderRight: '1px solid #000000',
      borderTop: 'none' as const,
      borderBottom: isEndRow ? '1px solid #000000' : 'none' as const,
      minWidth: '60px',
      padding: '4px 8px',
      boxSizing: 'border-box' as const,
    };
  };

  const noBorderStyle = {
    border: 'none' as const,
    minWidth: '60px',
    padding: '4px 8px',
    boxSizing: 'border-box' as const,
  };

  const getDisplaySlotNumber = (slot: any) => {
    return String(slot.slotNumber);
  };

  const getDisplayModuleType = (station: any, slot: any) => {
    if (isCommunicationModule(slot.moduleType)) {
      return slot.moduleType;
    }
    const moduleBaseType = slot.moduleType;
    const index = station.slots.indexOf(slot);
    const count = station.slots.slice(0, index + 1).filter((s: any) => {
      return !isCommunicationModule(s.moduleType) && s.moduleType === moduleBaseType;
    }).length;
    return `${moduleBaseType}-${String(count).padStart(2, '0')}`;
  };

  const generatePreviewDataForPLC = (plcConfig: PLCConfig) => {
    const { cabinets, plcModel, plcType, addressStrategy } = plcConfig;
    const isET200SPHA = plcConfig.slaveType === 'ET200SP-HA' || addressStrategy === 'et200sp-ha';
    const communication = getStationCommunication(plcConfig);
    
    const filteredCabinets = cabinets.filter((c: any) => !c.isCPUOnly);
    
    const maxSlots = filteredCabinets.length > 0
      ? Math.max(...filteredCabinets.map((c: any) => c.stations.length > 0 ? Math.max(...c.stations.map((s: any) => s.slots.length)) : 0))
      : 0;

    let totalRows = 0;
    filteredCabinets.forEach((cabinet: any) => {
      totalRows += 1;
      cabinet.stations.forEach(() => {
        totalRows += 6;
      });
    });

    const data: { value: string; cabinetName?: string; isHeader?: boolean; headerType?: string; moduleType?: string; isNewPotentialGroup?: boolean; isEndRow?: boolean; stationSlotCount?: number; isCommunicationCell?: boolean }[][] = [];
    for (let i = 0; i < totalRows; i++) {
      data.push([]);
    }

    let currentRow = 0;
    const cabinetInfo: { row: number; rows: number; name: string; maxSlots: number; originalIndex: number }[] = [];
    let plcStationCounter = 0;
    
    filteredCabinets.forEach((cabinet: any, filteredIndex: number) => {
      const originalIndex = cabinets.indexOf(cabinet);
      const cabinetMaxSlots = cabinet.stations.length > 0 ? Math.max(...cabinet.stations.map((s: any) => s.slots.length)) : 0;
      const cabinetRows = 1 + cabinet.stations.length * 6;
      cabinetInfo.push({ row: currentRow, rows: cabinetRows, name: cabinet.name, maxSlots: cabinetMaxSlots, originalIndex });
      
      data[currentRow] = [{ value: cabinet.name, cabinetName: cabinet.name }, { value: `位置：${cabinet.location}` }];
      for (let i = 2; i < maxSlots + 2; i++) {
        data[currentRow].push({ value: '' });
      }
      currentRow++;

      cabinet.stations.forEach((station: PLCConfig['cabinets'][number]['stations'][number]) => {
        plcStationCounter++;
        const stationSlotCount = station.slots.length;
        data[currentRow] = [{ value: '' }, { value: `Station#${plcStationCounter}`, isHeader: true, headerType: 'station', stationSlotCount }];
        for (let i = 2; i < maxSlots + 2; i++) {
          data[currentRow].push({ value: '', stationSlotCount });
        }
        currentRow++;

        data[currentRow] = [{ value: '' }, { value: 'Slot NO.', isHeader: true, headerType: 'slot', stationSlotCount }];
        station.slots.forEach((slot: any, slotIndex: number) => {
          data[currentRow].push({ value: getDisplaySlotNumber(slot) });
        });
        for (let i = 2 + stationSlotCount; i < maxSlots + 2; i++) {
          data[currentRow].push({ value: '', stationSlotCount });
        }
        currentRow++;

        data[currentRow] = [{ value: '' }, { value: 'start address', isHeader: true, headerType: 'address', stationSlotCount }];
        station.slots.forEach((slot: any, slotIndex: number) => {
          const isNewPotentialGroup = plcType === 'siemens' && slot.newPotentialGroup && !isCommunicationModule(slot.moduleType);
          let addressValue = plcType === 'ab' ? '' : (isCommunicationModule(slot.moduleType) ? '--' : String(slot.startAddress));
          
          if (isET200SPHA && (slot.moduleType === 'DO' || slot.moduleType === 'AO')) {
            addressValue = isCommunicationModule(slot.moduleType) ? '--' : `${slot.startAddress}/${slot.iStartAddress}`;
          }
          
          data[currentRow].push({ 
            value: addressValue, 
            isNewPotentialGroup 
          });
        });
        for (let i = 2 + stationSlotCount; i < maxSlots + 2; i++) {
          data[currentRow].push({ value: '', stationSlotCount });
        }
        currentRow++;

        data[currentRow] = [{ value: '' }, { value: 'Module Type', isHeader: true, headerType: 'module', stationSlotCount }];
        station.slots.forEach((slot: any, slotIndex: number) => {
          const moduleType = getDisplayModuleType(station, slot);
          data[currentRow].push({ value: moduleType, moduleType });
        });
        for (let i = 2 + stationSlotCount; i < maxSlots + 2; i++) {
          data[currentRow].push({ value: '', stationSlotCount });
        }
        currentRow++;

        data[currentRow] = [{ value: '' }, { value: 'end address', isHeader: true, headerType: 'endAddress', stationSlotCount }];
        station.slots.forEach((slot: any, slotIndex: number) => {
          const isNewPotentialGroup = plcType === 'siemens' && slot.newPotentialGroup && !isCommunicationModule(slot.moduleType);
          let addressValue = plcType === 'ab' ? '' : (isCommunicationModule(slot.moduleType) ? '--' : String(slot.endAddress));
          
          if (isET200SPHA && (slot.moduleType === 'DO' || slot.moduleType === 'AO')) {
            // DO地址I区结束 = Q区起始地址 + 点数 / 8 - 1
            // DO地址Q区结束 = I区起始地址 + 点数 / 8 - 1
            // AO地址I区结束 = I区起始地址（无偏移）
            // AO地址Q区结束 = Q区起始地址 + 点数 * 2 - 1
            addressValue = isCommunicationModule(slot.moduleType) ? '--' : `${slot.endAddress}/${slot.iEndAddress}`;
          }
          
          data[currentRow].push({ 
            value: addressValue, 
            isNewPotentialGroup,
            isEndRow: true
          });
        });
        for (let i = 2 + stationSlotCount; i < maxSlots + 2; i++) {
          data[currentRow].push({ value: '', stationSlotCount });
        }
        currentRow++;

        const hasAdapter = station.slots.some((slot) => isCommunicationModule(slot.moduleType));
        data[currentRow] = [{ value: '' }, { value: hasAdapter ? communication.spec.row : '', isHeader: hasAdapter }];
        for (const slot of station.slots) {
          const isCommunicationCell = isCommunicationModule(slot.moduleType);
          data[currentRow].push({ value: isCommunicationCell ? String(getCommunicationCellValue(slot, communication)) : '', isCommunicationCell });
        }
        for (let i = station.slots.length + 2; i < maxSlots + 2; i++) {
          data[currentRow].push({ value: '' });
        }
        currentRow++;
      });
    });

    return { data, maxSlots, cabinetInfo, title: formatConfigPlcTitle(plcConfig), plcType };
  };

  const plcData = configs.map((plc) => {
    const result = generatePreviewDataForPLC(plc);
    return { ...result, plcId: plc.id, plcIndex: configs.indexOf(plc), cabinets: plc.cabinets };
  });

  const maxSlots = Math.max(...plcData.map(p => p.maxSlots), 0);
  const maxCols = maxSlots + 2;
  
  const totalStations = configs.reduce((acc, plc) => acc + plc.cabinets.reduce((cabAcc, cab) => cabAcc + (cab.isCPUOnly ? 0 : cab.stations.length), 0), 0);
  const totalRows = plcData.reduce((acc, plc) => acc + plc.data.length + 6, 0);
  const totalCabinets = configs.reduce((acc, plc) => acc + plc.cabinets.filter(c => !c.isCPUOnly).length, 0);

  return (
    <div className="bg-gray-800 rounded-lg p-4">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Eye className="w-5 h-5 text-orange-400" />
          <h3 className="text-white font-semibold">Config预览</h3>
        </div>
        <span className="text-gray-400 text-sm">
          {configs.length}套PLC | {totalCabinets}个盘柜 | {totalStations}个站点 | {totalRows}行
        </span>
      </div>

      {configs.length === 0 || configs.every(plc => plc.cabinets.filter((c: any) => !c.isCPUOnly).length === 0) ? (
        <div className="text-center py-8 text-gray-500">
          <Eye className="w-12 h-12 mx-auto mb-3 opacity-50" />
          <p>请先添加PLC和盘柜以预览Config表格</p>
        </div>
      ) : (
        <div ref={previewRef} className="overflow-auto max-h-96 bg-white p-4 rounded-lg border">
          <table className="min-w-full border-collapse" style={{ tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: '100px' }} />
              <col style={{ width: '100px' }} />
              {Array.from({ length: maxSlots }).map((_, i) => (
                <col key={i} style={{ width: '60px' }} />
              ))}
            </colgroup>
            {plcData.map((plc, plcIndex) => (
              <React.Fragment key={plc.plcId}>
                <tbody>
                  <tr>
                    <td style={headerRowStyle}>NAME</td>
                    <td style={{ ...headerRowStyle, textAlign: 'left' as const }} colSpan={plc.maxSlots + 1}>
                      {plc.title}
                    </td>
                  </tr>
                </tbody>
                <tbody data-plc-id={plc.plcId}>
                  {plc.data.map((row, rowIndex) => {
                    const cabinetInfoItem = plc.cabinetInfo.find((c: any) => rowIndex >= c.row && rowIndex < c.row + c.rows);
                    const isFirstRowOfCabinet = plc.cabinetInfo.some((c: any) => c.row === rowIndex);
                    const stationSlotCount = row[1]?.stationSlotCount;
                    
                    return (
                      <tr key={`${plc.plcId}-${rowIndex}`}>
                        {row.map((cell, colIndex) => {
                          if (colIndex === 0) {
                            if (isFirstRowOfCabinet && cabinetInfoItem) {
                              return (
                                <td
                                  key={colIndex}
                                  data-cabinet-index={cabinetInfoItem.originalIndex}
                                  style={{
                                    ...titleStyle,
                                    textAlign: 'center' as const,
                                    verticalAlign: 'middle' as const,
                                  }}
                                  rowSpan={cabinetInfoItem.rows}
                                >
                                  {cell.value}
                                </td>
                              );
                            }
                            if (!isFirstRowOfCabinet) {
                              return null;
                            }
                          }

                          if (isFirstRowOfCabinet && colIndex === 1) {
                            const cabinetMaxSlots = cabinetInfoItem ? cabinetInfoItem.maxSlots : plc.maxSlots;
                            return (
                              <td
                                key={colIndex}
                                style={{
                                  ...locationStyle,
                                  textAlign: 'left' as const,
                                }}
                                colSpan={cabinetMaxSlots + 1}
                              >
                                {cell.value}
                              </td>
                            );
                          }

                          if (cell.isHeader) {
                            return (
                              <td key={colIndex} style={headerCellStyle}>
                                {cell.value}
                              </td>
                            );
                          }

                          if (colIndex === 1 && rowIndex > 0 && !cell.isHeader) {
                            return (
                              <td key={colIndex} style={noBorderStyle}>
                                {cell.value}
                              </td>
                            );
                          }

                          if (colIndex >= 2) {
                            if (cell.isCommunicationCell) return <td key={colIndex} style={addressDataStyle}>{cell.value}</td>;
                            const slotIndex = colIndex - 2;
                            const isBeyondStationSlots = stationSlotCount !== undefined && slotIndex >= stationSlotCount;
                            
                            if (isBeyondStationSlots) {
                              return null;
                            }

                            if (rowIndex > 0 && !plc.cabinetInfo.some((c: any) => c.row === rowIndex - 1)) {
                              const prevRow = rowIndex > 0 ? plc.data[rowIndex - 1] : null;
                              const isSlotNoRow = prevRow && prevRow[1]?.value?.startsWith('Station#');
                              
                              if (isSlotNoRow) {
                                return (
                                  <td key={colIndex} style={slotNoDataStyle}>
                                    {cell.value}
                                  </td>
                                );
                              }

                              const isAddressRow = prevRow && prevRow[1]?.value === 'Slot NO.';
                              const isModuleRow = prevRow && prevRow[1]?.value === 'start address';
                              const isEndAddressRow = prevRow && prevRow[1]?.value === 'Module Type';

                              if (isAddressRow) {
                                if (cell.isNewPotentialGroup) {
                                  return (
                                    <td key={colIndex} style={{ ...newPotentialGroupStyle, borderBottom: 'none' as const }}>
                                      {cell.value}
                                    </td>
                                  );
                                }
                                return (
                                  <td key={colIndex} style={addressDataStyle}>
                                    {cell.value}
                                  </td>
                                );
                              }

                              if (isModuleRow) {
                                return (
                                  <td key={colIndex} style={getModuleStyle(cell.moduleType)}>
                                    {cell.value}
                                  </td>
                                );
                              }

                              if (isEndAddressRow) {
                                if (cell.isNewPotentialGroup) {
                                  return (
                                    <td key={colIndex} style={newPotentialGroupStyle}>
                                      {cell.value}
                                    </td>
                                  );
                                }
                                return (
                                  <td key={colIndex} style={getModuleStyle(cell.moduleType, true)}>
                                    {cell.value}
                                  </td>
                                );
                              }
                            }

                            return (
                              <td key={colIndex} style={noBorderStyle}>
                                {cell.value}
                              </td>
                            );
                          }

                          return (
                            <td key={colIndex} style={noBorderStyle}>
                              {cell.value}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
                {plcIndex < plcData.length - 1 && (
                  <tbody>
                    {Array.from({ length: 5 }).map((_, i) => (
                      <tr key={`separator-${plcIndex}-${i}`}>
                        <td style={{ padding: '10px 0' }} colSpan={maxCols}></td>
                      </tr>
                    ))}
                  </tbody>
                )}
              </React.Fragment>
            ))}
          </table>
        </div>
      )}
    </div>
  );
});

export default ConfigPreview;
