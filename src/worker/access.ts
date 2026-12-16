export interface AccessEnv { DB:D1Database; ADMIN_EMAIL?:string; ADMIN_PASSWORD?:string }
export type Role='admin'|'manager'|'cashier';
export interface User { id:string;name:string;email:string;role:Role;active:number;auth_version:number;password_hash:string }
export class ApiError extends Error { status:number; constructor(status:number,message:string){super(message);this.status=status;} }
export const response=(data:unknown,status=200,headers:HeadersInit={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
export const digest=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const bytes=(s:string)=>Uint8Array.from(s.match(/../g)!,v=>parseInt(v,16));
const hex=(s:ArrayBuffer)=>Array.from(new Uint8Array(s),b=>b.toString(16).padStart(2,'0')).join('');
async function derive(password:string,salt:string){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:bytes(salt),iterations:100000,hash:'SHA-256'},key,256));}
export async function passwordHash(password:string){const salt=hex(crypto.getRandomValues(new Uint8Array(16)).buffer);return `pbkdf2$100000$${salt}$${await derive(password,salt)}`;}
async function passwordMatches(password:string,stored:string){const [,rounds,salt,hash]=stored.split('$');if(rounds!=='100000'||!salt||!hash)return false;return constant(await derive(password,salt),hash);}
async function constant(a:string,b:string){const aa=await digest(a),bb=await digest(b);let d=0;for(let i=0;i<aa.length;i++)d|=aa.charCodeAt(i)^bb.charCodeAt(i);return d===0;}
export async function readBody(request:Request):Promise<Record<string,unknown>>{const raw=await request.text();if(raw.length>32000)throw new ApiError(413,'Solicitação muito grande.');try{const value=JSON.parse(raw);if(!value||Array.isArray(value)||typeof value!=='object')throw Error();return value;}catch{throw new ApiError(400,'Dados inválidos.');}}
export const field=(value:unknown,label:string,max=160)=>{if(typeof value!=='string'||!value.trim()||value.trim().length>max)throw new ApiError(400,`Confira o campo ${label}.`);return value.trim();};
export const amount=(value:unknown,label:string,min=0)=>{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>100000000)throw new ApiError(400,`Confira o campo ${label}.`);return value;};
export function password(value:unknown){if(typeof value!=='string'||!value.trim()||value.length<12||value.length>256)throw new ApiError(400,'Use uma senha com 12 a 256 caracteres.');return value;}
function enteredPassword(value:unknown){if(typeof value!=='string'||!value.length||value.length>256)throw new ApiError(400,'Informe sua senha.');return value;}
export function emailField(value:unknown){const email=field(value,'e-mail',254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new ApiError(400,'Informe um e-mail válido.');return email;}
export const allowed=(user:User,...roles:Role[])=>{if(!roles.includes(user.role))throw new ApiError(403,'Seu perfil não permite esta operação.');};
export const publicUser=(u:User)=>({id:u.id,name:u.name,email:u.email,role:u.role,active:u.active});
export const log=(env:AccessEnv,u:User,action:string,id:string,details={})=>env.DB.prepare('INSERT INTO audit_log(id,actor,action,entity_id,details) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),u.email,action,id,JSON.stringify(details));
const cookie=(req:Request,token:string,age:number)=>`museu_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${new URL(req.url).protocol==='https:'?'; Secure':''}`;
export async function loginUser(req:Request,env:AccessEnv){
  const data=await readBody(req),now=Math.floor(Date.now()/1000);
  const bucket=await digest(`login:${req.headers.get('CF-Connecting-IP')||'local'}:${Math.floor(now/900)}`);
  const attempt=await env.DB.prepare(`INSERT INTO login_attempts(bucket,attempts,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts`).bind(bucket,now+1800).first<{attempts:number}>();
  if(!attempt||attempt.attempts>12)throw new ApiError(429,'Muitas tentativas. Aguarde 15 minutos.');
  const email=emailField(data.email),pass=enteredPassword(data.password);
  let user=await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first<User>();
  if(!user){
    const count=await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{n:number}>();
    if(count?.n===0){
      if(!env.ADMIN_EMAIL||!env.ADMIN_PASSWORD||!env.ADMIN_PASSWORD.trim())throw new ApiError(503,'Configure o administrador inicial.');
      const correctEmail=await constant(email,env.ADMIN_EMAIL.toLowerCase()),correctPassword=await constant(pass,env.ADMIN_PASSWORD);
      if(correctEmail&&correctPassword){
        await env.DB.prepare(`INSERT INTO users(id,name,email,role,password_hash) SELECT ?,'Administrador',?,'admin',? WHERE NOT EXISTS(SELECT 1 FROM users)`).bind(crypto.randomUUID(),email,await passwordHash(pass)).run();
        user=await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first<User>();
      }
    }
  }
  // Always perform the password derivation, including for unknown or inactive accounts.
  const valid=await passwordMatches(pass,user?.password_hash||'pbkdf2$100000$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000');
  if(!user||!user.active||!valid)throw new ApiError(401,'E-mail ou senha incorretos.');
  const token=hex(crypto.getRandomValues(new Uint8Array(32)).buffer);
  await env.DB.batch([env.DB.prepare('INSERT INTO sessions(token_hash,actor,expires_at,credential_hash,user_id,auth_version) VALUES(?,?,?,?,?,?)').bind(await digest(token),user.email,now+28800,await digest(user.password_hash),user.id,user.auth_version),log(env,user,'login',user.id)]);
  return response(publicUser(user),200,{'Set-Cookie':cookie(req,token,28800)});
}
export async function authenticateUser(request:Request,env:AccessEnv){
  const token=request.headers.get('Cookie')?.match(/(?:^|;\s*)museu_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if(!token)throw new ApiError(401,'Entre para acessar o sistema.');
  const user=await env.DB.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1 AND s.auth_version=u.auth_version`).bind(await digest(token),Math.floor(Date.now()/1000)).first<User>();
  if(!user)throw new ApiError(401,'Sua sessão expirou. Entre novamente.');return user;
}
export async function userRoutes(request:Request,env:AccessEnv,user:User):Promise<Response|undefined>{
  const path=new URL(request.url).pathname,method=request.method;
  if(path==='/api/me'&&method==='GET')return response(publicUser(user));
  if(path==='/api/me/password'&&method==='POST'){
    const data=await readBody(request);if(!await passwordMatches(enteredPassword(data.current_password),user.password_hash))throw new ApiError(400,'Senha atual incorreta.');
    const hash=await passwordHash(password(data.password));
    await env.DB.batch([env.DB.prepare('UPDATE users SET password_hash=?,auth_version=auth_version+1 WHERE id=?').bind(hash,user.id),log(env,user,'user.password_changed',user.id)]);
    return response({ok:true},200,{'Set-Cookie':cookie(request,'',0)});
  }
  if(!path.startsWith('/api/users'))return;
  allowed(user,'admin');
  if(path==='/api/users'&&method==='GET')return response((await env.DB.prepare('SELECT id,name,email,role,active,created_at FROM users ORDER BY name').all()).results);
  if(path==='/api/users'&&method==='POST'){
    const data=await readBody(request),name=field(data.name,'nome'),email=emailField(data.email),role=field(data.role,'perfil') as Role;
    if(!['admin','manager','cashier'].includes(role))throw new ApiError(400,'Perfil inválido.');
    const id=crypto.randomUUID(),hash=await passwordHash(password(data.password));
    await env.DB.batch([env.DB.prepare('INSERT INTO users(id,name,email,role,password_hash) VALUES(?,?,?,?,?)').bind(id,name,email,role,hash),log(env,user,'user.created',id,{email,role})]);return response({id},201);
  }
  const match=path.match(/^\/api\/users\/([a-f0-9-]{36})$/);
  if(match&&method==='PATCH'){
    const data=await readBody(request),name=field(data.name,'nome'),role=field(data.role,'perfil') as Role,active=amount(data.active,'situação');
    if(!['admin','manager','cashier'].includes(role)||active>1)throw new ApiError(400,'Perfil ou situação inválida.');
    const target=await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(match[1]).first<User>();if(!target)throw new ApiError(404,'Usuário não encontrado.');
    const hash=data.password?await passwordHash(password(data.password)):target.password_hash;
    await env.DB.batch([env.DB.prepare('UPDATE users SET name=?,role=?,active=?,password_hash=?,auth_version=auth_version+1 WHERE id=?').bind(name,role,active,hash,target.id),log(env,user,'user.updated',target.id,{role,active})]);return response({ok:true});
  }
}
