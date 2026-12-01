import { useRef } from 'react';
import { PLCTypeSelector } from '../components/PLCTypeSelector';
import { ProjectConfig } from '../components/ProjectConfig';
import { CabinetPanel } from '../components/CabinetPanel';
import { ParameterConfig } from '../components/ParameterConfig';
import ConfigPreview, { ConfigPreviewRef } from '../components/ConfigPreview';

export const ConfigPage = () => {
  const configPreviewRef = useRef<ConfigPreviewRef>(null);

  const handleScrollToCabinet = (plcId: string, cabinetIndex: number) => {
    configPreviewRef.current?.scrollToCabinet(plcId, cabinetIndex);
  };

  return (
    <div className="min-h-full bg-gray-900 p-6">
      <div className="flex flex-col min-h-full">
        <div className="mb-6">
          <h1 className="text-xl font-bold text-white">模块配置</h1>
          <p className="text-gray-400 text-sm">可视化配置多套PLC盘柜、站点和模块信息</p>
        </div>

        <div className="flex-1 flex gap-6">
          <div className="flex-shrink-0 w-80 space-y-6">
            <ProjectConfig />
            <PLCTypeSelector />
            <ParameterConfig />
          </div>

          <div className="flex-1 space-y-6 min-w-0">
            <CabinetPanel onScrollToCabinet={handleScrollToCabinet} />
            <ConfigPreview ref={configPreviewRef} />
          </div>
        </div>
      </div>
    </div>
  );
};