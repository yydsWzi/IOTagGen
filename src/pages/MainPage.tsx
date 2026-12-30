/**
 * PLC IO表生成系统 - 主页面
 * 
 * ===== 功能说明 =====
 * 系统主页面框架，包含：
 * - 侧边导航栏（可折叠）
 * - 多功能模块切换
 * - 帮助文档页面
 * 
 * ===== 导航模块 =====
 * - 模块配置: PLC模块配置页面
 * - IO表生成: IO表生成功能
 * - 信号拉线表: 设备接线配置和 IO 详情导入
 * - STEP7通讯点表: 共享 IO 表导入
 * - 帮助文档: 使用帮助文档
 * 
 * ===== 帮助文档内容 =====
 * - 快速开始指南
 * - 从站类型说明
 * - 地址计算规则
 * - 设备类型配置
 * - 阀门设备配置
 * - PT模式说明
 * - 地址冲突检测
 * - 常见问题解答
 */

import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Database, Settings, FileSpreadsheet, BarChart3, HelpCircle, ChevronLeft, ChevronRight, MessageSquare, Wrench, Zap, Layers, Activity } from 'lucide-react';
import { ConfigPage } from './ConfigPage';
import { ConfigFromIOPage } from './ConfigFromIOPage';
import { IOTablePage } from './IOTablePage';
import { SignalTablePage } from './SignalTablePage';
import { EngineerToolsPage } from './EngineerToolsPage';
import { PowerCablePage } from './PowerCablePage';
import { PointCheckPage } from './PointCheckPage';
import { ActionButtons } from '../components/ActionButtons';
import { SessionPanel } from '../components/SessionPanel';
import { IOAddProvider } from '../contexts/IOAddContext';
import { SharedIOProvider } from '../contexts/SharedIOContext';
import { Step7CommunicationTablePage } from '../components/Step7CommunicationTablePage';
import { EventLogPage } from './EventLogPage';
import { setEventArea, setEventViewerActive } from '../lib/appEvents';

type TabType = 'config' | 'config-from-io' | 'io-table' | 'signal-table' | 'power-cable' | 'plc-table' | 'point-check' | 'tools' | 'help' | 'feedback';

interface NavItem {
  id: TabType;
  icon: typeof Database;
  label: string;
}

const navItems: NavItem[] = [
  { id: 'config', icon: Settings, label: '模块配置' },
  { id: 'io-table', icon: FileSpreadsheet, label: 'IO详情表' },
  { id: 'config-from-io', icon: Layers, label: 'IO新增' },
  { id: 'signal-table', icon: Database, label: '信号拉线表' },
  { id: 'power-cable', icon: Zap, label: '电力拉线表' },
  { id: 'plc-table', icon: BarChart3, label: 'STEP7通讯点表' },
  { id: 'point-check', icon: BarChart3, label: '点位核对' },
  { id: 'tools', icon: Wrench, label: '工程师小工具' },
  { id: 'help', icon: HelpCircle, label: '帮助文档' },
  { id: 'feedback', icon: MessageSquare, label: '意见反馈' },
];

