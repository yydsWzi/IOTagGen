/**
 * Handsontable zh-CN 语言包注册
 *
 * Handsontable 18.x 不会自动加载非 en-US 语言包，需要显式导入并注册。
 * 此文件应在应用入口（App.tsx）中最早导入，确保在任何 HotTable 渲染前完成注册。
 *
 * 注意：仅设置 `language="zh-CN"` 而不注册字典是无效的，右键菜单和筛选仍会显示英文。
 */
import { registerLanguageDictionary } from 'handsontable/i18n/registry';
import zhCNDictionary from 'handsontable/i18n/languages/zh-CN';

// 注册 zh-CN 字典到 Handsontable.languages
registerLanguageDictionary(zhCNDictionary);

export { zhCNDictionary };
