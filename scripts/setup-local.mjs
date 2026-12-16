import { writeFile, mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

const password = randomBytes(20).toString('base64url');
try {
  await writeFile('.dev.vars', `ADMIN_EMAIL="admin@museu.local"\nADMIN_PASSWORD="${password}"\n`, { flag: 'wx' });
  console.log('Acesso local criado. Consulte ADMIN_EMAIL e ADMIN_PASSWORD no arquivo .dev.vars.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('.dev.vars já existe; credenciais preservadas.');
}
await mkdir('artifacts', { recursive: true });
