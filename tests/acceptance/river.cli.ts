import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

function run(ip: string) {
  return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/solve-river.ts',
    '--board', 'Ks Kh 7d 7c 2s', '--oop', 'AhAd', '--ip', ip, '--pot', '10',
    '--stack', '1.004', '--bets', '10.04', '--json'], { encoding: 'utf8' });
}

test('SOLVE-001-AC11: 配れる組がなければ理由を表示して解を返さない', () => {
  const result = run('AhQc:0.1,AdJc:0.2');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /同時に持てる/);
  assert.equal(result.stdout, '');
});

test('SOLVE-001-AC11: 小数%でスタックに一致する額はオールインになる', () => {
  const result = run('AhQc:0.1,AdJc:0.2,QhQs:0.3');
  assert.equal(result.status, 0, result.stderr);
  const solution = JSON.parse(result.stdout);
  assert.deepEqual(solution.nodes[0].actions, ['check', 'allin 1.004bb']);
  assert.ok(Math.abs(solution.ev.OOP + solution.ev.IP - 10) < 1e-9);
});
