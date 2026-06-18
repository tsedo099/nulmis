/**
 * Load backend/.env onto process.env (override), then run prisma CLI args.
 * Fixes Windows + repo-root runs where Prisma does not read backend/.env.
 */
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const dotenv = require('dotenv');

const root = path.resolve(__dirname, '..');
const envPath = path.join(root, 'backend', '.env');
const dotenvResult = dotenv.config({ path: envPath });
if (dotenvResult.parsed) {
  for (const [key, value] of Object.entries(dotenvResult.parsed)) {
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

const prismaBin = path.join(root, 'node_modules', 'prisma', 'build', 'index.js');
const args = [...process.argv.slice(2)];

const r = spawnSync(process.execPath, [prismaBin, ...args], {
  stdio: 'inherit',
  cwd: root,
  env: process.env
});

process.exit(r.status === null ? 1 : r.status);
