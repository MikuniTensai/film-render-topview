// Menyiapkan salinan aplikasi Node (server, tampilan, dependensi produksi, dan biner Node
// resmi) di src-tauri/aplikasi-node supaya paket Tauri tidak bergantung pada folder kerja
// ini maupun Node yang terpasang di PC.
// Dijalankan otomatis oleh `npm run tauri:build`; jalankan manual sebelum `cargo build`.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Node LTS (Krypton) rilis 10 Nov 2026, rilis keamanan. sha256 dari
// https://nodejs.org/dist/v24.22.3/SHASUMS256.txt baris node-v24.22.3-linux-x64.tar.xz.
const NODE_VERSION = 'v24.22.3';
const NODE_TARBALL = `node-${NODE_VERSION}-linux-x64.tar.xz`;
const NODE_SHA256 = '4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dest = path.join(root, 'src-tauri', 'aplikasi-node');
const cacheDir = path.join(root, 'src-tauri', 'target', 'unduhan-node');

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Tarball Node resmi, diunduh sekali ke target/ dan selalu dicek sha256-nya. */
async function nodeTarball() {
  const file = path.join(cacheDir, NODE_TARBALL);
  if (!existsSync(file)) {
    mkdirSync(cacheDir, { recursive: true });
    const url = `https://nodejs.org/dist/${NODE_VERSION}/${NODE_TARBALL}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Unduh ${url} gagal: HTTP ${res.status}`);
    const tmp = `${file}.unduh`;
    writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
    renameSync(tmp, file);
  }
  const actual = sha256(file);
  if (actual !== NODE_SHA256) {
    throw new Error(`sha256 ${NODE_TARBALL} tidak cocok: ${actual}, seharusnya ${NODE_SHA256}. Hapus ${file} lalu ulangi.`);
  }
  return file;
}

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

// Hanya bin/node dan LICENSE; npm, corepack, dan header tidak dipakai server.
const tarball = await nodeTarball();
const unpack = mkdtempSync(path.join(cacheDir, 'buka-'));
const top = `node-${NODE_VERSION}-linux-x64`;
execFileSync('tar', ['-xJf', tarball, '-C', unpack, `${top}/bin/node`, `${top}/LICENSE`]);
mkdirSync(path.join(dest, 'node', 'bin'), { recursive: true });
renameSync(path.join(unpack, top, 'bin', 'node'), path.join(dest, 'node', 'bin', 'node'));
renameSync(path.join(unpack, top, 'LICENSE'), path.join(dest, 'node', 'LICENSE'));
rmSync(unpack, { recursive: true, force: true });
const version = execFileSync(path.join(dest, 'node', 'bin', 'node'), ['--version'], { encoding: 'utf8' }).trim();
if (version !== NODE_VERSION) throw new Error(`Node bawaan melapor ${version}, seharusnya ${NODE_VERSION}.`);

console.log(`Aplikasi Node disiapkan di ${dest} (Node ${version}, ${NODE_TARBALL} sha256 cocok)`);
