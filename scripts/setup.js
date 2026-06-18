/**
 * Анхны суулгалт: .env үүсгэх (байхгүй бол), Prisma generate, migrate deploy, seed.
 * Дараалал: эхлээд Postgres + Redis асаасан байх (docker compose).
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');

function copyIfMissing(examplePath, envPath) {
  if (fs.existsSync(envPath)) {
    console.log(`[setup] байна: ${envPath}`);
    return;
  }
  if (!fs.existsSync(examplePath)) {
    console.error(`[setup] олдсонгүй: ${examplePath}`);
    process.exit(1);
  }
  fs.copyFileSync(examplePath, envPath);
  console.log(`[setup] үүсгэсэн: ${envPath} (.env.example-аас)`);
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: root,
    stdio: 'inherit',
    // Keep `shell: false` to avoid breaking when `cmd` contains spaces
    // (e.g. "C:\Program Files\nodejs\node.exe").
    shell: false,
    ...opts
  });
  if (r.status !== 0 && r.status !== null) {
    process.exit(r.status);
  }
  if (r.error) {
    console.error(r.error);
    process.exit(1);
  }
}

function runNpm(npmArgs) {
  if (process.platform === 'win32') {
    const comspec = process.env.ComSpec || 'cmd.exe';
    run(comspec, ['/d', '/s', '/c', 'npm', ...npmArgs]);
    return;
  }
  run('npm', npmArgs);
}

console.log('[setup] nulmis — анхны суулгалт\n');

copyIfMissing(path.join(root, 'backend', '.env.example'), path.join(root, 'backend', '.env'));
copyIfMissing(path.join(root, 'front', '.env.example'), path.join(root, 'front', '.env'));

console.log('\n[setup] prisma generate...');
runNpm(['run', 'prisma:generate']);

console.log('\n[setup] prisma migrate deploy (DB асаалттай эсэхийг шалгана)...');
run(process.execPath, [
  path.join(root, 'scripts', 'prisma-with-backend-env.js'),
  'migrate',
  'deploy',
  '--schema',
  'backend/prisma/schema.prisma'
]);

console.log('\n[setup] prisma db seed...');
run(process.execPath, [
  path.join(root, 'scripts', 'prisma-with-backend-env.js'),
  'db',
  'seed',
  '--schema',
  'backend/prisma/schema.prisma'
]);

console.log(`
[setup] Дууслаа.

Дараа нь:
  1) Docker:  cd backend && docker compose up -d
  2) Бүгд:    npm run dev:all   (эсвэл npm run dev болон npm run dev:front тусад нь)

Хэрэв migrate алдаа өгвөл Postgres асаалт, DATABASE_URL зөв эсэхийг шалга.
Одоо байгаа DB volume дээр pgcrypto дутвал: docker exec -it tears-postgres psql -U tears -d tears -c "CREATE EXTENSION IF NOT EXISTS pgcrypto;"
`);
