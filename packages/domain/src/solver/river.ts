import { fixedUnits } from '@gto-analyzer/contracts/spot';
import { evaluateHand, parseBoard } from './cards.js';
import { ALGORITHMS, CfrSolver, multiply, other } from './cfr.js';
import type { Algorithm, DecisionNode, Game, GameNode, Matchup, Player } from './cfr.js';
import { comboKey, formatCombo, parseRange } from './range.js';
import type { Combo } from './range.js';

export interface RiverTreeInput { pot: number; stack: number; betPercents: number[]; raisePercents?: number[]; maxRaises?: number; allIn?: boolean }
/** 額はbb。rangesはOOP、IPの順。 */
export interface RiverInput extends RiverTreeInput { board: string; ranges: [string, string] }
export interface SolveOptions { maxIterations?: number; targetPercent?: number; checkEvery?: number; algorithm?: Algorithm }
export interface HandReport { combo: string; weight: number; frequencies: number[]; evs: number[]; ev: number }
/** frequenciesは、相手とのカード除去を含めた到達確率で重み付けした全体頻度。 */
export interface NodeReport { id: string; player: 'OOP' | 'IP'; actions: string[]; reachProbability: number; frequencies: number[]; hands: HandReport[] }
export interface RiverSolution {
  algorithm: Algorithm; iterations: number; converged: boolean; targetPercent: number; exploitabilityPercent: number;
  history: { iteration: number; exploitabilityPercent: number }[];
  ev: { OOP: number; IP: number }; nodes: NodeReport[];
}

const UNIT = 1000, MIN_BET = UNIT, MAX_NODES = 10_000;
const bb = (units: number) => `${units / UNIT}bb`;

// 入力の十進表記を分数にし、0.001bb単位への切り捨てを最後の1回に限定する。
function percentRatio(percent: number) {
  const [mantissa, exponent = '0'] = String(percent).split('e');
  const [whole, fraction = ''] = mantissa!.split('.');
  const shift = Number(exponent) - fraction.length - 2;
  return {
    numerator: BigInt(whole! + fraction) * 10n ** BigInt(Math.max(0, shift)),
    denominator: 10n ** BigInt(Math.max(0, -shift)),
  };
}

export function buildRiverTree(input: RiverTreeInput): { root: GameNode; pot: number } {
  const pot = fixedUnits(input.pot, 3, 'pot'), stack = fixedUnits(input.stack, 3, 'stack');
  if (pot <= 0 || stack <= 0) throw new Error('potとstackは正の数で指定してください。');
  const { betPercents, raisePercents = [], maxRaises = 1, allIn = false } = input;
  if (![...betPercents, ...raisePercents].every(p => Number.isFinite(p) && p > 0)) throw new Error('ベットとレイズのサイズは正の%で指定してください。');
  if (!Number.isInteger(maxRaises) || maxRaises < 0 || maxRaises > 4) throw new Error('maxRaisesは0〜4の整数で指定してください。');
  const bets = betPercents.map(percentRatio), raisesBySize = raisePercents.map(percentRatio);
  let nodes = 0;
  const amounts = (percents: ReturnType<typeof percentRatio>[], from: number, minimum: number) => {
    const base = BigInt(pot) + 2n * BigInt(from);
    const targets = percents.map(({ numerator, denominator }) => {
      const increase = base * numerator / denominator;
      return increase >= BigInt(stack - from) ? stack : Math.min(stack, from + Math.max(minimum, Number(increase)));
    });
    if (allIn) targets.push(stack);
    return [...new Set(targets)].sort((a, b) => a - b);
  };
  const decision = (id: string, player: Player, paid: [number, number], lastIncrease: number, raises: number): DecisionNode => {
    if (++nodes > MAX_NODES) throw new Error(`決定ノードが${MAX_NODES}を超えました。サイズやレイズ回数を減らしてください。`);
    const node: DecisionNode = { kind: 'decision', id, player, actions: [], children: [] };
    const opponent = other(player), facing = paid[opponent];
    const add = (action: string, child: (id: string) => GameNode) => { node.actions.push(action); node.children.push(child(`${id}/${action}`)); };
    const commit = (target: number): [number, number] => player === 0 ? [target, paid[1]] : [paid[0], target];
    const open = facing === paid[player];
    if (open) add('check', next => player === 1 ? { kind: 'terminal', contributions: paid, winner: null } : decision(next, 1, paid, 0, 0));
    else {
      add('fold', () => ({ kind: 'terminal', contributions: paid, winner: opponent }));
      add('call', () => ({ kind: 'terminal', contributions: commit(facing), winner: null }));
    }
    if (facing < stack && (open || raises < maxRaises)) {
      const targets = open ? amounts(bets, 0, MIN_BET) : amounts(raisesBySize, facing, lastIncrease);
      for (const target of targets) add(`${target === stack ? 'allin' : open ? 'bet' : 'raise'} ${bb(target)}`, next => decision(next, opponent, commit(target), target - facing, open ? 0 : raises + 1));
    }
    return node;
  };
  return { root: decision('root', 0, [0, 0], 0, 0), pot };
}

