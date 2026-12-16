import {managementDashboard} from './management-dashboard';
import {cashPage,usersPage,permittedPages,changePassword,type TeamUser} from './operations';
import './style.css';
import './museum.css';
import './operations.css';
import type { Product, Sale, Dashboard } from '../shared';
import { mountSpecimen, specimenMarkup } from './specimen';
import { museumExperience } from './portal';
import {importsPage,reportsPage} from './data-tools';
import {onlineOrdersPage} from './checkout';
import {experiencesPage,checkinPage} from './experiences';
import {financePage} from './finance';
import {indicatorsPage} from './indicators';
import './spacing.css';

const root = document.querySelector<HTMLDivElement>('#app')!;
const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const date = (value: string) => new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' });
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const payments: Record<string, string> = { cash: 'Dinheiro', pix_external: 'Pix externo', credit_external: 'Crédito na maquininha', debit_external: 'Débito na maquininha' };
const pages: Record<string, [string, string]> = {
  overview: ['Visão geral', 'O dia do museu, em uma visão.'],
  users: ['Usuários', 'Acessos individuais e permissões da equipe.'],
  cash: ['Caixa', 'Abertura, movimentações e fechamento por responsável.'],
  pos: ['Ponto de venda', 'Uma experiência simples, do catálogo ao atendimento.'],
  products: ['Catálogo', 'Produtos que levam o museu para além da visita.'],
  inventory: ['Estoque', 'Disponibilidade e histórico em um só lugar.'],
  imports: ['Importar catálogo', 'Planilhas com prévia, validação e estoque preservado.'],
  experiences: ['Agenda e experiências', 'Atividades, capacidade e inscrições do museu.'],
  checkin: ['Entrada de visitantes', 'Valide o ingresso e registre uma única entrada.'],
  orders: ['Pedidos online', 'Pagamentos e retiradas da loja do museu.'],
  indicators: ['Dashboard', 'Vendas, despesas e ocupação em uma visão.'],
  finance: ['Financeiro e despesas', 'Gastos, vencimentos e pagamentos registrados.'],
  reports: ['Relatórios', 'Exportações em Excel e CSV para acompanhar a operação.'],
  sales: ['Vendas', 'Acompanhe os atendimentos e seus registros.'],
  requests: ['Solicitações', 'Pedidos de orçamento e interesse de compra recebidos pelo site.'],
  roadmap: ['Próximas entregas', 'Todo o ecossistema, construído por etapas.'],
};
const icons: Record<string, string> = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  pos: '<path d="M3 4h2l3 12h10l3-9H6M9 21h.01M18 21h.01"/>',
  products: '<path d="m12 3 9 5-9 5-9-5 9-5ZM3 8v9l9 5 9-5V8M12 13v9M7 5.8l9 5"/>',
  inventory: '<path d="M3 9h18v12H3zM2 3h20v6H2zM9 13h6"/>',
  sales: '<path d="M6 3h12v19l-3-2-3 2-3-2-3 2V3ZM9 7h6M9 11h6M9 15h3"/>',
  roadmap: '<path d="M5 3v18M5 5h10l4 4-4 4H5"/>',
};
const icon = (key: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[key] || icons.products}</svg>`;
let demoMode=false;
let email = '';
let sessionUser:TeamUser|null=null;
let activeCash=false;
let page = 'overview';
let products: Product[] = [];
let sales: Sale[] = [];
let cart: { product: Product; quantity: number }[] = [];
let search = '';
let busy = false;
let disposeSpecimen = () => {};
type PendingSale = { actor?:string; key: string; body: { payment_method: string; items: { product_id: string; quantity: number; expected_price_cents: number }[] } };
let pending: PendingSale | null = null;
try { pending = JSON.parse(sessionStorage.getItem('pending-sale') || 'null'); } catch { sessionStorage.removeItem('pending-sale'); }

class HttpError extends Error { constructor(message: string, public status: number) { super(message); } }
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api${path}`, { ...init, headers });
  const data = await response.json() as T & { error?: string };
  if (!response.ok) {
    if (response.status === 401 && path !== '/login') { email = ''; login(); }
    throw new HttpError(data.error || 'Não foi possível concluir a operação.', response.status);
  }
  return data;
}
function toast(message: string, error = false) {
  document.querySelector('.toast')?.remove();
  const element = document.createElement('div');
  element.className = `toast ${error ? 'error' : ''}`;
  element.setAttribute('role', error ? 'alert' : 'status');
  element.textContent = message;
  document.body.append(element);
  setTimeout(() => element.remove(), 6500);
}
const empty = (title: string, description: string, action = '') => `<div class="empty">${icon('products')}<h3>${title}</h3><p>${description}</p>${action}</div>`;
function login() {
  disposeSpecimen();
  root.innerHTML = `<main class="login museum-login">
    <section class="login-story">
      <header class="museum-masthead"><a href="https://portal.unicap.br/" target="_blank" rel="noopener noreferrer" class="institution-name">UNIVERSIDADE CATÓLICA<br>DE PERNAMBUCO <span>↗</span></a><span class="masthead-location">RECIFE, BRASIL</span></header>
      <div class="museum-title"><span class="eyebrow light">ARQUEOLOGIA & CIÊNCIAS NATURAIS</span><h1>Museu<span>Unicap<span class="title-period">.</span></span></h1><p>O passado inspira.<br>O conhecimento transforma.</p></div>
      <div class="login-specimen">${specimenMarkup()}</div>
      <div class="museum-index" aria-hidden="true"><span>MEMÓRIA</span><span>CIÊNCIA</span><span>DESCOBERTA</span><span>01 — 03</span></div>
    </section>
    <section class="login-form">
      <div class="login-topline"><span>ECOSSISTEMA DO MUSEU</span><span class="access-label"><span></span> ACESSO DA EQUIPE</span></div>
      <div class="login-card"><a class="login-home-link" href="/">← Voltar ao site</a><span class="section-index">01 / ESPAÇO DE GESTÃO</span><h2>Cuidar do presente.<br><em>Preservar histórias.</em></h2><p>Um só espaço para conectar a operação,<br>as experiências e as pessoas do museu.</p>
        <form id="login-form"><label>E-mail institucional<input name="email" type="email" autocomplete="username" required placeholder="seu@email.com" /></label><label>Senha<input name="password" type="password" autocomplete="current-password" required placeholder="Informe sua senha" /></label><p id="login-error" role="alert" class="form-error"></p><button class="primary wide" type="submit">Acessar o museu <span>↗</span></button></form>
        <div class="login-note"><span class="note-symbol">↳</span><span>Área restrita à equipe autorizada.<br>Precisa de acesso? Consulte a administração do museu.</span></div>
      </div>
      <footer class="login-footer"><span>ENSINO, PESQUISA E EXTENSÃO.</span><a href="https://portal.unicap.br/" target="_blank" rel="noopener noreferrer">Conheça a Católica ↗</a></footer>
    </section>
  </main>`;
  disposeSpecimen = mountSpecimen(root);
  document.querySelector<HTMLFormElement>('#login-form')!.onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const button = form.querySelector('button')!;
    button.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(form));
      const user = await api<TeamUser>('/login', { method: 'POST', body: JSON.stringify(data) });
      email = user.email; sessionUser=user; if(pending?.actor&&pending.actor!==email){pending=null;cart=[];sessionStorage.removeItem('pending-sale');} await navigate(user.role==='cashier'?'pos':pending?'pos':'overview');
    } catch (error) { document.querySelector('#login-error')!.textContent = (error as Error).message; }
    finally { button.disabled = false; }
  };
}
function shell() {
  disposeSpecimen();
  const [title, subtitle] = pages[page];
  root.innerHTML = `<div class="layout"><aside class="sidebar"><a class="brand" href="#overview" aria-label="Museu Unicap, visão geral"><span class="brand-mark">m<span>u.</span></span><span>Museu<br>Unicap<small>CATÓLICA DE PERNAMBUCO</small></span></a><div class="nav-caption">GESTÃO DO MUSEU <span>01</span></div><nav aria-label="Navegação principal">${Object.entries(pages).filter(([key])=>key!=='finance'&&permittedPages(sessionUser?.role||'cashier').includes(key)).map(([key, [label]], i) => `<button data-nav="${key}" class="nav-item ${page === key ? 'active' : ''}" ${page === key ? 'aria-current="page"' : ''}>${icon(key)}<span class="nav-label">${label}</span><span class="nav-index" aria-hidden="true">0${i + 1}</span></button>`).join('')}</nav><div class="sidebar-bottom"><div class="sidebar-seal">MEMÓRIA.<br>CIÊNCIA.<br>FUTURO.</div><span class="status-dot"></span> Espaço de operação<small>ARQUEOLOGIA & CIÊNCIAS NATURAIS</small></div></aside><div class="workspace"><header class="topbar"><span><b>CATÓLICA</b> <span class="topbar-divider">/</span> Ecossistema do museu</span><div class="user"><span class="avatar">${esc(email[0]?.toUpperCase())}</span><button id="my-password" class="text-button user-email" aria-label="Alterar minha senha">${esc(sessionUser?.name||email)} · ${sessionUser?.role==='admin'?'Administrador':sessionUser?.role==='manager'?'Gestor':'Atendente'}</button><button id="logout" class="text-button">Sair ↗</button></div></header><main><div class="page-heading"><div><div class="breadcrumb">ESPAÇO DE GESTÃO <span>/ ${esc(title.toUpperCase())}</span></div><h1>${title}<span class="heading-period">.</span></h1><p>${subtitle}</p></div><span class="date-pill">${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: 'long' })}</span></div><div id="content" aria-live="polite"><div class="loading">Carregando dados…</div></div></main><footer>Preservar histórias. Conectar pessoas. <span>MUSEU UNICAP © 2026</span></footer></div></div>`;
  root.querySelector('#my-password')?.addEventListener('click',()=>changePassword(api,toast,()=>{sessionUser=null;email='';login();}));
  root.querySelector('.brand')!.addEventListener('click', event => { event.preventDefault(); void navigate(sessionUser?.role==='cashier'?'pos':'overview'); });
  root.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach(button => button.onclick = () => { void navigate(button.dataset.nav!); });
  document.querySelector('#logout')!.addEventListener('click', async () => {
    try { await api('/logout', { method: 'POST' }); cart = []; email = ''; login(); }
    catch (error) { toast((error as Error).message, true); }
  });
}
async function navigate(next: string) {
  if (busy) return;
  page = next; search = ''; shell();
  const content = document.querySelector('#content')!;
  try {
    if(page==='users'){await usersPage(content,api,toast);return;}
    if(page==='cash'){await cashPage(content,api,toast);return;}
    if(page==='imports'){importsPage(content,api);return;}
    if(page==='experiences'){await experiencesPage(content,api);return;}
    if(page==='checkin'){checkinPage(content,api);return;}
    if(page==='orders'){await onlineOrdersPage(content,api);return;}
    if(page==='indicators'){await managementDashboard(content,api);return;}
    if(page==='finance'){await managementDashboard(content,api);return;}
    if(page==='reports'){reportsPage(content,api);return;}
    if (page === 'overview') { overview(await api<Dashboard>('/dashboard')); return; }
    if (page === 'roadmap') { roadmap(); return; }
    if (page === 'requests') {
      const rows=await api<{id:string;kind:string;name:string;email:string;message:string;items:string;created_at:string}[]>('/requests');
      content.innerHTML=`<section class="panel"><div class="panel-heading"><h2>Atendimento comercial</h2><span>Até 100 solicitações recentes</span></div>${rows.length?`<div class="table-scroll"><table><thead><tr><th>Contato</th><th>Solicitação</th><th>Itens</th><th>Data</th></tr></thead><tbody>${rows.map(r=>`<tr><td><b>${esc(r.name)}</b><small>${esc(r.email)}</small></td><td><b>${r.message.startsWith('AGENDAMENTO SOLICITADO')?'Agendamento':r.kind==='quote'?'Orçamento':'Interesse de compra'}</b><p>${esc(r.message)}</p></td><td>${esc(JSON.parse(r.items).map((i:{quantity:number;name:string})=>`${i.quantity} × ${i.name}`).join(', ')||'Consulta geral')}</td><td>${date(r.created_at)}</td></tr>`).join('')}</tbody></table></div>`:empty('Nenhuma solicitação recebida','Os orçamentos e interesses de compra do site aparecerão aqui.')}</section>`;return;
    }
    if (page === 'sales') { sales = await api<Sale[]>('/sales'); salesPage(); return; }
    products = await api<Product[]>('/products');
    if (page === 'pos') {
      activeCash=!!await api('/cash/current');
      if (pending) cart = pending.body.items.map(i => ({ product: products.find(p => p.id === i.product_id) || {
        id: i.product_id, name: 'Produto da venda em confirmação', price_cents: i.expected_price_cents,
      } as Product, quantity: i.quantity }));
      else cart = cart.map(item => ({ ...item, product: products.find(p => p.id === item.product.id) || item.product }));
      pos();
    } else if (page === 'inventory') {
      inventory(await api<Movement[]>('/movements'));
    } else catalogue();
  } catch (error) { if (email) content.innerHTML = empty('Não foi possível carregar', esc((error as Error).message), '<button class="secondary" id="reload">Tentar novamente</button>'); document.querySelector('#reload')?.addEventListener('click', () => { void navigate(page); }); }
}
function overview(data: Dashboard) {
  document.querySelector('#content')!.innerHTML = `${!demoMode?'<aside class="demo-access"><div><b>Quer visualizar o museu com seis meses de operação?</b><p>Abra a simulação preenchida: vendas, caixa, despesas, pedidos e visitantes.</p></div><a class="primary" href="https://museu-unicap-demonstracao.museu-unicap-ecossistema.workers.dev/gestao">Abrir demonstração completa ↗</a></aside>':''}<section class="welcome museum-welcome"><div class="welcome-copy"><span class="eyebrow light">CONHECIMENTO EM MOVIMENTO / 001</span><h2>O museu vive<br>em cada <em>encontro.</em></h2><p>Da primeira descoberta à memória que fica.<br>Conecte a operação a novas experiências.</p><button class="cream" id="start-sale">Iniciar uma venda <span>↗</span></button></div><div class="welcome-specimen">${specimenMarkup(true)}</div></section><div class="section-title"><h2><span class="section-number">01 /</span> ${demoMode?'Dia simulado · 29/11/2026':'Hoje no museu'}</h2><span>Horário de Fortaleza · pagamentos registrados pela equipe</span></div><section class="metrics">${[
    ['Vendas do dia', money(data.revenue_cents), 'Total das vendas não canceladas', 'sales'],
    ['Atendimentos', String(data.sales_count).padStart(2, '0'), 'Vendas registradas hoje', 'pos'],
    ['Ticket médio', money(data.average_cents), 'Valor médio por venda', 'overview'],
    ['Atenção ao estoque', String(data.low_stock_count).padStart(2, '0'), 'Produtos no mínimo ou abaixo', 'inventory'],
  ].map(([label, value, note, key]) => `<article class="metric"><div>${label}${icon(key)}</div><strong>${value}</strong><small>${note}</small></article>`).join('')}</section><section class="dashboard-grid"><article class="panel"><div class="panel-heading"><h2>Últimas vendas</h2><button class="text-button" id="all-sales">Ver todas →</button></div>${data.recent_sales.length ? saleTable(data.recent_sales, false) : empty('Seu primeiro atendimento começa aqui', 'As vendas aparecerão neste espaço assim que forem registradas.')}</article><article class="panel"><div class="panel-heading"><h2>Estoque para acompanhar</h2><span class="badge amber">${data.low_stock_count} itens</span></div>${data.low_stock.length ? `<div class="stock-list">${data.low_stock.map(p => `<div><span class="mini-product">${icon('products')}</span><span><b>${esc(p.name)}</b><small>${esc(p.sku)}</small></span><strong class="${p.stock === 0 ? 'danger' : ''}">${p.stock}<small>unidades</small></strong></div>`).join('')}</div>` : empty('Tudo em ordem', data.products_count ? 'Os produtos estão acima do estoque mínimo.' : 'Cadastre o catálogo para começar a acompanhar o estoque.')}</article></section>`;
  document.querySelector('#start-sale')!.addEventListener('click', () => { void navigate('pos'); });
  document.querySelector('#all-sales')!.addEventListener('click', () => { void navigate('sales'); });
  disposeSpecimen = mountSpecimen(root);
}
const image = (product: Product) => product.image_key ? `<img src="/api/files/${esc(product.image_key)}" alt="" loading="lazy" />` : icon('products');
function catalogue() {
  document.querySelector('#content')!.innerHTML = `<div class="toolbar"><label class="search"><span>⌕</span><input id="search" placeholder="Buscar por nome, código ou categoria" aria-label="Buscar produtos" /></label><button class="primary" id="new-product">+ Novo produto</button></div><section class="panel"><div class="panel-heading"><h2>Produtos do museu <span class="count">${products.length}</span></h2><span>Catálogo compartilhado com o PDV</span></div><div id="product-list"></div></section>`;
  const render = () => {
    const filtered = products.filter(p => `${p.name} ${p.sku} ${p.category}`.toLocaleLowerCase().includes(search));
    document.querySelector('#product-list')!.innerHTML = !filtered.length ? empty(products.length ? 'Nenhum produto encontrado' : 'Vamos montar o catálogo?', products.length ? 'Tente outro nome, código ou categoria.' : 'Adicione o primeiro produto, seu preço e o estoque inicial.') : `<div class="table-scroll"><table><thead><tr><th>Produto</th><th>Categoria</th><th>Preço</th><th>Estoque</th><th>Situação</th><th><span class="sr-only">Ações</span></th></tr></thead><tbody>${filtered.map(p => `<tr><td><div class="product-cell"><span class="product-thumb">${image(p)}</span><span><b>${esc(p.name)}</b><small>${esc(p.sku)}</small></span></div></td><td>${esc(p.category)}</td><td>${money(p.price_cents)}</td><td><span class="${p.stock <= p.min_stock ? 'stock-warning' : ''}">${p.stock} un.</span></td><td><span class="badge ${p.active ? 'green' : 'neutral'}">${p.active ? 'Ativo' : 'Inativo'}</span></td><td><button class="secondary small" data-edit="${p.id}">Editar</button></td></tr>`).join('')}</tbody></table></div>`;
    document.querySelectorAll<HTMLButtonElement>('[data-edit]').forEach(button => button.onclick = () => productForm(products.find(p => p.id === button.dataset.edit)!));
  };
  render();
  document.querySelector<HTMLInputElement>('#search')!.oninput = event => { search = (event.target as HTMLInputElement).value.toLocaleLowerCase(); render(); };
  document.querySelector('#new-product')!.addEventListener('click', () => productForm());
}
function modal(title: string, content: string) {
  document.querySelector('dialog')?.remove();
  const dialog = document.createElement('dialog');
  dialog.innerHTML = `<div class="modal-heading"><h2>${title}</h2><button class="close" aria-label="Fechar">×</button></div>${content}`;
  document.body.append(dialog);
  dialog.querySelector('.close')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  return dialog;
}
function productForm(product?: Product) {
  const dialog = modal(product ? 'Editar produto' : 'Novo produto', `<form id="product-form"><div class="form-grid"><label class="span-2">Nome do produto<input name="name" required maxlength="160" value="${esc(product?.name)}" placeholder="Ex.: Réplica de fóssil" /></label><label>Código do produto<input name="sku" required maxlength="64" value="${esc(product?.sku)}" ${product ? 'readonly' : ''} placeholder="Ex.: REP-001" /></label><label>Categoria<input name="category" required maxlength="80" value="${esc(product?.category || 'Réplicas')}" list="categories" /><datalist id="categories"><option>Réplicas</option><option>Vestuário e acessórios</option><option>Papelaria</option><option>Publicações</option><option>Kits científicos</option></datalist></label><label>Preço de venda (R$)<input name="price" type="number" min="0" max="1000000" step="0.01" required value="${((product?.price_cents || 0) / 100).toFixed(2)}" /></label><label>Custo unitário (R$)<input name="cost" type="number" min="0" max="1000000" step="0.01" required value="${((product?.cost_cents || 0) / 100).toFixed(2)}" /></label>${!product ? '<label>Estoque inicial<input name="stock" type="number" min="0" max="999999" step="1" required value="0" /></label>' : ''}<label>Situação<select name="active"><option value="1" ${!product || product.active ? 'selected' : ''}>Ativo</option><option value="0" ${product && !product.active ? 'selected' : ''}>Inativo</option></select></label><label>Estoque mínimo<input name="minimum" type="number" min="0" max="999999" step="1" required value="${product?.min_stock ?? 3}" /></label><label class="span-2">Descrição<textarea name="description" maxlength="3000" rows="3">${esc(product?.description)}</textarea></label><label class="span-2">Foto do produto <span class="optional">opcional · PNG, JPEG ou WebP · até 5 MB</span><input name="image" type="file" accept="image/png,image/jpeg,image/webp" /></label><div class="span-2 product-photo-preview" aria-live="polite"><img alt="Prévia da foto do produto" hidden /><p class="hint">Escolha uma foto para conferir a prévia antes de salvar.</p></div></div><p class="form-error" role="alert"></p><div class="modal-footer"><button class="primary" type="submit">${product ? 'Salvar alterações' : 'Cadastrar produto'}</button></div></form>`);
  const photoInput=dialog.querySelector<HTMLInputElement>('[name=image]')!,preview=dialog.querySelector<HTMLImageElement>('.product-photo-preview img')!,photoHint=dialog.querySelector('.product-photo-preview p')!;let photoUrl='';
  if(product?.image_key){preview.src='/api/files/'+product.image_key;preview.hidden=false;photoHint.textContent='Foto atual. Escolha outro arquivo para substituir.';}
  photoInput.onchange=()=>{if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl='';const file=photoInput.files?.[0];preview.hidden=true;if(!file){photoHint.textContent='Nenhuma nova foto selecionada.';return;}if(file.size>5000000||!['image/png','image/jpeg','image/webp'].includes(file.type)){photoInput.value='';photoHint.textContent='Use PNG, JPEG ou WebP de até 5 MB.';return;}photoUrl=URL.createObjectURL(file);preview.src=photoUrl;preview.hidden=false;photoHint.textContent=file.name+' · '+(file.size/1024).toFixed(0)+' KB';};
  dialog.addEventListener('close',()=>{if(photoUrl)URL.revokeObjectURL(photoUrl);},{once:true});
  dialog.querySelector<HTMLFormElement>('form')!.onsubmit = async event => {
    event.preventDefault(); const form = event.currentTarget as HTMLFormElement;
    const button = form.querySelector<HTMLButtonElement>('[type=submit]')!; button.disabled = true;
    const values = new FormData(form);
    const file = values.get('image') as File;
    if (file?.size > 5_000_000) { form.querySelector('.form-error')!.textContent = 'Use uma imagem de até 5 MB.'; button.disabled = false; return; }
    let saved = false;
    try {
      const data = { name: values.get('name'), sku: values.get('sku'), category: values.get('category'), description: values.get('description'),
        price_cents: Math.round(Number(values.get('price')) * 100), cost_cents: Math.round(Number(values.get('cost')) * 100),
        initial_stock: Number(values.get('stock') || 0), min_stock: Number(values.get('minimum')), active: Number(values.get('active') ?? 1) };
      const result = await api<{ id: string }>(product ? `/products/${product.id}` : '/products', { method: product ? 'PATCH' : 'POST', body: JSON.stringify(data) });
      saved = true;
      if (file?.size) { const upload = new FormData(); upload.set('file', file); await api(`/products/${product?.id || result.id}/image`, { method: 'POST', body: upload }); }
      dialog.close(); toast(product ? 'Produto atualizado.' : 'Produto cadastrado.'); await navigate(page);
    } catch (error) {
      if (saved) { dialog.close(); toast(`Produto salvo. A foto não foi enviada: ${(error as Error).message}`, true); await navigate(page); }
      else form.querySelector('.form-error')!.textContent = (error as Error).message;
    } finally { button.disabled = false; }
  };
}
interface Movement { id: string; product_name: string; sku: string; delta: number; kind: string; reason: string; actor: string; created_at: string }
function inventory(movements: Movement[]) {
  document.querySelector('#content')!.innerHTML = `<div class="toolbar"><p class="muted">Cada entrada e saída preserva seu motivo e responsável.</p><button class="primary" id="stock-entry">+ Movimentar estoque</button></div><section class="panel"><div class="panel-heading"><h2>Últimas movimentações</h2><span>Até 100 registros recentes</span></div>${movements.length ? `<div class="table-scroll"><table><thead><tr><th>Produto</th><th>Movimento</th><th>Motivo</th><th>Responsável</th><th>Data</th></tr></thead><tbody>${movements.map(m => `<tr><td><b>${esc(m.product_name)}</b><small>${esc(m.sku)}</small></td><td><span class="badge ${m.delta > 0 ? 'green' : 'amber'}">${m.delta > 0 ? '+' : ''}${m.delta} un.</span></td><td>${esc(m.reason)}</td><td>${esc(m.actor)}</td><td class="nowrap">${date(m.created_at)}</td></tr>`).join('')}</tbody></table></div>` : empty('Estoque com histórico', 'As entradas, ajustes e vendas serão registrados aqui.')}</section>`;
  document.querySelector('#stock-entry')!.addEventListener('click', () => {
    if (!products.length) { toast('Cadastre um produto antes de movimentar o estoque.', true); return; }
    const dialog = modal('Movimentar estoque', `<form><label>Produto<select name="product">${products.map(p => `<option value="${p.id}">${esc(p.name)} · ${p.stock} un.</option>`).join('')}</select></label><label>Quantidade<input type="number" name="delta" required step="1" min="-999999" max="999999" placeholder="Ex.: 10 para entrada ou -2 para ajuste" /></label><label>Motivo<textarea name="reason" required minlength="3" maxlength="300" rows="3" placeholder="Ex.: Recebimento de novas réplicas" /></label><p class="form-error" role="alert"></p><div class="modal-footer"><button class="primary" type="submit">Registrar movimentação</button></div></form>`);
    dialog.querySelector('form')!.onsubmit = async event => {
      event.preventDefault(); const form = event.currentTarget as HTMLFormElement;
      const button = form.querySelector('button')!; button.disabled = true;
      try { const values = new FormData(form); await api(`/products/${values.get('product')}/stock`, { method: 'POST', body: JSON.stringify({ delta: Number(values.get('delta')), reason: values.get('reason') }) }); dialog.close(); toast('Estoque atualizado.'); await navigate('inventory'); }
      catch (error) { form.querySelector('.form-error')!.textContent = (error as Error).message; }
      finally { button.disabled = false; }
    };
  });
}
function pos() {
  document.querySelector('#content')!.innerHTML = `<div class="cash-pos-status ${activeCash?'is-open':'is-closed'}"><span>${activeCash?'Seu caixa está aberto. As vendas serão vinculadas a ele.':'Abra seu caixa antes de concluir vendas.'}</span><button class="secondary small" id="manage-cash">${activeCash?'Ver caixa':'Abrir caixa'} ↗</button></div><div class="pos-grid"><section><label class="search"><span>⌕</span><input id="pos-search" placeholder="Buscar um produto pelo nome ou código" aria-label="Buscar no PDV" /></label><div id="pos-products" class="product-grid"></div></section><aside class="panel cart"><div class="panel-heading"><h2>Venda atual</h2><span class="badge neutral">Balcão</span></div><div id="cart"></div></aside></div>`;
  document.querySelector('#manage-cash')?.addEventListener('click',()=>{void navigate('cash');});
  const renderProducts = () => {
    const filtered = products.filter(p => p.active && `${p.name} ${p.sku} ${p.category}`.toLocaleLowerCase().includes(search));
    document.querySelector('#pos-products')!.innerHTML = filtered.length ? filtered.map(p => `<button class="product-card" data-add="${p.id}" ${!p.stock || pending ? 'disabled' : ''}><span class="product-art">${image(p)}<span class="badge ${p.stock ? 'neutral' : 'amber'}">${p.stock ? `${p.stock} disponíveis` : 'Sem estoque'}</span></span><span class="product-category">${esc(p.category)}</span><b>${esc(p.name)}</b><small>${esc(p.sku)}</small><span class="product-price">${money(p.price_cents)}<span>+</span></span></button>`).join('') : empty('Nenhum produto disponível', 'Cadastre produtos ativos no catálogo para iniciar o atendimento.');
    document.querySelectorAll<HTMLButtonElement>('[data-add]').forEach(button => button.onclick = () => {
      if (pending || busy) return;
      const product = products.find(p => p.id === button.dataset.add)!;
      const item = cart.find(i => i.product.id === product.id);
      if ((item?.quantity || 0) >= product.stock) { toast('A quantidade disponível já foi adicionada.', true); return; }
      if (item) item.quantity++; else cart.push({ product, quantity: 1 });
      renderCart();
    });
  };
  renderProducts(); renderCart();
  document.querySelector<HTMLInputElement>('#pos-search')!.oninput = event => { search = (event.target as HTMLInputElement).value.toLocaleLowerCase(); renderProducts(); };
}
function renderCart() {
  document.querySelector('#cart')!.innerHTML = `${pending ? '<p class="pending-note">Há uma venda aguardando confirmação. Use o botão abaixo para consultar ou repetir com segurança a mesma solicitação.</p>' : ''}${cart.length ? `<div class="cart-items">${cart.map(item => `<div class="cart-item"><div><b>${esc(item.product.name)}</b><small>${money(item.product.price_cents)} por unidade</small><div class="quantity"><button data-quantity="${item.product.id}" data-step="-1" aria-label="Diminuir ${esc(item.product.name)}" ${pending ? 'disabled' : ''}>−</button><span>${item.quantity}</span><button data-quantity="${item.product.id}" data-step="1" aria-label="Aumentar ${esc(item.product.name)}" ${pending ? 'disabled' : ''}>+</button></div></div><strong>${money(item.quantity * item.product.price_cents)}</strong></div>`).join('')}</div><div class="cart-bottom"><div class="cart-total"><span>Total</span><strong>${money(cart.reduce((sum, i) => sum + i.product.price_cents * i.quantity, 0))}</strong></div><label>Forma de pagamento<select id="payment" ${pending ? 'disabled' : ''}>${Object.entries(payments).map(([key, label]) => `<option value="${key}" ${pending?.body.payment_method === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label class="checkbox"><input type="checkbox" id="paid" ${pending ? 'checked disabled' : ''} /> Confirmo que o pagamento foi recebido.</label><p class="hint">Nesta etapa, pagamentos são conferidos pela equipe. O gateway automático será integrado em uma próxima entrega.</p><button class="primary wide" id="complete-sale">${pending ? 'Verificar e concluir venda' : 'Concluir venda'} <span>→</span></button></div>` : empty('Pronto para atender', 'Selecione os produtos ao lado para montar a venda.')}`;
  document.querySelectorAll<HTMLButtonElement>('[data-quantity]').forEach(button => button.onclick = () => {
    if (pending || busy) return;
    const item = cart.find(i => i.product.id === button.dataset.quantity)!;
    const next = item.quantity + Number(button.dataset.step);
    if (next > item.product.stock) { toast('Estoque insuficiente.', true); return; }
    item.quantity = next; cart = cart.filter(i => i.quantity > 0); renderCart();
  });
  document.querySelector('#complete-sale')?.addEventListener('click', async () => {
    if (busy) return;
    if(!activeCash&&!pending){toast('Abra seu caixa antes de registrar a venda.',true);return;}
    if (!document.querySelector<HTMLInputElement>('#paid')!.checked) { toast('Confirme o recebimento do pagamento antes de concluir.', true); return; }
    if (!pending) {
      pending = { actor:email, key: crypto.randomUUID(), body: { payment_method: document.querySelector<HTMLSelectElement>('#payment')!.value,
        items: cart.map(i => ({ product_id: i.product.id, quantity: i.quantity, expected_price_cents: i.product.price_cents })) } };
      sessionStorage.setItem('pending-sale', JSON.stringify(pending));
    }
    busy = true;
    document.querySelectorAll<HTMLButtonElement>('.workspace button').forEach(button => button.disabled = true);
    try {
      const sale = await api<{ id: string }>('/sales', { method: 'POST', headers: { 'Idempotency-Key': pending.key }, body: JSON.stringify(pending.body) });
      pending = null; sessionStorage.removeItem('pending-sale'); cart = []; busy = false;
      toast(`Venda ${sale.id.slice(0, 8).toUpperCase()} registrada.`); await navigate('sales'); await saleDetail(sale.id);
    } catch (error) {
      if (error instanceof HttpError && [400, 409].includes(error.status)) { pending = null; sessionStorage.removeItem('pending-sale'); }
      toast((error as Error).message, true); busy = false; if (email) await navigate('pos');
    } finally { busy = false; }
  });
}
function saleTable(rows: Sale[], actions = true) {
  return `<div class="table-scroll"><table><thead><tr><th>Venda</th><th>Pagamento</th><th>Total</th><th>Situação</th>${actions ? '<th></th>' : ''}</tr></thead><tbody>${rows.map(s => `<tr><td><b>#${s.id.slice(0, 8).toUpperCase()}</b><small>${date(s.created_at)}</small></td><td>${esc(payments[s.payment_method] || s.payment_method)}</td><td><b>${money(s.total_cents)}</b></td><td><span class="badge ${s.status === 'completed' ? 'green' : 'neutral'}">${s.status === 'completed' ? 'Concluída' : 'Cancelada'}</span></td>${actions ? `<td><button class="secondary small" data-sale="${s.id}">Detalhes</button></td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}
function salesPage() {
  document.querySelector('#content')!.innerHTML = `<div class="toolbar"><p class="muted">Vendas presenciais · confirmação manual de pagamento</p><button class="primary" id="new-sale">+ Nova venda</button></div><section class="panel"><div class="panel-heading"><h2>Histórico de vendas</h2><span>Até 100 registros recentes</span></div>${sales.length ? saleTable(sales) : empty('Nenhuma venda registrada', 'Os atendimentos concluídos no PDV aparecerão aqui.')}</section>`;
  document.querySelector('#new-sale')!.addEventListener('click', () => { void navigate('pos'); });
  document.querySelectorAll<HTMLButtonElement>('[data-sale]').forEach(button => button.onclick = () => { void saleDetail(button.dataset.sale!); });
}
async function saleDetail(id: string) {
  try {
    const sale = await api<Sale & { items: { product_name: string; quantity: number; unit_price_cents: number }[] }>(`/sales/${id}`);
    const dialog = modal(`Venda #${id.slice(0, 8).toUpperCase()}`, `<p class="muted">${date(sale.created_at)} · ${esc(payments[sale.payment_method])}</p><div class="receipt-items">${sale.items.map(i => `<div><span>${i.quantity} × ${esc(i.product_name)}</span><b>${money(i.quantity * i.unit_price_cents)}</b></div>`).join('')}</div><div class="cart-total"><span>Total</span><strong>${money(sale.total_cents)}</strong></div><p class="hint">Registro interno de venda. Não substitui documento fiscal.</p>${sale.status === 'cancelled' ? `<p class="pending-note">Cancelada: ${esc(sale.cancellation_reason)}</p>` : sessionUser?.role==='cashier'?'<p class="hint">Cancelamentos precisam ser realizados por um gestor, com o caixa original aberto.</p>': `<details class="cancel-area"><summary>Cancelar venda</summary><p>O cancelamento repõe todos os itens no estoque. A devolução do pagamento externo deve ser realizada separadamente pela equipe.</p><form><label>Motivo<textarea name="reason" minlength="3" maxlength="300" required rows="2"></textarea></label><label class="checkbox"><input name="returned" type="checkbox" required /> Os itens foram devolvidos e podem retornar ao estoque.</label><p class="form-error" role="alert"></p><button class="danger-button" type="submit">Confirmar cancelamento e repor estoque</button></form></details>`}`);
    const form = dialog.querySelector<HTMLFormElement>('form');
    if (form) form.onsubmit = async event => {
      event.preventDefault(); const button = form.querySelector('button')!; button.disabled = true;
      try { const values = new FormData(form); await api(`/sales/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: values.get('reason'), items_returned: values.get('returned') === 'on' }) }); dialog.close(); toast('Venda cancelada e estoque reposto.'); await navigate(page); }
      catch (error) { form.querySelector('.form-error')!.textContent = (error as Error).message; }
      finally { button.disabled = false; }
    };
  } catch (error) { toast((error as Error).message, true); }
}
function roadmap() {
  const steps = [
    ['01', 'Fundação comercial', 'Em desenvolvimento', 'Acesso administrativo, catálogo, fotos no R2, estoque, PDV e histórico de vendas. Esta versão já permite validar o fluxo principal.'],
    ['02', 'Equipe e operação do caixa', 'Implementado', 'Usuários individuais, perfis, caixa por operador, suprimentos, sangrias e fechamento com conferência. Importação e exportações seguem na próxima entrega.'],
    ['03', 'Pagamentos e loja online', 'Planejado', 'Pix dinâmico, checkout de cartão, parcelamento, webhooks, reservas, vitrine, carrinho e retirada ou entrega.'],
    ['04', 'Serviços e ingressos', 'Planejado', 'Oficinas, cursos, visitas e sessões VR; agenda, capacidade, inscrições, QR Code e check-in.'],
    ['05', 'Integrações institucionais', 'Planejado', 'Emissão fiscal, conciliação, portal Unicap, Instagram e comunicações.'],
    ['06', 'Torre de controle e implantação', 'Planejado', 'Modelo dimensional, Power BI, DRE, margem, curva ABC, ocupação, canais, treinamento e recuperação de backup.'],
  ];
  document.querySelector('#content')!.innerHTML = `<div class="roadmap-intro"><span class="eyebrow">VISÃO DO PROJETO</span><h2>Da primeira venda à gestão integrada.</h2><p>O escopo completo do Word está preservado. As entregas evoluem sobre a mesma base de dados.</p></div><section class="roadmap">${steps.map(([number, title, status, description], i) => `<article class="panel roadmap-step"><span class="step-number">${number}</span><div><span class="badge ${i === 0 ? 'green' : 'neutral'}">${status}</span><h2>${title}</h2><p>${description}</p></div></article>`).join('')}</section>`;
}
let renderedPath = location.pathname;
async function start() {
  renderedPath = location.pathname;
  if (location.pathname !== '/gestao') {
    disposeSpecimen = museumExperience(root, () => {
      disposeSpecimen(); history.pushState(null, '', '/gestao'); window.scrollTo(0, 0); void start();
    });
    return;
  }
  root.innerHTML = '<main class="boot">Carregando o espaço do museu…</main>';
  try { sessionUser=await api<TeamUser>('/me');email=sessionUser.email;if(pending?.actor&&pending.actor!==email){pending=null;cart=[];sessionStorage.removeItem('pending-sale');}await navigate(sessionUser.role==='cashier'?'pos':pending?'pos':'overview'); }
  catch { login(); }
}
window.addEventListener('popstate', () => { if (location.pathname !== renderedPath) { disposeSpecimen(); void start(); } });
void start();

void fetch('/api/public/site-mode').then(r=>r.json()).then(mode=>{demoMode=!!mode.demo;if(mode.demo){document.body.classList.add('demo-environment-active');const notice=document.createElement('aside');notice.className='demo-environment';notice.setAttribute('aria-label','Ambiente de demonstração');notice.textContent='SIMULAÇÃO · Histórico fictício de 6 meses · Nenhuma cobrança ou movimentação financeira real';document.body.append(notice);}}).catch(()=>{});
