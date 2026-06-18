const { execSync, spawnSync } = require('node:child_process');

function usage() {
  console.log('Usage: node scripts/kill-ports-win.js <port> [port2] [port3] ...');
}

if (process.platform !== 'win32') {
  console.log('[kill-ports] Windows-only helper (skipped).');
  process.exit(0);
}

const ports = process.argv.slice(2).map((s) => Number(s)).filter((n) => Number.isFinite(n) && n > 0);
if (ports.length === 0) {
  usage();
  process.exit(1);
}

function getPidsForPort(port) {
  // Example line:
  // TCP    0.0.0.0:3001           0.0.0.0:0              LISTENING       968
  const out = execSync('netstat -ano -p tcp', { encoding: 'utf8' });
  const pids = new Set();
  for (const line of out.split(/\r?\n/)) {
    if (!line.includes('LISTENING')) continue;
    if (!line.includes(':' + port)) continue;
    const parts = line.trim().split(/\s+/);
    const pid = Number(parts[parts.length - 1]);
    if (Number.isFinite(pid) && pid > 0) pids.add(pid);
  }
  return [...pids];
}

const killed = [];
for (const port of ports) {
  const pids = getPidsForPort(port);
  for (const pid of pids) {
    const r = spawnSync('taskkill', ['/PID', String(pid), '/F'], { stdio: 'ignore' });
    if (r.status === 0) killed.push({ port, pid });
  }
}

if (killed.length === 0) {
  console.log(`[kill-ports] No listeners found for ports: ${ports.join(', ')}`);
} else {
  const uniq = new Map();
  for (const { port, pid } of killed) uniq.set(`${pid}`, { port, pid });
  console.log(`[kill-ports] Killed ${uniq.size} process(es) for ports: ${ports.join(', ')}`);
}

