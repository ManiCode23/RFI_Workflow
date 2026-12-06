import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';

const services = [
  { name: 'backend', cwd: path.join(rootDir, 'backend'), color: '\x1b[36m' },
  { name: 'frontend', cwd: path.join(rootDir, 'frontend'), color: '\x1b[35m' },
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

console.log('Starting RoadTrack RFI (backend + frontend)...');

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
