import { spawnSync } from 'node:child_process';
import os from 'node:os';
import assert from 'node:assert/strict';

const full = '22+,A2+,K2+,Q2+,J2+,T2+,92+,82+,72+,62+,52+,42+,32';
const cases = [
  ['A', [100], 0],
  ['B', [50, 100], 0],
  ['C', [50, 100], 1],
  ['D', [33, 50, 75, 100, 125], 1],
  ['E', [50, 100], 1, 'Ks Kh 7d 7c 2s'],
  ['F', [50, 100], 1, 'Ah Jh 8h 5h 2c'],
];

if (!process.argv[2]) {
  console.error(process.version, process.platform, process.arch, os.cpus()[0]?.model, os.totalmem() / 2**30);
  // 各回で開始条件をずらし、測定ごとに新しいプロセスを起動する。
  for (let run = 1; run <= 3; run++) {
    for (let j = 0; j < cases.length; j++) {
      const id = cases[(j + 2 * (run - 1)) % cases.length][0];
      const start = performance.now();
      const child = spawnSync(process.execPath, ['--import', 'tsx', process.argv[1], id], { encoding: 'utf8' });
      assert.equal(child.status, 0, child.stderr);
      console.log(JSON.stringify({ run, ...JSON.parse(child.stdout), wallMs: performance.now() - start }));
    }
  }
} else {
  const { solveRiver, parseRange, parseBoard } = await import('../../../packages/domain/src/solver/index.ts');
  const [id, betPercents, maxRaises, board = 'Ks 9h 8d 7c 2s'] = cases.find(c => c[0] === process.argv[2]);
  const input = {
    board, ranges: [full, full], pot: 10, stack: 30, betPercents,
    raisePercents: [100], maxRaises, allIn: false,
  };
  const options = { algorithm: 'cfr+', targetPercent: 0.1, checkEvery: 25, maxIterations: 2000 };
  const rssBefore = process.memoryUsage().rss / 2**20;
  const start = performance.now();
  const s = solveRiver(input, options);
  const ms = performance.now() - start;
  const peakMiB = process.resourceUsage().maxRSS / 1024;
  const combos = parseRange(full, parseBoard(board));
  assert.equal(combos.length, 1081);
  assert.ok(combos.every(c => c.weight === 1));
  assert.equal(s.nodes[0].hands.length, 1081);
  assert.ok(Math.abs(s.ev.OOP + s.ev.IP - 10) < 1e-7);
  console.log(JSON.stringify({
    id, input, options, ms, rssBefore, peakMiB, iterations: s.iterations,
    ep: s.exploitabilityPercent, converged: s.converged, ev: s.ev, nodes: s.nodes.length,
  }));
}
