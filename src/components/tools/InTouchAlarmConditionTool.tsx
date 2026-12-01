import { useCallback, useMemo, useRef, useState } from 'react';
import { HotTable } from '@handsontable/react';
import { registerAllModules } from 'handsontable/registry';
import { Clipboard, Trash2 } from 'lucide-react';
import 'handsontable/styles/handsontable.min.css';

registerAllModules();

const SUFFIX_OPTIONS = ['Alarm', 'UnAck', 'AlarmTotalCount', 'AlarmUnackCount', 'Name'] as const;
const OPERATOR_OPTIONS = ['or', 'and', '+'] as const;

type OperatorOption = typeof OPERATOR_OPTIONS[number];

function createEmptyData(): (string | null)[][] {
  return Array.from({ length: 20 }, () => [null]);
}

function extractTags(data: (string | null | undefined)[][]): string[] {
  return data
    .map((row) => (row[0] ?? '').toString().trim())
    .filter(Boolean);
}

type ParsedCondition = {
  tags: string[];
  suffix: string;
  operator: OperatorOption;
  industrialGraphic: boolean;
  mixedSuffix: boolean;
  mixedOperator: boolean;
  mixedPrefix: boolean;
};

function parseExistingConditions(value: string): ParsedCondition | null {
  const lines = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  const parsed = lines.map((line) => {
    const operatorMatch = line.match(/\s+(or|and|\+)\s*$/i);
    const operator = operatorMatch?.[1]?.toLowerCase() as OperatorOption | undefined;
    const expression = operatorMatch ? line.slice(0, operatorMatch.index).trim() : line;
    const industrialGraphic = expression.startsWith('InTouch:');
    const withoutPrefix = industrialGraphic ? expression.slice('InTouch:'.length) : expression;
    const separatorIndex = withoutPrefix.lastIndexOf('.');
    if (separatorIndex <= 0 || separatorIndex === withoutPrefix.length - 1) return null;
    return {
      tag: withoutPrefix.slice(0, separatorIndex).trim(),
      suffix: withoutPrefix.slice(separatorIndex + 1).trim(),
      operator,
      industrialGraphic,
    };
  });
  if (parsed.some((item) => !item)) return null;
  const values = parsed as NonNullable<(typeof parsed)[number]>[];
  const suffix = values[0].suffix;
  const operator = values.find((item) => item.operator)?.operator ?? 'or';
  const industrialGraphic = values[0].industrialGraphic;
  return {
    tags: values.map((item) => item.tag),
    suffix,
    operator,
    industrialGraphic,
    mixedSuffix: values.some((item) => item.suffix !== suffix),
    mixedOperator: values.some((item) => item.operator && item.operator !== operator),
    mixedPrefix: values.some((item) => item.industrialGraphic !== industrialGraphic),
  };
}

