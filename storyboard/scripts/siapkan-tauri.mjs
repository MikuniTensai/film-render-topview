// Menyiapkan salinan aplikasi Node (server, tampilan, dependensi produksi, dan biner Node
// resmi) di src-tauri/aplikasi-node supaya paket Tauri tidak bergantung pada folder kerja
// ini maupun Node yang terpasang di PC.
// Dijalankan otomatis oleh `npm run tauri:build`; jalankan manual sebelum `cargo build`.
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchFaceModels } from './unduh-model-wajah.mjs';

// Node LTS (Krypton) rilis 10 Nov 2026, rilis keamanan. sha256 dari baris berkas yang sama di
// https://nodejs.org/dist/v24.22.3/SHASUMS256.txt. Kunci: process.platform-process.arch mesin yang membangun.
const NODE_VERSION = 'v24.22.3';
const NODE_BUILDS = {
  'linux-x64': { name: 'linux-x64', ext: 'tar.xz', sha256: '4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb' },
  'win32-x64': { name: 'win-x64', ext: 'zip', sha256: 'e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f' },
  'darwin-arm64': { name: 'darwin-arm64', ext: 'tar.gz', sha256: 'ff6e17d4874b76d272212b908cc020d6e815fba5a6c7eaaa06add725840307fd' },
  'darwin-x64': { name: 'darwin-x64', ext: 'tar.gz', sha256: '977614af0504c81045e7fd85596dbca0e5f951b96681516dadafedcca8c447f7' },
};
const WINDOWS = process.platform === 'win32';
const build = NODE_BUILDS[`${process.platform}-${process.arch}`];
if (!build) {
  throw new Error(`Belum ada Node bawaan untuk ${process.platform}-${process.arch}. Yang tersedia: ${Object.keys(NODE_BUILDS).join(', ')}.`);
}
const top = `node-${NODE_VERSION}-${build.name}`;
const NODE_TARBALL = `${top}.${build.ext}`;
const NODE_SHA256 = build.sha256;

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
const npmArgs = ['ci', '--omit=dev', '--ignore-scripts', '--no-bin-links', '--no-audit', '--no-fund'];
// npm di Windows adalah npm.cmd, yang hanya bisa dijalankan lewat shell; argumennya tetap tanpa spasi.
if (WINDOWS) execSync(`npm ${npmArgs.join(' ')}`, { cwd: dest, stdio: 'inherit' });
else execFileSync('npm', npmArgs, { cwd: dest, stdio: 'inherit' });

// onnxruntime-web membawa 145 MB varian browser (WebGPU, WebGL, JSEP). Server hanya memuat entri Node dan satu wasm
// (server/face-engine.mjs), jadi sisanya tidak ikut paket.
const ORT_KEEP = ['ort.node.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];
const ortDist = path.join(dest, 'node_modules', 'onnxruntime-web', 'dist');
for (const name of ORT_KEEP) if (!existsSync(path.join(ortDist, name))) throw new Error(`onnxruntime-web tidak punya dist/${name}; cek versinya.`);
for (const name of readdirSync(ortDist)) if (!ORT_KEEP.includes(name)) rmSync(path.join(ortDist, name), { recursive: true });

// Bobot model cek kemiripan wajah: diunduh sekali ke storyboard/models (sha256 dicek), lalu disalin ke paket.
cpSync(await fetchFaceModels(), path.join(dest, 'models'), { recursive: true });

// Hanya node (Windows: node.exe) dan LICENSE; npm, corepack, dan header tidak dipakai server.
// Letaknya harus sama dengan node_bin() di src-tauri/src/main.rs.
const tarball = await nodeTarball();
const unpack = mkdtempSync(path.join(cacheDir, 'buka-'));
const nodeIn = WINDOWS ? 'node.exe' : 'bin/node';
const nodeOut = path.join(dest, 'node', ...nodeIn.split('/'));
// tar bawaan Windows (bsdtar) bisa membuka zip; tar Git Bash di PATH tidak, jadi path-nya ditulis lengkap.
const tar = WINDOWS ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
// -xf saja: GNU tar dan bsdtar mengenali sendiri xz, gzip, dan zip saat membaca.
execFileSync(tar, ['-xf', tarball, '-C', unpack, `${top}/${nodeIn}`, `${top}/LICENSE`]);
mkdirSync(path.dirname(nodeOut), { recursive: true });
renameSync(path.join(unpack, top, ...nodeIn.split('/')), nodeOut);
renameSync(path.join(unpack, top, 'LICENSE'), path.join(dest, 'node', 'LICENSE'));
rmSync(unpack, { recursive: true, force: true });
const version = execFileSync(nodeOut, ['--version'], { encoding: 'utf8' }).trim();
if (version !== NODE_VERSION) throw new Error(`Node bawaan melapor ${version}, seharusnya ${NODE_VERSION}.`);

console.log(`Aplikasi Node disiapkan di ${dest} (Node ${version}, ${NODE_TARBALL} sha256 cocok)`);
