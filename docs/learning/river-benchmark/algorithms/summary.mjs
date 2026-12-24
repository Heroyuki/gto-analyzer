import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const rows=readFileSync(process.argv[2],'utf8').trim().split('\n').map(x=>JSON.parse(x));
assert.equal(rows.length,36);
console.log('| 目標 (% pot) | 方式 | 反復 | 実測 (% pot) | 計算秒 (中央値) | 秒 (最小〜最大) | ピークRSS中央値 (MiB) | OOP EV (bb) |');
console.log('|---:|:---|---:|---:|---:|---:|---:|---:|');
for(const target of [0.3,0.1,0.05,0.01]) {
  for(const algorithm of ['cfr','cfr+','dcfr']){
    const group=rows.filter(x=>x.options.algorithm===algorithm && x.options.targetPercent===target);
    assert.deepEqual(group.map(x=>x.run),[1,2,3]);
    const [r]=group;
    for(const x of group){
      assert.deepEqual(x.input,rows[0].input);
      assert.deepEqual(x.options,r.options);
      assert.ok(x.converged && x.ep>=0 && x.ep<=target);
      assert.ok(Math.abs(x.ev.OOP+x.ev.IP-10)<1e-7);
      for(const key of ['iterations','ep','ev','nodes'])assert.deepEqual(x[key],r[key]);
    }
    const values=k=>group.map(x=>x[k]).sort((a,b)=>a-b);
    const [lo,mid,hi]=values('ms').map(ms=>(ms/1000).toFixed(3));
    console.log('| '+[target,algorithm.toUpperCase(),r.iterations,r.ep.toFixed(6),mid,lo+'〜'+hi,values('peakMiB')[1].toFixed(1),r.ev.OOP.toFixed(6)].join(' | ')+' |');
  }
}
