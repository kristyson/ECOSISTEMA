import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const config=JSON.parse(readFileSync(resolve(root,'wrangler.production.jsonc'),'utf8'));
if(config.account_id!=='c2556f5457f42fc5264fb5f1cb5ce211')throw Error('A configuração não aponta para a conta EcoSistema autorizada.');
if(process.argv.slice(2).some(x=>['--config','-c','--env','-e','--account-id'].includes(x)))throw Error('Este comando usa somente a configuração de produção definida no projeto.');
const child=spawn(process.execPath,[resolve(root,'scripts/cloudflare.mjs'),...process.argv.slice(2),'--config',resolve(root,'wrangler.production.jsonc')],{cwd:root,stdio:['inherit','pipe','pipe'],env:{...process.env,CLOUDFLARE_ACCOUNT_ID:config.account_id}});
for(const [stream,target] of [[child.stdout,process.stdout],[child.stderr,process.stderr]]){let pending='';stream.on('data',chunk=>{pending+=chunk.toString();const lines=pending.split('\n');pending=lines.pop();for(const line of lines)target.write(line.replace(/https:\/\/\S*[?]\S*X-Amz-\S*/gi,'[link temporário de exportação ocultado]')+'\n');});stream.on('end',()=>{if(pending)target.write(pending.replace(/https:\/\/\S*[?]\S*X-Amz-\S*/gi,'[link temporário de exportação ocultado]'));});}
child.on('exit',code=>{process.exitCode=code??1;});child.on('error',error=>{console.error(error.message);process.exitCode=1;});
