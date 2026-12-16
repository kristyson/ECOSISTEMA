import {DatabaseSync,backup} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readdir,lstat,realpath,readFile,writeFile,copyFile,stat} from 'node:fs/promises';
import {resolve,relative,dirname,join,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export function within(root,path){const r=relative(resolve(root),resolve(path));return r!==''&&!r.startsWith('..')&&!isAbsolute(r);}
async function safeDirectory(root,path){if(!within(root,path))throw Error('Destino fora da pasta permitida.');await mkdir(path,{recursive:true});const actual=await realpath(path);if(!within(root,actual))throw Error('A pasta aponta para fora do projeto.');return actual;}
async function walk(root){const result=[];async function visit(path){for(const item of await readdir(path,{withFileTypes:true})){const full=join(path,item.name),info=await lstat(full);if(info.isSymbolicLink())throw Error('Links de arquivos não são aceitos na cópia local.');if(info.isDirectory())await visit(full);else if(info.isFile()&&!/-wal$|-shm$|-journal$/.test(item.name))result.push(full);}}await visit(root);return result.sort();}
const quoted=name=>'"'+name.replaceAll('"','""')+'"';
function inspect(db){
 const checks=db.prepare('PRAGMA integrity_check').all();if(checks.length!==1||Object.values(checks[0])[0]!=='ok')throw Error('O banco não passou na verificação de integridade.');if(db.prepare('PRAGMA foreign_key_check').all().length)throw Error('O banco contém vínculos inconsistentes.');
 const tables=db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();const counts={};for(const t of tables)counts[t.name]=db.prepare('SELECT count(*) AS n FROM '+quoted(t.name)).get().n;
 const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name").all();return {tables:counts,schema_sha256:hash(JSON.stringify(schema))};
}
async function metadata(files,root){const result=[];for(const path of files){const bytes=await readFile(path);result.push({path:relative(root,path).replaceAll('\\','/'),size:bytes.length,sha256:hash(bytes)});}return result;}
async function exists(path){try{await stat(path);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
async function checkParent(root,path){let parent=dirname(path);while(!await exists(parent))parent=dirname(parent);const actual=await realpath(parent);if(actual!==root&&!within(root,actual))throw Error('A pasta aponta para fora do projeto.');}
export async function createLocalBackup(project){
 const root=await realpath(project),state=join(root,'.wrangler','state','v3'),base=join(root,'.backups');await checkParent(root,join(base,'snapshots'));await safeDirectory(root,base);const snapshots=await safeDirectory(root,join(base,'snapshots'));
 const folder=await safeDirectory(snapshots,join(snapshots,new Date().toISOString().replaceAll(':','-')+'-'+randomUUID().slice(0,8)));
 const sources=[];for(const kind of ['d1','r2']){const source=join(state,kind);if(await exists(source)){const actual=await realpath(source);if(!within(root,actual))throw Error('Origem fora do projeto.');sources.push(...await walk(source));}}
 if(!sources.some(f=>f.endsWith('.sqlite')&&relative(state,f).startsWith('d1')))throw Error('O banco local ainda não existe. Execute as migrações locais primeiro.');
 const dbs=[],databases=[];const ordinary=sources.filter(f=>!f.endsWith('.sqlite')),before=await metadata(ordinary,state);
 try{
  for(const path of sources.filter(f=>f.endsWith('.sqlite'))){const db=new DatabaseSync(path,{readOnly:true});dbs.push({path,db,version:db.prepare('PRAGMA data_version').get().data_version});}
  for(const {path,db} of dbs){const name=relative(state,path),target=join(folder,'state','v3',name);await mkdir(dirname(target),{recursive:true});const summary=inspect(db);await backup(db,target);databases.push({path:'state/v3/'+name.replaceAll('\\','/'),...summary});}
  for(const path of ordinary){const target=join(folder,'state','v3',relative(state,path));await mkdir(dirname(target),{recursive:true});await copyFile(path,target);}
  const afterFiles=[];for(const kind of ['d1','r2'])if(await exists(join(state,kind)))afterFiles.push(...await walk(join(state,kind)));afterFiles.sort();
  if(JSON.stringify(sources)!==JSON.stringify(afterFiles)||JSON.stringify(before)!==JSON.stringify(await metadata(ordinary,state))||dbs.some(x=>x.version!==x.db.prepare('PRAGMA data_version').get().data_version))throw Error('Os dados mudaram durante a cópia. Feche a operação local e tente novamente. A cópia incompleta não será aceita.');
  const packagePath=join(root,'node_modules','wrangler','package.json');const wranglerVersion=await exists(packagePath)?JSON.parse(await readFile(packagePath,'utf8')).version:null;
  const manifest={format:'museu-local-backup-v1',created_at:new Date().toISOString(),node:process.version,wrangler_version:wranglerVersion,scope:'local D1 + local R2 only; configuration credentials omitted; contains private database and file data',databases,files:await metadata(await walk(join(folder,'state')),folder)};
  // Only publish the manifest after every component is complete.
  await writeFile(join(folder,'manifest.json'),JSON.stringify(manifest,null,2),{flag:'wx'});return folder;
 }finally{for(const x of dbs)x.db.close();}
}
export async function restoreLocalBackup(project,source){
 const root=await realpath(project),base=await realpath(join(root,'.backups')),folder=await realpath(source);if(!within(root,base)||!within(base,folder))throw Error('Selecione uma cópia dentro de .backups.');
 const manifest=JSON.parse(await readFile(join(folder,'manifest.json'),'utf8'));if(manifest.format!=='museu-local-backup-v1'||!Array.isArray(manifest.files)||!Array.isArray(manifest.databases)||!manifest.databases.length)throw Error('Manifesto de backup inválido ou incompleto.');
 const declared=new Set();for(const item of manifest.files){if(typeof item.path!=='string'||!item.path.startsWith('state/v3/')||!within(folder,join(folder,item.path))||declared.has(item.path))throw Error('Caminho de arquivo inválido na cópia.');declared.add(item.path);const actual=await realpath(join(folder,item.path));if(!within(folder,actual))throw Error('Arquivo fora da pasta de backup.');const bytes=await readFile(actual);if(bytes.length!==item.size||hash(bytes)!==item.sha256)throw Error('A cópia foi alterada ou está incompleta.');}
 const actual=await metadata(await walk(join(folder,'state')),folder);if(JSON.stringify(actual)!==JSON.stringify(manifest.files))throw Error('A lista de arquivos não corresponde ao manifesto.');
 await checkParent(root,join(base,'restores','new'));const restores=await safeDirectory(root,join(base,'restores')),target=await safeDirectory(restores,join(restores,new Date().toISOString().replaceAll(':','-')+'-'+randomUUID().slice(0,8)));
 for(const item of manifest.files){const path=join(target,item.path);await mkdir(dirname(path),{recursive:true});await copyFile(join(folder,item.path),path);}
 if(JSON.stringify(await metadata(await walk(join(target,'state')),target))!==JSON.stringify(manifest.files))throw Error('Os arquivos restaurados não correspondem à cópia verificada.');
 const verified=[];let revoked=0;for(const expected of manifest.databases){if(typeof expected.path!=='string'||!declared.has(expected.path)||!expected.path.endsWith('.sqlite'))throw Error('Banco não declarado no manifesto.');const db=new DatabaseSync(join(target,expected.path));try{const actual=inspect(db);if(JSON.stringify(actual)!==JSON.stringify({tables:expected.tables,schema_sha256:expected.schema_sha256}))throw Error('A restauração não preservou estrutura e contagens.');
  if(Object.hasOwn(actual.tables,'sessions')&&Object.hasOwn(actual.tables,'products')){db.exec('BEGIN');try{revoked+=Number(db.prepare('DELETE FROM sessions').run().changes);if(Object.hasOwn(actual.tables,'login_attempts'))db.exec('DELETE FROM login_attempts');db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}
  inspect(db);verified.push({path:expected.path,tables:actual.tables});
 }finally{db.close();}}
 const report={format:'museu-local-restore-v1',verified_at:new Date().toISOString(),backup_created_at:manifest.created_at,restored_to:relative(root,target).replaceAll('\\','/'),integrity:'ok',foreign_keys:'ok',files:manifest.files.length,databases:verified,revoked_sessions:revoked,note:'Cópia isolada. A base em uso não foi substituída. Sessões e tentativas de login foram limpas somente na cópia restaurada.'};await writeFile(join(target,'verification.json'),JSON.stringify(report,null,2),{flag:'wx'});return {target,report};
}
const invoked=process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url;
if(invoked){const project=resolve(dirname(fileURLToPath(import.meta.url)),'..');try{
 const command=process.argv[2];if(command==='create'){if(process.argv.length!==3)throw Error('Use npm run backup:local sem argumentos.');const folder=await createLocalBackup(project);console.log('Backup local criado: '+relative(project,folder));console.log('Teste de recuperação: npm run backup:verify -- "'+relative(project,folder)+'"');}
 else if(command==='verify'){if(process.argv.length!==4)throw Error('Use npm run backup:verify -- .backups/snapshots/PASTA');const result=await restoreLocalBackup(project,resolve(project,process.argv[3]));console.log('Restauração isolada conferida: '+relative(project,result.target));console.log('Integridade e vínculos: OK. Base atual preservada.');}
 else throw Error('Escolha create ou verify.');
}catch(e){console.error('Não concluído: '+e.message);process.exitCode=1;}}
