import type { PowerLoadRow, PowerPanelSheet } from '../../types/powerCable';

const HEADERS = ['Name', 'P', 'BRAND', 'AT', 'IC/KA', 'KW', 'R', 'S', 'T', '设备', '开关型号', '开关参数', '备注'];

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] || character);
}

function displayNumber(value: number | null): string {
  return value == null ? '' : String(value);
}

function displayPowerValue(value: unknown): string {
  if (value == null || value === '') return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value.toFixed(2) : String(value);
  const text = String(value);
  const trimmed = text.trim();
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)
    ? Number(trimmed).toFixed(2)
    : text;
}

function rowValues(row: PowerLoadRow): string[] {
  const isSpare = !!row.cancelled;
  const sparePhase = (value: unknown) => value == null || value === '' ? '' : '0.00';
  return [row.name, displayNumber(row.poles), row.brand, displayNumber(row.ratedCurrent),
    displayNumber(row.breakingCapacity), isSpare ? '' : displayPowerValue(row.kw), isSpare ? sparePhase(row.rPhase) : displayPowerValue(row.rPhase), isSpare ? sparePhase(row.sPhase) : displayPowerValue(row.sPhase),
    isSpare ? sparePhase(row.tPhase) : displayPowerValue(row.tPhase), isSpare ? 'SPARE' : row.device, row.breakerModel,
    row.breakerParams, row.remark.indexOf('*') >= 0 && row.remark.indexOf('mm²') >= 0 ? '' : row.remark];
}

function commonStyles(): string {
  return `<style>
    body { font-family: "Microsoft YaHei", Arial, sans-serif; font-size: 12px; margin: 5px; color: #222; }
    table { border-collapse: collapse; width: 100%; min-width: 1120px; }
    th, td { border: 1px solid #999; padding: 3px 6px; text-align: center; white-space: nowrap; }
    th { background-color: #d0e0f0; font-weight: bold; }
    tr:nth-child(even) { background-color: #f5f5f5; }
    .cabinet-title { text-align: center; font-size: 18px; font-weight: bold; background-color: #e0e0e0; padding: 8px; }
    .selector-bar { padding: 8px; background-color: #f0f0f0; border: 1px solid #ccc; margin-bottom: 8px; }
    .selector-bar select { font-size: 14px; padding: 4px 8px; min-width: 250px; }
    .error-box { margin-top: 20px; padding: 20px; background-color: #fff3f3; border: 2px solid #d33; color: #a00; font-size: 16px; font-weight: bold; text-align: center; border-radius: 4px; }
    .error-box .detail { display: block; margin-top: 10px; font-size: 13px; font-weight: normal; color: #666; }
    .meta { margin: 0 0 8px; padding: 8px 10px; background: #f3f6fa; border: 1px solid #cbd5e1; }
    .meta div { display: block; padding: 2px 0; }
    .meta dt, .meta dd { display: inline; }
    .meta dt { font-weight: bold; color: #344256; padding-right: 8px; }
    .meta dd { margin: 0; }
    .table-wrap { overflow: auto; }
    .muted { color: #667085; font-size: 12px; }
    .subtitle { text-align: center; margin: 0 0 8px; color: #445; white-space: pre-wrap; }
    @media print {
      body { margin: 5mm; }
      .selector-bar { display: none; }
      table { min-width: 0; font-size: 9px; }
      th, td { padding: 2px 3px; }
    }
  </style>`;
}

interface CabinetMetaJson {
  title: string;
  powerType: string;
  location: string;
  powerSource: string;
  panelNo: string;
}

