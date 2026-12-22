/**
 * 公開情報だけのツリーを、全ハンドのベクトルで同時にたどるCFR。
 * ゲームは2人で、両者の利得の和が常にpotになる（定和）ことを前提とする。
 */
export type Player = 0 | 1;
export interface DecisionNode { kind: 'decision'; id: string; player: Player; actions: string[]; children: GameNode[] }
/** winnerがnullならショーダウン。contributionsは各プレイヤーが開始後に入れた額。 */
export interface TerminalNode { kind: 'terminal'; contributions: [number, number]; winner: Player | null }
export type GameNode = DecisionNode | TerminalNode;
export interface Matchup { win: Float64Array; tie: Float64Array; lose: Float64Array }
export interface Game {
  root: GameNode;
  pot: number;
  weights: [Float64Array, Float64Array];
  /** 自分の各ハンドについて、同時に配られうる相手ハンドの到達度を合計する。 */
  compatible(player: Player, opponentReach: Float64Array): Float64Array;
  /** 上の合計を、勝ち・引き分け・負けに分ける。 */
  compare(player: Player, opponentReach: Float64Array): Matchup;
}
/** dcfrは累積値を割り引くCFR。α・β・γは論文の推奨値（https://arxiv.org/abs/1809.04040）。 */
export const ALGORITHMS = ['cfr', 'cfr+', 'dcfr'] as const;
export type Algorithm = typeof ALGORITHMS[number];
const DCFR = { alpha: 1.5, beta: 0, gamma: 2 };
export interface Evaluation { ev: [number, number]; bestResponseEv: [number, number]; exploitability: number; exploitabilityPercent: number }

export const other = (player: Player): Player => player === 0 ? 1 : 0;
export function regretsOf(actionEvs: readonly number[], strategy: readonly number[]): number[] {
  const ev = actionEvs.reduce((sum, value, i) => sum + value * strategy[i]!, 0);
  return actionEvs.map(value => value - ev);
}
/** 正のリグレットの比を次の頻度にする。正のものがなければ均等。 */
export function regretMatching(regrets: ArrayLike<number>): number[] {
  const positive = Array.from(regrets, value => Math.max(0, value)), total = positive.reduce((a, b) => a + b, 0);
  return positive.map(value => total > 0 ? value / total : 1 / positive.length);
}
export const multiply = (a: Float64Array, b: Float64Array) => a.map((value, i) => value * b[i]!);
const dot = (a: Float64Array, b: Float64Array) => a.reduce((sum, value, i) => sum + value * b[i]!, 0);

/** アクションごと・ハンドごとの値。[action][hand] */
type Table = Float64Array[];
/** regretMatchingを全ハンドへ適用したもの。平均戦略の正規化にも使う。 */
function normalize(table: Table): Table {
  const hands = table[0]!.length, out = table.map(() => new Float64Array(hands));
  for (let h = 0; h < hands; h++) {
    let total = 0;
    for (const row of table) total += Math.max(0, row[h]!);
    for (let a = 0; a < table.length; a++) out[a]![h] = total > 0 ? Math.max(0, table[a]![h]!) / total : 1 / table.length;
  }
  return out;
}

export class CfrSolver {
  iterations = 0;
  private readonly regrets = new Map<DecisionNode, Table>();
  private readonly strategySums = new Map<DecisionNode, Table>();
  private readonly dealWeight: number;
  constructor(readonly game: Game, readonly algorithm: Algorithm = 'cfr+') {
    this.dealWeight = dot(game.weights[0], game.compatible(0, game.weights[1]));
    if (!(this.dealWeight > 0)) throw new Error('両者が同時に持てるハンドの組合せがありません。');
    const visit = (node: GameNode) => {
      if (node.kind === 'terminal') return;
      const table = () => node.actions.map(() => new Float64Array(game.weights[node.player].length));
      this.regrets.set(node, table()); this.strategySums.set(node, table());
      node.children.forEach(visit);
    };
    visit(game.root);
  }
  /** 片方の戦略を固定し、もう片方を直す。これを両者について1回ずつ行う。 */
  iterate(): void {
    this.iterations++;
    for (const player of [0, 1] as const) this.update(this.game.root, player, this.game.weights[player], this.game.weights[other(player)]);
  }
  averageStrategy(node: DecisionNode): Table { return normalize(this.strategySums.get(node)!); }

