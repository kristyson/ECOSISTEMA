import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,mkdir,writeFile,readFile,rm,realpath,appendFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,basename} from 'node:path';
import {createLocalBackup,restoreLocalBackup} from '../scripts/local-backup.mjs';
async function fixture(t){
 const parent=await realpath(tmpdir()),root=await mkdtemp(join(parent,'museu-backup-test-'));
 let db; t.after(async()=>{db?.close();const actual=await realpath(root);assert.equal(dirname(actual),parent);assert.ok(basename(actual).startsWith('museu-backup-test-'));await rm(actual,{recursive:true,force:true});});
 const d1=join(root,'.wrangler/state/v3/d1/data.sqlite'),r2=join(root,'.wrangler/state/v3/r2/data.sqlite'),blob=join(root,'.wrangler/state/v3/r2/blobs/photo.bin');await mkdir(dirname(d1),{recursive:true});await mkdir(dirname(blob),{recursive:true});
 db=new DatabaseSync(d1);db.exec("PRAGMA journal_mode=WAL; CREATE TABLE products(id TEXT PRIMARY KEY,stock INTEGER CHECK(stock>=0)); INSERT INTO products VALUES('item',12); CREATE TABLE sessions(id TEXT PRIMARY KEY); INSERT INTO sessions VALUES('session'); CREATE TABLE login_attempts(id TEXT); INSERT INTO login_attempts VALUES('attempt'); CREATE TABLE links(product TEXT REFERENCES products(id)); INSERT INTO links VALUES('item'); CREATE TRIGGER protect_stock BEFORE DELETE ON products BEGIN SELECT RAISE(ABORT,'KEEP_PRODUCT'); END;");
 const files=new DatabaseSync(r2);files.exec("CREATE TABLE objects(key TEXT PRIMARY KEY,path TEXT); INSERT INTO objects VALUES('photo','blobs/photo.bin');");files.close();await writeFile(blob,Buffer.from([0,1,2,255]));return {root,d1,db};
}
test('Backup local preserva WAL, arquivos, estrutura e vínculos; recuperação isolada revoga sessões sem alterar a origem',async t=>{
 const f=await fixture(t);const folder=await createLocalBackup(f.root);f.db.exec("UPDATE products SET stock=11 WHERE id='item'");
 const {target,report}=await restoreLocalBackup(f.root,folder);assert.equal(report.integrity,'ok');assert.equal(report.revoked_sessions,1);assert.equal(report.databases.length,2);
 const restored=new DatabaseSync(join(target,'state/v3/d1/data.sqlite'));try{assert.equal(restored.prepare('SELECT stock FROM products').get().stock,12);assert.equal(restored.prepare('SELECT count(*) n FROM sessions').get().n,0);assert.equal(restored.prepare('SELECT count(*) n FROM login_attempts').get().n,0);assert.throws(()=>restored.exec("DELETE FROM products WHERE id='item'"),/KEEP_PRODUCT/);assert.equal(restored.prepare('PRAGMA foreign_key_check').all().length,0);}finally{restored.close();}
 assert.equal(f.db.prepare('SELECT stock FROM products').get().stock,11);assert.equal(f.db.prepare('SELECT count(*) n FROM sessions').get().n,1);assert.deepEqual(await readFile(join(target,'state/v3/r2/blobs/photo.bin')),Buffer.from([0,1,2,255]));
});
test('Recuperação rejeita arquivo alterado, caminho externo e manifesto incompleto antes de aceitar uma cópia',async t=>{
 const f=await fixture(t);const folder=await createLocalBackup(f.root);await appendFile(join(folder,'state/v3/r2/blobs/photo.bin'),'alterado');await assert.rejects(()=>restoreLocalBackup(f.root,folder),/alterada|incompleta/);
 const manifest=JSON.parse(await readFile(join(folder,'manifest.json'),'utf8'));manifest.files[0].path='../../outside.sqlite';await writeFile(join(folder,'manifest.json'),JSON.stringify(manifest));await assert.rejects(()=>restoreLocalBackup(f.root,folder),/Caminho/);
 await writeFile(join(folder,'manifest.json'),'{}');await assert.rejects(()=>restoreLocalBackup(f.root,folder),/inválido|incompleto/);await assert.rejects(()=>restoreLocalBackup(f.root,f.root),/dentro/);
});
