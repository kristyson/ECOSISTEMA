import {test} from 'node:test';import assert from 'node:assert/strict';import {validateVisit,earliestVisitDate} from '../src/visit-policy.ts';
test('Visitas: limite inclusivo de cinco dias em Fortaleza e oficina sazonal',()=>{
 const now=new Date('2026-11-30T01:30:00Z');assert.equal(earliestVisitDate(now),'2026-12-04');
 const base={offer:'public',participants:10,institution:'Escola',date:'2026-12-04',time:'09:00'};
 assert.equal(validateVisit(base,now).total,0);assert.throws(()=>validateVisit({...base,date:'2026-12-03'},now));
 const holiday={...base,offer:'holiday',participants:20,date:'2027-01-10'};assert.equal(validateVisit(holiday,now).total,400000);assert.throws(()=>validateVisit({...holiday,date:'2026-12-10'},now));assert.throws(()=>validateVisit({...holiday,participants:21},now));
});
