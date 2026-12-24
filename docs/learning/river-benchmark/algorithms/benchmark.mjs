import {spawnSync} from 'node:child_process';
import os from 'node:os';
import assert from 'node:assert/strict';
const algorithms = ['dcfr','cfr+','cfr'];
const targets = [0.01,0.3,0.1,0.05];
if (!process.argv[2]) {
  console.error(process.version,os.platform(),os.arch(),os.cpus()[0]?.model,os.totalmem()/2**30);
  for (let run=1;run<=3;run++) {
    for (let i=0;i<4;i++) for (let j=0;j<3;j++) {
      const algorithm = algorithms[(j+run-1)%3];
      const target = targets[(i+run-1)%4];
      const start = performance.now();
      const child = spawnSync(process.execPath,['--import','tsx',process.argv[1],algorithm,String(target)],{encoding:'utf8'});
      assert.equal(child.status,0,child.stderr);
      const result=JSON.parse(child.stdout);
      console.log(JSON.stringify({run,...result,wallMs:performance.now()-start}));
      console.error(run,algorithm,target,result.iterations,Math.round(result.ms),result.ep.toFixed(6),result.converged);
    }
  }
} else {
  const {solveRiver,parseRange,parseBoard} = await import(process.cwd()+'/packages/domain/src/solver/index.ts');
  const full='22+,A2+,K2+,Q2+,J2+,T2+,92+,82+,72+,62+,52+,42+,32';
  const input={board:'Ks 9h 8d 7c 2s',ranges:[full,full],pot:10,stack:30,betPercents:[50,100],raisePercents:[100],maxRaises:1,allIn:false};
  const options={algorithm:process.argv[2],targetPercent:Number(process.argv[3]),checkEvery:25,maxIterations:50000};
  const rssBefore=process.memoryUsage().rss/2**20;
  const start=performance.now();
  const s=solveRiver(input,options);
  const ms=performance.now()-start;
  const peakMiB=process.resourceUsage().maxRSS/1024;
  const combos=parseRange(full,parseBoard(input.board));
  assert.equal(combos.length,1081);
  assert.ok(combos.every(c=>c.weight===1));
  assert.equal(s.nodes[0].hands.length,1081);
  assert.equal(s.nodes.length,10);
  assert.ok(Math.abs(s.ev.OOP+s.ev.IP-10)<1e-7);
  assert.equal(s.algorithm,options.algorithm);
  console.log(JSON.stringify({input,options,ms,rssBefore,peakMiB,iterations:s.iterations,ep:s.exploitabilityPercent,converged:s.converged,ev:s.ev,nodes:s.nodes.length,at2000:s.history.find(x=>x.iteration===2000)?.exploitabilityPercent}));
}