/** 生成唯一 HTML 文件，内置盘柜选择器，离线打开也可切换查看各盘柜。 */
export function createPowerListHtml(panels: PowerPanelSheet[]): string {
  const cabinetData: Record<string, { meta: CabinetMetaJson; rows: string[][] }> = {};
  panels.forEach((panel) => {
    const name = panel.meta.panelName;
    cabinetData[name] = {
      meta: { title: panel.meta.title, powerType: panel.meta.powerType, location: panel.meta.location,
        powerSource: panel.meta.powerSource || '', panelNo: panel.meta.panelNo || '' },
      rows: panel.rows.map((row) => rowValues(row)),
    };
  });
  const safeJson = (value: unknown) => JSON.stringify(value, null, 2).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const formatCabinetData = () => {
    const cabinetEntries = Object.entries(cabinetData).map(([name, rows]) => {
      const formattedRows = rows.rows.map((row) => `        ${JSON.stringify(row)}`).join(',\n');
      return `    ${JSON.stringify(name)}: {\n      meta: ${JSON.stringify(rows.meta, null, 2).replace(/\n/g, '\n      ')},\n      rows: [\n${formattedRows}\n      ]\n    }`;
    });
    return cabinetEntries.length ? `\n${cabinetEntries.join(',\n\n')}\n` : '\n';
  };
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Power Lists</title>
${commonStyles()}
</head>
<body>
  <!-- 外部脚本可通过 selectCabinetByName(name) 切换盘柜。 -->
  <div class="selector-bar">
    盘柜选择：
    <select id="cabinetSelect" onchange="switchCabinet()" aria-label="选择盘柜"></select>
    <span id="panel-count" class="muted"></span>
  </div>
  <div id="tableContainer"></div>

  <script>
    // =====================================================
    // 盘柜数据
    // 每行数据顺序：${HEADERS.join(', ')}；取消设备已转换为 SPARE
    // 取消设备的 KW 清空，R/S/T 仅将原有数值置为 0.00，原空值保持为空
    // 盘柜名为合并标题行，说明和其他元数据位于其下方
    // =====================================================
    var cabinetData = {${formatCabinetData()}    };

    var headers = ${safeJson(HEADERS)};

    function escapeHtml(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
        return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character];
      });
    }

    function setElementText(element, value) {
      if ('textContent' in element) element.textContent = value;
      else element.innerText = value;
    }

    function cabinetNames() {
      var names = [];
      var name;
      for (name in cabinetData) {
        if (cabinetData.hasOwnProperty(name)) names[names.length] = name;
      }
      return names;
    }

    // 初始化下拉框（供页面加载及外部脚本调用）
    function initSelector() {
      var selector = document.getElementById('cabinetSelect');
      selector.innerHTML = '';
      var names = cabinetNames();
      var index;
      for (index = 0; index < names.length; index++) {
        var name = names[index];
        var option = document.createElement('option');
        option.value = name;
        setElementText(option, name);
        selector.appendChild(option);
      }
      setElementText(document.getElementById('panel-count'), '共 ' + names.length + ' 个盘柜');
    }

    // 下拉框切换（保留模板中的外部调用函数）
    function switchCabinet() {
      var name = document.getElementById('cabinetSelect').value;
      if (cabinetData[name]) renderTable(name);
      else renderMissingMessage(name);
    }

    function renderTable(cabinetName) {
      var cabinet = cabinetData[cabinetName];
      var rows = cabinet ? cabinet.rows : null;
      var meta = cabinet ? cabinet.meta : {};
      if (!rows) { renderMissingMessage(cabinetName); return; }
      var allFields = [['Power Panel Name', cabinetName], ['Power Type', meta.powerType], ['Location', meta.location]];
      var fields = [];
      var fieldIndex;
      for (fieldIndex = 0; fieldIndex < allFields.length; fieldIndex++) {
        if (allFields[fieldIndex][1]) fields[fields.length] = allFields[fieldIndex];
      }
      var html = '<section><div class="table-wrap"><table><tbody>';
      html += '<tr><td colspan="' + headers.length + '" class="cabinet-title">' + escapeHtml(cabinetName) + '</td></tr></tbody></table>';
      html += '<dl class="meta">';
      if (meta.title) html += '<div><dt>Description</dt><dd>' + escapeHtml(meta.title) + '</dd></div>';
      for (fieldIndex = 0; fieldIndex < fields.length; fieldIndex++) {
        html += '<div><dt>' + escapeHtml(fields[fieldIndex][0]) + '</dt><dd>' + escapeHtml(fields[fieldIndex][1]) + '</dd></div>';
      }
      html += '</dl><table><tbody><tr>';
      for (fieldIndex = 0; fieldIndex < headers.length; fieldIndex++) {
        html += '<th>' + escapeHtml(headers[fieldIndex]) + '</th>';
      }
      html += '</tr>';
      var rowIndex;
      var columnIndex;
      for (rowIndex = 0; rowIndex < rows.length; rowIndex++) {
        var row = rows[rowIndex];
        html += '<tr>';
        for (columnIndex = 0; columnIndex < headers.length; columnIndex++) {
          html += '<td>' + escapeHtml(row[columnIndex]) + '</td>';
        }
        html += '</tr>';
      }
      html += '</tbody></table></div></section>';
      document.getElementById('tableContainer').innerHTML = html;
    }

    function renderMissingMessage(cabinetName) {
      document.getElementById('tableContainer').innerHTML = '<div class="error-box">⚠ 盘柜内容缺失' +
        '<span class="detail">未找到盘柜「' + escapeHtml(cabinetName) + '」的数据，请检查数据是否已录入。</span></div>';
    }

    function getCabinetFromUrl() {
      var query = window.location.search.substring(1).split('&');
      var queryIndex;
      for (queryIndex = 0; queryIndex < query.length; queryIndex++) {
        var pair = query[queryIndex].split('=');
        if (pair[0] === 'cabinet' && pair.length > 1) return decodeURIComponent(pair.slice(1).join('='));
      }
      return window.location.hash ? decodeURIComponent(window.location.hash.substring(1)) : '';
    }

    function syncSelector(cabinetName) {
      var selector = document.getElementById('cabinetSelect');
      for (var i = 0; i < selector.options.length; i++) {
        if (selector.options[i].value === cabinetName) { selector.value = cabinetName; return; }
      }
      var option = document.createElement('option');
      option.value = cabinetName; setElementText(option, cabinetName); selector.appendChild(option); selector.value = cabinetName;
    }

    // 对外接口：供 InTouch 或其他外部按钮脚本调用（返回 EMPTY/OK/NOT_FOUND）
    function selectCabinetByName(name) {
      if (!name) return 'EMPTY';
      syncSelector(name);
      if (cabinetData[name]) { renderTable(name); return 'OK'; }
      renderMissingMessage(name); return 'NOT_FOUND';
    }

    window.onload = function () {
      initSelector();
      var requested = getCabinetFromUrl();
      var names = cabinetNames();
      var first = names.length ? names[0] : '';
      var selected = requested || first;
      if (selected) selectCabinetByName(selected);
      else renderMissingMessage('（无数据）');
      window.pageReady = true;
    };
  </script>
</body>
</html>`;
}
