import { useId, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, Plus, Trash2 } from 'lucide-react';
import {
  REGISTER_VALUE_TYPES, byteHex, compareRegisterValue, decodeRegisterBytes, decodeRegisterValues,
  describeRegisterOrder, encodeRegisterBytes, encodeRegisterValue, formatRegisterValue, parseRegisterBytes,
  parseRegisterTolerance, parseRegisterValue, registerCount, registerHex, registerOrderLabel, registerOrders,
  type RegisterInputFormat, type RegisterOrder, type RegisterReference, type RegisterValueType,
} from '../../lib/registerOrder';

type ReferenceKind = 'none' | 'value' | 'range';
interface Sample {
  id: number;
  raw: string;
  reference: ReferenceKind;
  expected: string;
  tolerance: string;
  min: string;
  max: string;
}

const newSample = (id: number): Sample => ({
  id, raw: '', reference: 'none', expected: '', tolerance: '0.001', min: '', max: '',
});
const field = 'w-full rounded-md border border-gray-600 bg-gray-900 px-3 py-2 text-sm text-gray-100 focus:border-orange-400 focus:outline-none';
const button = 'inline-flex items-center gap-1.5 rounded-md border border-gray-600 px-3 py-2 text-sm text-gray-200 hover:bg-gray-700 disabled:opacity-40';
const label = 'block space-y-1 text-xs text-gray-300';
const inputOptions: { value: RegisterInputFormat; title: string; placeholder: string[] }[] = [
  { value: 'hexWords', title: '十六进制寄存器', placeholder: ['E979 42F6', '1234 5678 9ABC DEF0'] },
  { value: 'decimalWords', title: '十进制寄存器', placeholder: ['59769 17142', '4660 22136 39612 57072'] },
  { value: 'hexBytes', title: '十六进制字节流', placeholder: ['E9 79 42 F6', '12 34 56 78 9A BC DE F0'] },
];

function getReference(sample: Sample, type: RegisterValueType): RegisterReference | undefined {
  if (sample.reference === 'none') return undefined;
  if (sample.reference === 'value') {
    const value = parseRegisterValue(sample.expected, type);
    const tolerance = type.startsWith('Float') ? parseRegisterTolerance(sample.tolerance) : 0;
    return { kind: 'value', value, tolerance };
  }
  const min = parseRegisterValue(sample.min, type);
  const max = parseRegisterValue(sample.max, type);
  if (min > max) throw new Error('范围下限必须小于或等于上限。');
  return { kind: 'range', min, max };
}

