import { formatCard, parseCard } from './cards.js';
export interface Combo { cards: [number, number]; weight: number }
export const comboKey = (a: number, b: number) => Math.max(a, b) * 52 + Math.min(a, b);
export const formatCombo = ({ cards }: Pick<Combo, 'cards'>) => cards.map(formatCard).join('');

interface HandClass { high: number; low: number; kind: 's' | 'o' | '' }
function parseClass(text: string): HandClass {
  const match = /^([2-9TJQKA])([2-9TJQKA])([so]?)$/.exec(text);
  if (!match) throw new Error(`レンジの表記が不正です: ${text}`);
  const a = '23456789TJQKA'.indexOf(match[1]!), b = '23456789TJQKA'.indexOf(match[2]!);
  if (a === b && match[3]) throw new Error(`ペアにs・oは付けられません: ${text}`);
  return { high: Math.max(a, b), low: Math.min(a, b), kind: match[3] as HandClass['kind'] };
}
function expandClass({ high, low, kind }: HandClass): [number, number][] {
  const out: [number, number][] = [];
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
    if (high === low ? a <= b : (kind === 's' && a !== b) || (kind === 'o' && a === b)) continue;
    out.push([high * 4 + a, low * 4 + b]);
  }
  return out;
}
function expandToken(token: string): [number, number][] {
  if (/^[2-9TJQKA][cdhs][2-9TJQKA][cdhs]$/.test(token)) {
    const a = parseCard(token.slice(0, 2)), b = parseCard(token.slice(2));
    if (a === b) throw new Error(`同じカードを2枚使っています: ${token}`);
    return [[Math.max(a, b), Math.min(a, b)]];
  }
  const series = (from: HandClass, to: HandClass) => {
    const out: [number, number][] = [], pair = from.high === from.low;
    for (let low = Math.min(from.low, to.low); low <= Math.max(from.low, to.low); low++) out.push(...expandClass({ high: pair ? low : from.high, low, kind: from.kind }));
    return out;
  };
  if (token.endsWith('+')) {
    const from = parseClass(token.slice(0, -1));
    return series(from, from.high === from.low ? { high: 12, low: 12, kind: '' } : { ...from, low: from.high - 1 });
  }
  if (token.includes('-')) {
    const ends = token.split('-').map(parseClass), [from, to] = ends;
    const pairs = ends.filter(end => end.high === end.low).length;
    if (ends.length !== 2 || !from || !to || pairs === 1 || from.kind !== to.kind || (pairs === 0 && from.high !== to.high)) throw new Error(`レンジの範囲指定が不正です: ${token}`);
    return series(from, to);
  }
  return expandClass(parseClass(token));
}
/** 例: "QQ+, A5s-A2s, AKo:0.5, AhKd"。blockedのカードを含むコンボは除く。 */
export function parseRange(text: string, blocked: readonly number[] = []): Combo[] {
  const combos = new Map<number, Combo>();
  for (const part of text.split(',').map(s => s.trim()).filter(Boolean)) {
    const [token = '', weightText, ...rest] = part.split(':');
    const weight = weightText === undefined ? 1 : /^(\d+(\.\d+)?|\.\d+)$/.test(weightText) ? Number(weightText) : NaN;
    if (rest.length || !(weight > 0 && weight <= 1)) throw new Error(`重みは0より大きく1以下で指定してください: ${part}`);
    for (const cards of expandToken(token)) {
      const key = comboKey(...cards);
      if (combos.has(key)) throw new Error(`同じコンボが重複しています: ${formatCombo({ cards })}（${part}）`);
      combos.set(key, { cards, weight });
    }
  }
  return [...combos.values()].filter(({ cards }) => !cards.some(card => blocked.includes(card)));
}
