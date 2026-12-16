import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/worker/index.ts';
import {parseCsv,normalizeImport,csvText} from '../src/client/tabular.ts';

const migration = ['0001_commercial_core.sql','0002_commercial_requests.sql','0003_team_and_cash.sql','0004_catalog_imports.sql','0005_online_orders.sql','0006_experiences.sql','0007_finance.sql'].map(file=>readFileSync(new URL(`../migrations/${file}`,import.meta.url),'utf8')).join('\n');
const origin = 'https://museu.test';

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  class Statement {
    constructor(sql, params = []) { this.sql = sql; this.params = params; }
    bind(...params) { return new Statement(this.sql, params); }
    async first() { return sqlite.prepare(this.sql).get(...this.params) || null; }
    async all() { return { results: sqlite.prepare(this.sql).all(...this.params), success: true }; }
    async run() { return { success: true, meta: sqlite.prepare(this.sql).run(...this.params) }; }
  }
  const env = {
    ADMIN_EMAIL: 'admin@test.local', ADMIN_PASSWORD: 'test-password-not-for-production',
    DB: {
      prepare: sql => new Statement(sql),
      async batch(statements) {
        sqlite.exec('BEGIN');
        try {
          const results = [];
          for (const statement of statements) {
            const query = sqlite.prepare(statement.sql);
            if (query.columns().length) results.push({ success: true, results: query.all(...statement.params) });
            else results.push({ success: true, results: [], meta: query.run(...statement.params) });
          }
          sqlite.exec('COMMIT'); return results;
        } catch (error) { sqlite.exec('ROLLBACK'); throw error; }
      },
    },
  };
  let cookie = '';
  async function request(path, options = {}) {
    const { method = 'GET', data, key, withAuth = true, requestOrigin = origin } = options;
    const response = await worker.fetch(new Request(`${origin}/api${path}`, {
      method, headers: { Origin: requestOrigin, 'Content-Type': 'application/json',
        ...(withAuth && (options.cookie||cookie) ? { Cookie: options.cookie||cookie } : {}), ...(key ? { 'Idempotency-Key': key } : {}) },
      ...(data ? { body: JSON.stringify(data) } : {}),
    }), env);
    return { response, data: await response.json() };
  }
  async function login(options={}) {
    const result = await request('/login', { method: 'POST', data: { email: options.email||env.ADMIN_EMAIL, password: options.password||env.ADMIN_PASSWORD } });
    assert.equal(result.response.status, 200);
    cookie = result.response.headers.get('set-cookie').split(';')[0];
    assert.match(result.response.headers.get('set-cookie'), /HttpOnly; SameSite=Strict.*Secure/);
    if(options.open!==false){const cash=await request('/cash/open',{method:'POST',data:{id:crypto.randomUUID(),opening_cents:0}});assert.equal(cash.response.status,201);}
    return {...result.data,cookie};
  }
  async function product(name, stock) {
    const result = await request('/products', { method: 'POST', data: {
      name, sku: name, category: 'Réplicas', price_cents: 2500, cost_cents: 900, initial_stock: stock, min_stock: 2,
    } });
    assert.equal(result.response.status, 201);
    return result.data.id;
  }
  const saleData = items => ({ payment_method: 'cash', items: items.map(([id, quantity]) => ({ product_id: id, quantity, expected_price_cents: 2500 })) });
  return { sqlite, env, request, login, product, saleData };
}

test('API protege acesso, origem e invalida a sessão após troca de senha', async () => {
  const f = fixture();
  f.env.ADMIN_PASSWORD='a';
  assert.equal((await f.request('/products')).response.status, 401);
  await f.login();
  assert.equal((await f.request('/me')).response.status, 200);
  assert.equal((await f.request('/products', { method: 'POST', requestOrigin: 'https://outro.test', data: {} })).response.status, 403);
  await f.request('/me/password',{method:'POST',data:{current_password:f.env.ADMIN_PASSWORD,password:'another-test-password-123'}});
  assert.equal((await f.request('/me')).response.status, 401);
  f.sqlite.close();
});

test('catálogo público omite custos e solicitações válidas ficam restritas à equipe',async()=>{
  const f=fixture();await f.login();const id=await f.product('Publicação',4);
  const list=await f.request('/public/products',{withAuth:false});assert.equal(list.response.status,200);assert.equal(list.data[0].id,id);assert.equal('cost_cents' in list.data[0],false);
  const result=await f.request('/public/requests',{method:'POST',withAuth:false,data:{kind:'quote',name:'Teste local',email:'qa@example.test',message:'Orçamento para uma atividade educativa',items:[{id,quantity:2}]}});
  assert.equal(result.response.status,201);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM commercial_requests').get().n,1);
  assert.equal((await f.request('/requests',{withAuth:false})).response.status,401);
  assert.equal((await f.request('/requests')).data[0].name,'Teste local');
  assert.equal((await f.request('/public/requests',{method:'POST',withAuth:false,data:{name:'Teste',email:'inválido',message:'Mensagem'}})).response.status,400);
  f.sqlite.close();
});

test('venda preserva preço e custo, repetição não duplica baixa, cancelamento repõe uma única vez', async () => {
  const f = fixture(); await f.login();
  const id = await f.product('Fossil', 3);
  const data = f.saleData([[id, 2]]);
  const first = await f.request('/sales', { method: 'POST', data, key: 'sale-one' });
  assert.equal(first.response.status, 201);
  const replay = await f.request('/sales', { method: 'POST', data, key: 'sale-one' });
  assert.equal(replay.data.id, first.data.id);
  assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(id).stock, 1);
  assert.equal(f.sqlite.prepare('SELECT total_cents FROM sales').get().total_cents, 5000);
  assert.equal(f.sqlite.prepare('SELECT unit_cost_cents FROM sale_items').get().unit_cost_cents, 900);
  assert.equal((await f.request('/sales', { method: 'POST', data: f.saleData([[id, 1]]), key: 'sale-one' })).response.status, 409);
  const cancel = { method: 'POST', data: { reason: 'Devolução no balcão', items_returned: true } };
  assert.equal((await f.request(`/sales/${first.data.id}/cancel`, cancel)).response.status, 200);
  assert.equal((await f.request(`/sales/${first.data.id}/cancel`, cancel)).response.status, 200);
  assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(id).stock, 3);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM stock_movements WHERE kind='cancellation'").get().n, 1);
  assert.equal((await f.request('/dashboard')).data.revenue_cents, 0);
  f.sqlite.close();
});

