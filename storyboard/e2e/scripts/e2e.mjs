// Menjalankan CLI e2e terpasang dengan telemetri mati, sama di PowerShell, cmd, dan bash.
// Dipakai skrip npm: `npm run smoke`, `npm run rilis`.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const e2eDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(e2eDir, 'node_modules', 'e2e', 'dist', 'cli', 'bin.js');
const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: e2eDir,
  stdio: 'inherit',
  env: { ...process.env, E2E_TELEMETRY_DISABLED: '1' },
});
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 130 : 1)));
