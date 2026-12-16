import {readFile,writeFile,mkdir} from 'node:fs/promises';
const base='https://museu-unicap.museu-unicap-ecossistema.workers.dev';
const catalog=JSON.parse(await readFile(new URL('../data/demo/catalog.json',import.meta.url),'utf8'));
if(catalog.length!==8||catalog.some(p=>!p.sku.startsWith('DEMO-2026-')||!p.description.startsWith('DEMONSTRAÇÃO')))throw Error('Manifesto de demonstração inválido.');
let cookie='';
async function api(path,body,method=body?'POST':'GET'){
 const headers={Origin:base,...(cookie?{Cookie:cookie}:{}),...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})};
 const r=await fetch(base+'/api'+path,{method,headers,...(body?{body:body instanceof FormData?body:JSON.stringify(body)}:{})});
 const data=await r.json();if(!r.ok)throw Error(path+': '+(data.error||r.status));return {data,response:r};
}
const receipt={created_at:new Date().toISOString(),base,products:[],experiences:[]};
try{
 const privateAccess=JSON.parse(await readFile(new URL('../.production-secrets.json',import.meta.url),'utf8'));
 const login=await api('/login',{email:privateAccess.ADMIN_EMAIL,password:privateAccess.ADMIN_PASSWORD});
 privateAccess.ADMIN_PASSWORD='';cookie=login.response.headers.get('set-cookie')?.split(';')[0]||'';
 if(!cookie||login.data.role!=='admin')throw Error('Acesso administrativo necessário.');
 const existing=(await api('/products')).data;
 for(const product of catalog){
  let row=existing.find(p=>p.sku===product.sku),created=false;
  if(!row){const result=await api('/products',{...product,active:1});row={id:result.data.id};created=true;}
  if(!row.image_key){const bytes=await readFile(new URL('../'+product.file,import.meta.url));const form=new FormData();form.set('file',new File([bytes],product.sku+'.jpg',{type:'image/jpeg'}));await api('/products/'+row.id+'/image',form);}
  receipt.products.push({id:row.id,sku:product.sku,created});console.log(product.sku,created?'criado com foto':'existente, preservado');
 }
 const sessions=(await api('/experiences')).data;
 const activities=[
  ['Visita escolar – rede pública','visit','2026-12-10T12:00:00Z','2026-12-10T14:00:00Z',40,0,'Exemplo de visita em grupo, com observação de formas, materiais e história natural.'],
  ['Visita de grupos – UNICAP/Liceu','visit','2026-12-12T12:00:00Z','2026-12-12T14:00:00Z',40,0,'Exemplo de encontro para estudantes da UNICAP e do Liceu.'],
  ['Visita escolar – rede privada','visit','2026-12-15T17:00:00Z','2026-12-15T19:00:00Z',40,1000,'Exemplo de visita mediada para escolas da rede privada.'],
  ['Férias no Museu – formas e descobertas','workshop','2027-01-12T12:00:00Z','2027-01-12T15:00:00Z',20,20000,'Exemplo de oficina de férias com investigação e criação de objetos educativos.'],
  ['Introdução à arqueologia e cultura material','course','2026-12-18T17:00:00Z','2026-12-18T20:00:00Z',25,4500,'Exemplo de curso introdutório: leitura de objetos, materiais e seus contextos.'],
  ['Uma viagem pelos antigos oceanos','vr','2026-12-19T13:00:00Z','2026-12-19T14:00:00Z',12,2500,'Exemplo de sessão de realidade virtual para apresentação da agenda.'],
 ];
 for(const [name,kind,starts_at,ends_at,capacity,price_cents,text] of activities){
  const title='[DEMO] '+name;let row=sessions.find(s=>s.title===title),created=false;
  if(!row){const result=await api('/experiences',{title,kind,starts_at:new Date(starts_at).toISOString(),ends_at:new Date(ends_at).toISOString(),capacity,price_cents,status:'published',location:'Museu Unicap · local ilustrativo, a confirmar',description:'DEMONSTRAÇÃO — data, horário, vagas e valores fictícios; não há atividade real agendada ou inscrições nesta amostra. '+text});row={id:result.data.id};created=true;}
  receipt.experiences.push({id:row.id,title,created});console.log(title,created?'criada':'existente, preservada');
 }
 const publicProducts=(await api('/public/products')).data;
 for(const product of receipt.products){const row=publicProducts.find(p=>p.id===product.id);if(!row||!row.has_image)throw Error('Foto pública ausente: '+product.sku);const r=await fetch(base+'/api/public/products/'+row.id+'/image');if(!r.ok||!r.headers.get('content-type')?.startsWith('image/'))throw Error('Imagem não carregou: '+product.sku);}
 await mkdir(new URL('../artifacts/demo/',import.meta.url),{recursive:true});
 receipt.verified=true;await writeFile(new URL('../artifacts/demo/production-receipt.json',import.meta.url),JSON.stringify(receipt,null,2));
 console.log('Confirmados: '+receipt.products.length+' produtos com foto e '+receipt.experiences.length+' atividades. Nenhuma venda, inscrição ou pagamento criado.');
}finally{if(cookie)await api('/logout',{}).catch(()=>{});cookie='';}
