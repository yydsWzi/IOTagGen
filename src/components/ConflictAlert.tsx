/**
 * PLC IO表生成系统 - 地址冲突弹窗组件
 * 
 * ===== 功能说明 =====
 * 自定义弹窗组件，用于显示地址冲突详细信息：
 * - 冲突模块的盘柜名、站点名、模块名
 * - 冲突地址区类型（I区/Q区）
 * - 冲突地址段范围（起始地址~结束地址）
 * 
 * ===== 弹窗特性 =====
 * - 最大宽度4xl（约896px），90vw宽度
 * - 最大高度80vh，内容区域可滚动
 * - 美观的卡片布局，模块A和模块B并排显示
 * - 使用emoji图标、分隔线、颜色区分等增强易读性
 * 
 * ===== Props =====
 * isOpen: boolean - 弹窗是否打开
 * title: string - 弹窗标题
 * conflicts: ConflictInfo[] - 冲突信息数组
 * onClose: () => void - 关闭回调
 * footerText?: string - 底部提示文本（可选）
 */

import { X } from 'lucide-react';

interface ConflictAlertProps {
  isOpen: boolean;
  title: string;
  conflicts: {
    configName?: string;
    cabinetName: string;
    stationName: string;
    slotAName: string;
    slotBName: string;
    rangeAType: string;
    rangeAStart: number;
    rangeAEnd: number;
    rangeBType: string;
    rangeBStart: number;
    rangeBEnd: number;
  }[];
  onClose: () => void;
  footerText?: string;
}

export const ConflictAlert = ({ isOpen, title, conflicts, onClose, footerText }: ConflictAlertProps) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* 背景遮罩 */}
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      
      {/* 弹窗内容 */}
      <div className="relative bg-gray-800 rounded-xl shadow-2xl max-w-4xl w-[90vw] max-h-[80vh] overflow-hidden border border-gray-600">
        {/* 标题栏 */}
        <div className="flex items-center justify-between px-4 py-3 bg-gray-700 border-b border-gray-600">
          <h3 className="text-lg font-semibold text-orange-400 flex items-center gap-2">
            <span>⚠️</span>
            <span>{title}</span>
          </h3>
          <button
            onClick={onClose}
            className="p-1 hover:bg-gray-600 rounded-lg transition-colors"
          >
            <X className="w-5 h-5 text-gray-400" />
          </button>
        </div>
        
        {/* 冲突内容 */}
        <div className="p-4 overflow-y-auto max-h-[calc(80vh-120px)]">
          {conflicts.map((conflict, index) => (
            <div key={index} className="mb-3 bg-gray-750 rounded-lg border border-gray-600 p-3">
              {/* PLC名称（如果有） */}
              {conflict.configName && (
                <div className="text-sm font-medium text-blue-400 mb-2 pb-2 border-b border-gray-600">
                  【PLC: {conflict.configName}】
                </div>
              )}
              
              {/* 冲突信息 */}
              <div className="flex items-start gap-3">
                <div className="text-xs font-bold text-orange-400 bg-orange-400/20 px-2 py-1 rounded">
                  冲突 {index + 1}
                </div>
                
                <div className="flex-1 space-y-1 text-sm">
                  <div className="text-gray-300">
                    <span className="text-gray-500">位置:</span> {conflict.cabinetName} / {conflict.stationName}
                  </div>
                  
                  <div className="flex gap-6">
                    <div className="flex-1">
                      <div className="text-gray-400 text-xs mb-1">模块A</div>
                      <div className="bg-gray-700 rounded px-2 py-1">
                        <div className="text-white font-medium">{conflict.slotAName}</div>
                        <div className="text-xs text-gray-400">
                          {conflict.rangeAType}区 {conflict.rangeAStart} ~ {conflict.rangeAEnd}
                        </div>
                      </div>
                    </div>
                    
                    <div className="flex-1">
                      <div className="text-gray-400 text-xs mb-1">模块B</div>
                      <div className="bg-gray-700 rounded px-2 py-1">
                        <div className="text-white font-medium">{conflict.slotBName}</div>
                        <div className="text-xs text-gray-400">
                          {conflict.rangeBType}区 {conflict.rangeBStart} ~ {conflict.rangeBEnd}
                        </div>
                      </div>
                    </div>
                  </div>
                  
                  <div className="text-red-400 text-xs flex items-center gap-1 pt-1">
                    <span>❌</span>
                    <span>地址段重叠</span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
        
        {/* 底部提示 */}
        <div className="px-4 py-3 bg-gray-700 border-t border-gray-600 flex items-center justify-between">
          <span className="text-sm text-gray-400 flex items-center gap-2">
            <span>💡</span>
            <span>{footerText || '请修改为不重叠的其他地址后重新提交'}</span>
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-orange-500 hover:bg-orange-600 text-white text-sm font-medium rounded-lg transition-colors"
          >
            确定
          </button>
        </div>
      </div>
    </div>
  );
};