  /** 正・負の累積リグレットに掛ける率と、今回の戦略を平均へ足す重み。 */
  private discounts(): { positive: number; negative: number; average: number } {
    const t = this.iterations, rate = (power: number) => t ** power / (t ** power + 1);
    if (this.algorithm === 'cfr') return { positive: 1, negative: 1, average: 1 };
    if (this.algorithm === 'cfr+') return { positive: 1, negative: 0, average: t };
    // 累積へ毎回 (t/(t+1))^γ を掛けることは、t回目をt^γで重み付けすることと同じ。
    return { positive: rate(DCFR.alpha), negative: rate(DCFR.beta), average: t ** DCFR.gamma };
  }
  private terminalValue(node: TerminalNode, player: Player, opponentReach: Float64Array): Float64Array {
    const { pot } = this.game, lost = -node.contributions[player], won = pot + node.contributions[other(player)];
    if (node.winner !== null) return this.game.compatible(player, opponentReach).map(sum => sum * (node.winner === player ? won : lost));
    const { win, tie, lose } = this.game.compare(player, opponentReach);
    return win.map((sum, h) => sum * won + tie[h]! * pot / 2 + lose[h]! * lost);
  }
  private update(node: GameNode, player: Player, ownReach: Float64Array, opponentReach: Float64Array): Float64Array {
    if (node.kind === 'terminal') return this.terminalValue(node, player, opponentReach);
    const regrets = this.regrets.get(node)!, strategy = normalize(regrets), value = new Float64Array(ownReach.length);
    if (node.player !== player) {
      node.children.forEach((child, a) => this.update(child, player, ownReach, multiply(opponentReach, strategy[a]!)).forEach((v, h) => { value[h]! += v; }));
      return value;
    }
    const reaches = strategy.map(row => multiply(ownReach, row));
    const actionValues = node.children.map((child, a) => this.update(child, player, reaches[a]!, opponentReach));
    actionValues.forEach((row, a) => row.forEach((v, h) => { value[h]! += v * strategy[a]![h]!; }));
    const sums = this.strategySums.get(node)!, { positive, negative, average } = this.discounts();
    actionValues.forEach((row, a) => row.forEach((v, h) => {
      const next = regrets[a]![h]! + v - value[h]!;
      regrets[a]![h] = next * (next > 0 ? positive : negative);
      sums[a]![h]! += average * reaches[a]![h]!;
    }));
    return value;
  }
  /**
   * 相手が平均戦略を使うときの、各ハンドの値（相手の到達度で重み付けしたもの）。
   * bestResponseなら自分は各ノードで最も高いアクションだけを選ぶ。
   */
  handValues(node: GameNode, player: Player, opponentReach: Float64Array, bestResponse = false): Float64Array {
    if (node.kind === 'terminal') return this.terminalValue(node, player, opponentReach);
    const strategy = this.averageStrategy(node), own = node.player === player;
    const values = node.children.map((child, a) => this.handValues(child, player, own ? opponentReach : multiply(opponentReach, strategy[a]!), bestResponse));
    return values[0]!.map((_, h) => {
      if (own && bestResponse) return Math.max(...values.map(row => row[h]!));
      return values.reduce((sum, row, a) => sum + row[h]! * (own ? strategy[a]![h]! : 1), 0);
    });
  }
  /** exploitabilityは、両者が最適反応へ変えたときのEV改善量の平均。 */
  evaluate(): Evaluation {
    const { weights, root, pot } = this.game;
    const total = (player: Player, best: boolean) => dot(weights[player], this.handValues(root, player, weights[other(player)], best)) / this.dealWeight;
    const ev: [number, number] = [total(0, false), total(1, false)], bestResponseEv: [number, number] = [total(0, true), total(1, true)];
    const exploitability = (bestResponseEv[0] - ev[0] + bestResponseEv[1] - ev[1]) / 2;
    return { ev, bestResponseEv, exploitability, exploitabilityPercent: exploitability / pot * 100 };
  }
}
