import {ApiError,allowed,digest,emailField,field,readBody,response,type AccessEnv,type User} from './access.ts';
export interface CheckoutEnv extends AccessEnv {PAYMENTS_MODE?:string;MP_ACCESS_TOKEN?:string;MP_WEBHOOK_SECRET?:string;MP_COLLECTOR_ID?:string;PUBLIC_BASE_URL?:string}
type Line={id:string;name:string;sku:string;quantity:number;price_cents:number;cost_cents:number};
type Order={id:string;token_hash:string;request_hash:string;customer_name:string;email:string;items_json:string;total_cents:number;status:string;mode:string;created_at:string;expires_at:string;checkout_url:string|null;preference_id:string|null};
const configured=(env:CheckoutEnv)=>['test','live'].includes(env.PAYMENTS_MODE||'')&&!!env.MP_ACCESS_TOKEN&&!!env.MP_WEBHOOK_SECRET&&!!env.MP_COLLECTOR_ID&&!!env.PUBLIC_BASE_URL?.startsWith('https://');
const uuid=(v:unknown)=>{const s=field(v,'identificador',36);if(!/^[a-f0-9-]{36}$/.test(s))throw new ApiError(400,'Identificador inválido.');return s;};
async function mp(env:CheckoutEnv,path:string,body?:unknown){const r=await fetch('https://api.mercadopago.com'+path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${env.MP_ACCESS_TOKEN}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000)});if(!r.ok)throw new ApiError(502,'O provedor de pagamento está indisponível. Tente novamente com o mesmo pedido.');return r.json() as Promise<Record<string,any>>;}
export async function expireOrders(env:CheckoutEnv){await env.DB.batch([env.DB.prepare("UPDATE online_orders SET status='expired' WHERE status='pending' AND expires_at<=?").bind(new Date().toISOString()),env.DB.prepare("UPDATE online_stock SET released=1 WHERE released=0 AND order_id IN(SELECT id FROM online_orders WHERE status='review' AND payment_id IS NULL AND expires_at<=?)").bind(new Date().toISOString())]);}
async function rate(req:Request,env:CheckoutEnv){const bucket='checkout:'+await digest(req.headers.get('CF-Connecting-IP')||'local');await env.DB.prepare('INSERT INTO login_attempts(bucket,attempts,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN expires_at<? THEN 1 ELSE attempts+1 END,expires_at=CASE WHEN expires_at<? THEN excluded.expires_at ELSE expires_at END').bind(bucket,Math.floor(Date.now()/1000)+600,Math.floor(Date.now()/1000),Math.floor(Date.now()/1000)).run();const r=await env.DB.prepare('SELECT attempts FROM login_attempts WHERE bucket=?').bind(bucket).first<{attempts:number}>();if(r!.attempts>30)throw new ApiError(429,'Aguarde alguns minutos para tentar novamente.');}
export async function checkoutRoutes(req:Request,env:CheckoutEnv):Promise<Response|undefined>{
 const url=new URL(req.url),path=url.pathname;
 if(path==='/api/public/checkout/config')return response({enabled:configured(env),mode:configured(env)?env.PAYMENTS_MODE:'disabled',provider:'Mercado Pago',fulfillment:'pickup'});
 if(!path.startsWith('/api/public/checkout/'))return;
 if(req.method!=='POST')throw new ApiError(405,'Método não permitido.');
 await rate(req,env);const data=await readBody(req);
 if(path==='/api/public/checkout/status'){
  const id=uuid(data.id),token=field(data.token,'acesso ao pedido',100);
  await expireOrders(env);const order=await env.DB.prepare('SELECT id,status,total_cents,expires_at,payment_status,fulfillment FROM online_orders WHERE id=? AND token_hash=?').bind(id,await digest(token)).first();if(!order)throw new ApiError(404,'Pedido não encontrado neste acesso.');return response(order);
 }
 if(path!=='/api/public/checkout/create')throw new ApiError(404,'Recurso não encontrado.');
 if(!configured(env))throw new ApiError(503,'O pagamento online está em preparação. Nenhuma cobrança foi criada.');
 const id=uuid(data.id),token=field(data.token,'acesso ao pedido',100);if(token.length<32)throw new ApiError(400,'Acesso inválido.');
 const name=field(data.name,'nome'),email=emailField(data.email);
 if(data.consent!==true||data.fulfillment!=='pickup')throw new ApiError(400,'Confirme o uso dos dados e a retirada no museu.');
 if(!Array.isArray(data.items)||!data.items.length||data.items.length>30)throw new ApiError(400,'Selecione entre 1 e 30 produtos.');
 const entries=data.items.map((v:any)=>{const product_id=uuid(v.id);if(!Number.isInteger(v.quantity)||v.quantity<1||v.quantity>99)throw new ApiError(400,'Quantidade inválida.');return {id:product_id,quantity:v.quantity,expected_price_cents:v.expected_price_cents};});
 if(new Set(entries.map(x=>x.id)).size!==entries.length)throw new ApiError(400,'Produto repetido.');entries.sort((a,b)=>a.id.localeCompare(b.id));
 const requestHash=await digest(JSON.stringify({name,email,entries})),tokenHash=await digest(token);
 await expireOrders(env);
 let order=await env.DB.prepare('SELECT * FROM online_orders WHERE id=?').bind(id).first<Order>();
 if(order&&(order.token_hash!==tokenHash||order.request_hash!==requestHash))throw new ApiError(409,'Este pedido já foi usado com outros dados.');
 if(!order){
  const lines:Line[]=[];for(const entry of entries){const p=await env.DB.prepare('SELECT id,name,sku,price_cents,cost_cents,stock,active FROM products WHERE id=?').bind(entry.id).first<Line&{stock:number;active:number}>();if(!p||!p.active||p.stock<entry.quantity||p.price_cents!==entry.expected_price_cents)throw new ApiError(409,'Preço ou disponibilidade mudou. Atualize sua seleção.');lines.push({...p,quantity:entry.quantity});}
  const total=lines.reduce((s,x)=>s+x.quantity*x.price_cents,0);if(total<1||total>100000000)throw new ApiError(400,'Total do pedido fora do limite.');const expires=new Date(Date.now()+1800000).toISOString();
  try{await env.DB.batch([env.DB.prepare('INSERT INTO online_orders(id,token_hash,request_hash,customer_name,email,items_json,total_cents,expires_at,mode) VALUES(?,?,?,?,?,?,?,?,?)').bind(id,tokenHash,requestHash,name,email,JSON.stringify(lines),total,expires,env.PAYMENTS_MODE!),...lines.map(x=>env.DB.prepare('INSERT INTO online_stock(order_id,product_id,quantity,unit_price_cents,unit_cost_cents) VALUES(?,?,?,?,?)').bind(id,x.id,x.quantity,x.price_cents,x.cost_cents))]);}catch(e){const existing=await env.DB.prepare('SELECT id FROM online_orders WHERE id=? AND token_hash=? AND request_hash=?').bind(id,tokenHash,requestHash).first();if(!existing)throw new ApiError(409,'A disponibilidade mudou. Atualize sua seleção.');}
  order=(await env.DB.prepare('SELECT * FROM online_orders WHERE id=?').bind(id).first<Order>())!;
 }
 if(order.status!=='pending'||order.mode!==env.PAYMENTS_MODE)throw new ApiError(409,'Este pedido não aceita um novo pagamento. Consulte seu acompanhamento.');
 if(!order.checkout_url){
  // Claim once: an uncertain remote result must never create a second payable preference.
  const claim=await env.DB.prepare("UPDATE online_orders SET preference_id='creating' WHERE id=? AND preference_id IS NULL RETURNING id").bind(id).first();
  if(!claim)throw new ApiError(409,'O pagamento está sendo preparado. Consulte o acompanhamento ou aguarde a expiração antes de criar outro pedido.');
  const base=new URL(env.PUBLIC_BASE_URL!).origin,back=`${base}/loja?pedido=${id}`;
  const result=await mp(env,'/checkout/preferences',{external_reference:id,items:(JSON.parse(order.items_json) as Line[]).map(x=>({id:x.id,title:x.name,quantity:x.quantity,currency_id:'BRL',unit_price:x.price_cents/100})),payer:{name:order.customer_name,email:order.email},back_urls:{success:back,pending:back,failure:back},auto_return:'approved',notification_url:`${base}/api/payments/mercadopago`,expires:true,expiration_date_from:order.created_at,expiration_date_to:order.expires_at,date_of_expiration:order.expires_at,payment_methods:{excluded_payment_types:[{id:'ticket'},{id:'atm'}],installments:1}});
  const target=env.PAYMENTS_MODE==='test'?result.sandbox_init_point:result.init_point;
  if(typeof target!=='string'||!/^https:\/\/(?:www\.|sandbox\.)?mercadopago\.com\.br\//.test(target)||!result.id||String(result.collector_id)!==env.MP_COLLECTOR_ID)throw new ApiError(502,'O provedor não retornou um checkout válido para a conta configurada.');
  await env.DB.prepare('UPDATE online_orders SET preference_id=?,checkout_url=? WHERE id=?').bind(String(result.id),target,id).run();order.checkout_url=target;
 }
 return response({id:order.id,checkout_url:order.checkout_url,total_cents:order.total_cents,expires_at:order.expires_at,mode:order.mode},201);
}
export async function paymentWebhook(req:Request,env:CheckoutEnv){
 if(req.method!=='POST')throw new ApiError(405,'Método não permitido.');if(!configured(env))throw new ApiError(503,'Pagamento indisponível.');
 const url=new URL(req.url),id=url.searchParams.get('data.id')||'',requestId=req.headers.get('x-request-id')||'',sig=req.headers.get('x-signature')||'';
 const parts=Object.fromEntries(sig.split(',').map(s=>s.trim().split('='))),ts=parts.ts,v1=parts.v1;
 if(!/^[0-9]+$/.test(id)||!requestId||!ts||!v1||!/^[a-f0-9]{64}$/.test(v1))throw new ApiError(401,'Notificação inválida.');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.MP_WEBHOOK_SECRET!),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const bytes=Uint8Array.from(String(v1).match(/../g)!,s=>parseInt(s,16));
 if(!await crypto.subtle.verify('HMAC',key,bytes,new TextEncoder().encode(`id:${id};request-id:${requestId};ts:${ts};`)))throw new ApiError(401,'Assinatura inválida.');
 const p=await mp(env,'/v1/payments/'+id);
 if(String(p.id)!==id||String(p.collector_id)!==env.MP_COLLECTOR_ID||p.live_mode!==(env.PAYMENTS_MODE==='live')||p.currency_id!=='BRL')throw new ApiError(409,'Pagamento incompatível.');
 const order=await env.DB.prepare('SELECT * FROM online_orders WHERE id=?').bind(String(p.external_reference||'')).first<Order>();if(!order)throw new ApiError(404,'Pedido não encontrado.');
 const amount=Math.round(Number(p.transaction_amount)*100),updated=new Date(p.date_last_updated).toISOString();if(!Number.isSafeInteger(amount)||amount<0||order.mode!==env.PAYMENTS_MODE)throw new ApiError(409,'Pagamento incompatível.');
 await expireOrders(env);
 await env.DB.batch([
  env.DB.prepare('INSERT OR IGNORE INTO online_payment_events(payment_id,order_id,status,amount_cents,provider_updated_at) VALUES(?,?,?,?,?)').bind(id,order.id,String(p.status),amount,updated),
  env.DB.prepare('INSERT INTO online_payments(id,order_id,status,amount_cents,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,amount_cents=excluded.amount_cents,updated_at=excluded.updated_at WHERE excluded.updated_at>=online_payments.updated_at').bind(id,order.id,String(p.status),amount,updated),
  env.DB.prepare(`UPDATE online_orders SET payment_status=?, status=CASE
   WHEN ? IN('refunded','charged_back') OR ?<>total_cents THEN 'review'
   WHEN ?='approved' AND (payment_id IS NULL OR payment_id=?) AND status IN('pending','paid') THEN 'paid'
   WHEN ?='approved' THEN 'review' ELSE status END,
   payment_id=CASE WHEN ?='approved' AND payment_id IS NULL THEN ? ELSE payment_id END
   WHERE id=? AND EXISTS(SELECT 1 FROM online_payments WHERE id=? AND updated_at=? AND status=?)`).bind(String(p.status),String(p.status),amount,String(p.status),id,String(p.status),String(p.status),id,order.id,id,updated,String(p.status)),
 ]);
 return response({received:true});
}
export async function onlineAdmin(req:Request,env:CheckoutEnv,user:User):Promise<Response|undefined>{
 const path=new URL(req.url).pathname;if(!path.startsWith('/api/online-orders'))return;allowed(user,'admin','manager');await expireOrders(env);
 if(path==='/api/online-orders'&&req.method==='GET')return response({enabled:configured(env),mode:env.PAYMENTS_MODE||'disabled',orders:(await env.DB.prepare('SELECT id,customer_name,email,total_cents,status,payment_status,fulfillment,created_at,expires_at,items_json,mode FROM online_orders ORDER BY created_at DESC LIMIT 200').all()).results});
 const match=path.match(/^\/api\/online-orders\/([a-f0-9-]{36})\/collect$/);if(match&&req.method==='POST'){
  const changed=await env.DB.prepare("UPDATE online_orders SET fulfillment='collected' WHERE id=? AND status='paid' AND fulfillment='awaiting' RETURNING id").bind(match[1]).first();if(!changed)throw new ApiError(409,'Somente pedidos pagos e ainda não retirados podem ser entregues.');await env.DB.prepare('INSERT INTO audit_log(id,actor,action,entity_id) VALUES(?,?,?,?)').bind(crypto.randomUUID(),user.email,'online.collected',match[1]).run();return response({ok:true});
 }throw new ApiError(404,'Recurso não encontrado.');
}