test('restrição do banco rejeita venda concorrente sem saldo e desfaz todo o pedido', async () => {
  const f = fixture(); await f.login();
  const first = await f.product('Replica-A', 2);
  const second = await f.product('Replica-B', 1);
  // Simula dois atendimentos que já leram o mesmo saldo e tentam concluir depois.
  const statement = (sql, ...params) => f.env.DB.prepare(sql).bind(...params);
  const commands = (id, quantity) => [
    statement('INSERT INTO sales(id,idempotency_key,request_hash,payment_method,actor,cash_session_id) VALUES (?,?,?,\'cash\',?,?)', id, id, 'hash', f.env.ADMIN_EMAIL, f.sqlite.prepare('SELECT id FROM cash_sessions').get().id),
    statement('INSERT INTO sale_items VALUES (?,?,?, ?,1,2500,900)', id, first, 'Replica-A', 'REPLICA-A'),
    statement('INSERT INTO sale_items VALUES (?,?,?,?,?,2500,900)', id, second, 'Replica-B', 'REPLICA-B', quantity),
  ];
  await f.env.DB.batch(commands('first-sale', 1));
  await assert.rejects(f.env.DB.batch(commands('second-sale', 1)), /CHECK constraint failed/);
  assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(first).stock, 1);
  assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(second).stock, 0);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM sales').get().n, 1);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM stock_movements WHERE sale_id='second-sale'").get().n, 0);
  f.sqlite.close();
});

test('preço alterado e ajuste negativo não geram venda nem corrompem estoque', async () => {
  const f = fixture(); await f.login();
  const id = await f.product('Kit', 1);
  const data = f.saleData([[id, 1]]);
  f.sqlite.prepare('UPDATE products SET price_cents=3000 WHERE id=?').run(id);
  assert.equal((await f.request('/sales', { method: 'POST', data, key: 'price-change' })).response.status, 409);
  assert.equal((await f.request(`/products/${id}/stock`, { method: 'POST', data: { delta: -2, reason: 'Ajuste físico' } })).response.status, 409);
  assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(id).stock, 1);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM sales').get().n, 0);
  f.sqlite.close();
});

test('perfis são aplicados no servidor e desativação revoga sessões sem remover último administrador',async()=>{
  const f=fixture(),admin=await f.login({open:false});
  const created=await f.request('/users',{method:'POST',data:{name:'Atendente teste',email:'atendente@example.test',role:'cashier',password:'senha-temporaria-teste'}});
  assert.equal(created.response.status,201);
  await f.login({email:'atendente@example.test',password:'senha-temporaria-teste',open:false});
  assert.equal((await f.request('/users')).response.status,403);
  assert.equal((await f.request('/dashboard')).response.status,403);
  assert.equal((await f.request('/products',{method:'POST',data:{}})).response.status,403);
  assert.equal((await f.request('/cash/current')).response.status,200);
  assert.equal((await f.request(`/users/${admin.id}`,{method:'PATCH',cookie:admin.cookie,data:{name:'Admin',role:'cashier',active:1}})).response.status,409);
  assert.equal((await f.request(`/users/${created.data.id}`,{method:'PATCH',cookie:admin.cookie,data:{name:'Atendente',role:'cashier',active:0}})).response.status,200);
  assert.equal((await f.request('/me')).response.status,401);
  f.sqlite.close();
});

test('caixa exige abertura, separa meios, calcula diferença e preserva fechamento e idempotência',async()=>{
  const f=fixture();await f.login({open:false});const product=await f.product('Publicacao-caixa',5);
  assert.equal((await f.request('/sales',{method:'POST',key:'before-open',data:f.saleData([[product,1]])})).response.status,409);
  const id=crypto.randomUUID(),open={id,opening_cents:10000};
  assert.equal((await f.request('/cash/open',{method:'POST',data:open})).response.status,201);
  assert.equal((await f.request('/cash/open',{method:'POST',data:open})).response.status,200);
  const sale=await f.request('/sales',{method:'POST',key:'cash-sale',data:f.saleData([[product,1]])});assert.equal(sale.response.status,201);
  const pix={...f.saleData([[product,1]]),payment_method:'pix_external'};
  assert.equal((await f.request('/sales',{method:'POST',key:'pix-sale',data:pix})).response.status,201);
  const move={id:crypto.randomUUID(),kind:'supply',amount_cents:500,reason:'Troco extra'};
  assert.equal((await f.request(`/cash/sessions/${id}/movements`,{method:'POST',data:move})).response.status,201);
  await f.request(`/cash/sessions/${id}/movements`,{method:'POST',data:move});
  assert.equal((await f.request('/cash/current')).data.balance_cents,13000);
  assert.equal((await f.request(`/cash/sessions/${id}/movements`,{method:'POST',data:{id:crypto.randomUUID(),kind:'withdrawal',amount_cents:14000,reason:'Retirada'}})).response.status,409);
  await f.request(`/cash/sessions/${id}/movements`,{method:'POST',data:{id:crypto.randomUUID(),kind:'withdrawal',amount_cents:2000,reason:'Retirada para cofre'}});
  assert.equal((await f.request(`/cash/sessions/${id}/close`,{method:'POST',data:{counted_cents:10900}})).response.status,400);
  const closed=await f.request(`/cash/sessions/${id}/close`,{method:'POST',data:{counted_cents:10900,notes:'Diferença na contagem'}});
  assert.equal(closed.response.status,200);assert.equal(closed.data.expected_cents,11000);assert.equal(closed.data.difference_cents,-100);
  assert.equal(JSON.parse(closed.data.payment_summary).find(p=>p.method==='pix_external').total_cents,2500);
  const retry=await f.request(`/cash/sessions/${id}/close`,{method:'POST',data:{counted_cents:0,notes:'Outra contagem'}});assert.equal(retry.data.counted_cents,10900);
  assert.equal((await f.request('/sales',{method:'POST',key:'after-close',data:f.saleData([[product,1]])})).response.status,409);
  assert.equal((await f.request(`/sales/${sale.data.id}/cancel`,{method:'POST',data:{reason:'Devolução',items_returned:true}})).response.status,409);
  assert.equal((await f.request('/sales',{method:'POST',key:'cash-sale',data:f.saleData([[product,1]])})).data.id,sale.data.id);
  assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(product).stock,3);
  f.sqlite.close();
});

