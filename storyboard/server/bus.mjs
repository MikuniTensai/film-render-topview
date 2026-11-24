import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { DATA_DIR, LOG_FILE } from './config.mjs';

// Satu saluran event untuk SSE: 'event' membawa { type, data }.
export const bus = new EventEmitter();
bus.setMaxListeners(50);

export function emit(type, data) {
  bus.emit('event', { type, data });
}

const LOG_LIMIT = 500;
const entries = [];
let seq = 0;

/**
 * Catatan tanpa projectId bersifat umum (misalnya koneksi Topview) dan tampil
 * di log semua proyek. Catatan dengan projectId hanya tampil di proyeknya.
 */
export function log(level, message, { projectId, detail } = {}) {
  const entry = {
    id: ++seq,
    time: new Date().toISOString(),
    level,
    message,
    ...(projectId ? { projectId } : {}),
    ...(detail ? { detail } : {}),
  };
  entries.push(entry);
  if (entries.length > LOG_LIMIT) entries.shift();
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n');
  } catch {
    // Log berkas hanya pelengkap. Gagal menulisnya tidak boleh menghentikan generate.
  }
  emit('log', entry);
  return entry;
}

export function recentLog(projectId) {
  return entries.filter((entry) => !entry.projectId || entry.projectId === projectId);
}
