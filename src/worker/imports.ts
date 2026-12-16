import {ApiError,allowed,field,log,response,type AccessEnv,type User} from './access.ts';
const snapshot=(p:string)=>`json_object('id',${p}.id,'sku',${p}.sku,'name',${p}.name,'category',${p}.category,'description',${p}.description,'price_cents',${p}.price_cents,'cost_cents',${p}.cost_cents,'min_stock',${p}.min_stock,'active',${p}.active)`;
type ImportLine={line:number;id:string;sku:string;name:string;category:string;description:string;price_cents:number;cost_cents:number;initial_stock:number;min_stock:number;active:number;expected:string|null};
export async function importRoutes(req:Request,env:AccessEnv,user:User):Promise<Response|undefined>{
  const path=new URL(req.url).pathname;if(!path.startsWith('/api/imports/'))return;
  allowed(user,'admin','manager');
  if(req.method!=='POST')throw new ApiError(405,'Método não permitido.');
  const raw=await req.text();if(raw.length>512000)throw new ApiError(413,'A planilha excede o limite de dados. Divida em arquivos menores.');
  let data:Record<string,unknown>;try{data=JSON.parse(raw);if(!data||typeof data!=='object'||Array.isArray(data))throw Error();}catch{throw new ApiError(400,'Dados inválidos.');}
  if(path==='/api/imports/preview'){
    const filename=field(data.filename,'arquivo',180);
    if(!Array.isArray(data.rows)||data.rows.length<1||data.rows.length>200)throw new ApiError(400,'Importe entre 1 e 200 produtos por arquivo.');
    const errors:string[]=[],warnings:string[]=[],seen=new Set<string>(),lines:ImportLine[]=[];
    for(let i=0;i<data.rows.length;i++){
      const row=data.rows[i],line=Number.isInteger(row?.source_line)&&row.source_line>=2&&row.source_line<=10000?row.source_line:i+2;
      try{
        if(!row||typeof row!=='object'||Array.isArray(row))throw Error('Registro inválido.');
        const sku=field(row.sku,'código',64).toUpperCase(),name=field(row.name,'nome'),category=field(row.category,'categoria',80);
        if(seen.has(sku))throw Error(`Código ${sku} repetido no arquivo.`);seen.add(sku);
        for(const key of ['price_cents','cost_cents','initial_stock','min_stock','active']){if(!Number.isSafeInteger(row[key])||row[key]<0||row[key]>(key==='active'?1:key.includes('stock')?999999:100000000))throw Error(`Valor inválido em ${key}.`);}
        if(typeof row.description!=='string'||row.description.length>3000)throw Error('Descrição deve ter até 3000 caracteres.');
        lines.push({line,id:crypto.randomUUID(),sku,name,category,description:row.description.trim(),price_cents:row.price_cents,cost_cents:row.cost_cents,initial_stock:row.initial_stock,min_stock:row.min_stock,active:row.active,expected:null});
      }catch(e){errors.push(`Linha ${line}: ${(e as Error).message}`);}
    }
    if(errors.length)return response({errors,warnings,rows:[],id:null});
    const existing=await env.DB.prepare(`SELECT p.sku,${snapshot('p')} AS snapshot FROM products p WHERE p.sku IN (SELECT json_extract(value,'$.sku') FROM json_each(?))`).bind(JSON.stringify(lines)).all<{sku:string;snapshot:string}>();
    const bySku=new Map(existing.results.map(p=>[p.sku,p.snapshot]));
    for(const row of lines){row.expected=bySku.get(row.sku)||null;if(row.expected){row.id=JSON.parse(row.expected).id;if(row.initial_stock)warnings.push(`Linha ${row.line} · ${row.sku}: estoque inicial ignorado para produto existente.`);}}
    const id=crypto.randomUUID(),summary={new_count:lines.filter(x=>!x.expected).length,updated_count:lines.filter(x=>!!x.expected).length,total:lines.length};
    await env.DB.prepare('INSERT INTO catalog_imports(id,user_id,filename,rows_json,summary_json,expires_at) VALUES(?,?,?,?,?,?)').bind(id,user.id,filename,JSON.stringify(lines),JSON.stringify(summary),Math.floor(Date.now()/1000)+1800).run();
    return response({id,errors:[],warnings,summary,rows:lines.map(({expected,...r})=>({...r,action:expected?'Atualizar cadastro':'Novo produto',initial_stock:expected?0:r.initial_stock}))});
  }
  if(path==='/api/imports/apply'){
    const id=field(data.id,'importação',36);
    const draft=await env.DB.prepare('SELECT * FROM catalog_imports WHERE id=? AND user_id=?').bind(id,user.id).first<{rows_json:string;summary_json:string;status:string;expires_at:number}>();
    if(!draft)throw new ApiError(404,'Prévia não encontrada para este usuário.');
    if(draft.status==='applied')return response({id,...JSON.parse(draft.summary_json),replayed:true});
    if(draft.expires_at<Math.floor(Date.now()/1000))throw new ApiError(409,'A prévia expirou. Envie o arquivo novamente.');
    const rows=draft.rows_json;
    try{await env.DB.batch([
      env.DB.prepare(`INSERT INTO catalog_import_receipts(id,valid) SELECT ?,CASE WHEN NOT EXISTS(
        SELECT 1 FROM json_each(?) j WHERE
        (json_extract(j.value,'$.expected') IS NULL AND EXISTS(SELECT 1 FROM products p WHERE p.sku=json_extract(j.value,'$.sku')))
        OR (json_extract(j.value,'$.expected') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM products p WHERE p.sku=json_extract(j.value,'$.sku') AND ${snapshot('p')}=json_extract(j.value,'$.expected')))
      ) THEN 1 ELSE 0 END`).bind(id,rows),
      env.DB.prepare(`INSERT INTO products(id,sku,name,category,description,price_cents,cost_cents,min_stock,active)
        SELECT json_extract(value,'$.id'),json_extract(value,'$.sku'),json_extract(value,'$.name'),json_extract(value,'$.category'),json_extract(value,'$.description'),json_extract(value,'$.price_cents'),json_extract(value,'$.cost_cents'),json_extract(value,'$.min_stock'),json_extract(value,'$.active') FROM json_each(?) WHERE 1
        ON CONFLICT(sku) DO UPDATE SET name=excluded.name,category=excluded.category,description=excluded.description,price_cents=excluded.price_cents,cost_cents=excluded.cost_cents,min_stock=excluded.min_stock,active=excluded.active,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`).bind(rows),
      env.DB.prepare(`INSERT INTO stock_movements(id,product_id,delta,reason,kind,actor)
        SELECT lower(hex(randomblob(16))),json_extract(value,'$.id'),json_extract(value,'$.initial_stock'),?,'entry',? FROM json_each(?) WHERE json_extract(value,'$.expected') IS NULL AND json_extract(value,'$.initial_stock')>0`).bind(`Importação ${id}`,user.email,rows),
      env.DB.prepare("UPDATE catalog_imports SET status='applied',applied_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(id),
      log(env,user,'catalog.imported',id,JSON.parse(draft.summary_json)),
    ]);}catch(error){
      const committed=await env.DB.prepare('SELECT status FROM catalog_imports WHERE id=?').bind(id).first<{status:string}>();
      if(committed?.status==='applied')return response({id,...JSON.parse(draft.summary_json),replayed:true});
      if(error instanceof Error&&/CHECK constraint failed|UNIQUE constraint failed/.test(error.message))throw new ApiError(409,'O catálogo mudou após a prévia. Nenhuma linha foi importada. Gere uma nova prévia.');throw error;
    }
    return response({id,...JSON.parse(draft.summary_json)});
  }
  throw new ApiError(404,'Importação não encontrada.');
}