test('CSV preserva zeros, reais, aspas e quebras e neutraliza fórmulas nos relatórios',()=>{
  const csv='\uFEFFcodigo;nome;categoria;preco;custo;estoque_inicial;estoque_minimo;ativo;descricao\r\n0001;"Réplica; A";Réplicas;"1.234,56";10,50;3;1;1;"Texto com ""aspas""\ne duas linhas"';
  const normalized=normalizeImport(parseCsv(csv));assert.equal(normalized.errors.length,0);assert.equal(normalized.rows[0].sku,'0001');assert.equal(normalized.rows[0].price_cents,123456);assert.equal(normalized.rows[0].cost_cents,1050);assert.match(normalized.rows[0].description,/"aspas"\ne duas/);
  const exported=parseCsv(csvText([['=HYPERLINK("x")','\t@SUM(1)',-12.5,'Normal']]));assert.ok(exported[0][0].startsWith("'="));assert.ok(exported[0][1].startsWith("'\t@"));assert.equal(exported[0][2],'-12,5');
  assert.throws(()=>parseCsv('codigo;nome\n001;"incompleto'),/aspas/);
});

test('importação é validada, atômica e idempotente; estoque existente é preservado',async()=>{
  const f=fixture();await f.login({open:false});
  const row={sku:'0001',name:'Livro',category:'Publicações',description:'Descrição',price_cents:2900,cost_cents:1500,initial_stock:5,min_stock:1,active:1};
  const preview=async rows=>f.request('/imports/preview',{method:'POST',data:{filename:'catalogo.csv',rows}});
  const invalid=await preview([row,{...row,name:'Duplicado'}]);assert.ok(invalid.data.errors.length);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM products').get().n,0);
  const draft=await preview([row]);assert.equal(draft.data.summary.new_count,1);
  const apply=()=>f.request('/imports/apply',{method:'POST',data:{id:draft.data.id}});
  assert.equal((await apply()).response.status,200);assert.equal((await apply()).data.replayed,true);assert.equal(f.sqlite.prepare('SELECT stock FROM products').get().stock,5);
  const update=await preview([{...row,price_cents:3500,initial_stock:999}]);assert.ok(update.data.warnings.length);
  // Uma venda ou ajuste de saldo não deve ser sobrescrito por uma prévia de cadastro.
  f.sqlite.prepare('UPDATE products SET stock=4').run();
  assert.equal((await f.request('/imports/apply',{method:'POST',data:{id:update.data.id}})).response.status,200);
  assert.equal(f.sqlite.prepare('SELECT stock FROM products').get().stock,4);assert.equal(f.sqlite.prepare('SELECT price_cents FROM products').get().price_cents,3500);
  const stale=await preview([{...row,price_cents:4000},{...row,sku:'0002',name:'Novo'}]);f.sqlite.prepare("UPDATE products SET name='Alterado por outro gestor'").run();
  assert.equal((await f.request('/imports/apply',{method:'POST',data:{id:stale.data.id}})).response.status,409);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM products').get().n,1);
  const expired=await preview([{...row,sku:'0003'}]);f.sqlite.prepare('UPDATE catalog_imports SET expires_at=1 WHERE id=?').run(expired.data.id);
  assert.equal((await f.request('/imports/apply',{method:'POST',data:{id:expired.data.id}})).response.status,409);
  f.sqlite.close();
});

test('relatórios respeitam período de Fortaleza, preservam dados completos e são restritos',async()=>{
  const f=fixture();await f.login();const id=await f.product('Relatorio',3);
  const sale=await f.request('/sales',{method:'POST',key:'report-one',data:f.saleData([[id,1]])});assert.equal(sale.response.status,201);
  const report=()=>f.request('/reports/vendas?from=2026-11-06&to=2026-11-06');
  f.sqlite.prepare('UPDATE sales SET created_at=?').run('2026-11-06T02:59:59.999Z');assert.equal((await report()).data.rows.length,0);
  f.sqlite.prepare('UPDATE sales SET created_at=?').run('2026-11-06T03:00:00.000Z');assert.equal((await report()).data.rows.length,1);
  f.sqlite.prepare('UPDATE sales SET created_at=?').run('2026-11-07T03:00:00.000Z');assert.equal((await report()).data.rows.length,0);
  assert.equal((await f.request('/reports/estoque')).data.rows[0].stock,2);
  assert.equal((await f.request('/reports/vendas?from=2026-02-31&to=2026-03-05')).response.status,400);
  await f.request('/users',{method:'POST',data:{name:'Atendente',email:'report@example.test',role:'cashier',password:'senha-valida-para-teste'}});await f.login({email:'report@example.test',password:'senha-valida-para-teste',open:false});
  assert.equal((await f.request('/reports/estoque')).response.status,403);
  assert.equal((await f.request('/imports/preview',{method:'POST',data:{filename:'x.csv',rows:[]}})).response.status,403);
  f.sqlite.close();
});

