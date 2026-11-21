/**
 * Development launcher that normalizes one inherited environment variable
 * before starting Vite.
 *
 * DSH Desktop runs its own runtime - and therefore every shell it spawns - in
 * Electron's Node mode, leaking ELECTRON_RUN_AS_NODE=1 into user commands.
 * When that variable reaches the Electron app that vite-plugin-electron starts,
 * Electron runs the main process as plain Node and fails on
 * `import { BrowserWindow } from 'electron'`.
 *
 * Only this process's child environment is adjusted; a regular terminal never
 * sets the variable, so deleting it there is a no-op.
 */

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const viteBin = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));

const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (key.toUpperCase() === 'ELECTRON_RUN_AS_NODE') delete env[key];
}

const child = spawn(process.execPath, [viteBin, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env,
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
