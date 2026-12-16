import {ApiError,allowed,amount,digest,emailField,field,log,readBody,response,type AccessEnv,type User} from './access.ts';
const sessionQuery=`SELECT s.*,s.capacity-(SELECT count(*) FROM experience_registrations r WHERE r.session_id=s.id AND r.status!='cancelled') AS available FROM experience_sessions s`;
const idField=(v:unknown)=>{const id=field(v,'identificador',36);if(!/^[a-f0-9-]{36}$/.test(id))throw new ApiError(400,'Identificador inválido.');return id;};
const codeField=(v:unknown)=>{const code=field(v,'código do ingresso',80);if(!/^[a-f0-9]{64}$/.test(code))throw new ApiError(400,'Código de ingresso inválido.');return code;};
const dateField=(v:unknown)=>{const s=field(v,'data',30);if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString()!==s)throw new ApiError(400,'Data inválida.');return s;};
async function throttled(req:Request,env:AccessEnv){const now=Math.floor(Date.now()/1000),bucket='enrollment:'+await digest(req.headers.get('CF-Connecting-IP')||'local');await env.DB.prepare('INSERT INTO login_attempts(bucket,attempts,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN expires_at<? THEN 1 ELSE attempts+1 END,expires_at=CASE WHEN expires_at<? THEN excluded.expires_at ELSE expires_at END').bind(bucket,now+600,now,now).run();const row=await env.DB.prepare('SELECT attempts FROM login_attempts WHERE bucket=?').bind(bucket).first<{attempts:number}>();if(row!.attempts>30)throw new ApiError(429,'Aguarde alguns minutos antes de tentar novamente.');}
export async function experiencePublic(req:Request,env:AccessEnv):Promise<Response|undefined>{
 const path=new URL(req.url).pathname;if(!path.startsWith('/api/public/experiences'))return;
 if(path==='/api/public/experiences'&&req.method==='GET')return response((await env.DB.prepare(sessionQuery+" WHERE s.status='published' AND s.starts_at>? ORDER BY s.starts_at LIMIT 100").bind(new Date().toISOString()).all()).results);
 if(req.method!=='POST')throw new ApiError(405,'Método não permitido.');await throttled(req,env);const data=await readBody(req);
 if(path==='/api/public/experiences/ticket'){
  const row=await env.DB.prepare('SELECT r.id,r.name,r.status,r.checked_in_at,s.title,s.location,s.starts_at,s.ends_at,s.status AS session_status FROM experience_registrations r JOIN experience_sessions s ON s.id=r.session_id WHERE r.token_hash=?').bind(await digest(codeField(data.code))).first();if(!row)throw new ApiError(404,'Ingresso não encontrado.');return response(row);
 }
 if(path!=='/api/public/experiences/enroll')throw new ApiError(404,'Recurso não encontrado.');
 const id=idField(data.id),session=idField(data.session_id),name=field(data.name,'nome'),email=emailField(data.email),token=await digest(codeField(data.code));if(data.consent!==true)throw new ApiError(400,'Confirme o uso dos dados para a inscrição.');
 const existing=await env.DB.prepare('SELECT * FROM experience_registrations WHERE id=?').bind(id).first<{token_hash:string;session_id:string;name:string;email:string;status:string}>();
 if(existing){if(existing.token_hash!==token||existing.session_id!==session||existing.name!==name||existing.email!==email)throw new ApiError(409,'Identificador já utilizado.');return response({id,status:existing.status,replayed:true});}
 try{await env.DB.prepare('INSERT INTO experience_registrations(id,session_id,name,email,token_hash) VALUES(?,?,?,?,?)').bind(id,session,name,email,token).run();}catch(e){const message=(e as Error).message;if(/EXPERIENCE_UNAVAILABLE/.test(message))throw new ApiError(409,'Inscrição indisponível: confira vagas, horário e gratuidade.');if(/UNIQUE constraint/.test(message))throw new ApiError(409,'Já existe uma inscrição com este acesso ou e-mail. Consulte seu ingresso.');throw e;}
 return response({id,status:'issued'},201);
}
export async function experienceAdmin(req:Request,env:AccessEnv,user:User):Promise<Response|undefined>{
 const path=new URL(req.url).pathname;if(!path.startsWith('/api/experiences'))return;
 if(path==='/api/experiences/checkin'&&req.method==='POST'){
  const data=await readBody(req),hash=await digest(codeField(data.code));
  const result=await env.DB.batch([
   env.DB.prepare(`UPDATE experience_registrations SET status='checked_in',checked_in_at=?,checked_in_by=? WHERE token_hash=? AND status='issued' AND EXISTS(SELECT 1 FROM experience_sessions s WHERE s.id=session_id AND s.status IN('published','closed') AND julianday(?)>=julianday(s.starts_at)-1.0/24 AND ?>=s.starts_at AND ?<=s.ends_at) RETURNING id,name,session_id`).bind(new Date().toISOString(),user.id,hash,new Date().toISOString(),new Date(Date.now()+3600000).toISOString(),new Date().toISOString()),
   env.DB.prepare("INSERT INTO audit_log(id,actor,action,entity_id) SELECT ?,?,'experience.checked_in',id FROM experience_registrations WHERE token_hash=? AND changes()>0").bind(crypto.randomUUID(),user.email,hash),
  ]);
  if(!result[0].results.length)throw new ApiError(409,'Ingresso já usado, cancelado, inválido ou fora do horário. Check-in abre uma hora antes da atividade.');return response(result[0].results[0]);
 }
 allowed(user,'admin','manager');
 if(path==='/api/experiences'&&req.method==='GET')return response((await env.DB.prepare(sessionQuery+' ORDER BY s.starts_at DESC LIMIT 200').all()).results);
 const match=path.match(/^\/api\/experiences\/([a-f0-9-]{36})(?:\/(registrations|cancel-registration))?$/);
 if(match?.[2]==='registrations'&&req.method==='GET')return response((await env.DB.prepare('SELECT id,name,email,status,created_at,checked_in_at FROM experience_registrations WHERE session_id=? ORDER BY created_at').bind(match[1]).all()).results);
 if(match?.[2]==='cancel-registration'&&req.method==='POST'){
  const data=await readBody(req),id=idField(data.id);const result=await env.DB.batch([env.DB.prepare("UPDATE experience_registrations SET status='cancelled',cancelled_by=? WHERE id=? AND session_id=? AND status='issued' RETURNING id").bind(user.id,id,match[1]),env.DB.prepare("INSERT INTO audit_log(id,actor,action,entity_id) SELECT ?,?,'experience.registration_cancelled',id FROM experience_registrations WHERE id=? AND changes()>0").bind(crypto.randomUUID(),user.email,id)]);if(!result[0].results.length)throw new ApiError(409,'Só é possível cancelar inscrições ainda não utilizadas.');return response({ok:true});
 }
 if((path==='/api/experiences'&&req.method==='POST')||(match&&!match[2]&&req.method==='PATCH')){
  const data=await readBody(req),id=match?.[1]||crypto.randomUUID(),title=field(data.title,'título'),description=typeof data.description==='string'?data.description.trim():'',location=field(data.location,'local'),kind=field(data.kind,'tipo',20),status=field(data.status,'situação',20),start=dateField(data.starts_at),end=dateField(data.ends_at),capacity=amount(data.capacity,'capacidade',1),price=amount(data.price_cents,'preço');
  if(description.length>3000||capacity>10000||end<=start||!['workshop','course','visit','vr'].includes(kind)||!['draft','published','closed','cancelled'].includes(status))throw new ApiError(400,'Confira datas, capacidade e situação.');
  if(!match&&start<=new Date().toISOString())throw new ApiError(400,'Cadastre uma atividade futura.');
  if(match&&!await env.DB.prepare('SELECT id FROM experience_sessions WHERE id=?').bind(id).first())throw new ApiError(404,'Atividade não encontrada.');
  try{await env.DB.batch([match?env.DB.prepare('UPDATE experience_sessions SET title=?,description=?,kind=?,location=?,starts_at=?,ends_at=?,capacity=?,price_cents=?,status=? WHERE id=?').bind(title,description,kind,location,start,end,capacity,price,status,id):env.DB.prepare('INSERT INTO experience_sessions(id,title,description,kind,location,starts_at,ends_at,capacity,price_cents,status) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,title,description,kind,location,start,end,capacity,price,status),log(env,user,match?'experience.updated':'experience.created',id,{status,capacity,price_cents:price})]);}catch(e){if(/EXPERIENCE_/.test((e as Error).message))throw new ApiError(409,'A capacidade não pode ficar abaixo das inscrições. Com inscrições, mantenha título, tipo, local, preço e datas. Atividade cancelada não pode ser reaberta.');throw e;}
  return response({id},match?200:201);
 }
 throw new ApiError(404,'Recurso não encontrado.');
}