/** 役の強さ順に並べ、カードごとの合計を引くことで、全組合せを見ずに勝敗を集計する。 */
export function createMatchups(combos: [Combo[], Combo[]], board: readonly number[]): Pick<Game, 'compatible' | 'compare'> {
  const strengths = combos.map(list => list.map(({ cards }) => evaluateHand([...board, ...cards])));
  const orders = strengths.map(list => list.map((_, i) => i).sort((a, b) => list[a]! - list[b]!));
  const sameCombo = combos.map((list, p) => {
    const index = new Map(combos[1 - p]!.map(({ cards }, i) => [comboKey(...cards), i]));
    return list.map(({ cards }) => index.get(comboKey(...cards)) ?? -1);
  });
  // 差し引きで有効桁を失う場合だけ、重複しない相手を直接足す。
  // 閾値は再計算の判定専用。小さい正の重みもゼロには丸めない。
  function unblocked(player: Player, h: number, reach: Float64Array, total: number,
    byCard: Float64Array, order?: number[], count = reach.length): number {
    if (total === 0) return 0;
    const [a, b] = combos[player][h]!.cards;
    // 強さが異なる相手だけを集計する場合、同一コンボは含まれない。
    const same = order ? -1 : sameCombo[player]![h]!;
    const value = total - byCard[a]! - byCard[b]! + (same < 0 ? 0 : reach[same]!);
    if (value > total * Math.sqrt(Number.EPSILON)) return value;
    const opponents = combos[other(player)];
    let sum = 0;
    for (let j = 0; j < count; j++) {
      const i = order ? order[j]! : j;
      const cards = opponents[i]!.cards;
      if (!cards.includes(a) && !cards.includes(b)) sum += reach[i]!;
    }
    return sum;
  }
  const compatible = (player: Player, reach: Float64Array) => {
    const byCard = new Float64Array(52); let total = 0;
    combos[other(player)].forEach(({ cards: [a, b] }, i) => { const r = reach[i]!; total += r; byCard[a]! += r; byCard[b]! += r; });
    return Float64Array.from(combos[player], (_, h) => unblocked(player, h, reach, total, byCard));
  };
  /** ascendingなら自分より弱い相手、そうでなければ強い相手の合計。 */
  const sweep = (player: Player, reach: Float64Array, ascending: boolean) => {
    const opponent = other(player), mine = strengths[player]!, theirs = strengths[opponent]!, out = new Float64Array(mine.length), byCard = new Float64Array(52);
    const own = ascending ? orders[player]! : [...orders[player]!].reverse(), rest = ascending ? orders[opponent]! : [...orders[opponent]!].reverse();
    let total = 0, next = 0;
    for (const h of own) {
      for (; next < rest.length; next++) {
        const i = rest[next]!;
        if (ascending ? theirs[i]! >= mine[h]! : theirs[i]! <= mine[h]!) break;
        const [a, b] = combos[opponent][i]!.cards, r = reach[i]!;
        total += r; byCard[a]! += r; byCard[b]! += r;
      }
      out[h] = unblocked(player, h, reach, total, byCard, rest, next);
    }
    return out;
  };
  const compare = (player: Player, reach: Float64Array): Matchup => {
    const win = sweep(player, reach, true), lose = sweep(player, reach, false);
    return { win, lose, tie: compatible(player, reach).map((sum, h) => Math.max(0, sum - win[h]! - lose[h]!)) };
  };
  return { compatible, compare };
}