function enableCheckout(f){Object.assign(f.env,{PAYMENTS_MODE:'test',MP_ACCESS_TOKEN:'test-only',MP_WEBHOOK_SECRET:'test-secret',MP_COLLECTOR_ID:'42',PUBLIC_BASE_URL:origin});}
function checkoutData(id){return {id:crypto.randomUUID(),token:crypto.randomUUID()+crypto.randomUUID(),name:'Cliente Teste',email:'cliente@test.local',consent:true,fulfillment:'pickup',items:[{id,quantity:1,expected_price_cents:2500}]};}
async function webhook(f,paymentId,valid=true){
 const ts=String(Date.now()),requestId='test-request';
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(f.env.MP_WEBHOOK_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`id:${paymentId};request-id:${requestId};ts:${ts};`))).toString('hex');
 return worker.fetch(new Request(`${origin}/api/payments/mercadopago?data.id=${paymentId}`,{method:'POST',headers:{'x-request-id':requestId,'x-signature':`ts=${ts},v1=${valid?signature:'0'.repeat(64)}`},body:JSON.stringify({type:'payment',data:{id:paymentId}})}),f.env);
}
test('Checkout reserva o último estoque, preserva idempotência e libera reserva expirada',async t=>{
 const f=fixture();await f.login();const id=await f.product('ONLINE-RESERVA',1),data=checkoutData(id);
 assert.equal((await f.request('/public/checkout/create',{method:'POST',data,withAuth:false})).response.status,503);
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM online_orders').get().n,0);enableCheckout(f);
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});let calls=0;
 globalThis.fetch=async()=>{calls++;return Response.json({id:'pref-test',collector_id:42,sandbox_init_point:'https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id=test'});};
 const first=await f.request('/public/checkout/create',{method:'POST',data,withAuth:false});assert.equal(first.response.status,201);
 assert.equal((await f.request('/public/checkout/create',{method:'POST',data,withAuth:false})).response.status,201);assert.equal(calls,1);
 assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(id).stock,0);
 assert.equal((await f.request('/public/checkout/create',{method:'POST',data:checkoutData(id),withAuth:false})).response.status,409);
 assert.equal((await f.request('/sales',{method:'POST',key:'online-contended',data:f.saleData([[id,1]])})).response.status,409);
 assert.equal((await f.request('/public/checkout/status',{method:'POST',data:{id:data.id,token:'wrong'},withAuth:false})).response.status,404);
 f.sqlite.prepare("UPDATE online_orders SET expires_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(data.id);
 const status=await f.request('/public/checkout/status',{method:'POST',data,withAuth:false});assert.equal(status.data.status,'expired');assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(id).stock,1);
 await f.request('/public/checkout/status',{method:'POST',data,withAuth:false});assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(id).stock,1);
});
test('Pagamento exige assinatura e confirmação do provedor, sem duplicar baixa; atraso e valor incorreto exigem conferência',async t=>{
 const f=fixture();await f.login();enableCheckout(f);const id=await f.product('ONLINE-PAGO',4),data=checkoutData(id);
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});let payment;
 globalThis.fetch=async url=>String(url).endsWith('/checkout/preferences')?Response.json({id:'pref-test',collector_id:42,sandbox_init_point:'https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id=test'}):Response.json(payment);
 await f.request('/public/checkout/create',{method:'POST',data,withAuth:false});
 const pay=(order,id,status='approved',amount=25)=>({id,external_reference:order.id,collector_id:42,live_mode:false,currency_id:'BRL',transaction_amount:amount,status,date_last_updated:new Date().toISOString()});
 payment=pay(data,100);assert.equal((await webhook(f,'100',false)).status,401);assert.equal(f.sqlite.prepare('SELECT status FROM online_orders WHERE id=?').get(data.id).status,'pending');
 payment.status='rejected';assert.equal((await webhook(f,'100')).status,200);assert.equal(f.sqlite.prepare('SELECT status FROM online_orders WHERE id=?').get(data.id).status,'pending');
 payment=pay(data,100);assert.equal((await webhook(f,'100')).status,200);assert.equal((await webhook(f,'100')).status,200);assert.equal(f.sqlite.prepare('SELECT status FROM online_orders WHERE id=?').get(data.id).status,'paid');assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(id).stock,3);
 assert.equal((await f.request(`/online-orders/${data.id}/collect`,{method:'POST'})).response.status,200);assert.equal((await f.request(`/online-orders/${data.id}/collect`,{method:'POST'})).response.status,409);
 payment={...pay(data,100,'refunded'),date_last_updated:new Date(Date.now()+1000).toISOString()};await webhook(f,'100');assert.equal(f.sqlite.prepare('SELECT status FROM online_orders WHERE id=?').get(data.id).status,'review');assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(id).stock,3);
 const late=checkoutData(id);await f.request('/public/checkout/create',{method:'POST',data:late,withAuth:false});f.sqlite.prepare("UPDATE online_orders SET expires_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(late.id);payment=pay(late,101);await webhook(f,'101');assert.equal(f.sqlite.prepare('SELECT status FROM online_orders WHERE id=?').get(late.id).status,'review');assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(id).stock,3);
 const wrong=checkoutData(id);await f.request('/public/checkout/create',{method:'POST',data:wrong,withAuth:false});payment=pay(wrong,102,'approved',1);await webhook(f,'102');assert.equal(f.sqlite.prepare('SELECT status FROM online_orders WHERE id=?').get(wrong.id).status,'review');assert.equal((await f.request(`/online-orders/${wrong.id}/collect`,{method:'POST'})).response.status,409);
 payment={...pay(wrong,103),collector_id:99};assert.equal((await webhook(f,'103')).status,409);
});
test('Resposta incerta do provedor não cria outra cobrança nem outra reserva no mesmo pedido',async t=>{
 const f=fixture();await f.login();enableCheckout(f);const id=await f.product('ONLINE-INCERTO',2),data=checkoutData(id);
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});let calls=0;globalThis.fetch=async()=>{calls++;return new Response('indisponível',{status:503});};
 assert.equal((await f.request('/public/checkout/create',{method:'POST',data,withAuth:false})).response.status,502);
 assert.equal((await f.request('/public/checkout/create',{method:'POST',data,withAuth:false})).response.status,409);assert.equal(calls,1);assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get(id).stock,1);
 const other={...data,email:'outro@test.local'};assert.equal((await f.request('/public/checkout/create',{method:'POST',data:other,withAuth:false})).response.status,409);
});

