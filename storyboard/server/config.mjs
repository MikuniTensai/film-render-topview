import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(here, '..');
export const PUBLIC_DIR = path.join(ROOT, 'public');
export const DATA_DIR = process.env.STORYBOARD_DATA_DIR
  ? path.resolve(process.env.STORYBOARD_DATA_DIR)
  : path.join(ROOT, 'data');
export const AUTH_FILE = path.join(DATA_DIR, 'auth.json');
export const LOG_FILE = path.join(DATA_DIR, 'log.jsonl');
// Batas gambar acuan per model yang dipelajari dari galat Topview (server/reference-limits.mjs).
export const REFERENCE_LIMITS_FILE = path.join(DATA_DIR, 'reference-limits.json');
// Profil Claude Code terpilih untuk seluruh aplikasi (server/claude-profile.mjs).
export const CLAUDE_PROFILE_FILE = path.join(DATA_DIR, 'claude-profile.json');

// Bobot model cek kemiripan wajah (server/face-models.mjs). Tidak ikut git: diunduh `npm run model:wajah`, dan ikut
// paket NiteMovie lewat scripts/siapkan-tauri.mjs.
export const FACE_MODELS_DIR = process.env.STORYBOARD_FACE_MODELS_DIR
  ? path.resolve(process.env.STORYBOARD_FACE_MODELS_DIR)
  : path.join(ROOT, 'models');

// Satu folder per proyek: data/projects/<id>/{project.json, images/, trash/}.
export const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
// Proyek yang dihapus dipindah ke sini, tidak dimusnahkan.
export const DELETED_PROJECTS_DIR = path.join(DATA_DIR, 'trash-projects');

// Id proyek ikut menjadi nama folder dan bagian alamat gambar, jadi bentuknya
// dibatasi ketat supaya tidak bisa dipakai keluar dari folder data.
export const PROJECT_ID_PATTERN = /^pr_[0-9a-f]{12}$/;

export const projectDir = (projectId) => path.join(PROJECTS_DIR, projectId);
export const projectFile = (projectId) => path.join(PROJECTS_DIR, projectId, 'project.json');
export const imagesDir = (projectId) => path.join(PROJECTS_DIR, projectId, 'images');
export const trashDir = (projectId) => path.join(PROJECTS_DIR, projectId, 'trash');
// Gambar aset disalin ke sini, terpisah dari gambar panel, supaya tetap ada walau gambar panelnya dihapus.
export const assetsDir = (projectId) => path.join(PROJECTS_DIR, projectId, 'assets');
// Klip video hasil Topview (skema v5, docs/kontrak-video.md).
export const videosDir = (projectId) => path.join(PROJECTS_DIR, projectId, 'videos');
// Versi lagu dan audio acuan (skema v7, docs/kontrak-musik.md).
export const musicDir = (projectId) => path.join(PROJECTS_DIR, projectId, 'music');
// Potongan dan hasil Codex milik versi hasil tandai (docs/kontrak-tandai.md bagian 6). Dibuat saat pertama dipakai,
// bukan saat proyek dimuat, supaya proyek yang belum pernah ditandai tidak berubah.
export const marksDir = (projectId) => path.join(PROJECTS_DIR, projectId, 'marks');

// Tata letak lama (satu proyek langsung di data/), dipindahkan saat server mulai.
export const LEGACY_PROJECT_FILE = path.join(DATA_DIR, 'project.json');
export const LEGACY_IMAGES_DIR = path.join(DATA_DIR, 'images');
export const LEGACY_TRASH_DIR = path.join(DATA_DIR, 'trash');

// Port harus tetap: redirect URI OAuth didaftarkan ke Topview dengan port ini.
// Kalau diganti, aplikasi mendaftar ulang sebagai klien baru dan Ay perlu login lagi.
export const PORT = Number(process.env.STORYBOARD_PORT || 4317);
export const ORIGIN = `http://localhost:${PORT}`;
export const REDIRECT_URL = `${ORIGIN}/oauth/callback`;

// Bisa diarahkan ke server MCP lain (uji integrasi memakai server tiruan lokal).
export const MCP_URL = process.env.STORYBOARD_MCP_URL || 'https://mcp-browser.topview.ai';
export const MCP_SCOPE = 'mcp:tools';

// Jeda antarcek status gambar di Topview.
export const POLL_INTERVAL = Number(process.env.STORYBOARD_POLL_MS || 4000);

// Batas dari schema submit_topview_canvas_generation_task (prompt maxLength 4000).
export const PROMPT_MAX = 4000;

// Model gambar proyek baru bila daftar model Topview belum pernah terbaca sejak server jalan
// (keputusan Ay 25 Nov 2026: GPT Image 2, model `preferred` Topview untuk gambar saat itu).
export const FALLBACK_IMAGE_SETTINGS = { model: 'gpt-image-2', resolution: '1K', quality: 'medium' };

// Batas waktu satu panggilan `claude -p` (keputusan Ay no. 15: 3 menit).
export const CLAUDE_TIMEOUT_MS = Number(process.env.STORYBOARD_CLAUDE_TIMEOUT_MS || 180_000);

// Batas waktu satu `codex exec` untuk gambar panel. Uji nyata 25 Nov 2026: satu panggilan image_gen
// sekitar 114 detik (uji-codex/2026-11-25-intro/hasil/CATATAN.md), jadi 5 menit memberi ruang.
export const CODEX_TIMEOUT_MS = Number(process.env.STORYBOARD_CODEX_TIMEOUT_MS || 300_000);