export function solveRiver(input: RiverInput, options: SolveOptions = {}): RiverSolution {
  const { maxIterations = 2000, targetPercent = 0.1, checkEvery = 25, algorithm = 'cfr+' } = options;
  for (const [name, value] of Object.entries({ maxIterations, checkEvery })) if (!Number.isInteger(value) || value < 1) throw new Error(`${name}は1以上の整数で指定してください。`);
  if (!(Number.isFinite(targetPercent) && targetPercent > 0)) throw new Error('targetPercentは正の数で指定してください。');
  if (!ALGORITHMS.includes(algorithm)) throw new Error(`algorithmは${ALGORITHMS.join('・')}のいずれかで指定してください。`);
  if (input.ranges.length !== 2) throw new Error('レンジはOOPとIPの2つを指定してください。');
  const board = parseBoard(input.board), tree = buildRiverTree(input);
  const combos: [Combo[], Combo[]] = [parseRange(input.ranges[0], board), parseRange(input.ranges[1], board)];
  combos.forEach((list, p) => { if (!list.length) throw new Error(`${p ? 'IP' : 'OOP'}のレンジに使えるコンボがありません。`); });
  const weights = combos.map(list => Float64Array.from(list, combo => combo.weight)) as Game['weights'];
  const game: Game = { ...tree, weights, ...createMatchups(combos, board) };
  const solver = new CfrSolver(game, algorithm), history: RiverSolution['history'] = [];
  let result = solver.evaluate();
  while (solver.iterations < maxIterations) {
    solver.iterate();
    if (solver.iterations % checkEvery && solver.iterations !== maxIterations) continue;
    result = solver.evaluate();
    history.push({ iteration: solver.iterations, exploitabilityPercent: result.exploitabilityPercent });
    if (result.exploitabilityPercent <= targetPercent) break;
  }
  return {
    algorithm, iterations: solver.iterations, converged: result.exploitabilityPercent <= targetPercent, targetPercent,
    exploitabilityPercent: result.exploitabilityPercent, history,
    ev: { OOP: result.ev[0] / UNIT, IP: result.ev[1] / UNIT }, nodes: report(solver, combos),
  };
}

function report(solver: CfrSolver, combos: [Combo[], Combo[]]): NodeReport[] {
  const { game } = solver, out: NodeReport[] = [];
  const sum = (values: Float64Array) => values.reduce((a, b) => a + b, 0);
  const deals = sum(multiply(game.weights[0], game.compatible(0, game.weights[1])));
  const visit = (node: GameNode, reaches: [Float64Array, Float64Array]) => {
    if (node.kind === 'terminal') return;
    const { player } = node, own = reaches[player], against = reaches[other(player)];
    const strategy = solver.averageStrategy(node), compatible = game.compatible(player, against), joint = multiply(own, compatible), total = sum(joint);
    const values = node.children.map(child => solver.handValues(child, player, against));
    const hands = combos[player].flatMap((combo, h): HandReport[] => {
      if (!(joint[h]! > 0)) return [];
      const frequencies = strategy.map(row => row[h]!), evs = values.map(row => row[h]! / compatible[h]! / UNIT);
      return [{ combo: formatCombo(combo), weight: own[h]!, frequencies, evs, ev: evs.reduce((acc, ev, a) => acc + ev * frequencies[a]!, 0) }];
    });
    out.push({ id: node.id, player: player === 0 ? 'OOP' : 'IP', actions: node.actions, reachProbability: total / deals, frequencies: strategy.map(row => total > 0 ? sum(multiply(row, joint)) / total : 0), hands });
    node.children.forEach((child, a) => {
      const next = multiply(own, strategy[a]!);
      visit(child, player === 0 ? [next, against] : [against, next]);
    });
  };
  visit(game.root, game.weights);
  return out;
}
