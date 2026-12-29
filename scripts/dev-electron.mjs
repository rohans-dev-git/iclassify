import { spawn } from 'node:child_process';
import waitOn from 'wait-on';

const DEV_URL = 'http://localhost:5173';

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: 'inherit',
      env,
      shell: process.platform === 'win32',
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with code ${code}`));
    });
  });
}

await run('node', ['scripts/build-electron.mjs'], process.env);
await waitOn({ resources: [DEV_URL], timeout: 30000 });

const electronEnv = { ...process.env, VITE_DEV_SERVER_URL: DEV_URL };
delete electronEnv.ELECTRON_RUN_AS_NODE;

const electronBin = process.platform === 'win32'
  ? 'node_modules\\.bin\\electron.cmd'
  : 'node_modules/.bin/electron';

await run(electronBin, ['.'], electronEnv);