function ByteView({ bytes, sources, start, lowBitFirst, reversed = false }: {
  bytes: readonly number[];
  sources: readonly number[];
  start: number | null;
  lowBitFirst: boolean;
  reversed?: boolean;
}) {
  const bitNumbers = lowBitFirst ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  return (
    <div className="flex flex-wrap gap-2">
      {bytes.map((byte, position) => {
        const index = sources[position];
        const register = index >> 1;
        const source = start === null ? '寄存器 ' + (register + 1) : '地址 ' + (start + register);
        const color = ['text-sky-300', 'text-emerald-300', 'text-violet-300', 'text-amber-300'][register];
        return (
          <div key={index} className="rounded border border-gray-600 bg-gray-900/70 p-2">
            <div className={'text-xs ' + color}>{'ABCDEFGH'[index]} · {source} {index % 2 === 0 ? '高字节' : '低字节'}</div>
            <div className="my-1 font-mono text-lg text-white">{byteHex(byte)}</div>
            <div className="grid grid-cols-8 gap-0.5 text-center font-mono">
              {bitNumbers.map(bit => (
                <span key={bit} title={'源 bit' + (reversed ? 7 - bit : bit)} className="flex flex-col rounded bg-gray-800 px-0.5">
                  <span className="text-[10px] text-gray-400">{bit}</span>
                  <span className="text-xs text-gray-100">{(byte >>> bit) & 1}</span>
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function RegisterOrderTool() {
  const customId = useId();
  const [type, setType] = useState<RegisterValueType>('Float32');
  const [inputFormat, setInputFormat] = useState<RegisterInputFormat>('hexWords');
  const [mode, setMode] = useState<'decode' | 'encode'>('decode');
  const [address, setAddress] = useState('');
  const [samples, setSamples] = useState([newSample(1)]);
  const [expected, setExpected] = useState('');
  const [sampleId, setSampleId] = useState(1);
  const [selectedOrder, setSelectedOrder] = useState('');
  const [allWords, setAllWords] = useState(false);
  const [bitReverse, setBitReverse] = useState(false);
  const [lowBitFirst, setLowBitFirst] = useState(false);
  const [custom, setCustom] = useState<readonly number[] | null>(null);
  const [customReverse, setCustomReverse] = useState(false);
  const [dragged, setDragged] = useState<number | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const words = registerCount(type);
  const identity = Array.from({ length: words * 2 }, (_, index) => index);
  const inputOption = inputOptions.find(option => option.value === inputFormat)!;
  const float = type.startsWith('Float');
  const addressValue = address.trim() ? Number(address.trim()) : null;
  const addressValid = addressValue === null || (/^\d+$/.test(address.trim())
    && Number.isSafeInteger(addressValue + words - 1));

  const updateSample = (id: number, patch: Partial<Sample>) => {
    setSamples(previous => previous.map(sample => sample.id === id ? { ...sample, ...patch } : sample));
    setCopyStatus('');
  };
  const changeType = (next: RegisterValueType) => {
    if (registerCount(next) !== words) {
      setCustom(null);
      setDragged(null);
    }
    setType(next);
    setSelectedOrder('');
    setCopyStatus('');
  };
  const moveByte = (from: number, to: number) => {
    if (to < 0 || to >= identity.length || from === to) return;
    const next = [...(custom ?? identity)];
    const [byte] = next.splice(from, 1);
    next.splice(to, 0, byte);
    setCustom(next);
    setSelectedOrder(registerOrderLabel({ indices: next, reverseBits: customReverse }));
    setCopyStatus('');
  };

  const evaluation = useMemo(() => {
    const errors: string[] = [];
    const sourceSamples = samples.flatMap((sample, index) => {
      if (mode === 'encode' || (!sample.raw.trim() && sample.reference === 'none')) return [];
      try {
        const bytes = parseRegisterBytes(sample.raw, inputFormat, words);
        return [{ id: sample.id, number: index + 1, bytes, reference: getReference(sample, type) }];
      } catch (error) {
        errors.push('样本 ' + (index + 1) + ' · ' + (error as Error).message);
        return [];
      }
    });
    let encoded: number[] | undefined;
    if (mode === 'encode' && expected.trim()) {
      try {
        encoded = encodeRegisterValue(parseRegisterValue(expected, type), type);
      } catch (error) {
        errors.push((error as Error).message);
      }
    }
    const currentSample = sourceSamples.find(sample => sample.id === sampleId) ?? sourceSamples[0];
    const referenceCount = sourceSamples.filter(sample => sample.reference).length;
    const orders = registerOrders(words, allWords, bitReverse);
    if (custom) {
      const order = { indices: custom, reverseBits: customReverse };
      if (!orders.some(candidate => registerOrderLabel(candidate) === registerOrderLabel(order))) orders.push(order);
    }
    const candidates = errors.length || (!currentSample && !encoded) ? [] : orders.map(order => {
      const decoded = encoded ?? decodeRegisterBytes(currentSample!.bytes, order);
      const values = decodeRegisterValues(decoded);
      const comparisons = sourceSamples.flatMap(sample => {
        if (!sample.reference) return [];
        const sampleValue = decodeRegisterValues(decodeRegisterBytes(sample.bytes, order))[type]!;
        return [{ number: sample.number, value: sampleValue, ...compareRegisterValue(sampleValue, sample.reference) }];
      });
      const distance = comparisons.reduce<number | bigint>((max, item) => item.distance > max ? item.distance : max, 0);
      return {
        order, orderLabel: registerOrderLabel(order), decoded, values, comparisons, distance,
        matches: comparisons.length > 0 && comparisons.every(result => result.matches),
        source: encoded ? encodeRegisterBytes(encoded, order) : currentSample!.bytes,
      };
    });
    if (referenceCount) candidates.sort((a, b) => Number(b.matches) - Number(a.matches) ||
      (a.distance < b.distance ? -1 : a.distance > b.distance ? 1 : 0));
    return { errors, candidates, currentSample, sourceSamples, referenceCount };
  }, [samples, mode, inputFormat, words, type, expected, sampleId, allWords, bitReverse, custom, customReverse]);
  const selected = evaluation.candidates.find(row => row.orderLabel === selectedOrder) ?? evaluation.candidates[0];
  const matchCount = evaluation.candidates.filter(row => row.matches).length;
  const showExample = () => {
    setMode('decode');
    changeType('Float32');
    setInputFormat('hexWords');
    setSamples([{ ...newSample(1), raw: 'E979 42F6', reference: 'value', expected: '123.456' }]);
    setSampleId(1);
    setBitReverse(false);
    setCustom(null);
    setAddress('');
  };
  const copyResult = async () => {
    if (!selected) return;
    const value = formatRegisterValue(selected.values[type]!);
    const text = [type, selected.orderLabel, describeRegisterOrder(selected.order), '原始寄存器 ' + registerHex(selected.source), '解码值 ' + value].join(' | ');
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus('已复制');
    } catch {
      setCopyStatus('无法访问剪贴板，可直接选中结果复制。');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2" aria-label="核查方式">
          {([['decode', '原始值试算'], ['encode', '期望值反推']] as const).map(([id, title]) => (
            <button type="button" key={id} aria-pressed={mode === id} className={button + (mode === id ? ' border-orange-500 bg-orange-500/15 text-orange-200' : '')}
              onClick={() => { setMode(id); setSelectedOrder(''); setCopyStatus(''); }}>
              {title}
            </button>
          ))}
        </div>
        <button type="button" className={button} onClick={showExample}>载入示例</button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>数据类型
          <select className={field} value={type} onChange={event => changeType(event.target.value as RegisterValueType)}>
            {REGISTER_VALUE_TYPES.map(option => <option key={option}>{option}</option>)}
          </select>
        </label>
        {mode === 'decode' && (
          <label className={label}>输入格式
            <select className={field} value={inputFormat} onChange={event => { setInputFormat(event.target.value as RegisterInputFormat); setCopyStatus(''); }}>
              {inputOptions.map(option => <option key={option.value} value={option.value}>{option.title}</option>)}
            </select>
          </label>
        )}
        <label className={label}>起始寄存器地址（可选）
          <input className={field} inputMode="numeric" placeholder="如 40001" value={address} onChange={event => setAddress(event.target.value)} />
        </label>
      </div>
      {!addressValid && <p className="text-xs text-amber-300">起始地址应为非负整数。当前按寄存器序号显示。</p>}

      {mode === 'encode' ? (
        <label className={label}>期望值
          <input className={field + ' font-mono'} inputMode="decimal" placeholder={float ? '如 123.456' : '输入十进制整数'} value={expected}
            onChange={event => { setExpected(event.target.value); setCopyStatus(''); }} />
        </label>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-gray-400">按地址递增顺序输入 {words} 个寄存器。可用空格、换行、逗号或分号分隔。</p>
          {samples.map((sample, index) => (
            <fieldset key={sample.id} className="space-y-2 rounded-lg border border-gray-700 bg-gray-900/30 p-3">
              <legend className="px-1 text-xs font-medium text-gray-300">样本 {index + 1}</legend>
              <div className="grid items-end gap-2 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto]">
                <label className={label}>原始值
                  <textarea rows={1} className={field + ' resize-y font-mono'} value={sample.raw}
                    placeholder={inputOption.placeholder[words === 2 ? 0 : 1]} onChange={event => updateSample(sample.id, { raw: event.target.value })} />
                </label>
                <label className={label}>核对条件
                  <select className={field} value={sample.reference} onChange={event => updateSample(sample.id, { reference: event.target.value as ReferenceKind })}>
                    <option value="none">无</option>
                    <option value="value">期望值</option>
                    <option value="range">数值范围</option>
                  </select>
                </label>
                {sample.reference === 'value' && (
                  <>
                    <label className={label}>期望值
                      <input className={field + ' font-mono'} inputMode="decimal" value={sample.expected}
                        onChange={event => updateSample(sample.id, { expected: event.target.value })} />
                    </label>
                    {float && <label className={label}>允许绝对误差
                      <input className={field + ' font-mono'} inputMode="decimal" value={sample.tolerance}
                        onChange={event => updateSample(sample.id, { tolerance: event.target.value })} />
                    </label>}
                  </>
                )}
                {sample.reference === 'range' && (
                  <>
                    <label className={label}>下限
                      <input className={field + ' font-mono'} inputMode="decimal" value={sample.min}
                        onChange={event => updateSample(sample.id, { min: event.target.value })} />
                    </label>
                    <label className={label}>上限
                      <input className={field + ' font-mono'} inputMode="decimal" value={sample.max}
                        onChange={event => updateSample(sample.id, { max: event.target.value })} />
                    </label>
                  </>
                )}
                {samples.length > 1 && <button type="button" className={button + ' justify-self-start'} aria-label={'移除样本 ' + (index + 1)}
                  onClick={() => { setSamples(previous => previous.filter(item => item.id !== sample.id)); setCopyStatus(''); }}>
                  <Trash2 size={15} />
                </button>}
              </div>
            </fieldset>
          ))}
          <button type="button" className={button} onClick={() => setSamples(previous => [...previous, newSample(previous[previous.length - 1].id + 1)])}>
            <Plus size={15} />添加样本
          </button>
        </div>
      )}

      <details className="rounded-lg border border-gray-700 bg-gray-900/30 p-3">
        <summary className="cursor-pointer text-sm font-medium text-gray-300">高级排列</summary>
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-4 text-xs text-gray-300">
            {words === 4 && <label className="flex items-center gap-2"><input type="checkbox" checked={allWords}
              onChange={event => { setAllWords(event.target.checked); setCopyStatus(''); }} />枚举全部 24 种寄存器字序</label>}
            <label className="flex items-center gap-2"><input type="checkbox" checked={bitReverse}
              onChange={event => { setBitReverse(event.target.checked); setCopyStatus(''); }} />加入每字节实际位反转的候选</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={custom !== null}
              onChange={event => {
                setCustom(event.target.checked ? identity : null);
                setSelectedOrder(event.target.checked ? registerOrderLabel({ indices: identity, reverseBits: customReverse }) : '');
                setCopyStatus('');
              }} />手动排列字节</label>
          </div>
          {custom && (
            <div className="space-y-2">
              <p className="text-xs text-gray-400" id={customId}>拖动源字节或使用箭头调整，左侧为最高有效字节。</p>
              <div className="flex flex-wrap gap-2" aria-describedby={customId}>
                {custom.map((byte, position) => {
                  const name = 'ABCDEFGH'[byte];
                  return (
                    <div key={byte} draggable onDragStart={event => { event.dataTransfer.setData('text/plain', name); setDragged(position); }}
                      onDragEnd={() => setDragged(null)} onDragOver={event => { if (dragged !== null) event.preventDefault(); }}
                      onDrop={event => { event.preventDefault(); if (dragged !== null) moveByte(dragged, position); setDragged(null); }}
                      className="cursor-grab rounded border border-gray-600 px-2 py-1 text-center">
                      <div className="font-mono text-orange-200">{name}</div>
                      <div className="flex gap-2 text-gray-300">
                        <button type="button" disabled={position === 0} className="disabled:opacity-30" aria-label={name + ' 左移'} onClick={() => moveByte(position, position - 1)}><ArrowLeft size={13} /></button>
                        <button type="button" disabled={position === custom.length - 1} className="disabled:opacity-30" aria-label={name + ' 右移'} onClick={() => moveByte(position, position + 1)}><ArrowRight size={13} /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
              <label className="flex items-center gap-2 text-xs text-gray-300"><input type="checkbox" checked={customReverse}
                onChange={event => {
                  setCustomReverse(event.target.checked);
                  setSelectedOrder(registerOrderLabel({ indices: custom, reverseBits: event.target.checked }));
                  setCopyStatus('');
                }} />手动排列同时反转每个字节的位</label>
            </div>
          )}
        </div>
      </details>

      {evaluation.errors.length > 0 && (
        <ul role="alert" className="space-y-1 rounded border border-red-800 bg-red-950/30 p-3 text-sm text-red-200">
          {evaluation.errors.map(error => <li key={error}>{error}</li>)}
        </ul>
      )}
      {selected && (
        <>
          <section aria-label="候选排列" className="space-y-2">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div aria-live="polite">
                <p className="text-sm font-medium text-white">{evaluation.candidates.length} 种候选排列</p>
                {evaluation.referenceCount > 0 && <p className={'text-xs ' + (matchCount ? 'text-emerald-300' : 'text-amber-300')}>
                  {matchCount > 0
                    ? matchCount + ' 种符合全部 ' + evaluation.referenceCount + ' 个核对条件' + (matchCount > 1 ? '。可加入变化后的样本继续核对。' : '。')
                    : '没有符合全部条件的候选，按各候选的最大绝对偏差从小到大排序。'}
                </p>}
              </div>
              {evaluation.sourceSamples.length > 1 && <label className={label}>当前显示的样本
                <select className={field} value={evaluation.currentSample?.id} onChange={event => { setSampleId(Number(event.target.value)); setCopyStatus(''); }}>
                  {evaluation.sourceSamples.map(sample => <option key={sample.id} value={sample.id}>样本 {sample.number}</option>)}
                </select>
              </label>}
            </div>
            <div className="max-h-80 overflow-auto rounded-lg border border-gray-700">
              <table className="w-full text-left text-xs text-gray-300">
                <thead className="sticky top-0 bg-gray-700 text-gray-100">
                  <tr>
                    <th scope="col" className="p-2">解码顺序</th>
                    <th scope="col" className="p-2">转换规则</th>
                    <th scope="col" className="p-2">{mode === 'encode' ? '应读到的寄存器' : '解码字节'}</th>
                    <th scope="col" className="p-2">{type}</th>
                    {evaluation.referenceCount > 0 && <th scope="col" className="p-2">样本匹配</th>}
                  </tr>
                </thead>
                <tbody>
                  {evaluation.candidates.map(row => (
                    <tr key={row.orderLabel} className={'border-t border-gray-700 ' +
                      (row.orderLabel === selected.orderLabel ? 'bg-orange-500/15' : row.matches ? 'bg-emerald-500/10' : '')}>
                      <td className="p-2">
                        <button type="button" aria-pressed={row.orderLabel === selected.orderLabel}
                          onClick={() => { setSelectedOrder(row.orderLabel); setCopyStatus(''); }}
                          className="whitespace-nowrap rounded border border-gray-500 px-2 py-1 font-mono text-orange-200 hover:bg-gray-600">
                          {row.orderLabel}
                        </button>
                      </td>
                      <td className="p-2">{describeRegisterOrder(row.order)}</td>
                      <td className="whitespace-nowrap p-2 font-mono">{mode === 'encode' ? registerHex(row.source) : row.decoded.map(byteHex).join(' ')}</td>
                      <td className="p-2 font-mono">{formatRegisterValue(row.values[type]!)}</td>
                      {evaluation.referenceCount > 0 && <td className={'whitespace-nowrap p-2 ' + (row.matches ? 'text-emerald-300' : '')}>
                        {row.comparisons.filter(result => result.matches).length} / {evaluation.referenceCount}
                      </td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section aria-label="字节和位明细" className="space-y-3 rounded-lg border border-gray-700 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-white">字节和位明细 · {selected.orderLabel}</h3>
              <label className="flex items-center gap-2 text-xs text-gray-300">位显示顺序
                <select className="rounded border border-gray-600 bg-gray-900 p-1" value={lowBitFirst ? 'low' : 'high'}
                  onChange={event => setLowBitFirst(event.target.value === 'low')}>
                  <option value="high">bit7 → bit0</option>
                  <option value="low">bit0 → bit7</option>
                </select>
              </label>
            </div>
            <p className="text-xs text-gray-300">原始寄存器 · <span className="font-mono">{registerHex(selected.source)}</span></p>
            <ByteView bytes={selected.source} sources={identity} start={addressValid ? addressValue : null} lowBitFirst={lowBitFirst} />
            <p className="text-xs text-gray-300">解码字节 · 从最高有效到最低有效</p>
            <ByteView bytes={selected.decoded} sources={selected.order.indices} start={addressValid ? addressValue : null}
              lowBitFirst={lowBitFirst} reversed={selected.order.reverseBits} />
            <dl className="flex flex-wrap gap-3">
              {Object.entries(selected.values).map(([valueType, value]) => (
                <div key={valueType} className="rounded border border-gray-700 bg-gray-900/50 px-3 py-2">
                  <dt className="text-xs text-gray-400">{valueType}</dt>
                  <dd className="font-mono text-sm text-gray-100">{formatRegisterValue(value)}</dd>
                </div>
              ))}
            </dl>
            {selected.comparisons.length > 0 && (
              <ul className="space-y-1 text-xs text-gray-300">
                {selected.comparisons.map(result => (
                  <li key={result.number} className={result.matches ? 'text-emerald-300' : 'text-amber-200'}>
                    样本 {result.number} · {result.matches ? '匹配' : '未匹配'} · 解码值 {formatRegisterValue(result.value)}
                    {' · 偏差 '}{Number.isFinite(result.delta) || typeof result.delta === 'bigint'
                      ? (result.delta > 0 ? '+' : '') + formatRegisterValue(result.delta)
                      : '不可计算'}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-center gap-2">
              <button type="button" className={button} onClick={copyResult}><Copy size={14} />复制规则与结果</button>
              <span role="status" className="text-xs text-gray-400">{copyStatus}</span>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
