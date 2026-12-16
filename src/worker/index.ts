import {validateVisit} from '../visit-policy.ts';
import { ApiError, authenticateUser, loginUser, publicUser, userRoutes } from './access.ts';
import { cashRoutes } from './cash.ts';
import { importRoutes } from './imports.ts';
import { reportRoutes } from './reports.ts';
import {financeRoutes} from './finance.ts';
import {indicatorRoutes} from './indicators.ts';
import {experiencePublic,experienceAdmin} from './experiences.ts';
import {checkoutRoutes,paymentWebhook,onlineAdmin,expireOrders,type CheckoutEnv} from './checkout.ts';
import type { Product } from '../shared';

interface Env extends CheckoutEnv {
  DB: D1Database; FILES: R2Bucket; ASSETS: Fetcher;
  ADMIN_EMAIL?: string; ADMIN_PASSWORD?: string; DEMO_MODE?:string;
}

const encoder = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);
const json = (value: unknown, status = 200, headers: HeadersInit = {}) => Response.json(value, {
  status, headers: { 'Cache-Control': 'no-store', ...headers },
});
const text = (value: unknown, field: string, max = 160) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new ApiError(400, `Confira o campo ${field}.`);
  return value.trim();
};
const integer = (value: unknown, field: string, min = 0, max = 100_000_000) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    throw new ApiError(400, `Confira o campo ${field}.`);
  return value;
};
async function body(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (raw.length > 32_000) throw new ApiError(413, 'Solicitação muito grande.');
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw new ApiError(400, 'Dados inválidos.'); }
}
async function hash(value: string) {
  const buffer = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('');
}
function cookie(request: Request, token: string, age: number) {
  return `museu_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;
}
const audit = (env: Env, actor: string, action: string, entity: string, details = {}) =>
  env.DB.prepare('INSERT INTO audit_log(id, actor, action, entity_id, details) VALUES (?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, action, entity, JSON.stringify(details));

async function api(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  if(path==='/api/payments/mercadopago')return paymentWebhook(request,env);
  // Cookie authentication is accepted only from this origin for mutations.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && request.headers.get('Origin') !== url.origin)
    throw new ApiError(403, 'Origem da solicitação não permitida.');

  if(path==='/api/public/site-mode'&&method==='GET')return json({demo:env.DEMO_MODE==='true',demo_period:env.DEMO_MODE==='true'?{from:'2026-06-01',to:'2026-11-29'}:null});
  if (path === '/api/health' && method === 'GET') return json({ status: 'ok', version: '0.1.0' });

  if(path === '/api/public/products' && method === 'GET') {
    return json((await env.DB.prepare('SELECT id, sku, name, category, description, price_cents, stock, image_key IS NOT NULL AS has_image FROM products WHERE active=1 ORDER BY name LIMIT 200').all()).results);
  }
  const publicImage=path.match(/^\/api\/public\/products\/([a-f0-9-]{36})\/image$/);
  if(publicImage&&method==='GET'){
    const product=await env.DB.prepare('SELECT image_key FROM products WHERE id=? AND active=1').bind(publicImage[1]).first<{image_key:string|null}>();
    const file=product?.image_key?await env.FILES.get(product.image_key):null;
    if(!file)throw new ApiError(404,'Imagem não encontrada.');
    return new Response(file.body,{headers:{'Content-Type':file.httpMetadata?.contentType||'application/octet-stream','Cache-Control':'public, max-age=300'}});
  }
  if(path === '/api/public/requests' && method === 'POST') {
    const data=await body(request);
    const name=text(data.name,'nome',160), email=text(data.email,'e-mail',254).toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new ApiError(400,'Informe um e-mail válido.');
    let message=text(data.message,'mensagem',3000);
    if(data.visit){
      if(data.kind!=='quote')throw new ApiError(400,'Tipo de solicitação inválido.');
      let visit;try{visit=validateVisit(data.visit);}catch(error){throw new ApiError(400,(error as Error).message);}
      message=`AGENDAMENTO SOLICITADO\nAtividade: ${visit.offer.title}\nInstituição/grupo: ${visit.institution}\nParticipantes: ${visit.count}\nData desejada: ${visit.date} às ${visit.time} (Fortaleza)\nValor de referência: R$ ${(visit.total/100).toFixed(2)}\nSujeito a disponibilidade e confirmação da equipe por e-mail, e pagamento quando aplicável.\nObservações: ${message}`;
    }
    if(data.kind==='purchase'&&data.fulfillment){
      if(!['pickup','delivery'].includes(String(data.fulfillment)))throw new ApiError(400,'Selecione retirada ou entrega.');
      if(data.fulfillment==='delivery'){
        const address=text(data.delivery_address,'endereço de entrega',500);
        message=`ENTREGA SOLICITADA — Recife e Região Metropolitana. Aplicativo de entrega de materiais (como Uber Flash), custo pago pelo cliente, sujeito a confirmação da equipe.\nEndereço/cidade: ${address}\n${message}`;
      }else message=`RETIRADA NO MUSEU\n${message}`;
    }
    const kind=data.kind==='purchase'?'purchase':'quote';
    const items=Array.isArray(data.items)?data.items:[];
    if(items.length>30)throw new ApiError(400,'Limite de 30 produtos por solicitação.');
    const lines=[];
    for(const item of items){
      const id=text(item?.id,'produto',36), quantity=integer(item?.quantity,'quantidade',1,999);
      const product=await env.DB.prepare('SELECT id,name,price_cents,stock FROM products WHERE id=? AND active=1').bind(id).first<{id:string;name:string;price_cents:number;stock:number}>();
      if(!product)throw new ApiError(409,'Produto indisponível. Atualize a loja.');
      if(kind==='purchase'&&product.stock<quantity)throw new ApiError(409,`Confira a disponibilidade de ${product.name}.`);
      lines.push({id,name:product.name,quantity,unit_price_cents:product.price_cents});
    }
    const bucket=await hash(`request:${request.headers.get('CF-Connecting-IP')||'local'}:${Math.floor(now()/900)}`);
    const count=await env.DB.prepare(`INSERT INTO login_attempts(bucket,attempts,expires_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts`).bind(bucket,now()+1800).first<{attempts:number}>();
    if(!count||count.attempts>6)throw new ApiError(429,'Aguarde 15 minutos antes de enviar novas solicitações.');
    const id=crypto.randomUUID();
    await env.DB.prepare('INSERT INTO commercial_requests(id,kind,name,email,message,items) VALUES(?,?,?,?,?,?)').bind(id,kind,name,email,message,JSON.stringify(lines)).run();
    return json({id,status:'received'},201);
  }

  if(path==='/api/login'&&method==='POST')return loginUser(request,env);
  const experiences=await experiencePublic(request,env);if(experiences)return experiences;
  const checkout=await checkoutRoutes(request,env);if(checkout)return checkout;
  const user=await authenticateUser(request,env),actor=user.email;
  if(path==='/api/team-planned'&&method==='GET'){
    if(user.role!=='admin')throw new ApiError(403,'Disponível somente para administradores.');
    return json([{name:'Roberta Pinto',email:'roberta.richard@unicap.br',function:'Coordenação'},{name:'Danilo Paiva',email:'danilo.lucio@unicap.br',function:'Assessoria'},{name:'Rebecka Borges',email:'rebecka.borges@unicap.br',function:'Museóloga'}]);
  }
  const experience=await experienceAdmin(request,env,user);if(experience)return experience;
  const online=await onlineAdmin(request,env,user);if(online)return online;
  const userResponse=await userRoutes(request,env,user);if(userResponse)return userResponse;
  const cashResponse=await cashRoutes(request,env,user);if(cashResponse)return cashResponse;
  const importResponse=await importRoutes(request,env,user);if(importResponse)return importResponse;
  const indicators=await indicatorRoutes(request,env,user);if(indicators)return indicators;
  const financial=await financeRoutes(request,env,user);if(financial)return financial;
  const reportResponse=await reportRoutes(request,env,user);if(reportResponse)return reportResponse;
  if(user.role==='cashier'){
    const canRead=method==='GET'&&(path==='/api/products'||path.startsWith('/api/sales')||path.startsWith('/api/files/products/'));
    const canWrite=method==='POST'&&(path==='/api/sales'||path==='/api/logout');
    if(!canRead&&!canWrite)throw new ApiError(403,'Seu perfil não permite esta operação.');
  }
  if(path==='/api/requests'&&method==='GET')return json((await env.DB.prepare('SELECT * FROM commercial_requests ORDER BY created_at DESC LIMIT 100').all()).results);
  if (path === '/api/me' && method === 'GET') return json(publicUser(user));
  if (path === '/api/logout' && method === 'POST') {
    const token = request.headers.get('Cookie')?.match(/museu_session=([a-f0-9]{64})/)?.[1];
    if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await hash(token)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(request, '', 0) });
  }

  if (path === '/api/dashboard' && method === 'GET') {
    // Fortaleza has no daylight saving time; start of local day is 03:00 UTC.
    const localDate = env.DEMO_MODE==='true'?'2026-11-29':new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const start = `${localDate}T03:00:00.000Z`;
    const end = new Date(Date.parse(start) + 86400_000).toISOString();
    const results = await env.DB.batch<Record<string, unknown>>([
      env.DB.prepare(`SELECT COALESCE(SUM(total_cents), 0) revenue_cents, COUNT(*) sales_count,
        COALESCE(CAST(ROUND(AVG(total_cents)) AS INTEGER), 0) average_cents FROM sales
        WHERE status = 'completed' AND created_at >= ? AND created_at < ?`).bind(start, end),
      env.DB.prepare('SELECT COUNT(*) products_count, COALESCE(SUM(stock <= min_stock), 0) low_stock_count FROM products WHERE active = 1'),
      env.DB.prepare('SELECT * FROM sales ORDER BY created_at DESC LIMIT 6'),
      env.DB.prepare('SELECT * FROM products WHERE active = 1 AND stock <= min_stock ORDER BY stock, name LIMIT 6'),
    ]);
    return json({ ...results[0].results[0], ...results[1].results[0], recent_sales: results[2].results,
      low_stock: results[3].results, period: localDate });
  }

  if (path === '/api/products' && method === 'GET') {
    return json((await env.DB.prepare(user.role==='cashier'?'SELECT id,sku,name,category,description,price_cents,stock,min_stock,active,image_key FROM products ORDER BY name COLLATE NOCASE LIMIT 1000':'SELECT * FROM products ORDER BY name COLLATE NOCASE LIMIT 1000').all()).results);
  }
  if (path === '/api/products' && method === 'POST') {
    const data = await body(request);
    const id = crypto.randomUUID();
    const name = text(data.name, 'nome');
    const sku = text(data.sku, 'código', 64).toUpperCase();
    const category = text(data.category, 'categoria', 80);
    const price = integer(data.price_cents, 'preço');
    const cost = integer(data.cost_cents, 'custo');
    const stock = integer(data.initial_stock, 'estoque inicial', 0, 999999);
    const minimum = integer(data.min_stock, 'estoque mínimo', 0, 999999);
    const description = typeof data.description === 'string' ? data.description.trim().slice(0, 3000) : '';
    const active = integer(data.active ?? 1, 'situação', 0, 1);
    const commands = [env.DB.prepare(`INSERT INTO products(id, sku, name, category, description, price_cents, cost_cents, min_stock, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, sku, name, category, description, price, cost, minimum, active),
      audit(env, actor, 'product.created', id, { name, sku, price_cents: price, cost_cents: cost })];
    if (stock) commands.push(env.DB.prepare(`INSERT INTO stock_movements(id, product_id, delta, reason, kind, actor)
      VALUES (?, ?, ?, 'Estoque inicial', 'entry', ?)`).bind(crypto.randomUUID(), id, stock, actor));
    await env.DB.batch(commands);
    return json({ id }, 201);
  }

  const productRoute = path.match(/^\/api\/products\/([a-f0-9-]{36})(?:\/(stock|image))?$/);
  if (productRoute) {
    const [, id, action] = productRoute;
    const product = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first<Product>();
    if (!product) throw new ApiError(404, 'Produto não encontrado.');
    if (!action && method === 'PATCH') {
      const data = await body(request);
      const name = text(data.name, 'nome');
      const category = text(data.category, 'categoria', 80);
      const price = integer(data.price_cents, 'preço');
      const cost = integer(data.cost_cents, 'custo');
      const minimum = integer(data.min_stock, 'estoque mínimo', 0, 999999);
      const active = integer(data.active, 'situação', 0, 1);
      const description = typeof data.description === 'string' ? data.description.slice(0, 3000) : '';
      await env.DB.batch([
        env.DB.prepare(`UPDATE products SET name=?, category=?, price_cents=?, cost_cents=?, min_stock=?, active=?, description=?,
          updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`)
          .bind(name, category, price, cost, minimum, active, description, id),
        audit(env, actor, 'product.updated', id, { before: product, after: data }),
      ]);
      return json({ ok: true });
    }
    if (action === 'stock' && method === 'POST') {
      const data = await body(request);
      const delta = integer(data.delta, 'quantidade', -999999, 999999);
      if (!delta) throw new ApiError(400, 'Informe uma quantidade diferente de zero.');
      const reason = text(data.reason, 'motivo', 300);
      if (reason.length < 3) throw new ApiError(400, 'Descreva o motivo da movimentação.');
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO stock_movements(id, product_id, delta, reason, kind, actor) VALUES (?, ?, ?, ?, ?, ?)`)
          .bind(crypto.randomUUID(), id, delta, reason, delta > 0 ? 'entry' : 'adjustment', actor),
        audit(env, actor, 'stock.moved', id, { delta, reason }),
      ]);
      return json({ ok: true });
    }
    if (action === 'image' && method === 'POST') {
      if (Number(request.headers.get('Content-Length') || 0) > 5_300_000) throw new ApiError(413, 'Use uma imagem de até 5 MB.');
      const form = await request.formData();
      const file = form.get('file');
      if (!file || typeof file === 'string' || file.size > 5_000_000 || file.size === 0)
        throw new ApiError(400, 'Selecione uma imagem de até 5 MB.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const png = bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;
      const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      const webp = String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
      const mime = png ? 'image/png' : jpeg ? 'image/jpeg' : webp ? 'image/webp' : null;
      if (!mime || mime !== file.type) throw new ApiError(400, 'Use uma imagem PNG, JPEG ou WebP válida.');
      const key = `products/${id}/${crypto.randomUUID()}`;
      await env.FILES.put(key, bytes, { httpMetadata: { contentType: mime } });
      try {
        await env.DB.batch([
          env.DB.prepare('UPDATE products SET image_key=? WHERE id=?').bind(key, id),
          audit(env, actor, 'product.image_updated', id),
        ]);
      } catch (error) { await env.FILES.delete(key); throw error; }
      return json({ key });
    }
  }
  if (path.startsWith('/api/files/products/') && method === 'GET') {
    const key = path.slice('/api/files/'.length);
    if (!/^products\/[a-f0-9-]{36}\/[a-f0-9-]{36}$/.test(key)) throw new ApiError(404, 'Imagem não encontrada.');
    const object = await env.FILES.get(key);
    if (!object) throw new ApiError(404, 'Imagem não encontrada.');
    return new Response(object.body, { headers: { 'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
      'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' } });
  }

  if (path === '/api/movements' && method === 'GET') {
    return json((await env.DB.prepare(`SELECT m.*, p.name product_name, p.sku FROM stock_movements m
      JOIN products p ON p.id=m.product_id ORDER BY m.created_at DESC LIMIT 100`).all()).results);
  }
  if (path === '/api/sales' && method === 'GET') {
    const stmt=env.DB.prepare(user.role==='cashier'?'SELECT * FROM sales WHERE actor=? ORDER BY created_at DESC LIMIT 100':'SELECT * FROM sales ORDER BY created_at DESC LIMIT 100');return json((await (user.role==='cashier'?stmt.bind(actor):stmt).all()).results);
  }
  if (path === '/api/sales' && method === 'POST') {
    const data = await body(request);
    const key = text(request.headers.get('Idempotency-Key'), 'identificador da venda', 80);
    const method = text(data.payment_method, 'forma de pagamento');
    if (!['cash', 'pix_external', 'credit_external', 'debit_external'].includes(method))
      throw new ApiError(400, 'Forma de pagamento inválida.');
    if (!Array.isArray(data.items) || !data.items.length || data.items.length > 50)
      throw new ApiError(400, 'Inclua entre 1 e 50 produtos.');
    const items = data.items.map((item: Record<string, unknown>) => {
      if (!item || typeof item !== 'object') throw new ApiError(400, 'Item inválido.');
      return { product_id: text(item.product_id, 'produto', 36), quantity: integer(item.quantity, 'quantidade', 1, 9999),
        expected_price_cents: integer(item.expected_price_cents, 'preço') };
    }).sort((a, b) => a.product_id.localeCompare(b.product_id));
    if (new Set(items.map(i => i.product_id)).size !== items.length) throw new ApiError(400, 'Produto repetido.');
    const digest = await hash(JSON.stringify({ method, items }));
    const existing = await env.DB.prepare('SELECT id, request_hash FROM sales WHERE idempotency_key=?').bind(key)
      .first<{ id: string; request_hash: string }>();
    if (existing) {
      const owned=await env.DB.prepare('SELECT actor FROM sales WHERE id=?').bind(existing.id).first<{actor:string}>();if(owned?.actor!==actor)throw new ApiError(403,'Venda de outro operador.');
      if (existing.request_hash !== digest) throw new ApiError(409, 'Identificador já utilizado em outra venda.');
      return json({ id: existing.id, replayed: true });
    }
    const products = await env.DB.prepare(`SELECT * FROM products WHERE id IN (${items.map(() => '?').join(',')})`)
      .bind(...items.map(i => i.product_id)).all<Product>();
    const id = crypto.randomUUID();
    const cash=await env.DB.prepare("SELECT id FROM cash_sessions WHERE operator_id=? AND status='open'").bind(user.id).first<{id:string}>();
    if(!cash)throw new ApiError(409,'Abra seu caixa antes de registrar uma venda.');
    const commands = [env.DB.prepare(`INSERT INTO sales(id,idempotency_key,request_hash,payment_method,actor,cash_session_id) VALUES(?,?,?,?,?,?)`).bind(id,key,digest,method,actor,cash.id)];
    for (const item of items) {
      const product = products.results.find(p => p.id === item.product_id);
      if (!product || !product.active) throw new ApiError(409, 'Um produto está indisponível. Atualize o catálogo.');
      if (product.price_cents !== item.expected_price_cents) throw new ApiError(409, 'O preço mudou. Atualize o catálogo.');
      if (product.stock < item.quantity) throw new ApiError(409, `Estoque insuficiente para ${product.name}.`);
      commands.push(env.DB.prepare(`INSERT INTO sale_items(sale_id, product_id, product_name, sku, quantity, unit_price_cents, unit_cost_cents)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(id, product.id, product.name, product.sku, item.quantity, product.price_cents, product.cost_cents));
    }
    commands.push(audit(env, actor, 'sale.created', id, { payment_method: method }));
    try { await env.DB.batch(commands); }
    catch (error) {
      // A competing request may have committed this exact sale while this request was being validated.
      const replay = await env.DB.prepare('SELECT id, request_hash, actor FROM sales WHERE idempotency_key=?').bind(key)
        .first<{ id: string; request_hash: string; actor:string }>();
      if (replay && replay.actor===actor && replay.request_hash === digest) return json({ id: replay.id, replayed: true });
      throw error;
    }
    return json({ id }, 201);
  }
  const saleRoute = path.match(/^\/api\/sales\/([a-f0-9-]{36})(?:\/(cancel))?$/);
  if (saleRoute) {
    const [, id, action] = saleRoute;
    const sale = await env.DB.prepare('SELECT * FROM sales WHERE id=?').bind(id).first();
    if (!sale) throw new ApiError(404, 'Venda não encontrada.');
    if(user.role==='cashier'&&sale.actor!==actor)throw new ApiError(403,'Venda de outro operador.');
    if (!action && method === 'GET') {
      const items = await env.DB.prepare(user.role==='cashier'?'SELECT sale_id,product_id,product_name,sku,quantity,unit_price_cents FROM sale_items WHERE sale_id=?':'SELECT * FROM sale_items WHERE sale_id=?').bind(id).all();
      return json({ ...sale, items: items.results });
    }
    if (action === 'cancel' && method === 'POST') {
      const data = await body(request);
      const reason = text(data.reason, 'motivo', 300);
      if (reason.length < 3) throw new ApiError(400, 'Descreva o motivo do cancelamento.');
      if (data.items_returned !== true) throw new ApiError(400, 'Confirme a devolução física dos itens.');
      await env.DB.batch([
        env.DB.prepare(`UPDATE sales SET status='cancelled', cancellation_reason=?, cancelled_by=?,
          cancelled_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='completed'`).bind(reason, actor, id),
        env.DB.prepare(`INSERT INTO audit_log(id, actor, action, entity_id, details)
          SELECT ?, ?, 'sale.cancelled', ?, ? WHERE changes() > 0`)
          .bind(crypto.randomUUID(), actor, id, JSON.stringify({ reason })),
      ]);
      return json({ ok: true });
    }
  }
  throw new ApiError(404, 'Recurso não encontrado.');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const response = new URL(request.url).pathname.startsWith('/api/')
        ? await api(request, env) : await env.ASSETS.fetch(request);
      const headers = new Headers(response.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Referrer-Policy', 'same-origin');
      headers.set('X-Frame-Options', 'DENY');
      headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
      headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
      return new Response(response.body, { status: response.status, headers });
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.message }, error.status);
      const message = error instanceof Error ? error.message : '';
      if(/LAST_ADMIN/.test(message))return json({error:'Mantenha pelo menos um administrador ativo.'},409);
      if(/UNIQUE constraint failed: users.email/.test(message))return json({error:'Este e-mail já está cadastrado.'},409);
      if(/UNIQUE constraint failed: cash_sessions.operator_id/.test(message))return json({error:'Você já possui um caixa aberto.'},409);
      if(/CASH_INSUFFICIENT/.test(message))return json({error:'Saldo de dinheiro insuficiente para esta operação.'},409);
      if(/CASH_DIFFERENCE_REASON/.test(message))return json({error:'Informe o motivo da diferença de caixa.'},409);
      if(/CASH_REQUIRED|CASH_CLOSED/.test(message))return json({error:'O caixa precisa estar aberto para esta operação. Fechamentos não podem ser alterados.'},409);
      if (/UNIQUE constraint failed: products.sku/.test(message)) return json({ error: 'Já existe um produto com esse código.' }, 409);
      if (/CHECK constraint failed|PRODUCT_CHANGED|INVALID_SALE|UNIQUE constraint failed: sales/.test(message))
        return json({ error: 'A operação não foi concluída. Confira o estoque e atualize os dados antes de tentar novamente.' }, 409);
      console.error(JSON.stringify({ event: 'request.failed', path: new URL(request.url).pathname, name: error instanceof Error ? error.name : 'UnknownError' }));
      return json({ error: 'Não foi possível concluir a operação. Tente novamente.' }, 500);
    }
  },
  async scheduled(_controller: ScheduledController, env: Env) {
    await expireOrders(env);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
      env.DB.prepare('DELETE FROM login_attempts WHERE expires_at < ?').bind(now()),
      env.DB.prepare("DELETE FROM catalog_imports WHERE status='preview' AND expires_at < ?").bind(now()),
    ]);
  },
} satisfies ExportedHandler<Env>;
