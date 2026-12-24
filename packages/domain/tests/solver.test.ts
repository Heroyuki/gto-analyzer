import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CfrSolver, buildRiverTree, categoryOf, createMatchups, evaluateHand, parseBoard, parseRange, regretMatching, regretsOf, solveRiver } from '../src/solver/index.js';
import type { DecisionNode, Game, GameNode, NodeReport, Player, RiverInput, RiverSolution } from '../src/solver/index.js';

const close = (actual: number, expected: number, tolerance: number, label = '') => assert.ok(Math.abs(actual - expected) <= tolerance, `${label} 実際 ${actual} / 期待 ${expected} ± ${tolerance}`);

test('SOLVE-001-AC01: 記事の例からリグレットと次の戦略を求める', () => {
  const regrets = regretsOf([0, 7, 5], [1 / 3, 1 / 3, 1 / 3]);
  [-4, 3, 1].forEach((expected, i) => close(regrets[i]!, expected, 1e-9));
  const next = regretMatching(regrets);
  [0, 0.75, 0.25].forEach((expected, i) => close(next[i]!, expected, 1e-9));
  assert.deepEqual(regretMatching([-1, -2]), [0.5, 0.5]);
});

/** J・Q・Kを1枚ずつ配り、アンティ1・ベット1で争う。先手の理論値は −1/18。 */
function kuhn(): Game {
  const terminal = (contributions: [number, number], winner: Player | null): GameNode => ({ kind: 'terminal', contributions, winner });
  const node = (id: string, player: Player, actions: string[], children: GameNode[]): DecisionNode => ({ kind: 'decision', id, player, actions, children });
  const sumWhere = (reach: Float64Array, include: (mine: number, theirs: number) => boolean) => Float64Array.from([0, 1, 2], mine => reach.reduce((sum, r, theirs) => sum + (include(mine, theirs) ? r : 0), 0));
  return {
    pot: 2, weights: [Float64Array.of(1, 1, 1), Float64Array.of(1, 1, 1)],
    compatible: (_, reach) => sumWhere(reach, (a, b) => a !== b),
    compare: (_, reach) => ({ win: sumWhere(reach, (a, b) => a > b), tie: new Float64Array(3), lose: sumWhere(reach, (a, b) => a < b) }),
    root: node('root', 0, ['check', 'bet'], [
      node('check', 1, ['check', 'bet'], [terminal([0, 0], null), node('check/bet', 0, ['fold', 'call'], [terminal([0, 1], 1), terminal([1, 1], null)])]),
      node('bet', 1, ['fold', 'call'], [terminal([1, 0], 0), terminal([1, 1], null)]),
    ]),
  };
}
for (const [algorithm, iterations, tolerance] of [['cfr', 20_000, 0.01], ['cfr+', 2000, 0.001], ['dcfr', 2000, 0.001]] as const) {
  test(`SOLVE-001-AC02: Kuhn Pokerを${algorithm}で解くと理論値に一致する`, () => {
    const solver = new CfrSolver(kuhn(), algorithm), before = solver.evaluate().exploitability;
    for (let i = 0; i < iterations; i++) solver.iterate();
    const { ev, exploitability } = solver.evaluate();
    assert.ok(before > 0.1);
    assert.ok(exploitability >= -1e-9 && exploitability < tolerance, `exploitability ${exploitability}`);
    // EVはポット2を含む。アンティ1を引くと損益になる。
    close(ev[0] - 1, -1 / 18, tolerance * 2); close(ev[0] + ev[1], 2, 1e-9);
    const root = solver.game.root as DecisionNode, bet = solver.averageStrategy(root)[1]!;
    close(bet[2]!, bet[0]! * 3, 0.06, 'Kのベットは、Jのブラフの3倍');
    close(solver.averageStrategy(root.children[1] as DecisionNode)[1]![1]!, 1 / 3, 0.03, 'Qのコール');
  });
}

