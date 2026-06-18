/**
 * Auth / Chat / Front (Vite) асаалттай эсэхийг хурдан шалгана.
 * Ажиллуулах: npm run check   (nulmis/ корень)
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

function loadBackendEnv() {
  const envPath = path.join(__dirname, '..', 'backend', '.env');
  if (!fs.existsSync(envPath)) return {};
  const out = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[m[1]] = v;
  }
  return out;
}

const env = { ...loadBackendEnv(), ...process.env };
const AUTH_PORT = Number(env.AUTH_PORT) || 3001;
const CHAT_PORT = Number(env.CHAT_PORT) || 3002;
const FRONT_PORT = Number(env.VITE_DEV_PORT || env.FRONT_PORT) || 5173;

function httpGet({ hostname, port, pathname, timeoutMs = 4000 }) {
  return new Promise((resolve) => {
    const req = http.request(
      { hostname, port, path: pathname, method: 'GET', timeout: timeoutMs },
      (res) => {
        res.resume();
        resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode });
      }
    );
    req.on('error', (err) => resolve({ ok: false, status: 0, error: err.code || err.message }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, status: 0, error: 'timeout' });
    });
    req.end();
  });
}

async function main() {
  console.log('Сервисүүдийг шалгаж байна…\n');

  const auth = await httpGet({ hostname: '127.0.0.1', port: AUTH_PORT, pathname: '/health' });
  const chat = await httpGet({ hostname: '127.0.0.1', port: CHAT_PORT, pathname: '/health' });
  let front = await httpGet({ hostname: '127.0.0.1', port: FRONT_PORT, pathname: '/' });
  if (!front.ok && String(front.error || '').includes('ECONNREFUSED')) {
    front = await httpGet({ hostname: 'localhost', port: FRONT_PORT, pathname: '/' });
  }

  const rows = [
    { label: `Auth service`, port: AUTH_PORT, path: '/health', ...auth },
    { label: `Chat service`, port: CHAT_PORT, path: '/health', ...chat },
    { label: `Front (Vite)`, port: FRONT_PORT, path: '/', ...front }
  ];

  for (const r of rows) {
    const url = `http://127.0.0.1:${r.port}${r.path}`;
    if (r.ok) {
      console.log(`  OK   ${r.label.padEnd(18)} ${url}  → HTTP ${r.status}`);
    } else {
      console.log(`  FAIL ${r.label.padEnd(18)} ${url}  → ${r.error || `HTTP ${r.status}`}`);
    }
  }

  console.log('\nГүн шалгалт (DB + Redis):');
  const authReady = await httpGet({ hostname: '127.0.0.1', port: AUTH_PORT, pathname: '/ready' });
  const chatReady = await httpGet({ hostname: '127.0.0.1', port: CHAT_PORT, pathname: '/ready' });
  console.log(
    authReady.ok
      ? `  OK   Auth /ready   → HTTP ${authReady.status}`
      : `  FAIL Auth /ready   → ${authReady.error || `HTTP ${authReady.status}`}`
  );
  console.log(
    chatReady.ok
      ? `  OK   Chat /ready   → HTTP ${chatReady.status}`
      : `  FAIL Chat /ready   → ${chatReady.error || `HTTP ${chatReady.status}`}`
  );

  const all =
    auth.ok &&
    chat.ok &&
    front.ok &&
    authReady.ok &&
    chatReady.ok;
  console.log(all ? '\nБүх шалгалт амжилттай.\n' : '\nЗарим сервис асаагүй эсвэл алдаатай. `npm run dev:all` ажиллуулсан эсэхээ шалга.\n');
  process.exit(all ? 0 : 1);
}

main();
