import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const source=fs.readFileSync(new URL('../src/client/dashboard-insights.ts',import.meta.url),'utf8');
function render(data){
 let overview,extra,report='';const elements=[];
 const element=()=>{const button={onclick:null};return {className:'',innerHTML:'',querySelector:()=>button,querySelectorAll:()=>[],before(){},append(){}};};
 const document={createElement(){const el=element();elements.push(el);return el;},querySelectorAll:()=>[]};
 const host={querySelector:s=>s==='.indicator-metrics'?{replaceWith(el){overview=el;}}:null,querySelectorAll:()=>[],cloneNode:()=>element()};
 const window={open:()=>({document:{write:s=>{report=s;},close(){},getElementById:()=>({})},print(){}})};
 const context={exports:{},require(){},document,window,location:{hostname:'museu-unicap-demonstracao.example'}};
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,context);
 context.exports.enhanceDashboard(host,data);extra=elements[1];overview.querySelector('button').onclick();
 return {overview:overview.innerHTML,extra:extra.innerHTML,report};
}
const fixture={from:'2026-11-01',to:'2026-11-30',generated_at:'2026-11-30T13:00:00Z',sales:{total_cents:100000,orders:10,average_cents:10000},expenses:{committed_cents:40000,paid_cents:30000,payable_cents:10000},occupation:{occupied:8,capacity:10,sessions:1,checked_in:6,concluded_checked_in:6,concluded_enrolled:8},daily:[{day:'2026-11-01',physical_cents:100000,online_cents:0,expense_cents:40000}],top_products:[{name:'<img src=x onerror=alert(1)>',quantity:5,revenue_cents:100000}],by_category:[{label:'Materiais & serviços',total_cents:40000}]};
test('Resumo calcula resultado, ocupação e preserva segurança do conteúdo no relatório',()=>{const r=render(fixture);assert.match(r.overview,/600,00/);assert.match(r.overview,/80%/);assert.match(r.extra,/&lt;img/);assert.doesNotMatch(r.extra,/<img src=x/);assert.match(r.report,/A4 landscape/);assert.match(r.report,/print-color-adjust:exact/);assert.match(r.report,/dados fictícios/);assert.match(r.report,/01\/11\/2026 a 30\/11\/2026/);});
test('Período sem movimento usa ausência de base sem percentuais inválidos',()=>{const r=render({...fixture,sales:{total_cents:0,orders:0,average_cents:null},expenses:{committed_cents:0,paid_cents:0,payable_cents:0},occupation:{occupied:0,capacity:0,sessions:0,checked_in:0,concluded_checked_in:0,concluded_enrolled:0},daily:[],top_products:[],by_category:[]});assert.doesNotMatch(r.overview+r.extra,/NaN|Infinity|undefined/);assert.match(r.overview,/Ainda não há vendas/);assert.match(r.extra,/Sem despesas/);});
