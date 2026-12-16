import { ApiError,allowed,amount,field,log,readBody,response,type AccessEnv,type User } from './access.ts';
const uuid=(v:unknown)=>{const id=field(v,'identificador',36);if(!/^[a-f0-9-]{36}$/.test(id))throw new ApiError(400,'Identificador inválido.');return id;};
export interface Cash {id:string;operator_id:string;status:string;opening_cents:number;balance_cents:number;expected_cents:number|null;counted_cents:number|null;difference_cents:number|null}
async function report(env:AccessEnv,id:string){
  const cash=await env.DB.prepare('SELECT c.*,u.name operator_name,u.email operator_email FROM cash_balances c JOIN users u ON u.id=c.operator_id WHERE c.id=?').bind(id).first<Cash>();
  if(!cash)return null;
  const result=await env.DB.batch([
    env.DB.prepare(`SELECT payment_method,COUNT(*) sales_count,COALESCE(SUM(total_cents),0) total_cents FROM sales WHERE cash_session_id=? AND status='completed' GROUP BY payment_method`).bind(id),
    env.DB.prepare('SELECT m.*,u.name actor_name FROM cash_movements m JOIN users u ON u.id=m.actor_id WHERE cash_session_id=? ORDER BY created_at DESC').bind(id),
  ]);
  return {...cash,payments:result[0].results,movements:result[1].results};
}
export async function cashRoutes(request:Request,env:AccessEnv,user:User):Promise<Response|undefined>{
  const path=new URL(request.url).pathname,method=request.method;
  if(!path.startsWith('/api/cash/'))return;
  if(path==='/api/cash/current'&&method==='GET'){
    const cash=await env.DB.prepare("SELECT id FROM cash_sessions WHERE operator_id=? AND status='open'").bind(user.id).first<{id:string}>();return response(cash?await report(env,cash.id):null);
  }
  if(path==='/api/cash/sessions'&&method==='GET'){
    const filter=user.role==='cashier'?'WHERE c.operator_id=?':'';
    const stmt=env.DB.prepare(`SELECT c.*,u.name operator_name FROM cash_balances c JOIN users u ON u.id=c.operator_id ${filter} ORDER BY opened_at DESC LIMIT 100`);
    return response((await (filter?stmt.bind(user.id):stmt).all()).results);
  }
  if(path==='/api/cash/open'&&method==='POST'){
    const data=await readBody(request),id=uuid(data.id),opening=amount(data.opening_cents,'fundo de abertura');
    const existing=await env.DB.prepare('SELECT * FROM cash_sessions WHERE id=?').bind(id).first<Cash>();
    if(existing){if(existing.operator_id!==user.id||existing.opening_cents!==opening)throw new ApiError(409,'Identificador utilizado em outra abertura.');return response(await report(env,id));}
    await env.DB.batch([env.DB.prepare('INSERT INTO cash_sessions(id,operator_id,opening_cents) VALUES(?,?,?)').bind(id,user.id,opening),log(env,user,'cash.opened',id,{opening_cents:opening})]);return response(await report(env,id),201);
  }
  const route=path.match(/^\/api\/cash\/sessions\/([a-f0-9-]{36})(?:\/(close|movements))?$/);
  if(!route)return;
  const [,id,action]=route;
  const cash=await env.DB.prepare('SELECT * FROM cash_balances WHERE id=?').bind(id).first<Cash>();
  if(!cash)throw new ApiError(404,'Caixa não encontrado.');
  if(cash.operator_id!==user.id)allowed(user,'admin','manager');
  if(!action&&method==='GET')return response(await report(env,id));
  if(action==='movements'&&method==='POST'){
    const data=await readBody(request),movementId=uuid(data.id),value=amount(data.amount_cents,'valor',1),reason=field(data.reason,'motivo',300);
    if(reason.length<3||!['supply','withdrawal'].includes(String(data.kind)))throw new ApiError(400,'Confira o tipo e o motivo.');
    const delta=data.kind==='withdrawal'?-value:value;
    const prior=await env.DB.prepare('SELECT * FROM cash_movements WHERE id=?').bind(movementId).first<{cash_session_id:string;delta_cents:number;reason:string}>();
    if(prior){if(prior.cash_session_id!==id||prior.delta_cents!==delta||prior.reason!==reason)throw new ApiError(409,'Identificador utilizado em outra movimentação.');return response(await report(env,id));}
    await env.DB.batch([env.DB.prepare('INSERT INTO cash_movements(id,cash_session_id,delta_cents,reason,actor_id) VALUES(?,?,?,?,?)').bind(movementId,id,delta,reason,user.id),log(env,user,'cash.movement',id,{delta_cents:delta,reason})]);return response(await report(env,id),201);
  }
  if(action==='close'&&method==='POST'){
    const data=await readBody(request),counted=amount(data.counted_cents,'dinheiro contado'),notes=typeof data.notes==='string'?data.notes.trim().slice(0,1000):'';
    if(cash.status==='closed')return response(await report(env,id));
    if(counted!==cash.balance_cents&&notes.length<3)throw new ApiError(400,'Informe o motivo da diferença de caixa.');
    await env.DB.batch([
      env.DB.prepare(`UPDATE cash_sessions SET status='closed',closed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),closed_by=?,
        expected_cents=(SELECT balance_cents FROM cash_balances WHERE id=?),counted_cents=?,
        difference_cents=?-(SELECT balance_cents FROM cash_balances WHERE id=?),closing_notes=?,
        payment_summary=(SELECT json_group_array(json_object('method',payment_method,'total_cents',total_cents,'sales_count',sales_count)) FROM
          (SELECT payment_method,SUM(total_cents) total_cents,COUNT(*) sales_count FROM sales WHERE cash_session_id=? AND status='completed' GROUP BY payment_method))
        WHERE id=? AND status='open'`).bind(user.id,id,counted,counted,id,notes,id,id),
      env.DB.prepare(`INSERT INTO audit_log(id,actor,action,entity_id,details) SELECT ?,?,'cash.closed',?,? WHERE changes()>0`).bind(crypto.randomUUID(),user.email,id,JSON.stringify({counted_cents:counted,notes})),
    ]);return response(await report(env,id));
  }
}
