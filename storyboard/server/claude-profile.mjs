// Profil Claude Code untuk seluruh aplikasi (docs/kontrak-claude.md bagian 9): folder konfigurasi di home
// yang dikirim ke `claude` sebagai CLAUDE_CONFIG_DIR. Hanya nama folder yang dibaca, isinya tidak pernah.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLAUDE_PROFILE_FILE } from './config.mjs';

const DEFAULT_PROFILE = '.claude';
// Id ikut menjadi nama folder di home, jadi bentuknya dibatasi: tanpa pemisah path dan tanpa titik tambahan.
const PROFILE_PATTERN = /^\.claude(-[A-Za-z0-9_-]+)?$/;

let selected; // undefined = berkas belum dibaca, null = ikut lingkungan aplikasi

const profileDir = (id) => path.join(os.homedir(), id);

function isDir(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** Folder `.claude` dan `.claude-<nama>` di home. */
export function listProfiles() {
  let names;
  try {
    names = fs.readdirSync(os.homedir());
  } catch {
    return [];
  }
  return names.filter((name) => PROFILE_PATTERN.test(name) && isDir(profileDir(name))).sort();
}

function selectedProfile() {
  if (selected !== undefined) return selected;
  let saved = null;
  try {
    saved = JSON.parse(fs.readFileSync(CLAUDE_PROFILE_FILE, 'utf8'))?.profile;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  selected = typeof saved === 'string' && PROFILE_PATTERN.test(saved) ? saved : null;
  return selected;
}

/** Profil yang dipakai bila tidak ada pilihan: CLAUDE_CONFIG_DIR milik aplikasi, atau bawaan. null bila di luar daftar. */
function inheritedProfile(profiles) {
  const dir = process.env.CLAUDE_CONFIG_DIR;
  if (!dir) return profiles.includes(DEFAULT_PROFILE) ? DEFAULT_PROFILE : null;
  return profiles.find((id) => path.resolve(dir) === profileDir(id)) ?? null;
}

/** GET /api/claude/profile. Hanya nama folder; path lengkap tidak dikirim ke klien. */
export function profileState() {
  const profiles = listProfiles();
  return { profiles, selected: selectedProfile(), inherited: inheritedProfile(profiles) };
}

/** Menyimpan pilihan. `id` harus ada di listProfiles(), atau null untuk ikut lingkungan aplikasi. false bila ditolak. */
export function selectProfile(id) {
  if (id !== null && !listProfiles().includes(id)) return false;
  // Tulis ke berkas sementara lalu rename, supaya berkas tidak pernah setengah tertulis.
  fs.mkdirSync(path.dirname(CLAUDE_PROFILE_FILE), { recursive: true });
  fs.writeFileSync(`${CLAUDE_PROFILE_FILE}.tmp`, JSON.stringify({ profile: id }, null, 2));
  fs.renameSync(`${CLAUDE_PROFILE_FILE}.tmp`, CLAUDE_PROFILE_FILE);
  selected = id;
  return true;
}

/**
 * Pesan bila folder profil terpilih sudah tidak ada, selain itu null. Pemanggil berhenti tanpa menjalankan
 * `claude`: tidak pindah diam-diam ke akun lain, dan folder yang dihapus Ay tidak dibuat lagi oleh Claude Code.
 */
export function missingProfile() {
  const id = selectedProfile();
  if (id === null || listProfiles().includes(id)) return null;
  return `Folder profil Claude Code "${id}" tidak ada lagi di komputer ini. Pilih profil lain di Pengaturan.`;
}

/** Memasang profil terpilih ke lingkungan proses anak. Tanpa pilihan, `env` dikembalikan apa adanya. */
export function withProfile(env) {
  const id = selectedProfile();
  // Profil bawaan berarti tanpa variabel, bukan CLAUDE_CONFIG_DIR=~/.claude: dengan nilai itu `claude auth status`
  // melaporkan login tanpa data akun, tidak sama dengan tanpa variabel (dicek 27 Nov 2026, claude 2.1.332).
  if (id === DEFAULT_PROFILE) delete env.CLAUDE_CONFIG_DIR;
  else if (id !== null) env.CLAUDE_CONFIG_DIR = profileDir(id);
  return env;
}
