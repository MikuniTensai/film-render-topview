// Server NiteMovie untuk e2e, terisolasi dari data, home, dan login Ay.
// Dijalankan app.command di e2e.config.ts. Satu proses: lingkungan disetel, data sintetis diisi, lalu
// server/index.mjs aplikasi diimpor di proses yang sama, supaya runner cukup menghentikan satu proses
// dan tidak ada server yatim yang masih memegang port.
//
// Folder aplikasi: NITEMOVIE_APP_DIR (bawaan folder storyboard di atas e2e/). Bisa repo, snapshot, atau
// isi paket build, selama berisi server/, public/, dan node_modules/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const e2eDir = path.resolve(here, '..');
const appDir = path.resolve(process.env.NITEMOVIE_APP_DIR || path.join(e2eDir, '..'));
const tmpRoot = path.resolve(process.env.NITEMOVIE_E2E_TMP || path.join(e2eDir, '.tmp'));

for (const part of ['server/index.mjs', 'server/store.mjs', 'public/index.html']) {
  if (!fs.existsSync(path.join(appDir, part))) {
    console.error(`[e2e] Folder aplikasi tidak lengkap: ${path.join(appDir, part)} tidak ada. Periksa NITEMOVIE_APP_DIR.`);
    process.exit(2);
  }
}

// Folder baru per run. Tidak pernah dihapus otomatis: isinya bukti bila tes gagal, dan menghapus berkas butuh izin Owner.
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const runDir = path.join(tmpRoot, `run-${stamp}-${process.pid}`);
const dataDir = path.join(runDir, 'data');
const homeDir = path.join(runDir, 'home');
const codexHome = path.join(runDir, 'codex-home');
const missing = path.join(runDir, 'tidak-ada');
for (const dir of [dataDir, codexHome, ...['.claude', '.claude-uji-a', '.claude-uji-b'].map((name) => path.join(homeDir, name))]) {
  fs.mkdirSync(dir, { recursive: true });
}

// Harus sebelum impor apa pun dari aplikasi: config.mjs membaca port dan folder data saat dimuat.
Object.assign(process.env, {
  STORYBOARD_PORT: process.env.STORYBOARD_PORT || '4417',
  STORYBOARD_DATA_DIR: dataDir,
  // Alamat lokal yang tidak menjawab: tidak ada OAuth atau koneksi ke Topview sungguhan.
  STORYBOARD_MCP_URL: 'http://127.0.0.1:9',
  // Path yang tidak ada. Runner aplikasi tidak jatuh ke PATH bila variabel ini diisi (resolveBin, resolveCodexBin).
  STORYBOARD_CLAUDE_BIN: path.join(missing, 'claude.exe'),
  STORYBOARD_CODEX_BIN: path.join(missing, 'codex.exe'),
  CODEX_HOME: codexHome,
  // os.homedir() di Windows membaca USERPROFILE, di Linux dan macOS HOME. Tanpa ini Node jatuh ke profil Ay.
  USERPROFILE: homeDir,
  HOME: homeDir,
});
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.STORYBOARD_STOP_ON_STDIN_END;

if (process.env.STORYBOARD_PORT === '4317') {
  console.error('[e2e] Port 4317 milik NiteMovie. Server uji menolak memakainya.');
  process.exit(2);
}

console.log(`[e2e] aplikasi: ${appDir}`);
console.log(`[e2e] node: ${process.version} (${process.execPath})`);
console.log(`[e2e] folder run: ${runDir}`);

if (process.env.NITEMOVIE_E2E_SEED !== '0') {
  const { seed } = await import(pathToFileURL(path.join(here, 'seed.mjs')).href);
  const result = await seed(appDir);
  console.log(`[e2e] seed: ${result.projects} proyek, ${result.images} gambar sintetis`);
}

const server = await import(pathToFileURL(path.join(appDir, 'server', 'index.mjs')).href);
await server.ready;
console.log(`[e2e] siap di http://127.0.0.1:${process.env.STORYBOARD_PORT}`);
