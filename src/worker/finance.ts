import {ApiError,allowed,amount,digest,field,log,readBody,response,type AccessEnv,type User} from './access.ts';
export const expenseCategories:Record<string,string>={materials:'Materiais e insumos',services:'Serviços',maintenance:'Manutenção',fees:'Taxas',taxes:'Tributos',team:'Equipe',other:'Outros'};
export function financeDay(v:unknown){const s=field(v,'data',10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)throw new ApiError(400,'Informe uma data válida.');return s;}
const optional=(v:unknown,max:number)=>v===undefined||v===''?'':field(v,'texto',max);
type Expense={id:string;description:string;category:string;supplier:string;reference:string;notes:string;amount_cents:number;competence_day:string;due_day:string;status:string;version:number;create_hash:string;payment_day:string|null;payment_method:string|null;payment_reference:string|null;cancellation_reason:string|null};
const payload=(data:Record<string,unknown>)=>{const category=field(data.category,'categoria',30);if(!Object.hasOwn(expenseCategories,category))throw new ApiError(400,'Categoria inválida.');return {description:field(data.description,'descrição'),category,supplier:optional(data.supplier,160),reference:optional(data.reference,100),notes:optional(data.notes,2000),amount_cents:amount(data.amount_cents,'valor',1),competence_day:financeDay(data.competence_day),due_day:financeDay(data.due_day)};};
const idField=(v:unknown)=>{const id=field(v,'identificador',36);if(!/^[a-f0-9-]{36}$/.test(id))throw new ApiError(400,'Identificador inválido.');return id;};
export async function financeRoutes(req:Request,env:AccessEnv,user:User):Promise<Response|undefined>{
 const url=new URL(req.url),path=url.pathname;if(!path.startsWith('/api/finance'))return;allowed(user,'admin','manager');
 if(path==='/api/finance'&&req.method==='GET'){
  const from=financeDay(url.searchParams.get('from')),to=financeDay(url.searchParams.get('to'));if(from>to)throw new ApiError(400,'Confira o início e o fim do período.');
  const basis=url.searchParams.get('basis')||'competence',columns:Record<string,string>={competence:'competence_day',due:'due_day',paid:'payment_day'};if(!Object.hasOwn(columns,basis))throw new ApiError(400,'Filtro de data inválido.');
  const start=from+'T03:00:00.000Z',end=new Date(Date.parse(to+'T03:00:00.000Z')+86400000).toISOString();
  const queries=await env.DB.batch<Record<string,unknown>>([
   env.DB.prepare('SELECT * FROM expenses WHERE '+columns[basis]+' BETWEEN ? AND ? ORDER BY '+columns[basis]+',created_at,id LIMIT 201').bind(from,to),
   env.DB.prepare(`SELECT COALESCE(SUM(CASE WHEN status!='cancelled' AND competence_day BETWEEN ? AND ? THEN amount_cents ELSE 0 END),0) AS committed_cents,
    COALESCE(SUM(CASE WHEN status='paid' AND payment_day BETWEEN ? AND ? THEN amount_cents ELSE 0 END),0) AS paid_cents,
    COALESCE(SUM(CASE WHEN status='pending' AND due_day BETWEEN ? AND ? THEN amount_cents ELSE 0 END),0) AS payable_cents,
    COALESCE(SUM(CASE WHEN status='pending' AND due_day<? THEN amount_cents ELSE 0 END),0) AS overdue_cents FROM expenses`).bind(from,to,from,to,from,to,to),
   env.DB.prepare("SELECT COALESCE(SUM(total_cents),0) AS total FROM sales WHERE status='completed' AND created_at>=? AND created_at<?").bind(start,end),
   env.DB.prepare("SELECT COALESCE(SUM(total_cents),0) AS total FROM online_orders WHERE status='paid' AND mode='live' AND created_at>=? AND created_at<?").bind(start,end),
   env.DB.prepare("SELECT category,SUM(amount_cents) AS total FROM expenses WHERE status!='cancelled' AND competence_day BETWEEN ? AND ? GROUP BY category ORDER BY total DESC,category").bind(from,to),
  ]);
  return response({from,to,basis,categories:expenseCategories,expenses:queries[0].results.slice(0,200),has_more:queries[0].results.length>200,summary:{...queries[1].results[0],physical_sales_cents:queries[2].results[0].total,online_sales_cents:queries[3].results[0].total},by_category:queries[4].results});
 }
 if(path==='/api/finance/expenses'&&req.method==='POST'){
  const data=await readBody(req),id=idField(data.id),p=payload(data),hash=await digest(JSON.stringify(p));const existing=await env.DB.prepare('SELECT create_hash FROM expenses WHERE id=?').bind(id).first<{create_hash:string}>();if(existing){if(existing.create_hash!==hash)throw new ApiError(409,'Este identificador já foi usado com outros dados.');return response({id,replayed:true});}
  try{await env.DB.batch([env.DB.prepare('INSERT INTO expenses(id,create_hash,description,category,supplier,reference,notes,amount_cents,competence_day,due_day,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(id,hash,p.description,p.category,p.supplier,p.reference,p.notes,p.amount_cents,p.competence_day,p.due_day,user.id),log(env,user,'expense.created',id,p)]);}catch(e){const saved=await env.DB.prepare('SELECT create_hash FROM expenses WHERE id=?').bind(id).first<{create_hash:string}>();if(saved?.create_hash===hash)return response({id,replayed:true});throw e;}return response({id},201);
 }
 const match=path.match(/^\/api\/finance\/expenses\/([a-f0-9-]{36})(?:\/(pay|cancel))?$/);if(!match)throw new ApiError(404,'Recurso não encontrado.');
 const data=await readBody(req),id=match[1],existing=await env.DB.prepare('SELECT * FROM expenses WHERE id=?').bind(id).first<Expense>();if(!existing)throw new ApiError(404,'Despesa não encontrada.');
 if(match[2]==='pay'&&req.method==='POST'){
  const day=financeDay(data.payment_day),method=field(data.payment_method,'meio de pagamento',30),reference=optional(data.payment_reference,160);
  if(!['pix','transfer','cash','card','other'].includes(method)||data.confirmed!==true)throw new ApiError(400,'Confirme que o pagamento foi realizado fora do sistema.');
  if(day>new Date(Date.now()-10800000).toISOString().slice(0,10))throw new ApiError(400,'A data de pagamento não pode estar no futuro.');
  if(existing.status==='paid'&&existing.payment_day===day&&existing.payment_method===method&&existing.payment_reference===reference)return response({id,replayed:true});
  if(existing.status!=='pending')throw new ApiError(409,'Somente despesas em aberto podem receber baixa.');
  await mutate(env,user,existing,data.version,`UPDATE expenses SET status='paid',payment_day=?,payment_method=?,payment_reference=?,paid_by=?,version=version+1,updated_at=? WHERE id=? AND version=? AND status='pending' RETURNING id`,[day,method,reference,user.id,new Date().toISOString(),id,existing.version],'expense.paid',{payment_day:day,payment_method:method,payment_reference:reference,amount_cents:existing.amount_cents});return response({id});
 }
 if(match[2]==='cancel'&&req.method==='POST'){
  const reason=field(data.reason,'motivo',500);if(reason.length<3)throw new ApiError(400,'Descreva o motivo do cancelamento.');if(existing.status==='cancelled'&&existing.cancellation_reason===reason)return response({id,replayed:true});if(existing.status!=='pending')throw new ApiError(409,'Somente despesas em aberto podem ser canceladas.');
  await mutate(env,user,existing,data.version,`UPDATE expenses SET status='cancelled',cancellation_reason=?,cancelled_by=?,version=version+1,updated_at=? WHERE id=? AND version=? AND status='pending' RETURNING id`,[reason,user.id,new Date().toISOString(),id,existing.version],'expense.cancelled',{reason});return response({id});
 }
 if(!match[2]&&req.method==='PATCH'){
  if(existing.status!=='pending')throw new ApiError(409,'Despesas baixadas ou canceladas preservam seu registro.');const p=payload(data);
  await mutate(env,user,existing,data.version,'UPDATE expenses SET description=?,category=?,supplier=?,reference=?,notes=?,amount_cents=?,competence_day=?,due_day=?,version=version+1,updated_at=? WHERE id=? AND version=? AND status=\'pending\' RETURNING id',[p.description,p.category,p.supplier,p.reference,p.notes,p.amount_cents,p.competence_day,p.due_day,new Date().toISOString(),id,existing.version],'expense.updated',{before:existing,after:p});return response({id});
 }
 throw new ApiError(405,'Método não permitido.');
}
async function mutate(env:AccessEnv,user:User,existing:Expense,version:unknown,sql:string,args:(string|number)[],action:string,details:unknown){
 if(!Number.isInteger(version)||version!==existing.version)throw new ApiError(409,'A despesa mudou. Atualize a tela antes de continuar.');
 const result=await env.DB.batch([env.DB.prepare(sql).bind(...args),env.DB.prepare('INSERT INTO audit_log(id,actor,action,entity_id,details) SELECT ?,?,?,?,? WHERE changes()>0').bind(crypto.randomUUID(),user.email,action,existing.id,JSON.stringify(details))]);if(!result[0].results.length)throw new ApiError(409,'A despesa mudou. Atualize a tela antes de continuar.');
}
