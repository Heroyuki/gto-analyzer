import { parseArgs } from 'node:util';
import { solveRiver } from '../packages/domain/src/solver/index.js';
import type { Algorithm } from '../packages/domain/src/solver/index.js';

const HELP = `リバーの均衡をCFRで近似します（2人・レーキなし・チップEV）。

npm run solve:river -- --board "Ks 9h 8d 7c 2s" --oop "22+,A2s+,KTo+" --ip "55+,ATo+,KTs+,JT" --pot 10 --stack 30

  --board / --oop / --ip / --pot / --stack   必須。額はbb
  --bets 50,100      ベットサイズ（ポットに対する%、既定 50,100）
  --raises 100       レイズサイズ（コール後のポットに対する%、既定 100）
  --max-raises 1     レイズ回数の上限（0〜4）
  --allin            オールインを常に選択肢へ加える
  --target 0.1       目標exploitability（% pot）
  --iterations 2000  反復上限
  --algorithm cfr+   cfr+・dcfr・cfr
  --node root/check  コンボ別に表示するノード（既定 root）
  --json             全結果をJSONで出力`;

function main(): void {
  const { values } = parseArgs({ options: {
    help: { type: 'boolean' }, board: { type: 'string' }, oop: { type: 'string' }, ip: { type: 'string' }, pot: { type: 'string' }, stack: { type: 'string' },
    bets: { type: 'string', default: '50,100' }, raises: { type: 'string', default: '100' }, 'max-raises': { type: 'string', default: '1' }, allin: { type: 'boolean', default: false },
    target: { type: 'string', default: '0.1' }, iterations: { type: 'string', default: '2000' }, algorithm: { type: 'string', default: 'cfr+' }, node: { type: 'string', default: 'root' }, json: { type: 'boolean', default: false },
  } });
  if (values.help) { console.log(HELP); return; }
  const { board, oop, ip, pot, stack } = values;
  if (!board || !oop || !ip || !pot || !stack) throw new Error('--board --oop --ip --pot --stack は必須です。--help で使い方を表示します。');
  const sizes = (text: string) => text.split(',').map(s => s.trim()).filter(Boolean).map(Number), algorithm = values.algorithm as Algorithm;
  const input = { board, ranges: [oop, ip] as [string, string], pot: Number(pot), stack: Number(stack), betPercents: sizes(values.bets), raisePercents: sizes(values.raises), maxRaises: Number(values['max-raises']), allIn: values.allin };
  const started = performance.now(), solution = solveRiver(input, { algorithm, targetPercent: Number(values.target), maxIterations: Number(values.iterations) });
  if (values.json) { console.log(JSON.stringify({ input, ...solution }, null, 2)); return; }
  const percent = (n: number) => `${(n * 100).toFixed(1)}%`;
  const node = solution.nodes.find(n => n.id === values.node);
  if (!node) throw new Error(`ノードがありません: ${values.node}\n${solution.nodes.map(n => n.id).join('\n')}`);
  console.log(`${solution.converged ? '目標精度に到達' : '【未収束】目標精度に届いていません'}: exploitability ${solution.exploitabilityPercent.toFixed(3)}% pot（目標 ${solution.targetPercent}%）`);
  console.log(`${solution.algorithm} ${solution.iterations}反復、${((performance.now() - started) / 1000).toFixed(1)}秒`);
  console.log(`EV: OOP ${solution.ev.OOP.toFixed(3)}bb / IP ${solution.ev.IP.toFixed(3)}bb（ポット ${input.pot}bbの取り分）`);
  console.log('この結果は、入力したレンジとサイズの範囲でだけ成り立ちます。\n\nノード別の頻度');
  for (const n of solution.nodes) console.log(`  ${n.id} [${n.player}] 到達${percent(n.reachProbability)}: ${n.actions.map((a, i) => `${a} ${percent(n.frequencies[i]!)}`).join(' / ')}`);
  console.log(`\n${node.id} [${node.player}] コンボ別の頻度（EV bb）`);
  for (const hand of node.hands) console.log(`  ${hand.combo} EV ${hand.ev.toFixed(2)}: ${node.actions.map((a, i) => `${a} ${percent(hand.frequencies[i]!)} (${hand.evs[i]!.toFixed(2)})`).join(' / ')}`);
}
// head等が先に閉じたときは、エラーにせず終える。
process.stdout.on('error', (error: NodeJS.ErrnoException) => { if (error.code === 'EPIPE') process.exit(0); throw error; });
try { main(); } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