test('SOLVE-001-AC03: 5枚の全組合せで役別の件数が既知の値と一致する', () => {
  const counts = new Array<number>(9).fill(0);
  for (let a = 0; a < 48; a++) for (let b = a + 1; b < 49; b++) for (let c = b + 1; c < 50; c++) for (let d = c + 1; d < 51; d++) for (let e = d + 1; e < 52; e++) counts[categoryOf(evaluateHand([a, b, c, d, e]))]!++;
  assert.deepEqual(counts, [1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
});
/** 再現できる乱数（mulberry32）。 */
function random(seed: number) {
  return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; };
}
test('SOLVE-001-AC03: 7枚の評価は、5枚の選び方21通りの最大と一致する', () => {
  const next = random(1);
  for (let n = 0; n < 5000; n++) {
    const cards = new Set<number>(); while (cards.size < 7) cards.add(Math.floor(next() * 52));
    const list = [...cards]; let best = 0;
    for (let i = 0; i < 7; i++) for (let j = i + 1; j < 7; j++) best = Math.max(best, evaluateHand(list.filter((_, k) => k !== i && k !== j)));
    assert.equal(evaluateHand(list), best);
  }
});

test('SOLVE-001-AC04: レンジ表記を解釈する', () => {
  const count = (text: string, board = '') => parseRange(text, board ? parseBoard(board) : []).length;
  for (const [text, expected] of [['AA', 6], ['QQ+', 18], ['99-66', 24], ['66-99', 24], ['AKs', 4], ['AKo', 12], ['KA', 16], ['ATs+', 16], ['A5s-A2s', 16], ['AhKd', 1], ['AA, AKs', 10], ['22+', 78]] as const) assert.equal(count(text), expected, text);
  assert.equal(count('AA', 'As 7d 7c 2s 3h'), 3);
  assert.deepEqual([...new Set(parseRange('AKo:0.5').map(c => c.weight))], [0.5]);
  for (const bad of ['AX', 'AAs', 'AhAh', 'AA:0', 'AA:2', 'AA:', 'AA:1:1', 'AA-KQ', 'A5s-K2s', 'A5s-A2o', 'AA,AhAs', 'AA-KK-QQ', '+']) assert.throws(() => parseRange(bad), bad);
});

test('SOLVE-001-AC05: 勝敗の集計が総当たりと一致する', () => {
  const board = parseBoard('Ks 9h 8d 7c 2s'), next = random(2);
  const combos = [parseRange('22+,A2s+,K9o+,JTs,T9o,65s', board), parseRange('55+,ATo+,KTs+,QJ,JT,76s,54s', board)] as [ReturnType<typeof parseRange>, ReturnType<typeof parseRange>];
  const { compare, compatible } = createMatchups(combos, board);
  for (const player of [0, 1] as const) {
    const mine = combos[player], theirs = combos[1 - player]!, reach = Float64Array.from(theirs, () => next()), actual = compare(player, reach), all = compatible(player, reach);
    mine.forEach(({ cards }, h) => {
      const sums = [0, 0, 0], strength = evaluateHand([...board, ...cards]);
      theirs.forEach((combo, i) => { if (!combo.cards.some(c => cards.includes(c))) sums[Math.sign(strength - evaluateHand([...board, ...combo.cards])) + 1]! += reach[i]!; });
      close(actual.lose[h]!, sums[0]!, 1e-9); close(actual.tie[h]!, sums[1]!, 1e-9); close(actual.win[h]!, sums[2]!, 1e-9);
      close(all[h]!, sums[0]! + sums[1]! + sums[2]!, 1e-9);
    });
  }
});

const nodeAt = (solution: RiverSolution, id: string): NodeReport => { const node = solution.nodes.find(n => n.id === id); assert.ok(node, id); return node; };
test('SOLVE-001-AC06: ナッツ・ブラフ対ブラフキャッチャーが理論値に一致する', () => {
  const solution = solveRiver({ board: 'Ks Kh 7d 7c 2s', ranges: ['QcQd', 'KdKc,5h4h,5s4s'], pot: 10, stack: 10, betPercents: [100] }, { maxIterations: 5000, targetPercent: 0.01 });
  assert.equal(solution.converged, true);
  const ip = nodeAt(solution, 'root/check'), bet = ip.actions.indexOf('allin 10bb');
  const frequency = (combo: string) => ip.hands.find(h => h.combo === combo)!.frequencies[bet]!;
  close(frequency('KdKc'), 1, 0.01);
  close(frequency('5h4h') + frequency('5s4s'), 0.5, 0.02, 'バリュー1コンボに対するブラフ');
  const call = nodeAt(solution, 'root/check/allin 10bb');
  close(call.frequencies[call.actions.indexOf('call')]!, 0.5, 0.02);
  close(solution.ev.OOP, 5, 0.02); close(solution.ev.IP, 5, 0.02);
});

const wide: RiverInput = { board: 'Ks 9h 8d 7c 2s', ranges: ['22+,A2s+,K9o+,QTs+,JTs,T9s,65s', '55+,A8o+,A2s+,K9s+,QJ,JT,76s:0.5'], pot: 10, stack: 30, betPercents: [50, 100], raisePercents: [100], maxRaises: 2, allIn: true };
test('SOLVE-001-AC07: 広いレンジでも0.3% pot以下に収束し、EVと頻度に矛盾がない', () => {
  const dcfr = solveRiver(wide, { targetPercent: 0.3, algorithm: 'dcfr' }), solution = solveRiver(wide, { targetPercent: 0.3 });
  assert.equal(dcfr.converged, true); close(dcfr.ev.OOP, solution.ev.OOP, 0.06, '方式が違ってもEVは一致');
  assert.equal(solution.converged, true); assert.ok(solution.exploitabilityPercent >= 0 && solution.exploitabilityPercent <= 0.3);
  close(solution.ev.OOP + solution.ev.IP, 10, 1e-6);
  for (const node of solution.nodes) {
    if (node.hands.length) close(node.frequencies.reduce((a, b) => a + b, 0), 1, 1e-9, node.id);
    for (const hand of node.hands) close(hand.frequencies.reduce((a, b) => a + b, 0), 1, 1e-9, hand.combo);
  }
  close(nodeAt(solution, 'root').reachProbability, 1, 1e-9);
});
test('SOLVE-001-AC08: 反復が足りなければ収束扱いにしない', () => {
  const solution = solveRiver(wide, { maxIterations: 3 });
  assert.equal(solution.converged, false); assert.equal(solution.iterations, 3);
  assert.ok(solution.exploitabilityPercent > 0.1); assert.equal(solution.history.at(-1)!.exploitabilityPercent, solution.exploitabilityPercent);
});

test('SOLVE-001-AC09: ベットとレイズの額を規則どおり決める', () => {
  const at = (root: GameNode, ...path: string[]) => path.reduce((node, action) => { assert.equal(node.kind, 'decision'); const d = node as DecisionNode, i = d.actions.indexOf(action); assert.ok(i >= 0, `${d.id}: ${action}`); return d.children[i]!; }, root) as DecisionNode;
  const { root } = buildRiverTree({ pot: 10, stack: 60, betPercents: [5, 50, 1000], raisePercents: [10, 100], maxRaises: 1 });
  assert.deepEqual(at(root).actions, ['check', 'bet 1bb', 'bet 5bb', 'allin 60bb']);
  // 10%の上乗せは2bbだが、最小レイズは直前と同じ5bb。100%はコール後のポット20bb。
  assert.deepEqual(at(root, 'bet 5bb').actions, ['fold', 'call', 'raise 10bb', 'raise 25bb']);
  assert.deepEqual(at(root, 'bet 5bb', 'raise 25bb').actions, ['fold', 'call']);
  assert.deepEqual(at(root, 'allin 60bb').actions, ['fold', 'call']);
  const capped = buildRiverTree({ pot: 10, stack: 7, betPercents: [100, 200], allIn: true }).root;
  assert.deepEqual(at(capped).actions, ['check', 'allin 7bb']);
  assert.deepEqual(at(buildRiverTree({ pot: 1.111, stack: 60, betPercents: [150] }).root).actions, ['check', 'bet 1.666bb']);
});

test('SOLVE-001-AC10: 不正な入力を拒否する', () => {
  const base: RiverInput = { board: 'Ks Kh 7d 7c 2s', ranges: ['QQ', 'AA'], pot: 10, stack: 10, betPercents: [100] };
  const cases: [Partial<RiverInput>, RegExp][] = [
    [{ board: 'Ks Kh 7d 7c' }, /5枚/], [{ board: 'Ks Ks 7d 7c 2s' }, /同じカード/], [{ board: 'Ks Kh 7d 7c 1s' }, /カードの表記/],
    [{ pot: 0 }, /正の数/], [{ stack: 0 }, /正の数/], [{ pot: 1.0001 }, /pot/], [{ betPercents: [-5] }, /正の%/], [{ maxRaises: 9 }, /maxRaises/],
    [{ ranges: ['', 'AA'] }, /OOPのレンジ/], [{ ranges: ['AA', 'KsKh'] }, /IPのレンジ/], [{ ranges: ['AhAd', 'AhAs'] }, /同時に持てる/],
    [{ stack: 100000, betPercents: [10, 20, 30, 40, 50, 60, 70, 80], raisePercents: [50, 60, 70, 80, 90, 100, 110, 120], maxRaises: 4 }, /決定ノード/],
  ];
  for (const [change, message] of cases) assert.throws(() => solveRiver({ ...base, ...change }), message);
  assert.throws(() => solveRiver(base, { maxIterations: 0 }), /maxIterations/);
  assert.throws(() => solveRiver(base, { targetPercent: NaN }), /targetPercent/);
  assert.throws(() => solveRiver(base, { algorithm: 'x' as 'cfr' }), /algorithm/);
});

test('SOLVE-001-AC10: 小数重みのカード重複と微小な有効コンボを区別する', () => {
  const input: RiverInput = { board: 'Ks Kh 7d 7c 2s', ranges: ['AhAd', 'AhQc:0.1,AdJc:0.2'], pot: 10, stack: 10, betPercents: [100] };
  assert.throws(() => solveRiver(input), /同時に持てる/);
  const matches = createMatchups([parseRange('AhAd'), parseRange('AhQc,AdJc,QhQs')], parseBoard(input.board));
  const reach = Float64Array.of(0.1, 0.2, 1e-18);
  assert.equal(matches.compatible(0, reach)[0], 1e-18);
  assert.equal(matches.compare(0, reach).win[0], 1e-18);
});

test('SOLVE-001-AC09: 小数%のベットとレイズで整数境界とその直下を区別する', () => {
  const tree = buildRiverTree({ pot: 10, stack: 1.004, betPercents: [10.039999, 10.04] });
  assert.equal(tree.root.kind, 'decision');
  assert.deepEqual(tree.root.actions, ['check', 'bet 1.003bb', 'allin 1.004bb']);
  const { root } = buildRiverTree({ pot: 8, stack: 2.004, betPercents: [12.5], raisePercents: [10.04] });
  assert.equal(root.kind, 'decision');
  const facing = root.children[1]!;
  assert.equal(facing.kind, 'decision');
  assert.deepEqual(facing.actions, ['fold', 'call', 'allin 2.004bb']);
});