export const MainPage = () => {
  const [activeTab, setActiveTab] = useState<TabType>('config');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [eventViewerOpen, setEventViewerOpen] = useState(false);
  const closeEventViewer = useCallback(() => setEventViewerOpen(false), []);
  useEffect(() => setEventArea(activeTab), [activeTab]);
  useEffect(() => setEventViewerActive(eventViewerOpen), [eventViewerOpen]);

  const [pageVersions, setPageVersions] = useState<Partial<Record<TabType, number>>>({});

  const resetPage = () => {
    setPageVersions(versions => ({ ...versions, [activeTab]: (versions[activeTab] ?? 0) + 1 }));
  };

  useEffect(() => {
    const handler = (e: CustomEvent<{ tab: TabType }>) => {
      if (navItems.some((item) => item.id === e.detail.tab)) {
        setActiveTab(e.detail.tab);
      }
    };
    window.addEventListener('navigate-tab', handler as EventListener);
    return () => window.removeEventListener('navigate-tab', handler as EventListener);
  }, []);
  useEffect(() => {
    const open = () => setEventViewerOpen(true);
    window.addEventListener('open-app-events', open);
    return () => window.removeEventListener('open-app-events', open);
  }, []);

  const renderContent = (tab: TabType) => {
    switch (tab) {
      case 'config':
        return <ConfigPage />;
      case 'config-from-io':
        return <ConfigFromIOPage />;
      case 'io-table':
        return <IOTablePage />;
      case 'signal-table':
        return <SignalTablePage />;
      case 'power-cable':
        return <PowerCablePage />;
      case 'plc-table':
        return <Step7CommunicationTablePage />;
      case 'point-check':
        return <PointCheckPage />;
      case 'tools':
        return <EngineerToolsPage />;
      case 'help':
          return <HelpPage />;
        case 'feedback':
          return <FeedbackPage />;
      default:
        return <ConfigPage />;
    }
  };

  return (
    <SharedIOProvider>
    <IOAddProvider>
    <div className="flex h-screen bg-gray-900">
      <aside 
        className={`${sidebarCollapsed ? 'w-16' : 'w-56'} bg-gray-800 border-r border-gray-700 flex flex-col transition-all duration-300`}
      >
        <div className="p-4 border-b border-gray-700">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-orange-500 rounded-lg flex items-center justify-center">
              <FileSpreadsheet className="w-6 h-6 text-white" />
            </div>
            {!sidebarCollapsed && (
              <div>
                <h1 className="text-white font-bold text-lg">PLC IO工具</h1>
                <p className="text-gray-400 text-xs">IO表生成系统</p>
              </div>
            )}
          </div>
        </div>

        <nav data-event-navigation className="min-h-0 flex-1 overflow-y-auto p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all ${
                  isActive
                    ? 'bg-orange-500 text-white'
                    : 'text-gray-400 hover:bg-gray-700 hover:text-white'
                }`}
                title={sidebarCollapsed ? item.label : undefined}
              >
                <Icon className="w-5 h-5 flex-shrink-0" />
                {!sidebarCollapsed && <span className="text-sm font-medium">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <footer className="shrink-0 px-2 py-2 text-center text-xs text-gray-400" title="© Dreamlu">
          © <span className={sidebarCollapsed ? 'sr-only' : undefined}>Dreamlu</span>
        </footer>

        <button
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          className="p-3 border-t border-gray-700 text-gray-400 hover:text-white hover:bg-gray-700 transition-colors"
        >
          {sidebarCollapsed ? <ChevronRight className="w-5 h-5 mx-auto" /> : <ChevronLeft className="w-5 h-5 mx-auto" />}
        </button>
      </aside>

      <main className="flex-1 overflow-auto flex flex-col">
        {/* 全局页眉工具栏 */}
        <div className="flex items-center justify-between px-4 py-2 bg-gray-800/80 border-b border-gray-700 backdrop-blur-sm sticky top-0 z-10">
          <div className="text-gray-400 text-sm">
            {navItems.find(item => item.id === activeTab)?.label || ''}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" data-event-navigation onClick={() => setEventViewerOpen(true)}
              className="inline-flex items-center gap-2 rounded-md border border-gray-600 px-3 py-1.5 text-sm text-gray-200 hover:border-orange-400 hover:text-white"
              aria-label="打开事件记录" title="随时查看事件，不会离开当前页面">
              <Activity size={16} className="text-orange-400" />事件
            </button>
            <ActionButtons activeTab={activeTab} onResetPage={resetPage} />
          </div>
        </div>
        <div className="flex-1 overflow-auto">
          {navItems.map(({ id }) => (
            <SessionPanel key={`${id}-${pageVersions[id] ?? 0}`} active={activeTab === id} className="h-full">
              {renderContent(id)}
            </SessionPanel>
          ))}
        </div>
      </main>
    </div>
    {eventViewerOpen && createPortal(
      <div className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-black/75 p-3 sm:p-6"
        onMouseDown={event => { if (event.target === event.currentTarget) setEventViewerOpen(false); }}>
        <div role="dialog" aria-modal="true" aria-labelledby="event-viewer-title"
          className="h-[min(94vh,1100px)] w-[min(98vw,1600px)] overflow-auto rounded-xl border border-gray-600 bg-gray-900 shadow-2xl">
          <EventLogPage onClose={closeEventViewer} />
        </div>
      </div>,
      document.body,
    )}
    </IOAddProvider>
    </SharedIOProvider>
  );
};

const HelpPage = () => {
  const [activeSection, setActiveSection] = useState('quick-start');

  const sections = [
    { id: 'quick-start', label: '快速开始' },
    { id: 'plc-types', label: '从站类型' },
    { id: 'address-calc', label: '地址计算' },
    { id: 'io-table', label: 'IO详情表' },
    { id: 'device-config', label: '设备类型配置' },
    { id: 'valve-device', label: '阀门设备配置' },
    { id: 'signal-table', label: '信号拉线表' },
    { id: 'power-cable', label: '电力拉线表' },
    { id: 'event-records', label: '事件记录' },
    { id: 'pt-mode', label: 'PT模式说明' },
    { id: 'conflict-detect', label: '地址冲突检测' },
    { id: 'point-check', label: '点位核对' },
    { id: 'engineer-tools', label: '工程师小工具' },
    { id: 'faq', label: '常见问题' },
  ];

  const scrollToSection = (id: string) => {
    setActiveSection(id);
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="p-8">
      <div className="flex gap-6">
        <aside className="w-56 flex-shrink-0">
          <div className="bg-gray-800 rounded-lg p-4 sticky top-8">
            <h3 className="text-white font-semibold mb-4">目录</h3>
            <nav className="space-y-1">
              {sections.map((section) => (
                <button
                  key={section.id}
                  onClick={() => scrollToSection(section.id)}
                  className={`w-full text-left px-3 py-2 rounded text-sm transition-colors ${
                    activeSection === section.id
                      ? 'bg-orange-500 text-white'
                      : 'text-gray-400 hover:bg-gray-700 hover:text-white'
                  }`}
                >
                  {section.label}
                </button>
              ))}
            </nav>
          </div>
        </aside>

        <main className="flex-1">
          <div className="bg-gray-800 rounded-lg p-8">
            <div className="flex items-center gap-3 mb-8">
              <HelpCircle className="w-8 h-8 text-orange-500" />
              <h2 className="text-2xl font-bold text-white">使用帮助</h2>
            </div>

            <div className="space-y-8">
              <section id="quick-start">
                <h3 className="text-xl font-semibold text-white mb-4">快速开始</h3>
                <p className="mb-4 text-gray-300">表格控件使用浅色背景和深色文字。切换系统深浅主题时，表格仍保留原有的校验高亮和可编辑状态。</p>
                <p className="mb-4 text-gray-300">桌面版标题栏移出屏幕时，按 Alt + Tab 选中本程序，再按 Ctrl + Alt + Home，或选择「视图 → 复位窗口页面」。窗口会回到主屏居中，页面缩放恢复为 100%，当前内容保留。</p>
                <ol className="text-gray-300 space-y-2 list-decimal list-inside">
                  <li>选择PLC类型（西门子或AB）</li>
                  <li>选择对应的从站类型（西门子：ET200SP/ET200SP HA/ET200M；AB：1756/1794）</li>
                  <li>设置项目名称</li>
                  <li>在“从站通讯协议”中选择 Siemens PROFINET 或 PROFIBUS，或者 AB EtherNet/IP 或 ControlNet。在通信模块所在行填写相应的 IP 或站号。</li>
                  <li>PROFINET IM 锁定时自动分配 IPv4，解锁后可手填或留空，并保留原自动序列位置。重新锁定后恢复该位置的自动地址。</li>
                  <li>HA 的两个 IM 共用同一个 /24 子网。锁定时可修改第一个 IM 的自动起始 IP，默认从 .3 开始，.1 和 .2 为 CPU PN-IO 保留。恢复旧配置时，原跨网段的手填 IP 自动迁入共用子网。请在预览中核对迁移后的地址。</li>
                  <li>EtherNet/IP 手填 IPv4，PROFIBUS 手填 0–125，ControlNet 手填 1–99。同一 PLC 内已填写的通讯地址必须唯一。</li>
                  <li>Config 预览和导出在 PLC 标题标明协议，在 end address 下方按协议显示 IP address、PROFIBUS station number 或 ControlNet node number。“IO新增”可从旧表恢复协议和地址。</li>
                  <li>添加盘柜并填写名称和位置</li>
                  <li>在盘柜中添加站点</li>
                  <li>为每个站点添加模块（新增模块默认延续上一个模块的类型）</li>
                  <li>设置模块类型；ET200SP HA 站点的两个冗余 IM 分别占用物理槽位 0、1，DI/DO/AI/AO 从槽位 2 开始，每站最多两个 IM</li>
                  <li>西门子 IO 详情表的 T/S 与端子编号仅统计实际 I/O 模块，每站从 S1 开始。Slot No. 和 Config 表显示物理槽位。</li>
                  <li>在设备类型配置中配置各设备的IO点位和接线参数</li>
                  <li>点击全局"导出Excel"生成IO详情表（系统会自动检查地址冲突）</li>
                  <li>如需准备信号接线数据，可在信号拉线表页面配置设备接线参数并导入 IO 详情表</li>
                </ol>
                <p className="mt-4 rounded bg-gray-700 p-3 text-sm text-gray-300">导入 Excel、核对点位或执行 STEP7 同步等长任务期间，页面会使用 Windows 系统忙碌光标并临时拦截鼠标点击；鼠标仍可移动，处理结束或发生错误后会自动恢复操作。</p>
              </section>

              <section id="plc-types">
                <h3 className="text-xl font-semibold text-white mb-4">从站类型说明</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-gray-700 rounded-lg p-4">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">西门子PLC</h4>
                    <ul className="text-gray-300 text-sm space-y-1">
                      <li><strong>ET200SP</strong>：标准从站，新电位组可选勾选</li>
                      <li><strong>ET200SP HA</strong>：高可用从站，独立地址配置（I/Q区）</li>
                      <li><strong>ET200M</strong>：分布式从站，默认勾选新电位组</li>
                    </ul>
                  </div>
                  <div className="bg-gray-700 rounded-lg p-4">
                    <h4 className="text-sm font-medium text-blue-400 mb-2">AB PLC</h4>
                    <ul className="text-gray-300 text-sm space-y-1">
                      <li><strong>1756</strong>：通讯模块限 1756 系列，EtherNet/IP 使用 EN2TR，ControlNet 可选 CN2R 等同系列模块。</li>
                      <li><strong>1794</strong>：通讯模块限 1794 系列，EtherNet/IP 使用 AENTR，ControlNet 可选 ACN15 或 ACNR15。</li>
                    </ul>
                  </div>
                </div>
              </section>

              <section id="address-calc">
                <h3 className="text-xl font-semibold text-white mb-4">地址计算规则</h3>
                <div className="bg-gray-700 rounded-lg p-4">
                  <div className="space-y-4">
                    <div>
                      <h4 className="text-sm font-medium text-orange-400 mb-2">地址区划分</h4>
                      <p className="text-gray-300 text-sm">I区：DI（数字输入）、AI（模拟输入）</p>
                      <p className="text-gray-300 text-sm">Q区：DO（数字输出）、AO（模拟输出）</p>
                      <p className="text-gray-400 text-xs mt-1">I区和Q区地址独立判断，互不干扰</p>
                    </div>
                    <div className="border-t border-gray-600 pt-3">
                      <h4 className="text-sm font-medium text-orange-400 mb-2">标准策略（ET200SP/ET200M）</h4>
                      <p className="text-gray-300 text-sm">DI/DO：每8点占用1个地址</p>
                      <p className="text-gray-300 text-sm">AI/AO：每点占用2个地址</p>
                      <p className="text-gray-400 text-xs mt-1">起始地址可在参数配置中设置</p>
                    </div>
                    <div className="border-t border-gray-600 pt-3">
                      <h4 className="text-sm font-medium text-orange-400 mb-2">ET200SP HA策略</h4>
                      <p className="text-gray-300 text-sm">DI：仅I区，每8点占用2个地址</p>
                      <p className="text-gray-300 text-sm">DO：Q区+I区，每8点各占用1个地址</p>
                      <p className="text-gray-300 text-sm">AI：仅I区，每点占用2个地址</p>
                      <p className="text-gray-300 text-sm">AO：Q区+I区，Q区每点占用2个地址，I区每8点占用1个地址</p>
                    </div>
                  </div>
                </div>
              </section>

              <section id="io-table">
                <h3 className="text-xl font-semibold text-white mb-4">IO详情表</h3>
                <div className="bg-gray-700 rounded-lg p-4 space-y-4">
                  <div>
                    <h4 className="text-sm font-medium text-orange-400 mb-2">功能说明</h4>
                    <p className="text-gray-300 text-sm">IO详情表页面用于生成包含设备信息的完整IO表Excel：</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                       <li>• 设备信息导入：从Excel导入设备清单，先按设备类型配置顺序、再按同类型设备在设备点位表中的原始行顺序写入IO详情表；同一设备名称归属于多个设备类型时中止，TEST/LAU和EMO_NC、EMO_NO/EMO为允许的派生关系</li>
                      <li>• 多PLC完整导出：一次生成全部PLC的Config、IO点位统计和各非CPU盘柜IO详情Sheet</li>
                      <li>• 盘柜名称标准化匹配：导入校验时忽略大小写、连字符与下划线差异，提升现场录入容错性</li>
                      <li>• 旧IO表导入和追加设备已独立到“IO新增”功能，IO详情表不再提供旧表导入</li>
                      <li>• 盘柜自带点位（Panel）：自动为每个盘柜生成Panel点位，基于旧表时自动去重</li>
                      <li>• 设备排序先按类型配置顺序，再按同类型设备在设备点位表中的原始行顺序：Panel → Alarm → EMO → LAU → ... → FM</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">设备信息导入</h4>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>点击"导入设备信息"按钮，选择设备信息Excel文件</li>
                      <li>系统解析文件并在全部PLC中验证必填字段、设备类型和盘柜名称</li>
                      <li>盘柜名称采用标准化匹配：忽略大小写、连字符与下划线差异，例如 CS-GMS-TEST-RIO-PANEL-01 与 CS_GMS_TEST_RIO_PANEL_01 视为同一盘柜</li>
                      <li>预留盘柜可暂不分配设备。设备点位表可只填写本次使用的盘柜，旧 IO 表缺少预留盘柜工作表时可正常导入。</li>
                      <li>验证通过后按盘柜所属PLC的模块配置和已占用点位检测容量，容量不足时禁止导出</li>
                      <li>IO详情表和IO新增共用点数预留设置。各盘柜分别计算 DI、DO、AI、AO 的剩余比例，默认 ≤20% 导出并记警告，≤15% 中止导出。「详细设置」每个盘柜一行，可最大化或还原，也可与 Excel 双向复制粘贴阈值。同类型两格留空时沿用全局值。</li>
                      <li>溢出警告弹窗中盘柜名以大写显示，便于与现场命名核对</li>
                      <li>点击"生成IO表"导出包含全部PLC和设备信息的完整IO表Excel</li>
                      <li>全部盘柜（包括仅CPU盘柜）名称标准化后必须跨PLC唯一；重名会中止配置写入或导出</li>
                      <li>导入后可点击"清除"按钮清除导入数据，重新导入新文件</li>
                    </ol>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-blue-400 mb-2">"非IO"设备跳过</h4>
                    <p className="text-gray-300 text-sm">设备备注列包含"非IO"（不区分大小写）时，该设备不占用PLC IO点数，自动跳过点位分配与IO详情表写入。</p>
                    <p className="text-gray-400 text-xs mt-1">支持写法：非IO、非 IO、非io、NON-IO 等。导入后可在折叠面板中查看被跳过的设备列表。</p>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-purple-400 mb-2">LAU 带测试按钮</h4>
                    <p className="mb-2 text-sm text-gray-300">设备点位表备注可填写该类型的预设名称，或写成「预设：名称」。例如 LAU 填「红蜂鸣合并、带测试按钮」，只调整这一台设备。每台限一个预设，空白沿用设备类型当前配置。IO 表 T 列会保留备注，供信号拉线表核对点位、计算线芯和按预设出样。</p>
                    <p className="text-gray-300 text-sm">LAU 设备备注填写"带测试按钮"时，系统会基于 LAU 设备信息额外生成 1 个 TEST 类型的 DI 点位，无需单独导入 TEST 设备。</p>
                    <p className="text-gray-400 text-xs mt-1">仅 LAU 设备支持此备注；其他设备类型填写"带测试按钮"将被视为验证错误。示例：设备类型=LAU，备注=带测试按钮。</p>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-yellow-400 mb-2">VMB 带扩充口气动阀</h4>
                    <p className="text-gray-300 text-sm">VMB 设备备注填写"带扩充口气动阀"时，系统会额外生成 1 个 AEXP 类型的 DO 点位（NC），用于扩充口气动阀远程关断。</p>
                    <p className="text-gray-400 text-xs mt-1">仅 VMB 设备支持此备注；其他设备类型填写将被视为验证错误。AEXP 点位在 IO 详情表的 TagName-SCADA 列会高亮黄色显示。</p>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-cyan-400 mb-2">VDB/VDP/VMB 阀门数量备注 [X]进[Y]出</h4>
                    <p className="text-gray-300 text-sm">VDB、VDP、VMB 设备可在备注中填写"[X]进[Y]出"（X、Y 为 0-9 数字，如"2进8出"），用于按实际阀门数量调整生成点位。X 表示主阀数量，Y 表示支阀数量。</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1 list-disc list-inside">
                      <li>备注数量与设备类型配置完全一致时，按配置正常导出。</li>
                      <li>备注数量小于配置数量时，按备注数量自动裁剪，从最后一个阀门开始向前舍弃。</li>
                      <li>备注数量大于配置数量时，会弹出"配置阀门点位"窗口，要求补充多出来的点位名称、注释及是否 DO 点 NC；原有默认点位也可在弹窗中修改或删除。</li>
                      <li>多条备注可用"、"分隔，如"带扩充口气动阀、2进8出"；系统会先追加 AEXP 点位，再按 2进8出 调整阀门数量，弹窗中已包含 AEXP 点位。</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-green-400 mb-2">通过“IO新增”追加设备</h4>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>在 IO新增、信号拉线表、STEP7通讯点表任一页导入之前生成的 IO 详情 Excel。打开 IO新增时，系统会识别共享表 Config 中的全部 PLC 区块，恢复所记录的通讯协议、IP 和站号。</li>
                      <li>生成整套PLC模块配置，再到模块配置页面逐套检查或调整</li>
                      <li>返回“IO新增”导入新设备，系统会在全部PLC中按盘柜归属和各自容量检查空余点位</li>
                      <li>O:T任一单元格非空即视为占用，新数据不得覆盖</li>
                      <li>容量不足或实际写入不完整时禁止导出</li>
                      <li>导出结果包含全部PLC并始终另存为新文件</li>
                    </ol>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-purple-400 mb-2">设备写入优先级</h4>
                     <p className="text-gray-300 text-sm">设备先按类型配置顺序排序写入IO详情表，数值越小越先写入；同一盘柜内同类型设备按设备点位表原始行顺序排列：</p>
                    <p className="text-gray-400 text-xs mt-1">Panel(0) → Alarm(1) → EMO(2) → LAU(3) → TEST(4) → SEI(5) → DET(6) → Gas Cabinet(7) → VDB(8) → VDP(9) → VMB(10) → VMP(11) → VG(12) → ... → FM(20)</p>
                    <p className="text-gray-400 text-xs mt-1">别名设备（GC/GR/BSGS/BSGR → Gas Cabinet）自动映射到同一优先级。</p>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">清除功能</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• <strong>设备信息清除</strong>：导入成功提示栏右侧点击"清除"按钮，清除已导入设备和验证结果</li>
                      <li>• <strong>清除共享 IO 表</strong>：任一共享页面点击「清除共享 IO 表」，同时清除四页的来源与依赖旧表的结果。</li>
                      <li>• 清除后可重新导入新的文件</li>
                    </ul>
                  </div>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">EMO设备的NC和NO触点是如何分配的？</summary>
                    <p className="text-gray-400 text-sm mt-2">当盘柜配置了多个DI模块（Slot）时，系统会自动将EMO的NC（常闭）触点和NO（常开）触点分配到不同的DI模块中：NC在当前模块，NO在下一个模块。这是为了满足安全隔离要求。当盘柜仅有一个DI模块时，NC和NO在同一模块中紧邻分配。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何基于已有的IO表追加新设备？</summary>
                    <p className="text-gray-400 text-sm mt-2">进入“IO新增”页面导入旧IO表，系统会解析全部PLC及各自模块点数、从站类型和盘柜结构，以旧表PLC集合生成整套配置；ET200SP HA 旧Config中重复为0的冗余IM会归一为槽位0、1，I/O从槽位2开始，旧点位数据按类型和地址回写到新物理槽位。请到模块配置页面逐套检查后再导入新增设备。旧点位和新增点位均按所属盘柜在全部PLC中处理，O:T任一单元格非空即视为占用；容量不足、旧点位无法定位或写入数量不完整时均禁止导出。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">为什么盘柜名称在不同PLC中也不能重复？</summary>
                    <p className="text-gray-400 text-sm mt-2">盘柜名称用于设备归属和Excel工作表识别，因此在整个项目中必须全局唯一，包括仅CPU盘柜。系统按忽略大小写、连字符与下划线差异的标准化结果判断重名。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">PLC名称无法使用中文输入法时怎么办？</summary>
                    <p className="text-gray-400 text-sm mt-2">PLC名称输入框支持中文输入法组合输入、普通逐字键入、粘贴和退格。输入法候选文字会在组合完成后一次写入配置；如浏览器仍保留旧页面，请刷新后重试。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">备注填写"非IO"的设备会怎样？</summary>
                    <p className="text-gray-400 text-sm mt-2">设备备注列包含"非IO"（不区分大小写、忽略空格）时，该设备不占用PLC IO点数，系统自动跳过点位分配和IO详情表写入。导入成功后会在提示栏显示跳过的设备数量，并可通过折叠面板查看被跳过的设备列表。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">LAU 设备如何生成 TEST 点位？</summary>
                    <p className="text-gray-400 text-sm mt-2">在导入设备信息时，将 LAU 设备的备注填写为"带测试按钮"，系统会自动基于该 LAU 设备信息额外生成 1 个 TEST 类型的 DI 点位，无需单独创建 TEST 设备。此备注仅对 LAU 设备有效，其他设备类型使用会被视为验证错误。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">VMB 设备如何生成 AEXP 点位？</summary>
                    <p className="text-gray-400 text-sm mt-2">在导入设备信息时，将 VMB 设备的备注填写为"带扩充口气动阀"，系统会额外生成 1 个 AEXP 类型的 DO 点位（NC），TagName 为"设备名称_AEXP"，注释为"设备注释_扩充阀_远程关断"。该点位在 IO 详情表的 TagName-SCADA 列会高亮黄色显示。此备注仅对 VMB 设备有效。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">VDB/VDP/VMB 的"[X]进[Y]出"备注如何使用？</summary>
                    <p className="text-gray-400 text-sm mt-2">在导入设备信息时，VDB、VDP、VMB 设备的备注可填写"[X]进[Y]出"（X、Y 为 0-9 数字），X 表示主阀数量，Y 表示支阀数量。若备注数量小于等于设备类型默认配置，系统自动按备注数量裁剪点位；若大于默认配置，会弹出"配置阀门点位"窗口，要求补充或调整多出来的点位，原有默认点位也可修改或删除。多条备注用"、"分隔时，如"带扩充口气动阀、2进8出"，会先追加 AEXP 点位，再按 2进8出 调整阀门数量。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">盘柜名称必须与系统配置完全一致吗？</summary>
                    <p className="text-gray-400 text-sm mt-2">系统会对盘柜名称进行标准化处理后再匹配：统一转小写，将连字符（-）替换为下划线（_）并合并连续下划线。因此大小写、连字符与下划线差异不会影响匹配，例如 CS-GMS-TEST-RIO-PANEL-01 与 CS_GMS_TEST_RIO_PANEL_01 视为同一盘柜。但空格、拼写错误仍会导致匹配失败。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">基于旧表生成时，容量校验依据是什么？</summary>
                    <p className="text-gray-400 text-sm mt-2">旧表用于识别已占用点位并生成初始模块配置。用户检查或调整模块后，系统按当前模块配置容量扣除旧表占用点位，再校验新增设备；容量不足时必须先增加模块，不能继续导出。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">为什么某些设备的写入顺序和预期不一致？</summary>
                     <p className="text-gray-400 text-sm mt-2">设备按类型配置顺序排序写入IO详情表（Panel最先，FM最后）；同一盘柜内同类型设备按设备点位表中的原始行顺序排列。如果设备类型使用了别名（如GC、GR、BSGS、BSGR对应Gas Cabinet），系统会自动将别名映射到设备类型的优先级。如果设备类型在配置中不存在，该设备会被收集为"未知设备类型"错误，需在设备类型配置中添加后重新导入。</p>
                  </details>
                </div>
              </section>

              <section id="device-config">
                <h3 className="text-xl font-semibold text-white mb-4">设备类型配置</h3>
                <div className="bg-gray-700 rounded-lg p-4 space-y-4">
                  <div>
                    <h4 className="text-sm font-medium text-orange-400 mb-2">预设设备类型</h4>
                    <p className="text-gray-300 text-sm">系统提供19种预设设备类型，可直接使用或修改点位配置：</p>
                    <p className="mt-2 text-gray-300 text-sm">点击设备行中任一 DI、DO、AI 或 AO 数字，即可编辑全部点位，或用弹窗中的加号新增对应类型的点位。填写名称和注释并保存后，配置名称显示「自定义」。拖动序号可调整同类型点位的 IO 地址分配顺序。DET 内置预设默认将 A1 排在 A2 前。Excel 模式可最大化或还原，切换时保留尚未应用的编辑。</p>
                    <div className="grid grid-cols-3 gap-2 text-xs mt-2">
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">Panel</span>
                        <span className="text-gray-500">控制盘柜报警</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">Alarm</span>
                        <span className="text-gray-500">报警点位</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">DET</span>
                        <span className="text-gray-500">侦测器</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">EMO</span>
                        <span className="text-gray-500">紧急停机按钮</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">LAU</span>
                        <span className="text-gray-500">报警灯</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">TEST</span>
                        <span className="text-gray-500">测试按钮</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">SEI（EQ）</span>
                        <span className="text-gray-500">地震仪</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">CO2</span>
                        <span className="text-gray-500">二氧化碳灭火器</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">SCR</span>
                        <span className="text-gray-500">尾气处理装置</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">Gas Cabinet</span>
                        <span className="text-gray-500">气柜模块（GC、GR、BSGS、BSGR、Mixer）</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">VDB/VMB</span>
                        <span className="text-gray-500">气体阀门箱</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">VDP/VMP</span>
                        <span className="text-gray-500">气体阀门盘面</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">VG</span>
                        <span className="text-gray-500">真空负压表</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">Heater</span>
                        <span className="text-gray-500">加热箱</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">PT</span>
                        <span className="text-gray-500">压力变送器</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">EEF（FAN）</span>
                        <span className="text-gray-500">事故排风</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">PA（PAS）</span>
                        <span className="text-gray-500">公共广播</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-gray-400">ACS/FM</span>
                        <span className="text-gray-500">门禁系统/流量计</span>
                      </div>
                    </div>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">预设配置</h4>
                    <p className="text-gray-300 text-sm">部分设备类型支持多种预设点位配置，可通过下拉列表快速切换：</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• DET：单模拟量 / 二段干接 / 一二段干接 / 一二故障干接（增加 SF 故障报警）</li>
                      <li>• EMO：双触点 / 单触点</li>
                      <li>• LAU 绿灯独立依次为 G（绿灯）、Y（黄灯）、R（红灯）、BZ（蜂鸣）。红黄蜂鸣依次为 Y（黄灯）、R（红灯）、BZ（蜂鸣）。红蜂鸣合并依次为 Y（黄灯）、R_BZ（红灯&amp;蜂鸣）。绿灯通过黄灯继电器常闭触点出线时，接线计算另计一芯。</li>
                      <li>• VMP 默认仅 PT，设备类型列表会标注「仅 PT」。</li>
                      <li>• SEI：SW-74 / SW-72</li>
                      <li>• Gas Cabinet：仅关断 / 带故障</li>
                      <li>• VDB/VMB/VDP/VMP：干接点 / 以太网</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">Panel设备特殊配置</h4>
                    <p className="text-gray-300 text-sm">Panel设备支持以下选项，影响DI点数计算：</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 基础DI：3个</li>
                      <li>• 第二电源(E/N)：+1个DI</li>
                      <li>• 开门报警：+1个DI</li>
                      <li>• 温度报警：+1个DI</li>
                    </ul>
                    <p className="text-gray-400 text-xs mt-1">总DI点数 = 3 + (第二电源?1:0) + (开门报警?1:0) + (温度报警?1:0)</p>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">自定义设备类型</h4>
                    <p className="text-gray-300 text-sm">点击"添加设备类型"按钮可自定义新设备，设置名称、别名和点位配置。自定义设备显示为橙色。</p>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">配置导入导出</h4>
                    <p className="text-gray-300 text-sm">点击"导出"按钮可将设备类型配置导出为JSON文件；点击"导入"按钮可加载配置文件恢复设备类型配置。</p>
                  </div>
                </div>
              </section>

              <section id="valve-device">
                <h3 className="text-xl font-semibold text-white mb-4">阀门设备配置</h3>
                <div className="bg-gray-700 rounded-lg p-4 space-y-4">
                  <div>
                    <h4 className="text-sm font-medium text-orange-400 mb-2">VDB/VMB（气体阀门箱）</h4>
                    <ul className="text-gray-300 text-sm space-y-1">
                      <li>• DI点位配置：4个基础勾选项（驱动压力低、排风不足、EMO、电源故障）</li>
                      <li>• 阀门配置：主阀/支阀数量，VDB默认2进6出，VMB默认1进6出</li>
                      <li>• 支持额外添加DI/DO/AI/AO点位</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-blue-400 mb-2">VDP/VMP（气体阀门盘面）</h4>
                    <ul className="text-gray-300 text-sm space-y-1">
                      <li>• DI点位配置：3个基础勾选项（驱动压力低、EMO、电源故障），无排风不足</li>
                      <li>• 阀门配置：主阀/支阀数量，VDP默认2进0出，VMP默认1进0出</li>
                      <li>• 支持额外添加DI/DO/AI/AO点位</li>
                      <li>• 仅PT模式：勾选后不计算DI/DO阀门数，仅计算AI点数</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-purple-400 mb-2">点位计算公式</h4>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-gray-400">
                          <th className="text-left py-2">点位类型</th>
                          <th className="text-left py-2">计算公式</th>
                          <th className="text-left py-2">仅PT模式调整</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-t border-gray-600">
                          <td className="text-gray-300 py-2">DI</td>
                          <td className="text-gray-300 py-2">勾选数 + 额外DI + 阀门数</td>
                          <td className="text-gray-400 py-2">不计算阀门数</td>
                        </tr>
                        <tr className="border-t border-gray-600">
                          <td className="text-gray-300 py-2">DO</td>
                          <td className="text-gray-300 py-2">阀门数 + 额外DO</td>
                          <td className="text-gray-400 py-2">DO=0</td>
                        </tr>
                        <tr className="border-t border-gray-600">
                          <td className="text-gray-300 py-2">AI</td>
                          <td className="text-gray-300 py-2">根据PT模式计算 + 额外AI</td>
                          <td className="text-gray-400 py-2">无变化</td>
                        </tr>
                        <tr className="border-t border-gray-600">
                          <td className="text-gray-300 py-2">AO</td>
                          <td className="text-gray-300 py-2">额外AO</td>
                          <td className="text-gray-400 py-2">无变化</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-green-400 mb-2">默认配置</h4>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-gray-400">
                          <th className="text-left py-2">设备</th>
                          <th className="text-left py-2">主阀</th>
                          <th className="text-left py-2">支阀</th>
                          <th className="text-left py-2">DI勾选项</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-t border-gray-600">
                          <td className="text-gray-300 py-2">VDB</td>
                          <td className="text-gray-300 py-2">2</td>
                          <td className="text-gray-300 py-2">6</td>
                          <td className="text-gray-300 py-2">4个（含排风不足）</td>
                        </tr>
                        <tr className="border-t border-gray-600">
                          <td className="text-gray-300 py-2">VMB</td>
                          <td className="text-gray-300 py-2">1</td>
                          <td className="text-gray-300 py-2">6</td>
                          <td className="text-gray-300 py-2">4个（含排风不足）</td>
                        </tr>
                        <tr className="border-t border-gray-600">
                          <td className="text-gray-300 py-2">VDP</td>
                          <td className="text-gray-300 py-2">2</td>
                          <td className="text-gray-300 py-2">0</td>
                          <td className="text-gray-300 py-2">3个（无排风不足）</td>
                        </tr>
                        <tr className="border-t border-gray-600">
                          <td className="text-gray-300 py-2">VMP</td>
                          <td className="text-gray-300 py-2">1</td>
                          <td className="text-gray-300 py-2">0</td>
                          <td className="text-gray-300 py-2">3个（无排风不足）</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              <section id="signal-table">
                <h3 className="text-xl font-semibold text-white mb-4">信号拉线表</h3>
                <div className="bg-gray-700 rounded-lg p-4 space-y-4">
                  <div>
                    <h4 className="text-sm font-medium text-orange-400 mb-2">功能说明</h4>
                    <p className="text-gray-300 text-sm">导入 IO 详情表后，先导出设备样表。修订并回导样表后，即可按盘柜导出成品。</p>
                    <p className="text-gray-300 text-sm mt-2">「IO 端子对照表」分别配置 DI、DO、AI、AO 的 TB 编号。样表和成品用 J 列「起点接线」的标签匹配对照表，将 TB 编号写入 K 列「端子编号」。DO 直连继电器底座、X10/X11 独立供电和无匹配的标签留空。成品使用当前配置重新匹配。</p>
                    <p className="text-gray-300 text-sm mt-2">备注改变点位时，先在「确认备注设备线型」中核对各组。多组默认折叠，可直接修改线型、勾选「确认本组」。点击备注展开明细、查看错误或采用建议，也可全部展开或折叠。LAU 附属测试按钮无需另配。可用「修改备注设备线型」重新配置，修改后请重新导出样表。</p>
                    <p className="text-gray-400 text-xs mt-2">同组设备共用样表 Sheet，设备类型、预设及不同备注接线组各占独立行区块。可修订 E、G、H、I、L、M 列，L 列终点接线可留空。K 列自动生成，不参与样表修订。保留样表 Sheet 名、表头和行顺序。旧版十二列样表可继续回导。样表 B 列从各设备的 F 列提取盘柜编号，成品从 A1 标题提取。底座直连的每个 DO 默认使用第 1 组触点。</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 设备接线配置：宽屏显示在左侧，窄屏显示在导入区上方。按点位预设计算最小需求芯数，支持编辑实际使用线型。</li>
                      <li>• IO详情表导入：导入IO表生成的Excel，提取设备IO信息</li>
                      <li>• 预设和实际各只有一个同类型 IO 点时，允许后缀不同，导出保留 IO 表原 TagName。</li>
                      <li>• 报警灯与测试按钮分别出线。默认红黄蜂鸣和绿灯独立使用 5 芯，红蜂鸣合并使用 4 芯。TEST 独用 2 芯，以「设备名_TEST」单独编号。</li>
                      <li>• LAU 样表固定五行，成品中的 TEST 紧跟对应灯组。多拼线单独编号，同一缆内同一点位合并 TagName，号码管后缀以空格分隔。SEI 单独增加 24V 和 0V 两芯非屏蔽供电。</li>
                      <li>• 拉线表标题使用 26 号字，首行高 40 磅。M 列备注数据开启自动换行，备注公式在点位之间插入换行符。导出的工作簿在 Excel 打开时重算公式。</li>
                      <li>• VDB、VDP、VMB 可在 IO 表 T 列 Remark 填写「1进4出」等阀门数量，VMB 还可填写「带扩充口气动阀」。多个编号扩充点需在各自的行填写该备注。自动线型按实际点位重算，点位不符或手填线型不足时按设备类型列出，展开后逐台核对。</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">使用流程</h4>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>在设备接线配置中配置各设备的线型和公共端参数</li>
                      <li>在IO详情表页面完成IO表配置并导出Excel</li>
                      <li>在任一共享页面导入刚导出的 IO 详情表 Excel。信号拉线表会直接使用这份表。</li>
                      <li>自定义设备类型会自动出现在接线配置中。若显示「待配置设备类型」或「待配置点位」，请到 IO 详情表的设备类型配置补充对应定义。</li>
                      <li>查看已导入的盘柜及 DI、DO、AI、AO 点数</li>
                      <li>导出设备样表，在 Excel 中修订后回导，再导出信号拉线表。公式校验失败时，按日志中的样表名和单元格地址定位。成品首张为「表格说明」，其后按盘柜分页。</li>
                      <li>成品沿用源 IO 表文件名，将 IO_List 替换为 CONTROL_CABLE_LIST，并按本地导出时间更新 YYYYMMDD_HHmm 时间戳。</li>
                      <li>样表导出、回导和成品导出后，可在「处理日志」中点击「打开详细日志」。桌面版在应用用户数据目录保存 TXT，网页版发起 TXT 下载。</li>
                    </ol>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-blue-400 mb-2">设备接线参数</h4>
                    <ul className="space-y-1 text-xs text-gray-300">
                      <li>KVVR 为非屏蔽线，KVVRP 为屏蔽线。例如 KVVRP 2*1mm² 表示两芯、每芯 1 mm²。</li>
                      <li>全局线径默认 1 mm²。应用新值时，替换设备中等于原全局值的线径，其他线径保留。</li>
                      <li>在设备行设置中分别勾选 DI 和 DO 公共端。EMO 禁用公共端，VDB、VDP、VMB 默认启用 DI、关闭 DO。普通 DO 共用公共端时，备注列列出柜内短接点。报警灯直连底座时，供电备注引用各继电器 COM。</li>
                      <li>普通 AI 默认勾选「独立 0V」，按四芯接 24V、+、−、0V。逐点取消后按三芯接 24V、+、−。余芯不自动补位。改选「两线制变送器」会取消独立 0V，使用两芯屏蔽线接 24V、+。SEI（EQ）、VDB、VMB、VDP 的 AI 固定用两芯屏蔽线接 +、−。SEI 由 X10 / X11 独立供电。VDB、VMB、VDP 无需 24V / 0V 接线。</li>
                      <li>点击全局线径旁的「DO 接线设置」打开弹窗。默认使用外引端子排。继电器底座可切换单组或双组，直接点击图中的 COM、NC、NO 编号编辑。图中 COM 接通 NC，表示线圈未励磁。</li>
                      <li>点击信号拉线表顶部的「IO 端子对照表」。IO 接线标签按 T1S1 的固定序列显示，只能选择和复制。仅 TB 端子编号允许编辑或粘贴，从修改行继续编号。DI、DO 每点列出正负端，AI、AO 每点按 24V、+、-、0V 排列。配置保存在本机，支持 JSON 导入导出，旧配置保留 TB 规则并恢复固定 IO 标签。</li>
                      <li>各类信号分别设置首模块的 TB 编号。首行可输入 TB2-1，或直接输入 TB2 保留原端子序号。样表和成品按每个盘柜的 IO-List 站槽递增端子排号，模块内序号重复使用。例如首站有 8 个槽，T1S1X00+、T1S2X00+、T1S8X00+、T2S1X00+ 依次为 TB2-1、TB3-1、TB9-1、TB10-1。请保留 IO-List 中未分配设备的模块行，以便正确计算换站编号。</li>
                      <li>对照表右上角的「全屏」可扩大编辑区域，「还原」回到普通窗口。切换时保留当前 IO 类型和已编辑的数据。</li>
                      <li>对照表以粗横线分隔相邻点位组。同一点位的接线行之间保留细网格线。</li>
                      <li>在 DO 接线和设备接线弹窗中，直接点击下拉框切换配置，或按 Tab 聚焦后用方向键选择。</li>
                      <li>纯 DI/DO 用 KVVR，AI、AO 信号用 KVVRP，多支 PT 可合用一根多芯屏蔽线。芯数按实际需求计算。</li>
                      <li>VMP 勾选「仅 PT」时，单个 AI 用一根三芯屏蔽线接 24V、+、−。常规 VMP 按 VMB 规则接线，AI 每点用两芯屏蔽线接 +、−。</li>
                      <li>DET 勾选面板表查找后必须导入「侦测器面板详细表」。面板表首行须各有一个「侦测器面板/箱体」和「设备名称」表头，终点公式按表头定位列。热裂解单独供电也可读取 IO-List Remark 中的「带裂解器」。关闭面板表查找时，终点公式引用设备名称。裂解器供电电缆紧跟对应 DET，X10/X11 按盘柜顺序排号。</li>
                      <li>在「使用线型」列填写实际规格，例如 KVVR 6*1 或 KVVR 6*1 + KVVRP 2*1。回车或离开输入框时补齐 mm²，格式错误或芯数不足会标红，清空输入可恢复自动计算。</li>
                      <li>先用 KVVRP 满足必须屏蔽的芯数，再用剩余 KVVRP 和 KVVR 满足普通芯数。KVVR 无法补足屏蔽芯。</li>
                    </ul>
                  </div>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">EMO设备的NC和NO触点是如何分配的？</summary>
                    <p className="text-gray-400 text-sm mt-2">详见"IO详情表"章节的说明。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何基于已有的IO表追加新设备？</summary>
                    <p className="text-gray-400 text-sm mt-2">详见"IO详情表"章节的"基于已有IO表追加设备"说明。</p>
                  </details>
                </div>
              </section>

              <section id="power-cable">
                <h3 className="text-xl font-semibold text-white mb-4">电力拉线表</h3>
                <div className="bg-gray-700 rounded-lg p-4 space-y-4">
                  <div>
                    <h4 className="text-sm font-medium text-orange-400 mb-2">功能说明</h4>
                    <p className="text-gray-300 text-sm">电力拉线表用于导入电力负载表，校验线缆芯数与空开匹配，生成标准电力拉线表 Excel：</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 导入电力负载表（.xlsx / .xls / .csv），每个 Sheet 对应一个配电盘柜</li>
                      <li>• 优先读取 Power Panel Name 作为盘柜名称，支持 DCP 等只有 R 电流列的负载表</li>
                      <li>• 自动解析文件名：去除日期和版本后缀作为导出文件名默认值</li>
                      <li>• 解析并预览各盘柜的负载设备列表（支持折叠/展开）</li>
                      <li>• 校验线缆芯数与空开类型匹配，支持 5 类校验规则</li>
                      <li>• 校验结果按类别细分显示，支持点击类别标签快速筛选</li>
                      <li>• 输出线型预览：双拼线和自动展开条目可确认输出线型</li>
                      <li>• 导出时自动添加时间戳后缀（格式：文件名_YYYYMMDD_HHmm.xlsx）</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">使用流程</h4>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>点击上传区域，选择电力负载表 Excel 文件</li>
                      <li>生成后可点击导入区的「清除」或使用顶部「重置」，再导入其他负载表；全局导出会始终对应当前这份数据</li>
                      <li>所有盘柜工作表的表头和列顺序必须一致。核对推荐列及样例，确认一次后应用于整个工作簿。旧表的备注列可手动选用，空值保持为空</li>
                      <li>选用非备注列作为线型来源时，拉线表 K 列与设备名称列按相同的行范围合并，合并后的单元格显示该设备在负载表中的备注。单行直接写入，空备注留空。若选用备注列作为线型来源，同列内容只用于线型</li>
                      <li>系统自动解析文件名，去除日期部分作为导出文件名默认值（可手动修改）</li>
                      <li>在预览区域查看各盘柜解析结果。可在导入区重新选择线型列，应用后需要重新校验</li>
                      <li>点击「校验并导出」执行校验</li>
                      <li>查看校验结果：按类别标签快速筛选问题条目</li>
                      <li>如有双拼/自动展开条目，在输出线型预览中确认输出线型</li>
                      <li>修正后点击「应用修正并重新校验」，或直接「跳过校验导出」</li>
                    </ol>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">文件名解析规则</h4>
                    <p className="text-gray-300 text-sm">导入文件时，系统自动从文件名中提取导出文件名：</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 去除文件扩展名（.xlsx / .xls / .csv）</li>
                      <li>• 识别文件名中的日期部分（如 20260726、2026-07-26、2026_0726 等），连同日期及之后的所有内容（含版本号如 V1、V2）全部舍弃</li>
                      <li>• 示例：「系统A电力负载表_20260726_V2.xlsx」→ 导出文件名默认为「系统A电力负载表」</li>
                      <li>• 未导入文件时默认值为「电力拉线表」</li>
                      <li>• 可在导出文件名输入框中手动修改</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">导出文件名格式</h4>
                    <p className="text-gray-300 text-sm">导出 Excel 时，自动在文件名后添加时间戳后缀：</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 格式：文件名_YYYYMMDD_HHmm.xlsx</li>
                      <li>• 示例：系统A电力负载表_20260725_1530.xlsx</li>
                      <li>• 时间戳为导出时的当前时间，与其他导出表格格式一致</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-blue-400 mb-2">校验规则</h4>
                    <p className="text-gray-300 text-sm">系统执行 5 类校验规则，点击校验结果区域的「校验规则」按钮可查看详细说明弹窗：</p>
                    <table className="w-full text-xs mt-2">
                      <thead>
                        <tr className="text-gray-400">
                          <th className="text-left py-1.5">类别</th>
                          <th className="text-left py-1.5">级别</th>
                          <th className="text-left py-1.5">说明</th>
                          <th className="text-left py-1.5">是否阻断导出</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-t border-gray-600"><td className="text-red-400 py-1.5">相数不匹配</td><td className="text-red-400 py-1.5">错误</td><td className="text-gray-300 py-1.5">空开P数与R/S/T相列非空数量不一致</td><td className="text-gray-300 py-1.5">否</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-red-400 py-1.5">芯数不匹配</td><td className="text-red-400 py-1.5">错误</td><td className="text-gray-300 py-1.5">线缆芯数与空开类型期望芯数不一致</td><td className="text-gray-300 py-1.5">否</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-red-400 py-1.5">线型为空</td><td className="text-red-400 py-1.5">错误</td><td className="text-gray-300 py-1.5">所选列的线型为空，必须补充才能通过校验导出</td><td className="text-red-300 py-1.5 font-medium">是</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-yellow-400 py-1.5">待确认</td><td className="text-yellow-400 py-1.5">警告</td><td className="text-gray-300 py-1.5">三相1芯线径 &lt; 25mm²，无法自动判断展开</td><td className="text-gray-300 py-1.5">否</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-yellow-400 py-1.5">设备重复</td><td className="text-yellow-400 py-1.5">警告</td><td className="text-gray-300 py-1.5">同盘柜内非SPARE设备名重复</td><td className="text-gray-300 py-1.5">否</td></tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-blue-400 mb-2">空开类型与期望芯数</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• <strong>三相空开（3P/4P）</strong>：期望 5 芯（3根相线 + 1根零线 + 1根地线）</li>
                      <li>• <strong>单相空开（1P/2P）</strong>：期望 3 芯（1根相线 + 1根零线 + 1根地线）</li>
                      <li>• <strong>DCP 单电流表</strong>：保留原空开编号，优先按线型芯数展开。无线型或无法解析芯数时，1P/2P 展开 3 行，3P/4P 展开 5 行。颜色、号码管和两端接线沿用交流生成规则。普通设备和名称含 DC 或 DC24V 的盘柜条目使用 P/N/PE 号码管后缀，带盘柜标识且无直流标记的条目沿用交流后缀。SPARE 的线型留空，同样按 P 数展开并生成接线</li>
                      <li>• STS/UPS/MP 设备且 R/S/T 全空时视为盘柜跳线，允许特殊处理</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">校验结果交互</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• <strong>类别标签筛选</strong>：校验后按类别显示标签（含数量），点击可快速筛选表格中对应类别的条目，再次点击恢复全部显示</li>
                      <li>• <strong>修正操作</strong>：在「修正后线型」列中编辑线型，相数不匹配时可修改蓝色P数，编辑后复制粘贴可批量修正</li>
                      <li>• <strong>应用修正</strong>：点击「应用修正并重新校验」将修正写入数据并重新执行全部校验</li>
                      <li>• <strong>跳过校验导出</strong>：直接使用当前线型导出，忽略相数/芯数问题，但线型为空仍阻断导出</li>
                      <li>• <strong>校验规则弹窗</strong>：点击「校验规则」按钮查看所有校验规则的详细说明</li>
                      <li>• <strong>导出校验结果</strong>：将当前校验问题导出为独立 Excel 文件</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-green-400 mb-2">输出线型预览</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 校验后，双拼线和自动展开条目会出现在输出线型预览区域</li>
                      <li>• 相同原始线型的条目合并为一行显示，鼠标悬停可查看合并详情</li>
                      <li>• 可编辑输出线型，修改会同步应用到所有合并条目</li>
                      <li>• 双拼线示例：YJV 1*150mm² → YJV 1*150mm²双拼*4+接地*1（三相）</li>
                      <li>• 自动展开：三相 1 芯线径 ≥ 25mm² 时自动展开为 *4</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-purple-400 mb-2">全局操作</h4>
                    <p className="text-gray-300 text-sm">页面顶部全局按钮在电力拉线表页面的功能：</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• <strong>保存</strong>：将导入的电力负载数据保存到浏览器本地存储</li>
                      <li>• <strong>导出</strong>：执行导出操作（等同页面内导出按钮）</li>
                      <li>• <strong>重置</strong>：清除所有导入数据和校验结果</li>
                      <li>• 导出完成后会显示结果；失败时可从「事件记录」按事件编号检查线型来源、负载行、校验结果、工作表名称及异常堆栈</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-purple-400 mb-2">特殊豁免规则</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• <strong>Q01 跳过</strong>：交流负载表的盘柜总空开（Q01）不参与校验</li>
                      <li>• <strong>SPARE 跳过</strong>：设备名含 SPARE（不区分大小写）的预留点位不参与校验</li>
                      <li>• <strong>STS/UPS/MP</strong>：设备名含 STS/UPS/MP 时，R/S/T 全空允许通过，线型为空时允许（盘柜跳线场景），豁免重复检测</li>
                    </ul>
                  </div>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">双拼线和自动展开有什么区别？</summary>
                    <p className="text-gray-400 text-sm mt-2">双拼线指两根相同规格的电缆并联使用（如两根 1*150mm² 并联），在线型中标注「双拼」关键字。自动展开指三相空开搭配 1 芯主电缆且线径 ≥ 25mm² 时，系统自动将单根电缆展开为 4 根并联（R/S/T/N 各一根），并在输出线型中添加「*4」后缀和接地线。两者都会出现在输出线型预览区域供用户确认。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">跳过校验导出和直接导出有什么区别？</summary>
                    <p className="text-gray-400 text-sm mt-2">「跳过校验导出」允许忽略相数和芯数不匹配，线型为空仍会阻断。「跳过校验直接导出」不执行校验，空线型按空白导出。两者均使用已确认的来源列，且不会修改原文件。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何修改空开的P数？</summary>
                    <p className="text-gray-400 text-sm mt-2">仅「相数不匹配」类别的条目可以修改P数。在校验结果表格中，P数列显示为蓝色表示可编辑，直接输入新的P数值（1~4），然后在「修正后线型」列中修正线型，点击「应用修正并重新校验」即可。</p>
                  </details>
                </div>
              </section>

              <section id="event-records">
                <h3 className="text-xl font-semibold text-white mb-4">事件记录</h3>
                <div className="bg-gray-700 rounded-lg p-4">
                  <ul className="space-y-2 text-sm text-gray-300">
                    <li>• 点击页眉中的「事件」按钮可随时打开记录浮层，查看本机会话的输入文件信息、操作、校验、结果与异常，也可搜索并按功能或状态筛选。关闭浮层回到原页面，正在编辑的数据和配置保持不变。</li>
                    <li>• 选中事件后按需加载时间线和处理详情；处理大量字段时可展开并分段、分页浏览。</li>
                    <li>• 反馈问题时，按本地时间设置起止范围（按事件开始时间，包含结束分钟，留空不限），再按功能、状态或关键词缩小范围。建议包含出错前的输入、操作和失败事件。</li>
                    <li>• 点击「导出事件」，可填写复现步骤、预期结果或优化建议。选择「导出全部筛选结果」会包含所有分页。也可跨页勾选一条或多条后点「导出勾选项」，仅导出仍符合当前筛选的勾选项。点击行只查看详情，勾选框单独控制导出。</li>
                    <li>• ZIP 反馈包包含时间线 timeline.txt、清单 manifest.json 和 events 目录下的事件 JSON。解压后可用「打开事件文件」逐条检查。包内可能包含业务数据、路径、搜索词和问题说明，请检查后自行发送，程序不会自动上传。</li>
                    <li>• 顶部显示本地事件文件总大小。「清理事件」可清除全部或三天、七天、一个月前的记录，按本地日历回退到相同时刻，月末取上月最后可用日期。清理不受筛选和勾选限制，确认前请核对条数和预计大小。清除后无法恢复，会保留清理操作的新记录。</li>
                    <li>• 桌面版以结构化 JSON 文件保存在应用用户数据目录下的 logs/events，支持在应用内打开对应文件或所在目录。</li>
                    <li>• 网页版存放在当前浏览器的本地数据库中；下载事件 JSON 后可以通过「打开事件文件」查看。清除浏览器网站数据会清除本地记录。</li>
                    <li>• 记录包括操作时间、输入文件名与大小、模块处理数据、异常堆栈及输出结果。输入工作簿原文件不会自动附入。指定的密码和令牌等字段会遮蔽，文本内的敏感信息仍需自行检查。</li>
                  </ul>
                </div>
              </section>

              <section id="pt-mode">
                <h3 className="text-xl font-semibold text-white mb-4">PT模式说明</h3>
                <div className="bg-gray-700 rounded-lg p-4 space-y-4">
                  <div>
                    <h4 className="text-sm font-medium text-orange-400 mb-2">PT模式选项</h4>
                    <ul className="text-gray-300 text-sm space-y-1">
                      <li>• <strong>单PT</strong>：AI = 1（适用于单个压力变送器）</li>
                      <li>• <strong>仅主阀</strong>：AI = 主阀数量（每个主阀带一个PT）</li>
                      <li>• <strong>所有阀门</strong>：AI = 总阀门数（每个阀门带一个PT）</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-blue-400 mb-2">仅PT模式（VDP/VMP）</h4>
                    <p className="text-gray-300 text-sm">勾选"仅PT"选项后：</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• DI：不计算阀门数量，只计算勾选项和额外DI</li>
                      <li>• DO：不计算阀门数量，仅计算额外DO</li>
                      <li>• AI：正常计算，不受影响</li>
                      <li>• 阀门配置仍可编辑，用于计算AI点数</li>
                    </ul>
                  </div>
                </div>
              </section>

              <section id="conflict-detect">
                <h3 className="text-xl font-semibold text-white mb-4">地址冲突检测</h3>
                <div className="bg-gray-700 rounded-lg p-4">
                  <ul className="text-gray-300 text-sm space-y-2">
                    <li>• 系统会自动检测地址段是否重叠</li>
                    <li>• I区（DI/AI）只与I区模块比较，Q区（DO/AO）只与Q区模块比较</li>
                    <li>• 手动修改地址后按Enter键或点击其他位置提交，系统会立即检测冲突</li>
                    <li>• 导出Excel前系统会全面检查所有地址，发现冲突会阻止导出</li>
                    <li>• 冲突时会显示详细的冲突信息（盘柜名、站点名、模块名、地址区、地址段）</li>
                    <li>• 冲突后地址会自动恢复为修改前的值</li>
                  </ul>
                </div>
              </section>

              <section id="point-check">
                <h3 className="text-xl font-semibold text-white mb-4">点位核对</h3>
                <div className="bg-gray-700 rounded-lg p-4 space-y-4">
                  <div>
                    <h4 className="text-sm font-medium text-orange-400 mb-2">两阶段核对流程</h4>
                    <ol className="text-gray-300 text-sm space-y-1 list-decimal list-inside">
                      <li>先导入设备点位表作为必须的基准，读取“设备名称”“设备类型”“所属盘柜”和“备注”；说明行自动忽略，备注含“非IO”的设备不参与 IO 核对，但会保留给 PLC 通讯核对。</li>
                      <li>导入 IO 表并核对全部业务 Sheet。先执行设备点位表→IO表正向核对并记录已匹配的具体 Sheet/行，再执行 IO表→设备点位表反向核对；只有 IO 阶段无缺失、无重复、无多余、无盘柜不符时，才可继续导入 STEP7通讯点表。</li>
                      <li>两阶段结果按上下全宽布局显示；未通过项使用只读 Excel 控件，来源统一为拼接文本：IO 为“Sheet｜J列 IO 地址”，PLC→IO 为“通讯 Sheet｜该点位行 PLC-Tagname（如 DET01｜DET003）”，IO→PLC 为“IO 盘柜 Sheet｜J列 IO 地址”，不再单独增加 PLC-Tagname 列，支持表头下拉筛选、多列排序、状态色、行号、列宽调整和表内滚动，可直接框选单元格或区域复制。</li>
                    </ol>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-blue-400 mb-2">IO 表规则</h4>
                    <ul className="text-gray-400 text-xs space-y-1">
                      <li>• Q 列 Equipment 按设备类型分组，R 列 Equipment ID 与设备点位表“设备名称”核对；EMO 同时兼容 EMO、EMO_NC、EMO_NO。</li>
                      <li>• 设备备注沿用 IO 详情生成规则：LAU“带测试按钮”派生的 TEST 点位按原 LAU 识别；VMB“带扩充口气动阀”派生的 AEXP 点位及 VDB/VDP/VMB“[X]进[Y]出”调整后的点位仍归属原设备。</li>
                      <li>• 跨表比较 O、R、B 和设备名称时，“-”与“_”视为同一分隔符，并忽略点位中的空格、制表符等空白字符；结果明细仍显示原始单元格文本。</li>
                      <li>• 同一设备的 R 列只出现一次时直接通过；出现多次时，才要求对应 O 列 TagName-SCADA 非空且唯一，所有重复行都会列出。</li>
                      <li>• 设备点位表“所属盘柜”必须与匹配 IO 点位所在 Sheet 一致；盘柜名称比较不区分大小写和“-”/“_”，并兼容 Sheet 末尾的“_IO”。不一致时独立列出期望盘柜、实际 Sheet 和行号。</li>
                      <li>• 固定说明 Sheet、标题行、重复标题行和 O:R 范围带删除线的取消点位不参与核对；R 列为空会作为缺失列出；同一 R 列 Equipment ID 归属于多个设备类型时标记为“设备类型不一致”。</li>
                      <li>• 正向核对完成后，未被设备点位表匹配的 IO 源行标记为“多余”，提示“设备点位表中没有该项目”；Q 列为 Panel 的盘柜自身报警点位从该反向核对中排除。</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-green-400 mb-2">STEP7通讯点表规则</h4>
                    <ul className="text-gray-400 text-xs space-y-1">
                      <li>• STEP7通讯点表生成仅支持西门子 PLC。选择 400H/STEP7 或 1500H/TIA 模板，再选择一套 PLC 单独导出；1500H 使用 CPU及从站 Sheet，设备 Sheet 沿用统一模板。</li>
                      <li>• 设备 Sheet 的 A 列 SCADA-Tagname 与 B 列 IO-LIST-Tagname 同步填入相同文本，未分配时两列留空。原有公式仍引用 A 列。若导出后手动调整标签，请同时修改 A、B 两列。</li>
                      <li>• DB 和 FC 工具使用 B 列读取 IO 标签，按 C 列或 E 列的 PLC-Tagname 匹配结构体。例如 DET 的 A、B 列可以同为 AREA_01，E 列仍为 DET001。</li>
                      <li>• 普通设备按 Equipment ID 合并为一个结构体，GE 按每个有效 DO 点位生成结构体；未出现的已支持设备类型仍保留空白模板，模板容量不足时按 DB 号段扩展。</li>
                      <li>• 主用编号以 CS-GMS-PLC.asc 为准。普通 DET 使用 DB60–99，氧气 DET 从 DB59 向 DB54 扩展。风机、门禁、广播分别使用 DB211、DB212、DB213，扩展共享 DB214–219。</li>
                      <li>• IO 中 Equipment=DET 且 Equipment ID 或 TagName-SCADA 含独立“_O2_”段的设备写入 DET_O2_01；其他 DET 写入 DET01 起始 Sheet。</li>
                      <li>• 氧气侦测器每台对应 20 行通讯明细，每张表最多 80 台。第 81 台从 DET_O2_02 的首组明细开始，结构体编号接续为 DET_O2_081。</li>
                      <li>• 氧气侦测器预报警使用 .ALM0，一段报警使用 .ALM1。两行均引用同一设备的 A 列标签，地址分别取对应字节的第 0 位和第 1 位。</li>
                      <li>• O2 DET 由名称规则初步识别，生成前会弹窗显示候选总数和来源明细。取消勾选的候选会回到普通 DET 池，确认后继续导出。</li>
                      <li>• PT、HT/TT 以及当前配置为干接点的 VDB、VDP、VMB、VMP 默认合并到 DB171 的 PT_TT Sheet；排序按设备类型配置、盘柜和 IO-List 行顺序。容量不足时分为 VDB/VDP/VMB、VMP、PT/HT/TT 三组，按 PT/TT 预留 DB 连续扩展。</li>
                      <li>• 除 EQ、DET、DET_O2 外，每个有效 AI 点位占用一个模拟量结构体，通讯表 B 列写入该点的 TagName-SCADA，同一设备的多个 AI 属性点位分别占用结构体。</li>
                      <li>• 导出会沿用模板的完整格式信息，包括单元格样式、字体、填充、边框、公式、合并、行高、列宽、工作表视图和标签颜色。</li>
                      <li>• 导出文件名保留 IO 文件名前的项目关键字，以 PLC 名称中的 GMS/GDS 和后续编号为准，统一使用下划线，并追加通讯点表和 YYYYMMDD_HHmm 时间。</li>
                      <li>• 遍历所有 Sheet，但只读取 B 列标题为 IO-LIST-Tagname 的设备通讯 Sheet，标题行、空值、斜杠、横线和带删除线的 B 列不参与核对。</li>
                      <li>• 第一次将 B 列与 IO 表 O 列核对；未匹配的行进入第二次核对，再与 IO 表 R 列核对。</li>
                      <li>• 两次 IO 核对均未找到时，再与设备点位表中备注为“非IO”的设备名称核对；唯一匹配可通过，重复仍报错。</li>
                      <li>• 完成上述 PLC→IO 正向核对后，再逐条反向核对普通 IO：先以 R 列匹配 PLC B 列，未找到时再以 O 列匹配 B 列；Panel 和 Power 盘柜自身点位跳过，两次均未找到的普通 IO 行标记为“多余”。PLC来源直接使用该点位行的 PLC-Tagname 值拼接在通讯 Sheet 名后，IO来源使用盘柜 Sheet 名和 J 列绝对地址拼接。</li>
                      <li>• PLC 表 B 列重复或 IO 表 O 列不唯一会标记为“重复”；通讯表独有行和普通 IO 独有行均标记为“多余”。R 列允许对应同一设备的多个 IO 点位。</li>
                    </ul>
                  </div>
                </div>
              </section>

              <section id="engineer-tools">
                <h3 className="text-xl font-semibold text-white mb-4">工程师小工具</h3>
                <div className="bg-gray-700 rounded-lg p-4 space-y-4">
                  <div>
                    <h4 className="text-sm font-medium text-orange-400 mb-2">功能概述</h4>
                    <p className="text-gray-300 text-sm">工程师小工具使用两行标签，第一行提供 9 个通用工具，第二行依次提供 410-5H PO计算、InTouch 和 STEP7 工具。</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• <strong>信号转换</strong>：mA / 模拟量 / 工程量三向实时转换</li>
                      <li>• <strong>压力换算</strong>：12 种压力单位实时换算</li>
                      <li>• <strong>温度换算</strong>：摄氏度/华氏度/开尔文/兰氏度换算</li>
                      <li>• <strong>数据大小</strong>：Bit/Byte/KB/MB/GB/TB/PB 多单位实时换算</li>
                      <li>• <strong>进制换算</strong>：2/8/10/16/32 进制及 2-36 任意自定义进制换算；二进制支持寄存器位宽、字节顺序和字节内位序</li>
                      <li>• <strong>寄存器字序核查</strong>支持 32 位和 64 位有符号整数、无符号整数及浮点数。按地址递增粘贴原始值，比较常用字序和字内字节交换。填写期望值或范围可同时核对多个样本，也可以仅凭期望值反推出各排列应读到的寄存器。</li>
                      <li>• 在候选表中选择一项可追溯每个字节的源地址、查看位图并复制转换规则。高级排列支持所有 24 种四寄存器字序、手动排列字节和实际位反转。位显示顺序只影响位图。</li>
                      <li>• <strong>ASCII 码转换</strong>：编辑文本或十进制、十六进制、二进制、八进制数值即可双向实时转换；每项对应一个字符，使用空格、换行、逗号或分号分隔。仅支持标准 ASCII 0–127，不支持中文；控制字符保留但可能不可见，非法输入时其他结果清空，避免误用旧值</li>
                      <li>• <strong>CRC16校验</strong>：Modbus CRC16 校验码计算</li>
                      <li>• <strong>表格工具</strong>：行合并表格生成器 + 后缀公式生成器</li>
                      <li>• <strong>410-5H PO计算</strong>：按 CS、设备资源、CFC预留、IO模块和通讯从站估算 Code/Data，并按双维度对照表计算 PO 授权数量</li>
                      <li>• <strong>InTouch工具</strong>：动画条件生成与报警组层级展示</li>
                      <li>• <strong>STEP7工具</strong>：包含 DB 工具、FC 工具、自动组态和 PIW符号生成</li>
                      <li>• STEP7 各处理工具会将运行日志及错误详情保存为 TXT；处理日志旁的“打开详细日志”可由系统默认文本程序查看，桌面版日志位于应用用户数据目录</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">410-5H PO 计算</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• CS 预留固定为 Code 312382 byte、Data 154236 byte；侦测器接口可选 DET_SUB_5_3、DET_SUB_5_5、DET_SUB_10_10，对应 Code 基数 482、526、746，Data 基数为 57</li>
                      <li>• 每满 80 个侦测器额外计 1 个 DET 资源单元；EMO、报警灯、阀门输出、VG、PT/HT 使用页面显示的 Code/Data 基数逐项累加</li>
                      <li>• CFC 预留在设备资源与 CS 资源合计后增加 Code 30%、Data 40%，再分别除以 1024 并向上取整为 Kbyte</li>
                      <li>• Code 与 Data 按《PO数量对照表》的双维度档位取矩阵 PO；数学模型参考 PO 加上每 5 个 IO 模块至少 1 个 PO、每个通讯从站 4 个 PO 后，与矩阵 PO 比较取较大值作为最终结果</li>
                      <li>• 点击“查看数量对照表”可在放大的浮层中完整查看 A1:S19 工作表；包含轴标题、索引、单位、空白单元格和原表填充色，由只读 Handsontable 显示，列宽随窗口调整，不随当前估算输入变化</li>
                      <li>• 同时提供数学模型参考：许可 PO 数 ≈ 51 ×（Code_MB + Data_MB）− 12；该值独立于矩阵结果，仅用于快速交叉估算</li>
                      <li>• CFC 预留存在较大误差；超过对照表最大 16384 Kbyte 时仅按最大档位估算，必须以实际编译和授权需求复核</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">STEP7 自动组态</h4>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>没有上传模板时，使用内置 CS-GMS-PLC01。规格为 410-5H V8.2、ET200SP HA 双 IM V1.2、单一 PNIO 子网，STEP 7 V5.6 + SP2 + HF3 Chinese，FILEVERSION 3.2。提供 DI 8/16/32、DO 8/16/32、AI 8/16、AO 4/8 点母版。</li>
                      <li>内置模板按项目设置 CPU 和 IM 名称及 IP。两侧 PROFINET 控制器与 IM 使用同一子网。BUS 自动组态须上传或粘贴项目 CFG 底稿。</li>
                      <li>上传或粘贴完整的 CFG 后选择一个从站母版。CPU、网络及从站型号以模板为准，其他原有从站保留。HA PROFINET 母版的 IM 必须共用同一子网。</li>
                      <li>模板内所选从站或同一 I/O 系统下同型号、同版本的从站必须提供所需 I/O。工具按类型、点数和 I/Q 地址长度匹配，优先使用所选从站中的模块。可用 DI16、DQ32、AI8、AQ 4 等格式注明模块规格。缺少类型、点数或地址规格不匹配时中止生成。</li>
                      <li>上传模板时，I/Q 地址取自项目槽位，从站 IP 在模板子网内分配。PROFIBUS 项目使用对应母版及项目已填写的站号，空白站号按模板网络分配。点击“生成 CFG”预览并下载。</li>
                      <li>在 HW Config 工程副本中导入，核对网络地址、物理槽位和参数。特殊硬件或网络配置可在 STEP7 中手工调整。</li>
                    </ol>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">PIW符号生成</h4>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>上传目标 PLC 最新完整 ASC 和 IO-List，多 PLC 时选择对应 PLC。工具自动扫描有注释且 O:R 无删除线的 AI 点位，按 J 列 PIW 地址识别记录。</li>
                      <li>已有 PIW 时更新注释并沿用原符号名和类型。缺少时用 O 列名称新增 INT 符号，O 列为空时使用 AI_PIW_加地址。生成日志列出新增数量、冲突、重复和原表差异。冲突或重复会阻止导出。</li>
                      <li>下载全量 ASC，原表非 PIW 行原样写回。逗号分列源按列追加，STEP7 定宽源按原布局追加。统一输出无 BOM 的 GBK 和 CRLF。新增或更新的注释将英文逗号转为中文逗号，超出 80 字节时按完整字符截断并提示。</li>
                    </ol>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">STEP7 DB 工具通用操作</h4>
                    <p className="text-amber-300 text-xs mb-2">重要：DB 工具源文件必须为绝对地址格式，不支持符号地址源码。</p>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>进入“STEP7工具”，选择“DB工具”及需要使用的子工具</li>
                      <li>源码、通讯表、IO-List 和辅助表格均通过各自的导入按钮选择；点击行内空白不会打开文件选择器</li>
                      <li>在左侧导入 TXT/STL 源码，或切换到“粘贴”后直接粘贴完整源码</li>
                      <li>在右侧导入工具要求的 Excel 表格，确认页面已正确识别源码信息</li>
                      <li>根据需要先执行模块或 DB 扩展，再执行注释写入</li>
                      <li>处理完成后可复制结果或下载 TXT；原始文件不会被直接覆盖</li>
                    </ol>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 点击“清除”会同时清空已导入源码、粘贴内容、Excel 表格、分析结果、日志和处理结果</li>
                      <li>• 扩展前会显示安全确认区域。DET 和 UDT 工具会列出拟新增的 DB 编号，请先在 STEP7 中确认这些编号均未被占用</li>
                      <li>• 确认 DET/UDT 扩展后只暂存新增 DB 源码，不会提前写入注释或显示可复制/下载结果；请再次点击“写入注释”生成最终文本</li>
                      <li>• 如发现默认编号已被占用，可填写未占用的“安全起始 DB”，编号列表会立即更新；确认后将从该编号开始连续扩展</li>
                      <li>• 如果目标 DB 编号已被占用，继续导入扩展结果可能覆盖现有程序 DB，且工具无法自动复原</li>
                    </ul>
                    <p className="text-gray-400 text-xs mt-2">所有 DB 注释工具统一处理删除线点位：不写入新注释，并将源码已有行尾注释清空为 `//`；声明和初值保持不变。</p>
                    <p className="text-yellow-300/80 text-xs mt-2">维护注意：当前 EMO 和侦测器处理块的 LAU/GE 接口仍统一写入 SPARE，通讯表 C 列 Interlock-VAVLE-Tagname、D 列 Interlock-LAU-Tagname 尚未自动生效。生成后仍需人工核对联锁；后续启用自动联锁时将按目标结构体实际 DB、接口容量和删除线状态严格校验。</p>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">IO 注释同步</h4>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>导入或粘贴包含 DI/DO 结构体的 STL 源码，并导入 IO-List Excel</li>
                      <li>STEP7 工具导入 IO-List 后会按 Config 识别 PLC；单 PLC 自动使用，多 PLC 请选择 PLC，工具只读取该 PLC 归属的盘柜 Sheet（兼容 `_IO` 后缀和 `-`/`_` 名称差异）。DET_TAPE 通讯分支不使用 IO-List。</li>
                      <li>检查页面识别出的 DI、DO 模块数量和每模块点数；需要调整时填写目标数量和点数后应用模块扩展</li>
                      <li>点击“开始同步”，工具按 IO 地址读取 Description 并替换声明行尾注释</li>
                      <li>检查处理日志中的匹配数量和警告，再复制或下载结果</li>
                    </ol>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• HA DI 的 QDI 诊断点不写入设备注释，但模块扩展会同步调整 QDI 声明和 BEGIN 初值</li>
                      <li>• O:T 任一非空用于判断占用；O:R 任一删除线表示取消，仅清空对应行尾注释；声明和 BEGIN 初值保持不变，S:T 删除线不参与取消判断</li>
                      <li>• IO-List 中未使用或已取消的点位均保留声明和空注释</li>
                      <li>• 完全没有对应地址的预留模块会清空声明行尾旧注释，但保留声明和 BEGIN 初值；仅汇总记录一次，不计入点位数量校验</li>
                      <li>• 模块扩展不会新增 DB 编号，但会改写 STRUCT、初值及 HA QDI 内容，确认前应保留原始源码备份</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">DET 块注释写入</h4>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>导入或粘贴非 UDT 的 DET 源码，再导入 STEP7 通讯点表</li>
                      <li>通讯点表中至少应有一个以 DET 开头的 Sheet，且 B2 为 IO-LIST-Tagname、E2 为 PLC-Tagname</li>
                      <li>如源码出现其他 DET 前缀，先按照页面提示归类为普通或氧气结构。映射表暂未分配 DET_TAPE 号段，通讯表中的 TAPE 数据会跳过，TAPE 源码会中止处理</li>
                      <li>点击“写入注释”，检查未匹配名称后复制或下载结果</li>
                    </ol>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 写入时按通讯表 E/F 列校验结构体名称和实际 DB；源码数量不足时，在对应 DB 的外层 END_STRUCT 前补声明、END_DATA_BLOCK 前补 BEGIN 初值</li>
                      <li>• 通讯点表 B:E 任一单元格带删除线时不写入注释，并清除源码中已有的行尾注释</li>
                      <li>• 每个 DET DB 必须包含 1 个 SPARE，容量上限为 80 个 DET；只处理源码已有 DB，通讯表中的其他 DB 会跳过并记录，新增完整 DB 仍使用安全扩展功能</li>
                      <li>• 普通 DET 使用 DB/FC60–99，DET_O2 使用 DB/FC54–59；源码网络中的 DET 结构体 DB 必须与外层 FC 同号。氧气旧 DB/FC89 会迁移至 DB/FC59</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">UDT 数据块注释写入</h4>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>导入或粘贴 UDT 数据块源码，确认页面显示的设备类型、DB 数量和每 DB 结构体数量正确</li>
                      <li>导入 STEP7 通讯点表。B2 为 IO-LIST-Tagname，C2 或 E2 为 PLC-Tagname。兼容 EQ 模板的 PLC_Tagname 表头。</li>
                      <li>点击“写入注释”，工具根据 PLC-Tagname 查找对应的 IO-LIST-Tagname 注释</li>
                      <li>需要扩展时填写新增 DB 数量；如默认编号已占用，在安全确认区域填写新的起始 DB，核对更新后的编号列表再确认</li>
                    </ol>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 工具仅适用于 UDT 结构体，只替换 UDT 声明行尾注释</li>
                      <li>• 通讯点表从 B 列到 DB 列（B:D 或 B:F）任一单元格带删除线时不写入注释，并清除源码中已有的行尾注释</li>
                      <li>• 写入时按通讯表 C/D 列或 E/F 列校验结构体名称和实际 DB。源码数量不足时只在对应 DB 的声明区和 BEGIN 初值区补齐，不改动块首尾及其他 STL 文本</li>
                      <li>• 工具会联合分析多条名称推断设备类型和编号宽度，设备编号可以从 001 以外的数字开始</li>
                      <li>• VG/PSG、ACS/MJ、PA/PAS/GB 按同类设备匹配；GE Sheet 支持 GC/GR/BSGS/BSGR/VDB/VMB/VDP/VMP，风机、门禁和广播使用对应中文 Sheet 名</li>
                      <li>• 支持 EMO、EQ/SEI、UVIR、PT/HT/TT、VG/PSG、LAU、FAN/EEF、MJ/ACS、PA/PAS/GB 和 GE</li>
                      <li>• EQ/SEI 使用 DB131。旧源码或通讯表中的 DB11、DB130 自动按 DB131 处理。工程的 EQ 外层 FC 为 FC131，内部逻辑为 FC130。</li>
                      <li>• 源码及通讯表 D 列必须符合对应设备类型号段。通讯表中号位合法但源码未包含的 DB 会跳过并记录</li>
                      <li>• DET 和 UDT 整块扩展均检查允许号段及连续可用容量，超限中止。确认前须核对目标 CPU 的实际块占用，风机、门禁、广播共享 DB214–219</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">FC EMO处理块</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 仅导入使用绝对地址的 STL 源码；工具识别新旧 EMO 网络，输出外层 FC121、内部 FC120、结构体 DB121</li>
                      <li>• 同时导入以 EMO 开头的 STEP7 通讯点表和 IO-List，通讯表 E 列编号必须从 EMO001 连续</li>
                      <li>• 通讯表 B 列为空或带删除线表示对应 EMO 已删除，结果会删除该网络但保留后续有效编号</li>
                      <li>• NC/NO 地址从 IO-List 的 J 列读取并固定写入 DB3；标题会去除“常开触点/常闭触点”后缀</li>
                      <li>• 外层 FC121、内部 FC120、EMO 结构体 DB121；旧 FC111 调用会迁移到 FC120。LAU/GE 空接口分别使用 DB201.SPARE、DB221.SPARE</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">FC LAU处理块</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 仅导入使用绝对地址且仅含一个外层 FUNCTION FC 的 STL 源码；工具识别 CALL FC200/旧 CALL FC201，输出外层 FC201、内部 FC200、结构体 DB201</li>
                      <li>• 通讯点表必须包含 LAU Sheet，B2 为 IO-LIST-Tagname、C2 为 PLC-Tagname；C 列须为 LAU 三位编号并从 LAU001 连续，错误格式会定位到单元格</li>
                      <li>• LAU 预设默认跟随“设备类型配置”的当前点数，也可在工具内统一选择红蜂鸣合并、红黄蜂鸣或绿灯独立</li>
                      <li>• 工具按预设生成的 TagName/Description 后缀读取 IO-List；Q 地址固定写入 DB4，网络标题使用排除点位后缀后的 Description</li>
                      <li>• TEST_DI 优先从 IO-List 中对应 LAU 的 TEST 点位读取 I 地址并写为 DB3；找不到 TEST 点位时回退为 `DB5.DBX 0.0`</li>
                      <li>• 勾选“测试按钮常闭”后，TEST_DI 输入操作符由 `A` 改为 `AN`，仍写入 `L 0.5`；未勾选时使用 `A`</li>
                      <li>• 红蜂鸣合并的 G/BUZZER、红黄蜂鸣的 G 使用 DB201 结构体固定偏移；绿灯独立的 G/Y/R/BUZZER 均从 IO-List 读取</li>
                      <li>• 通讯表 B 列为空或带删除线时删除对应网络；缺失网络按现有模板扩展，处理结果可清除、复制或下载 TXT</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">FC GE处理块</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 同时导入 STL/TXT、STEP7 通讯点表和 IO-List；一个源码文件可包含多个 `FUNCTION FC ... END_FUNCTION`，每个设备网络必须且只能有一个内部调用，输出统一为 FC210</li>
                      <li>• 生成范围由源码决定：源码中只含 GE、风机、门禁或广播中的哪些类别，就只处理和扩展这些类别；通讯表中的其他类别不会生成</li>
                      <li>• 通讯表匹配 GC/GR/BSGS/BSGR/VDB/VMB/VDP/VMP、风机、门禁、广播 Sheet，B2/C2 必须为 IO-LIST-Tagname/PLC-Tagname，D 列提供结构体 DB</li>
                      <li>• GE 每 300 个结构体分配同号 DB/FC221–250，FC220 为 GE 总控。风机、门禁、广播分别使用 FC211、FC212、FC213</li>
                      <li>• 通讯表 B 列为空或带删除线时删除对应网络，此类取消行无需 D 列；有效网络的外层 FC、内部 FC210 和结构体 DB 会按通讯表编号校验。</li>
                      <li>• 隔离类型优先读取 IO-List Q 列 Equipment。VDB、VMB、VDP、VMP 属于阀箱，Gas Cabinet、GC、GR、BSGS、BSGR、Mixer 属于气柜。Q 列为空时，GE 按通讯 B 列识别，如 VMB02A-05、GC01A。风机、门禁、广播专用表按表类别回退。</li>
                      <li>• Q 列填写非预设类型时直接手动指定。类型冲突或无法识别时也需确认。可逐条选择，或筛选后跨页批量填写待选项，已选项不会被覆盖。全部选好再生成。更换文件、源码或 PLC 后需重新确认。</li>
                      <li>• IO-List 优先按 O 列 TagName 匹配（忽略大小写、空白并兼容 `-`/`_`）；O 列无匹配时仅回退到唯一的 R 列设备名称行。J 列必须为有效 Q 地址并写入 DB4，TITLE 使用 P 列完整 Description</li>
                      <li>• 匹配点位缺失、重复、O:R 带删除线或 J 列不是 Q 绝对地址时会中止生成；特殊隔离规则仍应在导入 STEP7 前人工复核</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">FC 侦测器处理块</h4>
                    <p className="text-amber-300 text-xs mb-2">重要：FC 工具必须使用绝对地址格式的 STL 源文件，不支持符号地址源码。</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 普通 DET 使用 DB/FC60–99，DET_O2 使用 DB/FC54–59，两类可同批处理。DET_TAPE 单独生成，F 列填写工程确认的可用编号。通讯点表 B 列为 IO-LIST-Tagname，E 列为 PLC-Tagname，F 列为 DB 号和结构体起始字节。</li>
                      <li>• 内部 FC 下拉会同步 CALL FC 及 LAU/GE 接口数量，GE 空接口使用 DB221.SPARE；氧气结构可勾选 FC109 斜率专属调用，ALM_MODE 自动为 1</li>
                      <li>• DET 预设支持单模拟量、二段干接、一二段干接、一二故障干接。按 IO-List O 列精确匹配，_PV 必须为 PIW，干接点的 I 位地址转换到 DB3。</li>
                      <li>• 故障 _SF → FLT_IN（L0.0），预报警 _A0 → ALM0_IN（L0.1），一段 _A1 → ALM1_IN（L0.2），二段 _A2 → ALM2_IN（L0.3）。未启用的接口使用 DB5.DBX 0.0。若提示接口不匹配，请检查源码的 CALL 参数和每个 L 位前的 A/AN 输入指令。</li>
                      <li>• 复核旧版生成的源码时，请同时检查干接点地址和网络顺序。若原模板的 SAVE/BEC 收尾网络已移到设备调用前，请使用原始模板重新生成。</li>
                      <li>• 预设需要的报警点未在 IO 表找到时，对应 L 输入使用 DB5.DBX 0.0 并在结果日志列为警告；PV 缺失、IO 点 O:R 带删除线、地址非法、重复或 Description 不完整仍中止</li>
                      <li>• 每次生成均会在应用日志目录写入 DET_FC_*.txt 详细处理日志；点击“打开详细日志”可使用系统默认文本程序查看，浏览器运行时则下载并打开日志 TXT</li>
                      <li>• TAPE 需要额外 A:F 对照表，但不读取 IO-List；未勾选模式2使用 AI_IN，勾选模式2使用 ALM0/1/2_IN 与 FLT_IN，TITLE 注释直接使用通讯表 B 列值。TAPE及区域隔离模板均以数据Sheet作为第一个工作表、说明Sheet置后，数据Sheet第2行是自动忽略的填写说明，实际数据从第3行开始</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">FC VG处理块</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• VG 与 PSG 均表示真空负压表；通讯点表必须且只能使用其中一种别名 Sheet，同时存在 VG 和 PSG Sheet 时会中止生成</li>
                      <li>• 通讯 Sheet 的 B2/C2 必须为 IO-LIST-Tagname/PLC-Tagname；B/C/D 列分别提供 IO TagName、VG/PSG 结构体编号和实际 DB。取消行 B 列为空或带删除线时不要求 D 列</li>
                      <li>• 外层使用 FC181–189，旧外层 FC170/180 自动迁移为 FC181；内部调用统一为 FC180，旧 FC171/181 会迁移。旧 DB17 映射到 DB181，活动点位 DB 需在 DB181–189</li>
                      <li>• 源码设备网络必须且只能包含一个 FC180 调用；输出会校验外层 FC、CALL 和通讯 D 列结构体 DB，缺失网络仍追加到最后一个 VG/PSG 外层</li>
                      <li>• 通讯表 B 列为空或带删除线时删除对应网络；源码有但通讯表没有的 VG/PSG 网络同样删除，通讯有效但源码缺少的网络按模板扩展</li>
                      <li>• IO-List 按 R 列 Equipment ID 区分大小写精确唯一匹配，J 列 I 位地址转换为 DB3 并写入 L 0.0，P 列删除末尾“_报警”后写入 TITLE</li>
                      <li>• IO 缺失或重复、O:R 删除线、J 列不是 I0.0 至 I8192.7 位地址、P 列为空或不以“_报警”结尾时均中止生成</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">FC PT/HT处理块</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 单次生成只能处理 PT 或 HT/TT 一类，工具根据 STL 中的结构体类型选择对应通讯 Sheet。项目两类都有时，请分别使用各自的 STL 运行两次；HT 与 TT 是别名，单次只能选其中一种 Sheet。不兼容旧版 FM Sheet</li>
                      <li>• 每个上传外层 FC 通过 `PT := DBx.结构体` 对应同号通讯 DB，最多 200 个有效网络；外层使用 FC171–179，旧 FC160/DB30 映射到 FC171/DB171</li>
                      <li>• 通讯 Sheet 的 B2/C2 必须为 IO-LIST-Tagname/PLC-Tagname，D 列必须为 `DB号-结构体起始字节`；SPN_HI/SPN_LO 分别按起始字节 +32/+36 写入</li>
                      <li>• 内部固定 `CALL FC 170` 和 `PT` 接口，并强制写入 `SIG_MODE := 0`、`AI_IN := 0.000000e+00`；结构体名称保留通讯 C 列的 PT/HT/TT 编号</li>
                      <li>• IO-List 按 R 列 Equipment ID 区分大小写精确唯一匹配，J 列必须为 PIW0–PIW8192，P 列完整 Description 写入 TITLE</li>
                      <li>• 通讯 B 列为空或删除线时删除网络；有效点位缺失、重复、O:R 删除线、地址或表格格式错误时中止，缺失网络在其对应外层 FC 内按模板补齐</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">数据大小计算器</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 七个单位（Bit/Byte/KB/MB/GB/TB/PB）同时显示，任意字段可直接编辑</li>
                      <li>• 修改任意单位值后，其余单位自动计算</li>
                      <li>• 当前输入字段白底高亮，计算结果以等宽字体橙色显示</li>
                      <li>• 点击任意结果字段即可切换为输入源</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">信号转换器</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 三个字段同时可编辑：mA 电流、模拟量（PLC Raw Value）、工程量</li>
                      <li>• 修改任意字段，其余两个自动按线性比例换算</li>
                      <li>• 模拟量范围默认 Siemens 标准（5530~27648），可自定义 SPN_LO/SPN_HI</li>
                      <li>• 工程量范围可自定义上下限和单位</li>
                      <li>• 内置 7 种常用量程预设（压力、流量、温度、电压等）</li>
                      <li>• 自动检测输入值是否超出 4-20mA 标准范围或设定范围，给出警告/错误提示</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">进制换算器</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 2、8、10、16、32 进制同时显示，编辑任意字段即可实时换算其他字段</li>
                      <li>• 二进制可选择 8–256 位寄存器宽度、高/低字节顺序和字节内高/低位顺序；显示按字节分组，输入按当前位序还原</li>
                      <li>• 点击“更多”可输入 2 到 36 的任意整数进制，并参与双向换算</li>
                      <li>• 支持负整数、0-9 与 A-Z 数位，字母不区分大小写；非法数位会提示错误</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">InTouch工具：动画条件</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 左侧单列 Excel 控件支持逐行输入或从 Excel 粘贴字段名称，空行自动忽略</li>
                      <li>• 后缀下拉预设固定依次为 Alarm、UnAck、AlarmTotalCount、AlarmUnackCount、Name；右侧输入框非空时优先使用自定义后缀，切换下拉会清空输入框</li>
                      <li>• 运算符支持 or、and、+；每行末尾添加空格、运算符、空格和换行，最后一行不追加运算符</li>
                      <li>• 勾选“工业图形内”后，每个字段前增加 `InTouch:` 前缀</li>
                      <li>• 可粘贴现有条件，工具会自动识别字段、后缀、运算符和 `InTouch:` 前缀，并回填字段表；随后可继续增加字段生成完整结果</li>
                      <li>• 生成结果可直接复制，用于 InTouch 条件表达式编辑</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">InTouch工具：报警组</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 支持导入 CSV 文件，也可通过“表格输入”按钮打开三列表格并直接粘贴数据</li>
                      <li>• CSV 自动识别 UTF-8、UTF-16 与中文 GB18030 编码；支持省略 `:AlarmGroup` 行，从首行解析到下一个 `:MemoryDisc`</li>
                      <li>• A/B/C 分别作为组名、父组名和组注释；解析结果以 React Flow 层级图和明细表同步展示</li>
                      <li>• 层级图按父子关系以树形结构显示，支持拖动、缩放、适配视图和全屏；有子组的节点可折叠/展开</li>
                      <li>• 组数量较多时，可使用“显示到”选择指定层级批量折叠；“展开全部”恢复完整树形结构，并显示当前可见组数与总层级数</li>
                      <li>• “导出 XMind”会将完整报警组树导出为 `.xmind` 文件，节点注释写入报警组 Comment，不受当前折叠状态影响</li>
                      <li>• 未找到的父组会提示并按根组显示</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">InTouch工具：驱动工具</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 支持 SIDIR（西门子）和 OMRONFINS（欧姆龙）；用记事本打开 AAcfg 后完整粘贴，工具会自动识别 OI/DA Server、驱动类型及设备参数</li>
                      <li>• 每行 Excel 对应一个 DeviceNode，每个 DeviceNode 必须且只能包含一个 DeviceGroup；模板第二行填写说明会在导入时自动忽略</li>
                      <li>• SIDIR 模板中 TSAPRack 为远程机架号，TSAPSlot 为远程插槽号，ConnectionResource 为连接资源；连接资源可留空，空值按 3 生成</li>
                      <li>• DA 转 OI 时先下载已提取参数 Excel，补齐 OI 缺失字段后重新导入；OMRONFINS Unit ID 为空时使用 0，Mode 为空时读取源码 String2，无源码时默认 CS1</li>
                      <li>• Excel 未列出的源码设备不会直接删除，必须查看设备清单并点击“确认删除并生成”；取消后不生成删除结果</li>
                      <li>• 不粘贴源码时，可选择 OI 或 DA 并从 Excel 直接生成内置完整配置；输出仅提供复制按钮，请自行粘贴到目标配置文件</li>
                      <li>• OI Server 路径为 C:\ProgramData\Wonderware\OI-Server\$Operations Integration Supervisory Servers$；DA Server 路径为 C:\ProgramData\Wonderware\DAServer</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">InTouch工具：电力负载 HTML</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 导入电力负载表 Excel，按每张负载明细表中的 Power Panel Name 识别盘柜；汇总/概览 Sheet 会自动跳过</li>
                      <li>• 页面预览顶部标题、盘柜名称、Power Type、Location，以及源表提供的 Power Source、Panel NO. 等信息；合并单元格按其左上角内容识别</li>
                      <li>• 源表 K 列“设备”单元格带删除线时，HTML 中将该行转为 SPARE，KW 清空；R/S/T 中原有数值转为 0.00，原本为空的单元格保持为空</li>
                      <li>• KW、R、S、T 列的数值在预览和导出 HTML 中统一保留两位小数</li>
                      <li>• 导出 HTML 沿用 PowerList 模板的代码和样式规范，并保留盘柜切换外部函数，便于后续手动调整负载行或集成调用</li>
                      <li>• 支持切换 HTML 预览和源码，源码可直接编辑；切回预览即时生效，下载时使用当前修改后的源码</li>
                      <li>• 页面内嵌 HTML 预览，可直接切换盘柜并全屏查看；盘柜名为合并标题行，说明及 Power Type、Location 等元数据显示在其下方；导出仅生成一个可离线使用的 PowerLists.html 文件</li>
                      <li>• 导出源码中的 cabinetData 按盘柜集中保存 meta 与 rows；手动新增盘柜时复制一个完整盘柜对象并同时编辑元信息和负载行即可</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">Modbus CRC16 校验</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 输入十六进制数据（支持带空格或不带空格），自动计算 CRC16 校验码</li>
                      <li>• 输出三种格式：小端序（Modbus 标准）、大端序、完整报文（原始数据 + CRC）</li>
                      <li>• 每个结果区域支持一键复制</li>
                      <li>• 内置 4 种常用 Modbus 帧预设示例</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">压力换算器</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 12 种压力单位同时显示：Pa、kPa、MPa、bar、mbar、kgf/cm²、atm、mmHg、psi、mmH₂O、inH₂O、Torr</li>
                      <li>• 任意字段可直接编辑，其余单位自动实时换算</li>
                      <li>• 内置 4 种常用压力预设：0.1MPa（常用气源）、0.6MPa（仪用气源）、1.0MPa（液压）、标准大气压</li>
                      <li>• 6 位有效数字精度，自动去除末尾零</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">温度换算器</h4>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 四种温度单位同时显示：摄氏度(°C)、华氏度(°F)、开尔文(K)、兰氏度(°R)</li>
                      <li>• 任意字段可直接编辑，其余单位自动实时换算</li>
                      <li>• 内置 6 个常用温度预设：-40°C、水结冰、室温、体温、水沸腾、绝对零度</li>
                      <li>• 8 位有效数字精度</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-orange-400 mb-2">表格工具</h4>
                    <p className="text-gray-300 text-sm">表格工具提供两个子工具，用于生成特殊格式的 Excel 表格和公式：</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• <strong>行合并表格</strong>：默认显示一列，可输入或粘贴多列数据，按指定行数自动生成纵向合并单元格的表格</li>
                      <li>• <strong>后缀公式生成</strong>：输入引用单元格和后缀文本，自动生成拼接公式</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-blue-400 mb-2">行合并表格生成器</h4>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>在左侧 Handsontable 表格中输入数据（支持从 Excel 直接粘贴多列数据）</li>
                      <li>设置合并行数（1-10 行/单元格），支持下拉预设或手动输入</li>
                      <li>右侧实时预览生成结果（每列独立合并，带行号显示）</li>
                      <li>复制结果粘贴到 Excel 后使用普通细边框和 8 号字体，其他格式保持不变</li>
                      <li>点击"复制结果表格"按钮，粘贴到 Excel 即可保留合并格式</li>
                    </ol>
                    <p className="text-gray-400 text-xs mt-2">复制时仅包含数据列，不包含行号和列标题，可直接粘贴使用。</p>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-blue-400 mb-2">后缀公式生成器</h4>
                    <ol className="text-gray-400 text-xs mt-2 space-y-1 list-decimal list-inside">
                      <li>输入引用单元格（如 B3），即需要拼接的 Excel 单元格地址</li>
                      <li>选择预设后缀模板，或在左侧表格中手动输入后缀文本（每行一个）</li>
                      <li>选择分隔符类型（空格或下划线），分隔符会直接写入后缀文本中</li>
                      <li>右侧实时预览生成的公式（仅显示公式列，带行号）</li>
                      <li>点击"复制公式"按钮，粘贴到 Excel 对应单元格</li>
                    </ol>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-purple-400 mb-2">公式原理说明</h4>
                    <p className="text-gray-300 text-sm">生成的公式使用 <code className="text-orange-400">INDIRECT</code> + <code className="text-orange-400">ROW</code> 偏移方式：</p>
                    <ul className="text-gray-400 text-xs mt-2 space-y-1">
                      <li>• 块内每行都引用同一个单元格（如 E3、E4、E5 都引用 B3）</li>
                      <li>• 复制整块公式粘贴到新行时，引用会自动偏移到对应的行首（如粘贴到 E6:E8 后引用 B6）</li>
                      <li>• 粘贴位置的首行行号需与引用单元格行号一致</li>
                    </ul>
                  </div>
                  <div className="border-t border-gray-600 pt-3">
                    <h4 className="text-sm font-medium text-green-400 mb-2">预设后缀模板</h4>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-gray-400">
                          <th className="text-left py-1">模板名称</th>
                          <th className="text-left py-1">后缀项数</th>
                          <th className="text-left py-1">后缀内容</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-t border-gray-600"><td className="text-gray-300 py-1">三线制变送器</td><td className="text-gray-300 py-1">3</td><td className="text-gray-300 py-1"> 24V,  0V,  +</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-gray-300 py-1">四线制变送器</td><td className="text-gray-300 py-1">4</td><td className="text-gray-300 py-1"> 24V,  0V,  +,  -</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-gray-300 py-1">两线制变送器</td><td className="text-gray-300 py-1">2</td><td className="text-gray-300 py-1"> 24V,  +</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-gray-300 py-1">纯模拟量</td><td className="text-gray-300 py-1">2</td><td className="text-gray-300 py-1"> +,  -</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-gray-300 py-1">两点报警灯</td><td className="text-gray-300 py-1">3</td><td className="text-gray-300 py-1"> G,  Y,  R&amp;BZ</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-gray-300 py-1">三点报警灯</td><td className="text-gray-300 py-1">4</td><td className="text-gray-300 py-1"> G,  Y,  R,  BZ</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-gray-300 py-1">三相四线</td><td className="text-gray-300 py-1">4</td><td className="text-gray-300 py-1"> A,  B,  C,  N</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-gray-300 py-1">三相五线</td><td className="text-gray-300 py-1">5</td><td className="text-gray-300 py-1"> A,  B,  C,  N,  PE</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-gray-300 py-1">单相两线</td><td className="text-gray-300 py-1">2</td><td className="text-gray-300 py-1"> L,  N</td></tr>
                        <tr className="border-t border-gray-600"><td className="text-gray-300 py-1">单相三线</td><td className="text-gray-300 py-1">3</td><td className="text-gray-300 py-1"> L,  N,  PE</td></tr>
                      </tbody>
                    </table>
                    <p className="text-gray-400 text-xs mt-2">分隔符（空格/下划线）可通过工具栏下拉框切换，切换后自动更新表格中的所有后缀文本。</p>
                  </div>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">复制粘贴到 Excel 后公式引用会偏移吗？</summary>
                    <p className="text-gray-400 text-sm mt-2">不会。公式使用 INDIRECT+ROW 偏移，确保块内所有行引用同一个单元格。当你将公式块（如 E3:E5）复制粘贴到新位置（如 E6:E8）时，ROW() 自动获取新行号，引用会相应偏移到 B6。但粘贴位置的首行行号必须与引用单元格行号一致（引用 B3 → 粘贴到第 3 行）。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">分隔符有什么作用？</summary>
                    <p className="text-gray-400 text-sm mt-2">分隔符用于控制后缀前缀的连接方式。例如后缀 " G" 在空格模式下生成 "设备名 G"，在下划线模式下生成 "设备名_G"。切换分隔符会直接修改输入表格中的数据，公式会实时更新。</p>
                  </details>
                </div>
              </section>

              <section id="faq">
                <h3 className="text-xl font-semibold text-white mb-4">常见问题</h3>
                <div className="space-y-3">
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何配置CPU盘柜？</summary>
                    <p className="text-gray-400 text-sm mt-2">勾选「仅CPU」后，盘柜仍保存在 PLC 配置中。生成 IO 表和核对旧 IO 表的工作表时会跳过该盘柜。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">什么是新电位组？</summary>
                    <p className="text-gray-400 text-sm mt-2">勾选后该模块将使用独立的24V供电回路。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何设置起始地址？</summary>
                    <p className="text-gray-400 text-sm mt-2">在参数配置区域的"I/O 地址配置"部分，可设置标准策略和ET200SP HA策略的各模块起始地址。设置后点击重置按钮可重新计算所有地址。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">地址冲突是什么意思？</summary>
                    <p className="text-gray-400 text-sm mt-2">指两个或多个模块的地址段发生重叠。I区（DI/AI）和Q区（DO/AO）是独立的，不会互相冲突。系统会在提交地址时和导出Excel前自动检测。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何手动修改模块起始地址？</summary>
                    <p className="text-gray-400 text-sm mt-2">点击起始地址输入框，输入新地址后按Enter键或点击其他位置提交。系统会自动检测冲突，如有冲突会恢复原值并显示详细信息。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何复制盘柜配置？</summary>
                    <p className="text-gray-400 text-sm mt-2">右键点击盘柜卡片，选择"复制"，然后在目标位置右键选择"粘贴"。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何调整模块顺序？</summary>
                    <p className="text-gray-400 text-sm mt-2">拖动模块行左侧的拖拽图标（⋮⋮），将其移动到目标位置即可。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">配置数据会自动保存吗？</summary>
                    <p className="text-gray-400 text-sm mt-2">配置修改会自动保存到本地存储。点击顶部“保存”还会生成一份带项目名和时间戳的 JSON 备份。EXE 版保存在 EXE 同级的 config-backups 文件夹，浏览器版会下载备份文件。恢复项目时，在模块配置页点击顶部“导入配置”按钮，选择对应的 JSON 备份文件。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何导出配置？</summary>
                    <p className="text-gray-400 text-sm mt-2">点击“导出配置”可选择 JSON 文件的保存位置。也可以点击顶部“保存”生成带时间戳的备份文件，再通过“导入配置”手动恢复。设备类型配置也支持独立的导入导出功能。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何添加自定义设备类型？</summary>
                    <p className="text-gray-400 text-sm mt-2">在设备类型配置页面，点击"添加设备类型"按钮，设置设备名称、别名和DI/DO/AI/AO点位配置。自定义设备显示为橙色。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">什么是预设配置？</summary>
                    <p className="text-gray-400 text-sm mt-2">预设配置是系统为常用设备类型提供的多种点位配置方案，可通过下拉列表快速切换，无需手动修改点位数值。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">Panel设备的DI点位如何计算？</summary>
                    <p className="text-gray-400 text-sm mt-2">Panel设备基础DI为3个，选择第二电源(E/N)时加1个，勾选开门报警时加1个，勾选温度报警时加1个，总DI点数 = 3 + (第二电源?1:0) + (开门报警?1:0) + (温度报警?1:0)。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">阀门设备的DI点位如何计算？</summary>
                    <p className="text-gray-400 text-sm mt-2">阀门设备DI = 勾选的基础DI点 + 额外添加的DI点 + 阀门数量（仅PT模式下不计算阀门数量）。VDB/VMB有4个基础DI勾选项，VDP/VMP有3个（无排风不足）。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">什么是PT模式？</summary>
                    <p className="text-gray-400 text-sm mt-2">PT模式用于计算AI点数，包括单PT(AI=1)、仅主阀(AI=主阀数)、所有阀门(AI=总阀门数)三种模式。VDP/VMP还支持仅PT模式，勾选后不计算DI/DO阀门数。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何导入设备类型配置？</summary>
                    <p className="text-gray-400 text-sm mt-2">在设备类型配置页面点击"导入"按钮，选择之前导出的JSON配置文件即可恢复设备类型配置。导入时已有设备按名称匹配更新，配置中不存在的自定义设备会自动添加。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">全局操作按钮在不同页面有什么区别？</summary>
                    <p className="text-gray-400 text-sm mt-2">页面顶部的“保存”将配置写入本地存储，并生成包含 PLC、项目信息和设备类型的带时间戳 JSON 备份。EXE 版保存在 EXE 同级的 config-backups 文件夹，浏览器版下载文件。“导出配置”可选择 JSON 保存位置，“导入配置”可从 JSON 文件恢复。“导出Excel”根据当前页面执行对应功能。模块配置页面导出包含 Config 表和 IO 详情表的 Excel，IO 详情表页面导出包含设备点位数据的完整 IO 表。信号拉线表页在载入修订样表后导出成品，否则导出设备样表。</p>
                    <p className="text-gray-400 text-sm mt-2">切换页面和子工具时，导入的文档、粘贴内容和结果保留在当前会话。关闭网页、退出程序或重新加载会结束当前会话。顶部“重置”可清理当前页的数据，工程师小工具页的“重置”清理该页所有子工具，电力拉线表使用“清除数据”。已保存的项目配置可在下次打开时载入。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">复制后可以粘贴多次吗？</summary>
                    <p className="text-gray-400 text-sm mt-2">是的。复制操作（Ctrl+C或右键复制）后可以一直粘贴，直到执行下一次复制或剪切操作。剪切操作粘贴后剪贴板自动清空（只能粘贴一次）。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">新增模块的类型是固定的吗？</summary>
                    <p className="text-gray-400 text-sm mt-2">新增模块默认延续站点中上一个模块的类型。如果站点为空，默认类型为DI。添加后可在下拉列表中手动修改。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">备注写"非IO"的设备会怎样处理？</summary>
                    <p className="text-gray-400 text-sm mt-2">设备备注列包含"非IO"（不区分大小写、忽略空格）时，该设备不占用PLC IO点数，系统自动跳过点位分配和IO详情表写入。导入后可在折叠面板中查看被跳过的设备列表。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">基于旧表生成时为什么盘柜自带点位没有重复？</summary>
                    <p className="text-gray-400 text-sm mt-2">系统会检测旧表中哪些盘柜已包含Panel点位（Equipment列值为"Panel"），对这些盘柜跳过Panel点位生成。仅对旧表中不含Panel点位的盘柜（如新增盘柜）生成新的Panel点位，避免重复。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">如何清除已导入的设备信息或旧IO表？</summary>
                    <p className="text-gray-400 text-sm mt-2">设备信息导入成功后，提示栏右侧有"清除"按钮；已有IO表上传后，文件名右侧也有"清除"按钮。点击即可清除对应导入数据，恢复到可重新导入的状态。</p>
                  </details>
                  <details className="bg-gray-700 rounded-lg p-4">
                    <summary className="text-gray-300 font-medium cursor-pointer">GC/GR/BSGS/BSGR设备的写入顺序是怎样的？</summary>
                    <p className="text-gray-400 text-sm mt-2">这些设备类型都是Gas Cabinet的别名，系统会自动将别名映射到Gas Cabinet的优先级（第7位）进行排序写入。所有别名设备的写入优先级与Gas Cabinet一致。</p>
                  </details>
                </div>
              </section>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

const FeedbackPage = () => {
  const [hoverQr, setHoverQr] = useState<'wechat' | 'qq' | null>(null);

  return (
    <div className="p-8">
      <div className="bg-gray-800 rounded-lg p-8 max-w-2xl">
        <div className="flex items-center gap-3 mb-6">
          <MessageSquare className="w-8 h-8 text-orange-500" />
          <h2 className="text-2xl font-bold text-white">意见反馈</h2>
        </div>

        <div className="space-y-6">
          <section>
            <p className="text-gray-300 mb-4">感谢您使用本系统！如果您发现任何问题或有改进建议，欢迎通过以下方式联系我们：</p>
            
            <div className="grid grid-cols-1 gap-4">
              {/* 邮箱 */}
              <a
                href="mailto:luzhiwei932@outlook.com"
                className="bg-gray-700 rounded-lg p-4 flex items-center gap-4 hover:bg-gray-600 transition-colors group"
              >
                <div className="w-12 h-12 bg-blue-500 rounded-full flex items-center justify-center group-hover:bg-blue-400 transition-colors">
                  <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                </div>
                <div>
                  <h4 className="text-white font-medium">邮箱</h4>
                  <p className="text-gray-300 text-sm">luzhiwei932@outlook.com</p>
                </div>
                <svg className="w-5 h-5 text-gray-500 ml-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                </svg>
              </a>

              {/* 微信 */}
              <div
                className="bg-gray-700 rounded-lg p-4 flex items-center gap-4 relative"
                onMouseEnter={() => setHoverQr('wechat')}
                onMouseLeave={() => setHoverQr(null)}
              >
                <div className="w-12 h-12 bg-green-500 rounded-full flex items-center justify-center">
                  <svg className="w-6 h-6 text-white" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 01.213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 00.167-.054l1.903-1.114a.864.864 0 01.717-.098 10.16 10.16 0 002.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 01-1.162 1.178A1.17 1.17 0 014.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 01-1.162 1.178 1.17 1.17 0 01-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 01.598.082l1.584.926a.272.272 0 00.14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.322-1.223a.582.582 0 01.188-.65C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.269-.03-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 01-.969.983.976.976 0 01-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 01-.969.983.976.976 0 01-.969-.983c0-.542.434-.982.969-.982z" />
                  </svg>
                </div>
                <div>
                  <h4 className="text-white font-medium">微信</h4>
                  <p className="text-gray-300 text-sm">lu93322</p>
                </div>
                <span className="text-gray-500 text-xs ml-auto">悬停查看二维码</span>

                {/* 微信二维码浮层 */}
                {hoverQr === 'wechat' && (
                  <div className="absolute right-0 top-full mt-2 z-50">
                    <div className="bg-gray-600 rounded-xl p-3 shadow-xl border border-gray-500">
                      <img src="/QRwechat.jpg" alt="微信二维码" className="w-40 h-40 rounded-lg" />
                      <p className="text-gray-300 text-xs text-center mt-2">扫码联系我</p>
                    </div>
                  </div>
                )}
              </div>

              {/* QQ */}
              <div
                className="bg-gray-700 rounded-lg p-4 flex items-center gap-4 relative"
                onMouseEnter={() => setHoverQr('qq')}
                onMouseLeave={() => setHoverQr(null)}
              >
                <div className="w-12 h-12 bg-blue-400 rounded-full flex items-center justify-center">
                  <svg className="w-6 h-6 text-white" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M8.5 0C3.813 0 0 3.813 0 8.5c0 3.438 2.25 6.344 5.375 7.594v4.188l3.438-2.125c.875.25 1.813.375 2.75.375 4.688 0 8.5-3.813 8.5-8.5S13.188 0 8.5 0zm0 14.5c-3.219 0-5.875-2.656-5.875-5.875S5.281 2.75 8.5 2.75 14.375 5.406 14.375 8.625 11.719 14.5 8.5 14.5zm3.375-6.25c-.375 0-.75-.125-1.031-.375l-2.25-2.25c-.25-.25-.375-.625-.375-1.031s.125-.75.375-1.031c.25-.25.625-.375 1.031-.375s.75.125 1.031.375l2.25 2.25c.25.25.375.625.375 1.031s-.125.75-.375 1.031c-.281.281-.656.406-1.031.406zm-3.375 0c-.375 0-.75-.125-1.031-.375-.25-.25-.375-.625-.375-1.031s.125-.75.375-1.031c.25-.25.625-.375 1.031-.375s.75.125 1.031.375c.25.25.375.625.375 1.031s-.125.75-.375 1.031c-.281.281-.656.406-1.031.406z" />
                  </svg>
                </div>
                <div>
                  <h4 className="text-white font-medium">QQ</h4>
                  <p className="text-gray-300 text-sm">1543895022</p>
                </div>
                <span className="text-gray-500 text-xs ml-auto">悬停查看二维码</span>

                {/* QQ二维码浮层 */}
                {hoverQr === 'qq' && (
                  <div className="absolute right-0 top-full mt-2 z-50">
                    <div className="bg-gray-600 rounded-xl p-3 shadow-xl border border-gray-500">
                      <img src="/QRqq.jpg" alt="QQ二维码" className="w-40 h-40 rounded-lg" />
                      <p className="text-gray-300 text-xs text-center mt-2">扫码联系我</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="border-t border-gray-700 pt-4">
            <h3 className="text-lg font-semibold text-white mb-3">反馈内容分类</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-gray-700 rounded-lg p-3">
                <div className="flex items-center gap-2 mb-2">
                  <span className="w-2 h-2 bg-red-500 rounded-full"></span>
                  <span className="text-white font-medium text-sm">Bug报告</span>
                </div>
                <p className="text-gray-400 text-xs">发现系统功能异常或错误</p>
              </div>
              <div className="bg-gray-700 rounded-lg p-3">
                <div className="flex items-center gap-2 mb-2">
                  <span className="w-2 h-2 bg-orange-500 rounded-full"></span>
                  <span className="text-white font-medium text-sm">功能建议</span>
                </div>
                <p className="text-gray-400 text-xs">希望新增或改进某项功能</p>
              </div>
              <div className="bg-gray-700 rounded-lg p-3">
                <div className="flex items-center gap-2 mb-2">
                  <span className="w-2 h-2 bg-blue-500 rounded-full"></span>
                  <span className="text-white font-medium text-sm">界面优化</span>
                </div>
                <p className="text-gray-400 text-xs">界面布局、样式等改进建议</p>
              </div>
              <div className="bg-gray-700 rounded-lg p-3">
                <div className="flex items-center gap-2 mb-2">
                  <span className="w-2 h-2 bg-green-500 rounded-full"></span>
                  <span className="text-white font-medium text-sm">其他</span>
                </div>
                <p className="text-gray-400 text-xs">其他类型的意见或建议</p>
              </div>
            </div>
          </section>

          <section className="border-t border-gray-700 pt-4">
            <h3 className="text-lg font-semibold text-white mb-3">反馈建议</h3>
            <ul className="text-gray-400 text-sm space-y-2">
              <li>• 描述问题时请提供详细信息，包括操作步骤和预期结果</li>
              <li>• 如果方便，请提供相关截图或配置文件</li>
              <li>• 我们会尽快处理您的反馈，感谢您的支持！</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};
