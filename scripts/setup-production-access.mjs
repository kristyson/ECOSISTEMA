import {createInterface,emitKeypressEvents} from 'node:readline';
import {stdin,stdout} from 'node:process';
import {writeFile,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateProduction} from './publish-production.mjs';
function hidden(prompt){return new Promise((yes,no)=>{let value='';stdout.write(prompt);emitKeypressEvents(stdin);stdin.setRawMode(true);stdin.resume();const finish=()=>{stdin.removeListener('keypress',handle);stdin.setRawMode(false);stdin.pause();stdout.write('\n');};const handle=(text,key={})=>{if(key.ctrl&&key.name==='c'){finish();no(Error('Cadastro cancelado.'));}else if(key.name==='return'||key.name==='enter'){finish();yes(value);}else if(key.name==='backspace'){value=Array.from(value).slice(0,-1).join('');}else if(text&&!key.ctrl&&!key.meta&&!text.includes('\u001b'))value+=text;};stdin.on('keypress',handle);});}
try{
 if(!stdin.isTTY)throw Error('Execute este comando no terminal do seu computador, não no chat.');
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');const rl=createInterface({input:stdin,output:stdout});const email=await new Promise(yes=>rl.question('E-mail do administrador de produção: ',yes));rl.close();
 const password=await hidden('Senha (digitação oculta): ');if(!password.trim())throw Error('Informe uma senha não vazia. Execute novamente.');const confirmation=await hidden('Repita a senha (digitação oculta): ');if(password!==confirmation)throw Error('As senhas não coincidem. Nenhum arquivo foi criado.');
 const secrets={ADMIN_EMAIL:email.trim(),ADMIN_PASSWORD:password};validateProduction(JSON.parse(await readFile(join(root,'wrangler.production.jsonc'),'utf8')),secrets);const file=join(root,'.production-secrets.json');await writeFile(file,JSON.stringify(secrets),{flag:'wx',mode:0o600});
 if(process.platform==='win32'){const identity=spawnSync('powershell.exe',['-NoProfile','-Command','[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value'],{encoding:'utf8',windowsHide:true});const sid=identity.stdout?.trim();if(identity.status!==0||!/^S-1-[0-9-]+$/.test(sid||''))throw Error('Arquivo criado, mas não foi possível restringir suas permissões. Avise apenas esse erro, sem enviar o conteúdo.');const acl=spawnSync('icacls.exe',[file,'/inheritance:r','/grant:r',`*${sid}:(F)`],{windowsHide:true,stdio:'ignore'});if(acl.status!==0)throw Error('Arquivo criado, mas a restrição de acesso falhou. Não envie seu conteúdo.');}
 stdout.write('Acesso salvo localmente em arquivo privado, ignorado pelo Git. A senha não foi exibida.\nVolte ao chat e diga apenas: acesso cadastrado.\n');
}catch(error){console.error(error.code==='EEXIST'?'O acesso já foi cadastrado. O arquivo existente foi preservado.':error.message);process.exitCode=1;}
