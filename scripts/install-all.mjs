import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

for (const dir of ['backend', 'frontend']) {
  console.log(`\nInstalling dependencies in ${dir}/...`);
  const res = spawnSync('npm', ['install'], {
    cwd: path.join(rootDir, dir),
    shell: true,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
}

console.log('\nAll dependencies installed successfully.');
