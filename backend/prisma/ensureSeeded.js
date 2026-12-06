import { PrismaClient } from '@prisma/client';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const prisma = new PrismaClient();

async function ensureSeeded() {
  try {
    const [userCount, packageCount] = await Promise.all([
      prisma.user.count(),
      prisma.package.count(),
    ]);

    if (userCount === 0 || packageCount === 0) {
      console.log('[db] Empty database detected. Running initial seed (demo accounts & sample packages)...');
      await prisma.$disconnect();
      const res = spawnSync('node', [path.join(__dirname, 'seed.js')], {
        cwd: path.resolve(__dirname, '..'),
        stdio: 'inherit',
      });
      if (res.status !== 0) {
        process.exit(res.status || 1);
      }
      return;
    }

    console.log(
      `[db] Connected and ready (${userCount} users, ${packageCount} packages). Skipping seed to preserve existing data.`
    );
  } finally {
    await prisma.$disconnect();
  }
}

ensureSeeded().catch((err) => {
  console.error('[db] Failed to check or seed database:', err.message);
  process.exit(1);
});
