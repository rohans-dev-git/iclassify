import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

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
      else reject(new Error(`${command} ${args.join(' ')} exited with code ${code}`));
    });
  });
}

const iconPath = path.resolve('build/icon.ico');
if (!fs.existsSync(iconPath)) {
  await run('node', ['scripts/generate-icon.mjs'], process.env);
}

const buildEnv = {
  ...process.env,
  NODE_ENV: 'production',
};

await run('npm', ['run', 'build'], buildEnv);

const pkgEnv = {
  ...buildEnv,
  CSC_IDENTITY_AUTO_DISCOVERY: 'false',
};

const builderBin =
  process.platform === 'win32'
    ? 'node_modules\\.bin\\electron-builder.cmd'
    : 'node_modules/.bin/electron-builder';

await run(builderBin, ['--win', '--x64'], pkgEnv);
