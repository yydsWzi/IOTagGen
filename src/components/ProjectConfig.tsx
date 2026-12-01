import { FileText } from 'lucide-react';
import { useConfigStore } from '../store/configStore';

export const ProjectConfig = () => {
  const { projectInfo, setProjectInfoName, configs } = useConfigStore();
  const { projectName } = projectInfo;

  return (
    <div className="bg-gray-800 rounded-lg p-4">
      <div className="flex items-center gap-2 mb-4">
        <FileText className="w-5 h-5 text-orange-400" />
        <h3 className="text-white font-semibold">项目信息</h3>
        <span className="text-xs text-gray-500 ml-auto">
          共 {configs.length} 套PLC
        </span>
      </div>
      <div className="space-y-3">
        <div>
          <label className="flex items-center gap-2 text-gray-400 text-sm mb-1">
            <FileText className="w-4 h-4" />
            项目名称
          </label>
          <input
            type="text"
            value={projectName}
            onChange={(e) => setProjectInfoName(e.target.value)}
            className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-orange-500 transition-colors"
            placeholder="输入项目名称"
          />
        </div>
      </div>
    </div>
  );
};