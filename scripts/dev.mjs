import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const backendDir = path.join(rootDir, 'backend');
const frontendDir = path.join(rootDir, 'frontend');
const isWin = process.platform === 'win32';

function runStep(label, command, args, cwd) {
  console.log(`\n[setup] ${label}...`);
  const res = spawnSync(command, args, {
    cwd,
    shell: true,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    console.error(`\n[error] Step failed: ${label}`);
    process.exit(res.status || 1);
  }
}

// 1. Ensure .env files exist or guide clearly
if (!fs.existsSync(path.join(backendDir, '.env'))) {
  console.error('[error] Missing backend/.env. Copy backend/.env.example to backend/.env and configure DATABASE_URL and JWT_SECRET.');
  process.exit(1);
}
if (!fs.existsSync(path.join(frontendDir, '.env'))) {
  console.warn('[warn] Missing frontend/.env. Using default API URL http://localhost:4000/api (or copy frontend/.env.example to frontend/.env).');
}

// 2. Auto-install dependencies if node_modules are missing
if (!fs.existsSync(path.join(backendDir, 'node_modules'))) {
  runStep('Installing backend dependencies', 'npm', ['install'], backendDir);
}
if (!fs.existsSync(path.join(frontendDir, 'node_modules'))) {
  runStep('Installing frontend dependencies', 'npm', ['install'], frontendDir);
}

// 3. Connect to PostgreSQL, sync Prisma schema, and ensure Prisma Client is generated
runStep('Connecting database & syncing Prisma schema', 'npx', ['prisma', 'db', 'push', '--skip-generate'], backendDir);
if (!fs.existsSync(path.join(backendDir, 'node_modules', '.prisma', 'client'))) {
  runStep('Generating Prisma Client', 'npx', ['prisma', 'generate'], backendDir);
}

// 4. Create seeded demo accounts & sample road packages if database is empty
const forceSeed = process.argv.includes('--seed') || process.env.FORCE_SEED === 'true';
if (forceSeed) {
  runStep('Force re-seeding database', 'npm', ['run', 'prisma:seed'], backendDir);
} else {
  runStep('Checking & seeding demo accounts if needed', 'node', ['prisma/ensureSeeded.js'], backendDir);
}

// 5. Launch backend & frontend dev servers concurrently
const services = [
  { name: 'backend', cwd: backendDir, color: '\x1b[36m' },
  { name: 'frontend', cwd: frontendDir, color: '\x1b[35m' },
];

const resetColor = '\x1b[0m';
const children = [];
let shuttingDown = false;

function prefixStream(stream, label, color) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        process.stdout.write(`${color}[${label}]${resetColor} ${line}\n`);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      process.stdout.write(`${color}[${label}]${resetColor} ${buffer}\n`);
    }
  });
}

function killChildTree(child) {
  if (!child || child.killed || child.pid === undefined) return;
  if (isWin) {
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
      stdio: 'ignore',
      windowsHide: true,
    });
  } else {
    child.kill('SIGTERM');
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    killChildTree(child);
  }
  setTimeout(() => process.exit(exitCode), 250);
}

console.log('\n[start] Launching RoadTrack RFI (Backend :4000 + Frontend :5173)...\n');

for (const svc of services) {
  const child = spawn('npm', ['run', 'dev'], {
    cwd: svc.cwd,
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  children.push(child);
  prefixStream(child.stdout, svc.name, svc.color);
  prefixStream(child.stderr, svc.name, svc.color);

  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[${svc.name}] exited unexpectedly with code ${code ?? 0}`);
      shutdown(code || 1);
    }
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
