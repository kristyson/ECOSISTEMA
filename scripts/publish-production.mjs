import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
export function validateProduction(config,secrets){
 if(config.account_id!=='c2556f5457f42fc5264fb5f1cb5ce211'||config.d1_databases?.[0]?.binding!=='DB'||!/^[a-f0-9-]{36}$/.test(config.d1_databases?.[0]?.database_id||'')||config.d1_databases[0].database_id==='00000000-0000-0000-0000-000000000000'||config.r2_buckets?.[0]?.binding!=='FILES'||config.r2_buckets[0].bucket_name!=='museu-unicap-arquivos')throw Error('Confira a conta EcoSistema e os recursos de produção.');
 if(config.vars?.PAYMENTS_MODE!=='disabled')throw Error('Mantenha pagamentos reais desativados até a homologação.');
 if(!secrets||Array.isArray(secrets)||Object.keys(secrets).some(k=>!['ADMIN_EMAIL','ADMIN_PASSWORD'].includes(k)))throw Error('O cadastro deve conter somente o e-mail e a senha administrativos.');
 if(typeof secrets.ADMIN_EMAIL!=='string'||!/^\S+@\S+\.\S+$/.test(secrets.ADMIN_EMAIL))throw Error('Informe um e-mail válido, sem espaços.');
 if(typeof secrets.ADMIN_PASSWORD!=='string'||!secrets.ADMIN_PASSWORD.trim())throw Error('Informe uma senha não vazia. Nenhum acesso foi salvo.');
 return true;
}
const invoked=process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url;if(invoked){const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');try{if(process.argv.length!==2)throw Error('Use npm run deploy sem argumentos.');const config=JSON.parse(await readFile(join(root,'wrangler.production.jsonc'),'utf8'));let secrets;try{secrets=JSON.parse(await readFile(join(root,'.production-secrets.json'),'utf8'));}catch{throw Error('Crie .production-secrets.json a partir de .production-secrets.example.json antes de publicar. Não envie senhas pelo chat.');}validateProduction(config,secrets);
 const child=spawn(process.execPath,[join(root,'scripts/cloudflare-production.mjs'),'deploy','--secrets-file',join(root,'.production-secrets.json')],{cwd:root,stdio:'inherit'});child.on('exit',code=>{process.exitCode=code??1;});child.on('error',e=>{console.error(e.message);process.exitCode=1;});
}catch(e){console.error('Publicação não iniciada: '+e.message);process.exitCode=1;}}