export const InTouchAlarmConditionTool = () => {
  const [inputData, setInputData] = useState<(string | null)[][]>(createEmptyData);
  const [suffix, setSuffix] = useState('Alarm');
  const [customSuffix, setCustomSuffix] = useState('');
  const [operator, setOperator] = useState<OperatorOption>('or');
  const [industrialGraphic, setIndustrialGraphic] = useState(false);
  const [existingConditions, setExistingConditions] = useState('');
  const [parseNotice, setParseNotice] = useState('');
  const [copySuccess, setCopySuccess] = useState(false);
  const hotTableRef = useRef<any>(null);

  const tags = useMemo(() => extractTags(inputData), [inputData]);
  const output = useMemo(() => {
    const normalizedSuffix = (customSuffix.trim() || suffix.trim());
    if (!normalizedSuffix) return '';
    const prefix = industrialGraphic ? 'InTouch:' : '';
    const expressions = tags.map((tag) => `${prefix}${tag}.${normalizedSuffix}`);
    return expressions.join(` ${operator} \n`);
  }, [customSuffix, industrialGraphic, operator, suffix, tags]);

  const handleClear = useCallback(() => {
    const emptyData = createEmptyData();
    setInputData(emptyData);
    setExistingConditions('');
    setParseNotice('');
    hotTableRef.current?.hotInstance?.loadData(emptyData);
  }, []);

  const applyParsedConditions = useCallback((parsed: ParsedCondition) => {
    const presetSuffix = SUFFIX_OPTIONS.find((option) => option.toLowerCase() === parsed.suffix.toLowerCase());
    setSuffix(presetSuffix ?? 'Alarm');
    setCustomSuffix(presetSuffix ? '' : parsed.suffix);
    setOperator(parsed.operator);
    setIndustrialGraphic(parsed.industrialGraphic);
    const data = [...parsed.tags.map((tag) => [tag] as (string | null)[])];
    const paddedData = data.length >= 20 ? data : [...data, ...Array.from({ length: 20 - data.length }, () => [null] as (string | null)[])];
    setInputData(paddedData);
    hotTableRef.current?.hotInstance?.loadData(paddedData);
    const notices = [
      `已识别 ${parsed.tags.length} 个字段`,
      parsed.mixedSuffix ? '检测到多个后缀，已使用首行后缀' : '',
      parsed.mixedOperator ? '检测到多个运算符，已使用首个运算符' : '',
      parsed.mixedPrefix ? '检测到工业图形前缀不一致，已使用首行设置' : '',
    ].filter(Boolean);
    setParseNotice(notices.join('；'));
  }, []);

  const handleCopy = useCallback(async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    } catch {
      alert('复制失败，请手动选择生成结果后复制');
    }
  }, [output]);

  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-lg border border-gray-700 bg-gray-800/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="existing-conditions" className="text-sm font-medium text-gray-300">现有条件</label>
          <span className="text-xs text-gray-500">粘贴或输入后自动识别配置，并回填字段表</span>
        </div>
        <textarea
          id="existing-conditions"
          value={existingConditions}
          onChange={(event) => {
            const value = event.target.value;
            setExistingConditions(value);
            if (value.trim()) {
              const parsed = parseExistingConditions(value);
              if (parsed) {
                applyParsedConditions(parsed);
              } else {
                setParseNotice('等待有效条件格式：Tag.Suffix [or|and|+]');
              }
            } else {
              setParseNotice('');
            }
          }}
          onPaste={(event) => {
            const pastedValue = event.clipboardData.getData('text/plain');
            const parsed = parseExistingConditions(pastedValue);
            if (parsed) {
              applyParsedConditions(parsed);
              setParseNotice(`已自动识别 ${parsed.tags.length} 个字段`);
            }
          }}
          rows={4}
          placeholder={'例如：\nInTouch:test1.Alarm or\nInTouch:test2.Alarm'}
          className="w-full resize-y rounded-lg border border-gray-600 bg-gray-900 p-3 font-mono text-sm leading-6 text-gray-200 focus:border-orange-500 focus:outline-none"
        />
        {parseNotice && <p className="text-xs text-orange-300">{parseNotice}</p>}
      </div>
      <div className="flex items-center gap-3 flex-wrap">
        <label className="text-gray-300 text-sm">后缀：</label>
        <select
          value={suffix}
          onChange={(event) => {
            setSuffix(event.target.value);
            setCustomSuffix('');
          }}
          className="bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm"
        >
          {SUFFIX_OPTIONS.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
        <input
          type="text"
          value={customSuffix}
          onChange={(event) => setCustomSuffix(event.target.value)}
          placeholder="自定义后缀（可选）"
          aria-label="自定义后缀"
          className="w-52 bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm"
        />

        <label className="text-gray-300 text-sm">运算符：</label>
        <select
          value={operator}
          onChange={(event) => setOperator(event.target.value as OperatorOption)}
          className="bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm"
        >
          {OPERATOR_OPTIONS.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>

        <label className="flex items-center gap-2 text-gray-300 text-sm cursor-pointer select-none">
          <input
            type="checkbox"
            checked={industrialGraphic}
            onChange={(event) => setIndustrialGraphic(event.target.checked)}
            className="w-4 h-4 accent-orange-500"
          />
          工业图形内
        </label>

        <div className="ml-auto flex items-center gap-2">
          <span className="text-gray-500 text-xs">有效字段：{tags.length}</span>
          <button
            type="button"
            onClick={handleClear}
            className="flex items-center gap-1 px-2.5 py-1.5 text-gray-400 hover:text-red-400 hover:bg-gray-700 rounded-lg transition-colors text-xs"
          >
            <Trash2 size={13} />
            清空
          </button>
          <button
            type="button"
            onClick={handleCopy}
            disabled={!output}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              copySuccess
                ? 'bg-green-600 text-white'
                : output
                  ? 'bg-orange-500 text-white hover:bg-orange-600'
                  : 'bg-gray-700 text-gray-500 cursor-not-allowed'
            }`}
          >
            <Clipboard size={14} />
            {copySuccess ? '已复制' : '复制结果'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-orange-500" />
            <label className="text-gray-300 text-sm font-medium">字段名称（每行一个，支持从 Excel 粘贴）</label>
          </div>
          <div className="rounded-lg overflow-hidden border border-gray-600">
            <HotTable
              ref={hotTableRef}
              data={inputData}
              colHeaders={['字段名称']}
              width="100%"
              height={380}
              rowHeaders={true}
              stretchH="all"
              manualColumnResize={true}
              contextMenu={true}
              language="zh-CN"
              copyPaste={true}
              undo={true}
              licenseKey="non-commercial-and-evaluation"
              className="[&_td]:!bg-white [&_td]:!text-black [&_th]:!bg-gray-500 [&_th]:!text-white [&_.htCore]:!text-black [&_.htCore]:!text-sm [&_.current-row_0>td]:!bg-blue-50 [&_.area]:!bg-blue-50"
              afterChange={(changes) => {
                if (changes) {
                  setInputData(hotTableRef.current?.hotInstance?.getData() as (string | null)[][]);
                }
              }}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-green-500" />
            <label className="text-gray-300 text-sm font-medium">生成结果</label>
          </div>
          <textarea
            value={output}
            readOnly
            placeholder="输入字段后将在此生成条件表达式"
            className="w-full h-[382px] resize-none bg-white text-black rounded-lg border border-gray-600 p-3 font-mono text-sm leading-6 focus:outline-none"
          />
          <p className="text-gray-500 text-xs">运算符前后各保留一个空格，随后换行；最后一行不追加运算符。</p>
        </div>
      </div>
    </div>
  );
};
