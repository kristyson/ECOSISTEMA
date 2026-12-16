import {DatabaseSync} from 'node:sqlite';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {randomUUID as uuid,createHash} from 'node:crypto';
import {passwordHash} from '../src/worker/access.ts';
const dir=new URL('../.backups/demo-six-months/',import.meta.url);await mkdir(dir,{recursive:true});
const db=new DatabaseSync(':memory:'),statements=[];
for(const file of (await readdir(new URL('../migrations/',import.meta.url))).filter(f=>f.endsWith('.sql')).sort()){const sql=await readFile(new URL('../migrations/'+file,import.meta.url),'utf8');db.exec(sql);statements.push(sql);}
const quote=v=>v===null?'NULL':typeof v==='number'?String(v):"'"+String(v).replaceAll("'","''")+"'";
function run(sql,...args){db.prepare(sql).run(...args);let i=0;statements.push(sql.replaceAll('?',()=>quote(args[i++]))+';');}
function insert(table,row){const keys=Object.keys(row);run(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(()=>'?').join(',')})`,...keys.map(k=>row[k]));}
let seed=29381;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;},pick=list=>list[Math.floor(rnd()*list.length)],int=(a,b)=>a+Math.floor(rnd()*(b-a+1)),hash=s=>createHash('sha256').update(s).digest('hex');
const credentials=JSON.parse(await readFile(new URL('../.production-secrets.json',import.meta.url),'utf8'));
const admin=uuid();insert('users',{id:admin,name:'Administrador da demonstração',email:credentials.ADMIN_EMAIL,role:'admin',password_hash:await passwordHash(credentials.ADMIN_PASSWORD),created_at:'2026-06-01T10:00:00.000Z'});credentials.ADMIN_PASSWORD='';
const operators=[];for(let i=1;i<=3;i++){const id=uuid(),email=`operador${i}@demo.example.invalid`;insert('users',{id,name:'Operador fictício '+i,email,role:i===3?'manager':'cashier',password_hash:'pbkdf2$100000$'+'0'.repeat(32)+'$'+'0'.repeat(64),created_at:'2026-06-01T10:00:00.000Z'});operators.push({id,email});}
const catalog=JSON.parse(await readFile(new URL('../data/demo/catalog.json',import.meta.url),'utf8'));
const base='https://museu-unicap.museu-unicap-ecossistema.workers.dev';const login=await fetch(base+'/api/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({email:credentials.ADMIN_EMAIL,password:JSON.parse(await readFile(new URL('../.production-secrets.json',import.meta.url),'utf8')).ADMIN_PASSWORD})});if(!login.ok)throw Error('Não foi possível consultar fotos já cadastradas.');const cookie=login.headers.get('set-cookie').split(';')[0];let originals;
try{const r=await fetch(base+'/api/products',{headers:{Cookie:cookie}});if(!r.ok)throw Error('Catálogo indisponível');originals=await r.json();}finally{await fetch(base+'/api/logout',{method:'POST',headers:{Origin:base,Cookie:cookie}});}
const products=catalog.map(p=>{const id=uuid(),original=originals.find(x=>x.sku===p.sku);if(!original?.image_key)throw Error('Foto ausente');insert('products',{id,sku:p.sku,name:p.name,category:p.category,description:p.description,price_cents:p.price_cents,cost_cents:p.cost_cents,stock:0,min_stock:15,active:1,image_key:original.image_key,created_at:'2026-06-01T10:00:00.000Z'});insert('stock_movements',{id:uuid(),product_id:id,delta:1000,reason:'SIMULAÇÃO · estoque inicial',kind:'entry',actor:credentials.ADMIN_EMAIL,created_at:'2026-06-01T10:00:00.000Z'});return {...p,id};});
const iso=(day,h=12,m=0)=>`${day}T${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:00.000Z`;
const guards=db.prepare("SELECT name,sql FROM sqlite_master WHERE type='trigger' AND name IN('experience_capacity','experience_edit')").all();
for(const guard of guards){db.exec('DROP TRIGGER '+guard.name);statements.push('DROP TRIGGER '+guard.name+';');}
let sales=0,online=0,expenses=0,sessions=0,enrollments=0,cashCount=0,cancelled=0;
for(let d=new Date('2026-06-01T12:00:00Z');d<=new Date('2026-11-29T12:00:00Z');d.setUTCDate(d.getUTCDate()+1)){
 const day=d.toISOString().slice(0,10),month=d.getUTCMonth()-5,operator=operators[d.getUTCDate()%3];
 if(d.getUTCDate()===1&&month>0)for(const p of products)insert('stock_movements',{id:uuid(),product_id:p.id,delta:120,reason:'SIMULAÇÃO · reposição mensal',kind:'entry',actor:operator.email,created_at:iso(day,11)});
 if(d.getUTCDay()!==1){
  const cash=uuid();cashCount++;insert('cash_sessions',{id:cash,operator_id:operator.id,opening_cents:20000,opened_at:iso(day,11)});
  insert('cash_movements',{id:uuid(),cash_session_id:cash,delta_cents:5000,reason:'SIMULAÇÃO · suprimento de troco',actor_id:operator.id,created_at:iso(day,12)});
  for(let j=0,n=int(4,9)+month;j<n;j++){
   const id=uuid(),method=pick(['cash','cash','pix_external','pix_external','credit_external','debit_external']);
   insert('sales',{id,idempotency_key:uuid(),request_hash:hash(id),actor:operator.email,payment_method:method,cash_session_id:cash,created_at:iso(day,12+Math.floor(j/3),j%3*17)});
   const selected=[...products].sort(()=>rnd()-.5).slice(0,int(1,3));for(const p of selected)insert('sale_items',{sale_id:id,product_id:p.id,product_name:p.name,sku:p.sku,quantity:int(1,2),unit_price_cents:p.price_cents,unit_cost_cents:p.cost_cents});
   if(rnd()<.045){run("UPDATE sales SET status='cancelled',cancellation_reason=?,cancelled_by=?,cancelled_at=? WHERE id=?",'SIMULAÇÃO · desistência antes da entrega',operator.email,iso(day,19),id);cancelled++;}
   insert('audit_log',{id:uuid(),actor:operator.email,action:'demo.sale_recorded',entity_id:id,details:'{"simulation":true}',created_at:iso(day,18)});sales++;
  }
  insert('cash_movements',{id:uuid(),cash_session_id:cash,delta_cents:-5000,reason:'SIMULAÇÃO · sangria de rotina',actor_id:operator.id,created_at:iso(day,20)});
  const balance=db.prepare('SELECT balance_cents FROM cash_balances WHERE id=?').get(cash).balance_cents;
  const diff=rnd()<.09?pick([-500,-200,200]):0;
  const summary=db.prepare("SELECT payment_method,SUM(total_cents) total_cents,COUNT(*) sales_count FROM sales WHERE cash_session_id=? AND status='completed' GROUP BY payment_method").all(cash);
  run("UPDATE cash_sessions SET status='closed',closed_at=?,closed_by=?,expected_cents=?,counted_cents=?,difference_cents=?,payment_summary=?,closing_notes=? WHERE id=?",iso(day,21),operator.id,balance,balance+diff,diff,JSON.stringify(summary),'SIMULAÇÃO · fechamento conferido'+(diff?' com divergência fictícia':''),cash);
 }
 for(let j=0,n=int(1,3)+Math.floor(month/2);j<n;j++){
  const id=uuid(),p=pick(products),quantity=int(1,3),paid=rnd()<.82,status=paid?'paid':pick(['expired','review']);
  const lines=[{id:p.id,name:p.name,sku:p.sku,quantity,price_cents:p.price_cents,cost_cents:p.cost_cents}];
  insert('online_orders',{id,token_hash:hash(uuid()),request_hash:hash(id),customer_name:'Cliente fictício '+String(online+1).padStart(4,'0'),email:`cliente${online+1}@demo.example.invalid`,items_json:JSON.stringify(lines),total_cents:quantity*p.price_cents,status:'pending',mode:'live',preference_id:'DEMO-'+id,payment_id:paid?'DEMO-'+online:null,payment_status:paid?'approved':status==='review'?'in_mediation':'cancelled',fulfillment:paid&&rnd()<.88?'collected':'awaiting',expires_at:iso(day,20),created_at:iso(day,14,j*13)});
  insert('online_stock',{order_id:id,product_id:p.id,quantity,unit_price_cents:p.price_cents,unit_cost_cents:p.cost_cents});run('UPDATE online_orders SET status=? WHERE id=?',status,id);
  if(paid){insert('online_payments',{id:'DEMO-'+online,order_id:id,status:'approved',amount_cents:quantity*p.price_cents,updated_at:iso(day,15)});insert('online_payment_events',{payment_id:'DEMO-'+online,order_id:id,status:'approved',amount_cents:quantity*p.price_cents,provider_updated_at:iso(day,15),received_at:iso(day,15)});}online++;
 }
 if(d.getUTCDate()%4===0||d.getUTCDate()===1){
  for(const category of [pick(['materials','maintenance','services','fees']),...(d.getUTCDate()===1?['team','services']:[])]){
   const id=uuid(),status=rnd()<.82?'paid':rnd()<.7?'pending':'cancelled',amount=category==='team'?int(250000,390000):int(2500,85000),due=new Date(d);due.setUTCDate(due.getUTCDate()+3);const dueDay=due.toISOString().slice(0,10);
   insert('expenses',{id,create_hash:hash(id),description:'SIMULAÇÃO · '+({materials:'Materiais educativos',maintenance:'Manutenção de equipamentos',services:'Serviços de apoio',fees:'Taxas operacionais',team:'Apoio à equipe'}[category]),category,supplier:'Fornecedor fictício',reference:'DEMO-'+expenses,notes:'Dado sintético para apresentação; nenhum pagamento realizado.',amount_cents:amount,competence_day:day,due_day:dueDay,status,payment_day:status==='paid'?day:null,payment_method:status==='paid'?'pix':null,payment_reference:status==='paid'?'DEMO-BAIXA-'+expenses:null,paid_by:status==='paid'?admin:null,cancelled_by:status==='cancelled'?admin:null,cancellation_reason:status==='cancelled'?'SIMULAÇÃO · lançamento duplicado':null,created_by:admin,created_at:iso(day),updated_at:iso(day,18)});expenses++;
  }
 }
 if(d.getUTCDate()%3===0){
  const id=uuid(),kind=pick(['visit','visit','workshop','course','vr']),capacity=kind==='visit'?40:kind==='vr'?12:20;
  // Historical fixtures are imported with the two time-based enrollment guards restored below.
  insert('experience_sessions',{id,title:'[DEMO] '+({visit:'Visita mediada',workshop:'Oficina de descobertas',course:'Curso de cultura material',vr:'Viagem virtual'}[kind])+' · '+day,description:'SIMULAÇÃO · atividade histórica fictícia, sem inscrições reais.',kind,location:'Museu Unicap · ambiente demonstrativo',starts_at:iso(day,12),ends_at:iso(day,15),capacity,price_cents:0,status:'published',created_at:iso(day,8)});
  for(let j=0,n=int(Math.ceil(capacity*.4),capacity);j<n;j++){const rid=uuid(),state=rnd()<.82?'checked_in':rnd()<.55?'issued':'cancelled';insert('experience_registrations',{id:rid,session_id:id,name:'Participante fictício '+(enrollments+1),email:`participante${enrollments+1}@demo.example.invalid`,token_hash:hash(uuid()),status:state,created_at:iso(day,9),checked_in_at:state==='checked_in'?iso(day,12,10):null,checked_in_by:state==='checked_in'?operator.id:null,cancelled_by:state==='cancelled'?admin:null});enrollments++;}
  run("UPDATE experience_sessions SET status='closed' WHERE id=?",id);sessions++;
 }
 if(d.getUTCDate()%2===0){const id=uuid();insert('commercial_requests',{id,kind:rnd()<.5?'quote':'purchase',name:'Contato fictício '+day,email:`contato${day.replaceAll('-','')}@demo.example.invalid`,message:'SIMULAÇÃO · solicitação de visita ou compra, incluída apenas para apresentação.',items:'[]',status:pick(['new','contacted','closed']),created_at:iso(day,13)});}
}
run("UPDATE stock_movements SET created_at=COALESCE((SELECT created_at FROM sales WHERE sales.id=stock_movements.sale_id),created_at) WHERE sale_id IS NOT NULL");


for(const guard of guards){db.exec(guard.sql);statements.push(guard.sql+';');}
for(let i=0;i<4;i++){
 const day=['2026-12-10','2026-12-15','2026-12-19','2027-01-12'][i];insert('experience_sessions',{id:uuid(),title:'[DEMO] '+['Visita escolar','Curso de arqueologia','Experiência virtual','Férias no Museu'][i],description:'SIMULAÇÃO · programação futura fictícia.',kind:['visit','course','vr','workshop'][i],location:'Museu Unicap · ambiente demonstrativo',starts_at:iso(day,12),ends_at:iso(day,15),capacity:[40,25,12,20][i],price_cents:[0,4500,2500,20000][i],status:'published'});
}
insert('cash_sessions',{id:uuid(),operator_id:admin,opening_cents:15000,status:'open',opened_at:new Date().toISOString()});
for(const table of ['expenses','experience_sessions','online_orders']){
 for(const row of db.prepare('SELECT id,created_at FROM '+table).all())insert('audit_log',{id:uuid(),actor:credentials.ADMIN_EMAIL,action:'demo.import.'+table,entity_id:row.id,details:'{"simulation":true,"source":"six-month-fixture"}',created_at:row.created_at});
}
const foreign=db.prepare('PRAGMA foreign_key_check').all();if(foreign.length)throw Error('Vínculo inválido');
const badSales=db.prepare('SELECT COUNT(*) n FROM sales s WHERE total_cents!=(SELECT COALESCE(SUM(quantity*unit_price_cents),0) FROM sale_items WHERE sale_id=s.id)').get().n;if(badSales)throw Error('Totais de vendas divergentes');
const badStock=db.prepare('SELECT COUNT(*) n FROM products p WHERE stock!=(SELECT COALESCE(SUM(delta),0) FROM stock_movements WHERE product_id=p.id)-COALESCE((SELECT SUM(quantity) FROM online_stock WHERE product_id=p.id AND released=0),0)').get().n;if(badStock)throw Error('Estoque inconsistente');
const badCash=db.prepare("SELECT COUNT(*) n FROM cash_balances WHERE status='closed' AND (balance_cents!=expected_cents OR counted_cents-expected_cents!=difference_cents)").get().n;if(badCash)throw Error('Fechamento inconsistente');
const overcapacity=db.prepare("SELECT COUNT(*) n FROM experience_sessions s WHERE capacity<(SELECT count(*) FROM experience_registrations r WHERE r.session_id=s.id AND r.status!='cancelled')").get().n;if(overcapacity)throw Error('Capacidade excedida');
const summary={from:'2026-06-01',to:'2026-11-29',sales,online,expenses,sessions:sessions+4,enrollments,cash_sessions:cashCount+1,cancelled,products:products.length,checks:{foreign_keys:true,sale_totals:true,stock:true,cash:true,capacity:true},totals:db.prepare("SELECT (SELECT SUM(total_cents) FROM sales WHERE status='completed') physical_cents,(SELECT SUM(total_cents) FROM online_orders WHERE status='paid') online_cents,(SELECT SUM(amount_cents) FROM expenses WHERE status!='cancelled') expenses_cents").get()};
await writeFile(new URL('seed.sql',dir),statements.join('\n'));
await writeFile(new URL('summary.json',dir),JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary));db.close();
