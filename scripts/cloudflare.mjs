import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

// Keep local credentials and Wrangler logs inside the ignored project directory.
const child = spawn(process.execPath, [resolve('node_modules/wrangler/bin/wrangler.js'), ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, WRANGLER_SEND_METRICS: 'false',
    XDG_CONFIG_HOME: resolve('.wrangler/config-root'), WRANGLER_LOG_PATH: resolve('.wrangler/logs') },
});
child.on('exit', code => { process.exitCode = code ?? 1; });
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
