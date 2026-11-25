// Menyiapkan salinan aplikasi Node (server, tampilan, dependensi produksi) di
// src-tauri/aplikasi-node supaya paket Tauri tidak bergantung pada folder kerja ini.
// Dijalankan otomatis oleh `npm run tauri:build`; jalankan manual sebelum `cargo build`.
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dest = path.join(root, 'src-tauri', 'aplikasi-node');

// Folder ini hasil build, dibuat ulang tiap kali supaya berkas yang sudah dihapus dari server/ tidak ikut.
rmSync(dest, { recursive: true, force: true });
for (const item of ['server', 'public', 'package.json', 'package-lock.json']) {
  cpSync(path.join(root, item), path.join(dest, item), { recursive: true });
}
// --no-bin-links: paket tidak butuh node_modules/.bin, dan symlink tidak perlu ikut ke resource Tauri.
execFileSync('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-bin-links', '--no-audit', '--no-fund'], {
  cwd: dest,
  stdio: 'inherit',
});
console.log(`Aplikasi Node disiapkan di ${dest}`);
