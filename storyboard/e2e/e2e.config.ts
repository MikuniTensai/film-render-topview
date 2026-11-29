import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';
import { chatgpt } from 'e2e/oauth/chatgpt';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Folder aplikasi yang diuji. Bawaan folder storyboard di atas e2e/; arahkan ke snapshot atau isi paket build
// lewat NITEMOVIE_APP_DIR supaya suite yang sama dipakai ulang.
const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(process.env.NITEMOVIE_APP_DIR || path.join(here, '..'));
// Paket NiteMovie membawa Node sendiri (node/node.exe). Pakai itu bila ada, supaya yang diuji sama dengan yang dipakai Ay.
const bundledNode = path.join(appDir, 'node', process.platform === 'win32' ? 'node.exe' : 'node');
const nodeBin = process.env.NITEMOVIE_NODE || (existsSync(bundledNode) ? bundledNode : process.execPath);

// 4417, bukan 4317: 4317 port NiteMovie milik Ay.
const PORT = 4417;
const url = `http://127.0.0.1:${PORT}`;

const app = {
  url,
  command: {
    executable: nodeBin,
    args: [path.join(here, 'scripts', 'launch.mjs')],
    cwd: here,
    // HOME, USERPROFILE, folder data, dan path Claude/Codex disetel launch.mjs ke folder sementara per run.
    env: {
      NITEMOVIE_APP_DIR: appDir,
      NITEMOVIE_E2E_TMP: path.join(here, '.tmp'),
      STORYBOARD_PORT: String(PORT),
    },
    log: '.e2e/logs/app.log',
    startupTimeout: 60_000,
    // Bawaan mati: run smoke selalu menyalakan server baru dengan data seed segar. Bug bash menyalakan
    // server sekali lalu dipakai bersama explorer (NITEMOVIE_E2E_REUSE=1).
    reuseExisting: process.env.NITEMOVIE_E2E_REUSE === '1',
  },
};

export default {
  tests: 'tests/**/*.e2e.ts',
  timeout: 90_000,
  retries: 0,
  workers: 4,
  agents: {
    default: {
      model: chatgpt('gpt-6-luna'),
      system:
        'You are a thorough QA agent testing NiteMovie, a local storyboard app whose UI is in Indonesian. ' +
        'Verify every outcome on screen. Never connect external services; Topview, Claude Code, and Codex are intentionally unavailable here.',
      context:
        'Vocabulary: "Proyek" = project, "Scene" = scene, "Panel" = storyboard panel, "Sub adegan" = sub-shot under a panel ' +
        '(numbered 01, 01.1, 01.2), "Prompt visual" = image prompt, "Aset" = asset (character/prop), "Gaya visual" = style prompt, ' +
        '"Lembar storyboard" = storyboard sheet, "Versi" = image version, "Galeri" = gallery, "Tandai" = mark a region on an image, ' +
        '"Pengaturan" = settings, "Urungkan" = undo, "Hapus" = delete, "Simpan" = save.',
    },
  },
  targets: [
    { name: 'desktop', engine: web({ viewport: { width: 1366, height: 768 }, locale: 'id-ID', timezoneId: 'Asia/Jakarta' }), app },
    { name: 'hp', engine: web({ viewport: { width: 390, height: 844 }, locale: 'id-ID', timezoneId: 'Asia/Jakarta' }), app },
    { name: 'hp360', engine: web({ viewport: { width: 360, height: 780 }, locale: 'id-ID', timezoneId: 'Asia/Jakarta' }), app },
  ],
} satisfies E2EConfig;
