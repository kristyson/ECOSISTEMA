import {test} from 'node:test';import assert from 'node:assert/strict';import {ammoniteGeometry} from '../src/client/architecture.ts';
for(const mobile of [false,true])test(`Ammonite fechado com faces externas (${mobile?'mobile':'desktop'})`,()=>{
 const g=ammoniteGeometry(mobile),p=g.getAttribute('position'),n=g.getAttribute('normal'),idx=g.index.array,rings=mobile?24:40,steps=mobile?240:380;
 assert.equal(p.count,(steps+1)*(rings+1)+2);
 for(const v of p.array)assert.ok(Number.isFinite(v));
 const k=Math.floor(steps/2),theta=.2+k/steps*Math.PI*5.3,i=k*(rings+1);assert.ok(n.getX(i)*Math.cos(theta)+n.getY(i)*Math.sin(theta)>.5,'Normais devem apontar para fora da concha');
 const keys=Array.from({length:p.count},(_,i)=>[p.getX(i),p.getY(i),p.getZ(i)].map(v=>Math.round(v*1e5)).join(','));const edges=new Map();
 for(let i=0;i<idx.length;i+=3)for(let j=0;j<3;j++){const edge=[keys[idx[i+j]],keys[idx[i+(j+1)%3]]].sort().join('|');edges.set(edge,(edges.get(edge)||0)+1);}
 assert.equal([...edges.values()].filter(n=>n!==2).length,0,'Superfície deve estar fechada, sem bordas soltas');g.dispose();
});
