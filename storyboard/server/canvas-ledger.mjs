// KK1, KK2: buku node per canvas (docs/kontrak-kanvas.md bagian 5). Mencatat tiap node yang dibuat NiteMovie,
// supaya node yang pemiliknya sudah dihapus tetap dikenal sebagai buatan NiteMovie. Berkasnya di folder data,
// terpisah dari project.json (tanpa skema v10). Hanya nodeId, jenis, judul, dan kunci label yang disimpan:
// alamat unggah tidak pernah masuk.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, projectDir } from './config.mjs';
import { log } from './bus.mjs';
import { collectNodeIds } from './canvas-layout.mjs';

export const LEDGER_DIR = path.join(DATA_DIR, 'canvas-ledger');
const CANVAS_ID = /^[\w.:@-]{1,128}$/;
const NODE_ID = /^node_[A-Za-z0-9_-]{1,128}$/;

export function ledgerFile(canvasId) {
  if (!CANVAS_ID.test(canvasId || '')) throw new Error('canvasId tidak valid untuk buku node.');
  // ":" dan "@" tidak aman di nama berkas Windows.
  return path.join(LEDGER_DIR, `${canvasId.replace(/[:@]/g, '_')}.json`);
}

export function readLedger(canvasId) {
  try {
    const saved = JSON.parse(fs.readFileSync(ledgerFile(canvasId), 'utf8'));
    if (saved && typeof saved.nodes === 'object') return { version: 1, canvasId, seededAt: null, ...saved };
  } catch {
    // belum ada atau rusak: mulai kosong
  }
  return { version: 1, canvasId, seededAt: null, nodes: {} };
}

function writeLedger(ledger) {
  fs.mkdirSync(LEDGER_DIR, { recursive: true });
  const file = ledgerFile(ledger.canvasId);
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(ledger, null, 2));
  fs.renameSync(temp, file);
}

/**
 * Mencatat satu node buatan NiteMovie. Tidak pernah melempar galat: node sudah dibuat di Topview, jadi
 * gagal mencatat tidak boleh membuat pemanggil mengulang dan membuat node kedua.
 */
export function recordNode(canvasId, nodeId, { kind, title = null, key = null } = {}) {
  try {
    if (!NODE_ID.test(nodeId || '')) return;
    const ledger = readLedger(canvasId);
    const known = ledger.nodes[nodeId];
    ledger.nodes[nodeId] = {
      kind: kind || known?.kind || null,
      title: title ? String(title).slice(0, 200) : known?.title || null,
      key: key || known?.key || null,
      createdAt: known?.createdAt || new Date().toISOString(),
      source: known?.source || 'created',
    };
    writeLedger(ledger);
  } catch (err) {
    log('warn', `Buku node canvas tidak tertulis untuk ${nodeId}: ${err.message}`);
  }
}

/** nodeId di canvas ini dari cadangan project.v*.json (node lama yang pemetaannya sudah tertimpa). */
function backupNodeIds(projectId, canvasId) {
  const out = new Set();
  let files = [];
  try {
    files = fs.readdirSync(projectDir(projectId)).filter((name) => /^project\.v\d+\.json$/.test(name));
  } catch {
    return out;
  }
  for (const name of files) {
    try {
      collectNodeIds(JSON.parse(fs.readFileSync(path.join(projectDir(projectId), name), 'utf8')), canvasId, out);
    } catch {
      // cadangan rusak dilewati; isinya hanya pelengkap
    }
  }
  return out;
}

/**
 * Buku node lengkap dengan isian awal dari proyek dan cadangannya (bagian 5.2 kontrak). Tidak menulis berkas;
 * `persist: true` menyimpan hasilnya (dipakai saat Rapikan dijalankan, bukan saat pratinjau).
 */
export function seededLedger(canvasId, projects, { persist = false } = {}) {
  const ledger = readLedger(canvasId);
  if (ledger.seededAt) return ledger;
  const at = new Date().toISOString();
  for (const project of projects) {
    for (const id of [...collectNodeIds(project, canvasId), ...backupNodeIds(project.id, canvasId)]) {
      if (!ledger.nodes[id] && NODE_ID.test(id)) ledger.nodes[id] = { kind: null, title: null, key: null, createdAt: null, source: 'seed' };
    }
  }
  ledger.seededAt = at;
  if (persist) writeLedger(ledger);
  return ledger;
}
