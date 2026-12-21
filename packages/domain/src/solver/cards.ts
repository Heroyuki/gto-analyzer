/** カードは rank * 4 + suit（rank: 0=2 … 12=A）の整数で表す。 */
const RANKS = '23456789TJQKA';
const SUITS = 'cdhs';
export const rankOf = (card: number) => card >> 2;
export const suitOf = (card: number) => card & 3;
export function parseCard(text: string): number {
  const rank = text.length === 2 ? RANKS.indexOf(text[0]!) : -1, suit = text.length === 2 ? SUITS.indexOf(text[1]!) : -1;
  if (rank < 0 || suit < 0) throw new Error(`カードの表記が不正です: ${text}`);
  return rank * 4 + suit;
}
export const formatCard = (card: number) => `${RANKS[rankOf(card)]}${SUITS[suitOf(card)]}`;
export function parseBoard(text: string): number[] {
  const tokens = text.replace(/[\s,]/g, '').match(/.{1,2}/g) ?? [];
  const cards = tokens.map(parseCard);
  if (cards.length !== 5) throw new Error('リバーのボードは5枚で指定してください。');
  if (new Set(cards).size !== 5) throw new Error('ボードに同じカードがあります。');
  return cards;
}

function straightHigh(mask: number): number {
  for (let high = 12; high >= 4; high--) if (((mask >> (high - 4)) & 31) === 31) return high;
  return (mask & 0b1000000001111) === 0b1000000001111 ? 3 : -1;
}
/** 0:ハイカード … 8:ストレートフラッシュ */
export const categoryOf = (score: number) => Math.floor(score / 13 ** 5);

/** 5〜7枚から作れる最も強い役。値が大きいほど強く、等しければ引き分け。 */
export function evaluateHand(cards: readonly number[]): number {
  const counts = new Array<number>(13).fill(0), suitMasks = [0, 0, 0, 0], suitCounts = [0, 0, 0, 0];
  let mask = 0;
  for (const card of cards) {
    const rank = rankOf(card), suit = suitOf(card);
    counts[rank]!++; suitCounts[suit]!++; suitMasks[suit]! |= 1 << rank; mask |= 1 << rank;
  }
  const score = (category: number, ranks: number[]) => {
    let value = category;
    for (let i = 0; i < 5; i++) value = value * 13 + (ranks[i] ?? 0);
    return value;
  };
  const top = (limit: number, usable: (rank: number) => boolean) => {
    const out: number[] = [];
    for (let rank = 12; rank >= 0 && out.length < limit; rank--) if (usable(rank)) out.push(rank);
    return out;
  };
  const flushSuit = suitCounts.findIndex(count => count >= 5);
  if (flushSuit >= 0) {
    const high = straightHigh(suitMasks[flushSuit]!);
    if (high >= 0) return score(8, [high]);
  }
  const quads = top(1, r => counts[r] === 4)[0];
  if (quads !== undefined) return score(7, [quads, ...top(1, r => r !== quads && counts[r]! > 0)]);
  const trips = top(1, r => counts[r] === 3)[0];
  const fullOf = trips === undefined ? undefined : top(1, r => r !== trips && counts[r]! >= 2)[0];
  if (trips !== undefined && fullOf !== undefined) return score(6, [trips, fullOf]);
  if (flushSuit >= 0) return score(5, top(5, r => (suitMasks[flushSuit]! >> r & 1) === 1));
  const straight = straightHigh(mask);
  if (straight >= 0) return score(4, [straight]);
  if (trips !== undefined) return score(3, [trips, ...top(2, r => r !== trips && counts[r]! > 0)]);
  const pairs = top(2, r => counts[r] === 2);
  if (pairs.length) return score(pairs.length, [...pairs, ...top(5 - pairs.length * 2, r => !pairs.includes(r) && counts[r]! > 0)]);
  return score(0, top(5, r => counts[r]! > 0));
}