const sessionData=(overrides={})=>({title:'Oficina de fósseis',description:'Atividade de homologação',kind:'workshop',location:'Museu',starts_at:new Date(Date.now()+600000).toISOString(),ends_at:new Date(Date.now()+4200000).toISOString(),capacity:1,price_cents:0,status:'published',...overrides});
const enrollment=(session_id,email='visitante@example.test')=>({id:crypto.randomUUID(),session_id,name:'Visitante teste',email,code:crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-',''),consent:true});
test('Inscrição gratuita é atômica, idempotente e não excede a última vaga; cancelamento libera capacidade',async()=>{
 const f=fixture();await f.login();const session=sessionData();const created=await f.request('/experiences',{method:'POST',data:session});assert.equal(created.response.status,201);const id=created.data.id,data=enrollment(id);
 const results=await Promise.all([f.request('/public/experiences/enroll',{method:'POST',data,withAuth:false}),f.request('/public/experiences/enroll',{method:'POST',data:enrollment(id,'outro@example.test'),withAuth:false})]);assert.deepEqual(results.map(x=>x.response.status).sort(),[201,409]);
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM experience_registrations').get().n,1);
 const actual=f.sqlite.prepare('SELECT id FROM experience_registrations').get().id;
 if(actual===data.id){assert.equal((await f.request('/public/experiences/enroll',{method:'POST',data,withAuth:false})).response.status,200);assert.equal((await f.request('/public/experiences/ticket',{method:'POST',data:{code:data.code},withAuth:false})).data.status,'issued');}
 assert.equal((await f.request(`/experiences/${id}`,{method:'PATCH',data:{...session,capacity:1,title:'Alteração indevida'}})).response.status,409);
 assert.equal((await f.request(`/experiences/${id}/cancel-registration`,{method:'POST',data:{id:actual}})).response.status,200);
 assert.equal((await f.request('/public/experiences/enroll',{method:'POST',data:enrollment(id,'novo@example.test'),withAuth:false})).response.status,201);
});
test('Check-in exige sessão válida e ingresso imprevisível e só permite uma entrada, com responsável em auditoria',async()=>{
 const f=fixture();await f.login();const s=sessionData({capacity:2}),created=await f.request('/experiences',{method:'POST',data:s}),data=enrollment(created.data.id);await f.request('/public/experiences/enroll',{method:'POST',data,withAuth:false});
 assert.equal((await f.request('/experiences/checkin',{method:'POST',data:{code:data.code},withAuth:false})).response.status,401);
 assert.equal((await f.request('/public/experiences/ticket',{method:'POST',data:{code:'0'.repeat(64)},withAuth:false})).response.status,404);
 const results=await Promise.all([f.request('/experiences/checkin',{method:'POST',data:{code:data.code}}),f.request('/experiences/checkin',{method:'POST',data:{code:data.code}})]);assert.deepEqual(results.map(x=>x.response.status).sort(),[200,409]);
 assert.equal(f.sqlite.prepare("SELECT count(*) n FROM audit_log WHERE action='experience.checked_in'").get().n,1);assert.ok(f.sqlite.prepare('SELECT checked_in_by FROM experience_registrations WHERE id=?').get(data.id).checked_in_by);
 assert.equal((await f.request(`/experiences/${created.data.id}/cancel-registration`,{method:'POST',data:{id:data.id}})).response.status,409);
 const distant=await f.request('/experiences',{method:'POST',data:sessionData({starts_at:new Date(Date.now()+86400000).toISOString(),ends_at:new Date(Date.now()+90000000).toISOString()})});const early=enrollment(distant.data.id);await f.request('/public/experiences/enroll',{method:'POST',data:early,withAuth:false});assert.equal((await f.request('/experiences/checkin',{method:'POST',data:{code:early.code}})).response.status,409);
});
test('Rascunhos e atividades pagas não emitem ingresso gratuito; permissões e cancelamento são respeitados',async()=>{
 const f=fixture();await f.login();const paid=await f.request('/experiences',{method:'POST',data:sessionData({price_cents:5000})}),draft=await f.request('/experiences',{method:'POST',data:sessionData({status:'draft'})});
 for(const id of [paid.data.id,draft.data.id])assert.equal((await f.request('/public/experiences/enroll',{method:'POST',data:enrollment(id),withAuth:false})).response.status,409);
 const publicRows=(await f.request('/public/experiences',{withAuth:false})).data;assert.equal(publicRows.length,1);assert.equal(publicRows[0].id,paid.data.id);
 const s=sessionData(),created=await f.request('/experiences',{method:'POST',data:s}),data=enrollment(created.data.id);await f.request('/public/experiences/enroll',{method:'POST',data,withAuth:false});await f.request(`/experiences/${created.data.id}`,{method:'PATCH',data:{...s,status:'cancelled'}});
 assert.equal((await f.request('/public/experiences/ticket',{method:'POST',data:{code:data.code},withAuth:false})).data.status,'cancelled');assert.equal((await f.request('/experiences/checkin',{method:'POST',data:{code:data.code}})).response.status,409);
 await f.request('/users',{method:'POST',data:{name:'Recepção',email:'recepcao@example.test',role:'cashier',password:'senha-valida-para-teste'}});await f.login({email:'recepcao@example.test',password:'senha-valida-para-teste',open:false});
 assert.equal((await f.request('/experiences')).response.status,403);assert.equal((await f.request('/experiences',{method:'POST',data:sessionData()})).response.status,403);assert.equal((await f.request(`/experiences/${created.data.id}/registrations`)).response.status,403);
 assert.equal((await f.request('/experiences/checkin',{method:'POST',data:{code:data.code}})).response.status,409);
});

const expenseData=(overrides={})=>({id:crypto.randomUUID(),description:'Material para oficina',category:'materials',supplier:'Fornecedor de teste',reference:'DOC-01',notes:'Homologação',amount_cents:10050,competence_day:'2026-01-01',due_day:'2026-01-10',...overrides});
test('Despesas preservam centavos, idempotência, versões e auditoria; pagamento e cancelamento não duplicam efeitos',async()=>{
 const f=fixture();await f.login();const data=expenseData();assert.equal((await f.request('/finance/expenses',{method:'POST',data})).response.status,201);assert.equal((await f.request('/finance/expenses',{method:'POST',data})).data.replayed,true);
 assert.equal((await f.request('/finance/expenses',{method:'POST',data:{...data,amount_cents:11000}})).response.status,409);
 assert.equal((await f.request(`/finance/expenses/${data.id}`,{method:'PATCH',data:{...data,version:1,amount_cents:20075}})).response.status,200);assert.equal((await f.request(`/finance/expenses/${data.id}`,{method:'PATCH',data:{...data,version:1}})).response.status,409);
 const payment={version:2,payment_day:'2026-01-11',payment_method:'pix',payment_reference:'PIX-TEST',confirmed:true};const attempts=await Promise.all([f.request(`/finance/expenses/${data.id}/pay`,{method:'POST',data:payment}),f.request(`/finance/expenses/${data.id}/pay`,{method:'POST',data:payment})]);assert.ok(attempts.some(x=>x.response.status===200));assert.ok(attempts.every(x=>[200,409].includes(x.response.status)));
 assert.equal((await f.request(`/finance/expenses/${data.id}/pay`,{method:'POST',data:payment})).data.replayed,true);assert.equal(f.sqlite.prepare("SELECT count(*) n FROM audit_log WHERE action='expense.paid'").get().n,1);assert.equal(f.sqlite.prepare('SELECT amount_cents FROM expenses WHERE id=?').get(data.id).amount_cents,20075);
 assert.equal((await f.request(`/finance/expenses/${data.id}`,{method:'PATCH',data:{...data,version:3}})).response.status,409);assert.equal((await f.request(`/finance/expenses/${data.id}/cancel`,{method:'POST',data:{version:3,reason:'Não pode cancelar baixa'}})).response.status,409);
 const cancel=expenseData();await f.request('/finance/expenses',{method:'POST',data:cancel});const reason={version:1,reason:'Lançamento duplicado'};assert.equal((await f.request(`/finance/expenses/${cancel.id}/cancel`,{method:'POST',data:reason})).response.status,200);assert.equal((await f.request(`/finance/expenses/${cancel.id}/cancel`,{method:'POST',data:reason})).data.replayed,true);assert.equal(f.sqlite.prepare("SELECT count(*) n FROM audit_log WHERE action='expense.cancelled'").get().n,1);
});
test('Financeiro separa competência, pagamento e vencimento e exporta dias inclusivos sem somar canceladas',async()=>{
 const f=fixture();await f.login();const paid=expenseData({amount_cents:1010}),pending=expenseData({amount_cents:2020,competence_day:'2026-02-01',due_day:'2026-01-20'}),cancelled=expenseData({amount_cents:3030});for(const data of [paid,pending,cancelled])await f.request('/finance/expenses',{method:'POST',data});
 await f.request(`/finance/expenses/${paid.id}/pay`,{method:'POST',data:{version:1,payment_day:'2026-02-01',payment_method:'card',confirmed:true}});await f.request(`/finance/expenses/${cancelled.id}/cancel`,{method:'POST',data:{version:1,reason:'Cancelada para teste'}});
 const period=await f.request('/finance?from=2026-01-01&to=2026-01-31');assert.equal(period.data.summary.committed_cents,1010);assert.equal(period.data.summary.paid_cents,0);assert.equal(period.data.summary.payable_cents,2020);assert.equal(period.data.summary.overdue_cents,2020);assert.equal(period.data.expenses.length,2);
 const feb=await f.request('/finance?from=2026-02-01&to=2026-02-01&basis=paid');assert.equal(feb.data.summary.paid_cents,1010);assert.equal(feb.data.expenses.length,1);assert.equal(feb.data.summary.committed_cents,2020);
 const day=await f.request('/reports/despesas_competencia?from=2026-01-01&to=2026-01-01');assert.equal(day.data.rows.length,2);assert.ok(day.data.rows.some(x=>x.status==='cancelled'));const payments=await f.request('/reports/despesas_pagas?from=2026-02-01&to=2026-02-01');assert.equal(payments.data.rows.length,1);assert.equal(payments.data.rows[0].amount_cents,1010);
 assert.equal((await f.request('/finance?from=2026-02-31&to=2026-03-01')).response.status,400);assert.equal((await f.request('/finance?from=2026-02-01&to=2026-01-01')).response.status,400);
});
test('Despesas exigem acesso financeiro, valor inteiro e data válida; baixa futura ou não confirmada é bloqueada',async()=>{
 const f=fixture();await f.login();for(const overrides of [{amount_cents:1.5},{amount_cents:0},{due_day:'2026-02-30'},{category:'inexistente'}])assert.equal((await f.request('/finance/expenses',{method:'POST',data:expenseData(overrides)})).response.status,400);
 const data=expenseData();await f.request('/finance/expenses',{method:'POST',data});assert.equal((await f.request(`/finance/expenses/${data.id}/pay`,{method:'POST',data:{version:1,payment_day:'2099-01-01',payment_method:'pix',confirmed:true}})).response.status,400);assert.equal((await f.request(`/finance/expenses/${data.id}/pay`,{method:'POST',data:{version:1,payment_day:'2026-01-01',payment_method:'pix',confirmed:false}})).response.status,400);
 assert.equal((await f.request('/finance?from=2026-01-01&to=2026-01-31',{withAuth:false})).response.status,401);
 await f.request('/users',{method:'POST',data:{name:'Atendente financeiro teste',email:'finance-cashier@example.test',role:'cashier',password:'senha-valida-para-teste'}});await f.login({email:'finance-cashier@example.test',password:'senha-valida-para-teste',open:false});
 assert.equal((await f.request('/finance?from=2026-01-01&to=2026-01-31')).response.status,403);assert.equal((await f.request('/finance/expenses',{method:'POST',data:expenseData()})).response.status,403);assert.equal((await f.request(`/finance/expenses/${data.id}/pay`,{method:'POST',data:{version:1,payment_day:'2026-01-01',payment_method:'pix',confirmed:true}})).response.status,403);assert.equal((await f.request('/reports/despesas_pagas?from=2026-01-01&to=2026-01-31')).response.status,403);
});

function indicatorOnline(f,productId,overrides={}){
 const row={id:crypto.randomUUID(),mode:'live',status:'paid',quantity:3,created_at:'2026-01-03T02:59:59.999Z',...overrides};
 const items=JSON.stringify([{id:productId,name:'Produto histórico',sku:'INDICADOR',quantity:row.quantity,price_cents:2500,cost_cents:900}]);
 f.sqlite.prepare('INSERT INTO online_orders(id,token_hash,request_hash,customer_name,email,items_json,total_cents,status,mode,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(row.id,'test-token-'+row.id,'test-request','Teste','teste@example.test',items,row.quantity*2500,row.status,row.mode,'2026-02-01T00:00:00.000Z',row.created_at);
}
test('Indicadores somam canais válidos e despesas sem duplicação, preservando dias de Fortaleza e preços históricos',async()=>{
 const f=fixture();await f.login();const id=await f.product('INDICADOR',10);
 const sale=await f.request('/sales',{method:'POST',key:'ind-valid',data:f.saleData([[id,2]])});f.sqlite.prepare('UPDATE sales SET created_at=? WHERE id=?').run('2026-01-01T03:00:00.000Z',sale.data.id);
 const cancelled=await f.request('/sales',{method:'POST',key:'ind-cancel',data:f.saleData([[id,1]])});await f.request(`/sales/${cancelled.data.id}/cancel`,{method:'POST',data:{reason:'Cancelamento de homologação',items_returned:true}});f.sqlite.prepare('UPDATE sales SET created_at=? WHERE id=?').run('2026-01-02T03:00:00.000Z',cancelled.data.id);
 const outside=await f.request('/sales',{method:'POST',key:'ind-outside',data:f.saleData([[id,1]])});f.sqlite.prepare('UPDATE sales SET created_at=? WHERE id=?').run('2026-01-01T02:59:59.999Z',outside.data.id);
 indicatorOnline(f,id);indicatorOnline(f,id,{mode:'test',quantity:1});indicatorOnline(f,id,{status:'pending',quantity:1});indicatorOnline(f,id,{status:'review',quantity:1});indicatorOnline(f,id,{created_at:'2026-01-04T03:00:00.000Z',quantity:1});
 const a=expenseData({amount_cents:1010,due_day:'2026-01-03'}),b=expenseData({amount_cents:3030,competence_day:'2026-01-03',due_day:'2026-01-03'}),c=expenseData({amount_cents:2000}),d=expenseData({amount_cents:410,competence_day:'2025-12-31'});for(const data of [a,b,c,d])await f.request('/finance/expenses',{method:'POST',data});
 await f.request(`/finance/expenses/${c.id}/cancel`,{method:'POST',data:{version:1,reason:'Excluir dos indicadores'}});await f.request(`/finance/expenses/${d.id}/pay`,{method:'POST',data:{version:1,payment_day:'2026-01-02',payment_method:'pix',confirmed:true}});
 f.sqlite.prepare('UPDATE products SET price_cents=9900 WHERE id=?').run(id);
 const result=await f.request('/indicators?from=2026-01-01&to=2026-01-03');assert.equal(result.response.status,200);const data=result.data;
 assert.equal(data.sales.total_cents,12500);assert.equal(data.sales.orders,2);assert.equal(data.sales.average_cents,6250);assert.equal(data.sales.physical_cancelled,1);assert.equal(data.expenses.committed_cents,4040);assert.equal(data.expenses.paid_cents,410);assert.equal(data.expenses.payable_cents,4040);
 assert.equal(data.daily.length,3);assert.deepEqual(data.daily.map(d=>d.physical_cents),[5000,0,0]);assert.deepEqual(data.daily.map(d=>d.online_cents),[0,7500,0]);assert.deepEqual(data.daily.map(d=>d.expense_cents),[1010,0,3030]);assert.equal(data.top_products.length,1);assert.equal(data.top_products[0].quantity,5);assert.equal(data.top_products[0].revenue_cents,12500);assert.equal(data.by_category[0].total_cents,4040);
});
test('Ocupação usa capacidade ponderada e presença só de sessões encerradas, excluindo rascunhos e cancelamentos',async()=>{
 const f=fixture();await f.login();
 // These are historical read-only fixtures: their registrations were admitted before the sessions ended.
 const admission=f.sqlite.prepare("SELECT sql FROM sqlite_master WHERE name='experience_capacity'").get().sql;f.sqlite.exec('DROP TRIGGER experience_capacity');
 const base=Date.now(),at=n=>new Date(base+n*86400000).toISOString();
 const seed=(capacity,occupied,checked,offset,status='published',cancelled=0)=>{const id=crypto.randomUUID();f.sqlite.prepare('INSERT INTO experience_sessions(id,title,kind,location,starts_at,ends_at,capacity,price_cents,status) VALUES(?,?,?,?,?,?,?,?,?)').run(id,'Sessão de teste','workshop','Museu',at(offset),new Date(base+offset*86400000+3600000).toISOString(),capacity,0,status);for(let i=0;i<occupied+cancelled;i++)f.sqlite.prepare('INSERT INTO experience_registrations(id,session_id,name,email,token_hash,status) VALUES(?,?,?,?,?,?)').run(crypto.randomUUID(),id,'Pessoa '+i,i+'@test.local',crypto.randomUUID(),i>=occupied?'cancelled':i<checked?'checked_in':'issued');};
 seed(10,5,2,-3,'published',1);seed(2,2,1,-2,'closed');seed(8,1,0,2);seed(100,0,0,-1,'draft');seed(100,0,0,-1,'cancelled');f.sqlite.exec(admission);
 const from=new Date(base-5*86400000-10800000).toISOString().slice(0,10),to=new Date(base+5*86400000-10800000).toISOString().slice(0,10);const data=(await f.request(`/indicators?from=${from}&to=${to}`)).data;
 assert.equal(data.occupation.sessions,3);assert.equal(data.occupation.capacity,20);assert.equal(data.occupation.occupied,8);assert.equal(data.occupation.occupancy_percent,40);assert.equal(data.occupation.concluded_enrolled,7);assert.equal(data.occupation.concluded_checked_in,3);assert.equal(data.occupation.attendance_percent,42.9);assert.equal(data.occupation.cancelled_registrations,1);assert.equal(data.by_kind[0].occupancy_percent,40);assert.equal(data.sessions.length,3);
});
test('Indicadores tratam ausência de base, limitam período e protegem os dados por perfil',async()=>{
 const f=fixture();await f.login();const path='/indicators?from=2026-01-01&to=2026-01-01';const empty=(await f.request(path)).data;assert.equal(empty.sales.total_cents,0);assert.equal(empty.sales.average_cents,null);assert.equal(empty.occupation.occupancy_percent,null);assert.equal(empty.occupation.attendance_percent,null);assert.equal(empty.daily.length,1);assert.equal(empty.daily[0].expense_cents,0);
 for(const query of ['from=2026-02-30&to=2026-03-01','from=2026-01-02&to=2026-01-01','from=2025-01-01&to=2026-01-02'])assert.equal((await f.request('/indicators?'+query)).response.status,400);
 assert.equal((await f.request(path,{withAuth:false})).response.status,401);
 await f.request('/users',{method:'POST',data:{name:'Gestor indicadores',email:'manager-ind@example.test',role:'manager',password:'senha-valida-para-teste'}});await f.login({email:'manager-ind@example.test',password:'senha-valida-para-teste',open:false});assert.equal((await f.request(path)).response.status,200);
 await f.login({open:false});await f.request('/users',{method:'POST',data:{name:'Atendente indicadores',email:'cashier-ind@example.test',role:'cashier',password:'senha-valida-para-teste'}});await f.login({email:'cashier-ind@example.test',password:'senha-valida-para-teste',open:false});assert.equal((await f.request(path)).response.status,403);
});

test('Produto pode nascer inativo com foto e a imagem fica disponível apenas para a equipe',async()=>{
 const f=fixture();const user=await f.login();const objects=new Map();f.env.FILES={async put(key,bytes,options){objects.set(key,{body:bytes,httpMetadata:options.httpMetadata});},async get(key){return objects.get(key)||null;},async delete(key){objects.delete(key);}};
 const created=await f.request('/products',{method:'POST',data:{name:'Produto com foto',sku:'TEST-PHOTO',category:'Homologação',price_cents:2500,cost_cents:1000,initial_stock:0,min_stock:0,active:0}});assert.equal(created.response.status,201);const id=created.data.id;
 const upload=async(file)=>{const body=new FormData();body.set('file',file);return worker.fetch(new Request(origin+`/api/products/${id}/image`,{method:'POST',headers:{Origin:origin,Cookie:user.cookie},body}),f.env);};
 assert.equal((await upload(new File(['invalid'],'invalid.svg',{type:'image/svg+xml'}))).status,400);assert.equal(objects.size,0);
 const bytes=new Uint8Array([137,80,78,71,13,10,26,10]);const response=await upload(new File([bytes],'photo.png',{type:'image/png'}));assert.equal(response.status,200);const {key}=await response.json();assert.equal(f.sqlite.prepare('SELECT image_key FROM products WHERE id=?').get(id).image_key,key);assert.equal(f.sqlite.prepare('SELECT active FROM products WHERE id=?').get(id).active,0);assert.equal((await f.request('/public/products',{withAuth:false})).data.length,0);
 const image=await worker.fetch(new Request(origin+'/api/files/'+key,{headers:{Cookie:user.cookie}}),f.env);assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');assert.deepEqual(new Uint8Array(await image.arrayBuffer()),bytes);assert.equal((await worker.fetch(new Request(origin+'/api/files/'+key),f.env)).status,401);
});

test('Relatório final: valida agendamento, grava regras e entrega no atendimento',async()=>{
 const f=fixture();try{
 const date=new Date();date.setUTCDate(date.getUTCDate()+10);const future=date.toISOString().slice(0,10);
 const payload={kind:'quote',name:'Responsável teste',email:'teste@example.org',message:'Visita escolar',visit:{offer:'private',participants:40,institution:'Escola teste',date:future,time:'10:00'}};
 let result=await f.request('/public/requests',{method:'POST',withAuth:false,data:payload});assert.equal(result.response.status,201);
 const row=f.sqlite.prepare('SELECT * FROM commercial_requests WHERE id=?').get(result.data.id);assert.match(row.message,/AGENDAMENTO SOLICITADO/);assert.match(row.message,/400.00/);assert.match(row.message,/40/);
 for(const patch of [{participants:41},{participants:9},{date:new Date().toISOString().slice(0,10)},{date:'2027-02-30'},{time:'29:00'},{offer:'inventada'}]){
 result=await f.request('/public/requests',{method:'POST',withAuth:false,data:{...payload,visit:{...payload.visit,...patch}}});assert.equal(result.response.status,400);
 }
 result=await f.request('/public/requests',{method:'POST',withAuth:false,data:{kind:'purchase',name:'Cliente teste',email:'teste@example.org',message:'Entrega',fulfillment:'delivery',delivery_address:'Rua teste, Recife'}});assert.equal(result.response.status,201);assert.match(f.sqlite.prepare('SELECT message FROM commercial_requests WHERE id=?').get(result.data.id).message,/ENTREGA SOLICITADA/);
 result=await f.request('/public/requests',{method:'POST',withAuth:false,data:{kind:'purchase',name:'Teste',email:'teste@example.org',message:'Entrega',fulfillment:'delivery'}});assert.equal(result.response.status,400);
 result=await f.request('/team-planned',{withAuth:false});assert.equal(result.response.status,401);
 await f.login({open:false});result=await f.request('/team-planned');assert.equal(result.data.length,3);assert.equal(result.data[0].email,'roberta.richard@unicap.br');
 }finally{f.sqlite.close();}
});
