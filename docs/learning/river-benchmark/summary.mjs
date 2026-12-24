import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? new URL('./results.jsonl', import.meta.url);
const rows = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
assert.equal(rows.length, 18);
console.log('| 条件 | 決定ノード | 反復 | 被搾取性 (% pot) | 計算 (秒) | 起動込み (秒) | ピークRSS (MiB) |');
console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const id of 'ABCDEF') {
  const group = rows.filter(row => row.id === id);
  assert.deepEqual(group.map(row => row.run), [1, 2, 3]);
  for (const row of group) {
    assert.deepEqual(row.input, group[0].input);
    assert.deepEqual(row.options, group[0].options);
    assert.ok(row.converged && row.ep >= 0 && row.ep <= 0.1);
    assert.ok(Math.abs(row.ev.OOP + row.ev.IP - row.input.pot) < 1e-7);
    assert.ok(row.wallMs >= row.ms && row.ms > 0 && row.peakMiB > 0);
  }
  const median = key => group.map(row => row[key]).sort((a, b) => a - b)[1];
  const seconds = key => (median(key) / 1000).toFixed(3);
  console.log('| ' + [id, median('nodes'), median('iterations'), median('ep').toFixed(4),
    seconds('ms'), seconds('wallMs'), median('peakMiB').toFixed(1)].join(' | ') + ' |');
}
