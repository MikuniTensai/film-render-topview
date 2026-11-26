// KN4: Rapikan canvas (docs/kontrak-kanvas.md bagian 3 dan 7). Pratinjau hanya membaca; jalan butuh `confirm`
// dan `planSha`. Urutan jalan: perbarui kartu, unggah gambar aktif, baca state, pindahkan arsip, pindahkan yang
// dipakai, buat atau perbarui label, baca state untuk mencocokkan. Tidak ada node yang dihapus (keputusan 19) dan
// tidak ada generate, jadi tanpa kredit.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, imagesDir } from './config.mjs';
import { emit, log } from './bus.mjs';
import * as store from './store.mjs';
import * as topview from './topview.mjs';
import { mountAsset, mountOutfit } from './asset-topview.mjs';
import { canvasDrift, canvasSnapshot, collectNodeIds, planTidy, uploadMime } from './canvas-layout.mjs';
import { seededLedger } from './canvas-ledger.mjs';

export const JOURNAL_DIR = path.join(DATA_DIR, 'canvas-tidy');
export const FIXED_LINES = ['Tidak ada yang dihapus.', 'Tanpa kredit Topview.'];
const running = new Set();

function journalFile(projectId, canvasId) {
  return path.join(JOURNAL_DIR, `${projectId}-${canvasId.replace(/[^\w.-]/g, '_')}.json`);
}

export function readJournal(projectId, canvasId) {
  try {
    return JSON.parse(fs.readFileSync(journalFile(projectId, canvasId), 'utf8'));
  } catch {
    return null;
  }
}

function writeJournal(journal) {
  fs.mkdirSync(JOURNAL_DIR, { recursive: true });
  const file = journalFile(journal.projectId, journal.canvasId);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(journal, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

function requireReady(projectId) {
  const project = store.getProject(projectId);
  const { canvasId } = project.settings;
  if (!canvasId) throw new store.InputError('Canvas tujuan belum dipilih. Pilih atau buat canvas di tab Pengaturan.');
  if (!topview.isConnected()) throw new topview.NotConnectedError();
  return { project, canvasId };
}

const activeJob = (owner) => Boolean(owner.job && owner.job.status !== 'failed');

/** Alasan Rapikan ditahan, atau null. */
function busyReason(project, canvasId) {
  if (running.has(project.id) || running.has(canvasId)) return 'Rapikan canvas lain sedang berjalan.';
  const panels = project.scenes.flatMap((scene) => scene.panels);
  if (panels.some(activeJob)) return 'Ada gambar panel yang sedang dibuat. Tunggu sampai selesai.';
  if (project.scenes.flatMap((scene) => scene.clips).some(activeJob)) return 'Ada klip yang sedang dibuat. Tunggu sampai selesai.';
  if (project.assets.some((asset) => activeJob(asset) || (asset.outfits || []).some(activeJob))) return 'Ada gambar aset atau setelan yang sedang dibuat. Tunggu sampai selesai.';
  return null;
}

/** Baca canvas dan hitung rencana. Hanya tool baca: state dan node details. */
async function readPlan(projectId, canvasId, { persistLedger = false } = {}) {
  const project = store.getProject(projectId);
  const others = store.allProjects().filter((item) => item.id !== project.id);
  const otherNodeIds = new Set();
  for (const other of others) collectNodeIds(other, canvasId, otherNodeIds);
  const ledger = seededLedger(canvasId, [project, ...others], { persist: persistLedger });
  const { nodes } = await topview.getCanvasState(canvasId);
  const own = collectNodeIds(project, canvasId);
  const candidates = nodes.filter((node) => !node.parentId && (own.has(node.id) || ledger.nodes[node.id]) && !otherNodeIds.has(node.id)).map((node) => node.id);
  const flags = candidates.length ? await topview.getNodeFlags(canvasId, candidates) : new Map();
  const unavailableImageIds = new Set();
  for (const scene of project.scenes) {
    for (const panel of scene.panels) {
      for (const image of panel.images) {
        if (image.nodeId || !uploadMime(image)) continue;
        if (!fs.existsSync(path.join(imagesDir(project.id), image.file))) unavailableImageIds.add(image.id);
      }
    }
  }
  return planTidy({ project, canvasId, nodes, flags, ledger, otherNodeIds, unavailableImageIds });
}

export async function previewTidy(projectId) {
  const { project, canvasId } = requireReady(projectId);
  const plan = await readPlan(projectId, canvasId);
  return { ...plan, busy: busyReason(project, canvasId), fixed: FIXED_LINES, journal: journalSummary(readJournal(projectId, canvasId)) };
}

function countsLine(counts) {
  return `${counts.scene} di baris scene, ${counts.asset} di area aset, ${counts.uploads} diunggah, ${counts.cardUpdates} kartu diperbarui, ${counts.archive} diarsipkan, ${counts.unknown} tidak dikenal dibiarkan`;
}

function journalSummary(journal) {
  if (!journal) return null;
  const { status, startedAt, finishedAt, failedStep, error, result, created } = journal;
  return {
    status,
    startedAt,
    finishedAt: finishedAt || null,
    failedStep: failedStep || null,
    error: error || null,
    result: result || null,
    created,
    canRestore: Object.keys(journal.original || {}).length > 0,
  };
}

function lock(project, canvasId) {
  const reason = busyReason(project, canvasId);
  if (reason) throw new store.ConflictError('busy', reason);
  running.add(project.id);
  running.add(canvasId);
  return () => {
    running.delete(project.id);
    running.delete(canvasId);
  };
}

/** "Rapikan canvas" setelah pratinjau. `planSha` harus sama dengan rencana yang dihitung ulang sekarang. */
export async function runTidy(projectId, { confirm, planSha } = {}) {
  if (confirm !== true) throw new store.InputError('Rapikan canvas butuh konfirmasi (confirm: true) dari pratinjau.');
  if (typeof planSha !== 'string' || !/^[0-9a-f]{64}$/.test(planSha)) throw new store.InputError('planSha dari pratinjau wajib dikirim.');
  const { project, canvasId } = requireReady(projectId);
  const unlock = lock(project, canvasId);
  try {
    const plan = await readPlan(projectId, canvasId);
    if (plan.planSha !== planSha) {
      throw new store.ConflictError('plan-changed', 'Canvas atau proyek berubah sejak pratinjau. Periksa pratinjau baru.', { plan: { ...plan, fixed: FIXED_LINES } });
    }
    if (plan.empty) {
      // Jurnal jalan sebelumnya tidak ditimpa, supaya "Kembalikan posisi" tetap merujuk posisi sebelum Rapikan terakhir yang mengubah sesuatu.
      log('info', 'Rapikan canvas: canvas sudah sesuai proyek, tidak ada yang diubah.', { projectId });
      const result = { moved: 0, archived: plan.counts.archive, uploaded: 0, cardsUpdated: 0, labelsCreated: 0, labelsUpdated: 0, counts: plan.counts, leftover: null, seconds: 0 };
      // Canvas sudah sesuai: catatan untuk penanda KN6 diperbarui, posisi awal Rapikan terakhir tetap.
      const previous = readJournal(projectId, canvasId);
      if (previous) writeJournal({ ...previous, snapshot: canvasSnapshot(project) });
      return { status: 'done', result, journal: journalSummary(readJournal(projectId, canvasId)) };
    }
    const journal = { version: 1, projectId, canvasId, planSha, original: {}, created: { uploads: [], labels: [], cards: [] } };
    return await execute(projectId, canvasId, plan, journal);
  } finally {
    unlock();
  }
}

/** "Lanjutkan": rencana dihitung ulang dari state sekarang, hanya sisanya yang dikerjakan. Posisi awal di jurnal dipertahankan. */
export async function resumeTidy(projectId, { confirm } = {}) {
  if (confirm !== true) throw new store.InputError('Lanjutkan butuh konfirmasi (confirm: true).');
  const { project, canvasId } = requireReady(projectId);
  const journal = readJournal(projectId, canvasId);
  if (!journal || !['failed', 'running'].includes(journal.status)) throw new store.InputError('Tidak ada Rapikan yang terhenti untuk dilanjutkan.');
  const unlock = lock(project, canvasId);
  try {
    const plan = await readPlan(projectId, canvasId);
    return await execute(projectId, canvasId, plan, journal);
  } finally {
    unlock();
  }
}

/** "Kembalikan posisi": node yang dipindah kembali ke posisi di jurnal. Unggahan dan label tetap ada. */
export async function restoreTidy(projectId, { confirm } = {}) {
  if (confirm !== true) throw new store.InputError('Kembalikan posisi butuh konfirmasi (confirm: true).');
  const { project, canvasId } = requireReady(projectId);
  const journal = readJournal(projectId, canvasId);
  if (!journal || !Object.keys(journal.original || {}).length) throw new store.InputError('Belum ada posisi yang tercatat untuk dikembalikan.');
  const unlock = lock(project, canvasId);
  try {
    const { nodes } = await topview.getCanvasState(canvasId);
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const moves = Object.entries(journal.original)
      .filter(([id, at]) => byId.has(id) && !byId.get(id).parentId && (byId.get(id).x !== at.x || byId.get(id).y !== at.y))
      .map(([nodeId, at]) => ({ nodeId, ...at }));
    const missing = Object.keys(journal.original).filter((id) => !byId.has(id));
    await topview.moveNodes(canvasId, moves);
    const result = { restored: moves.length, missing, kept: journal.created };
    writeJournal({ ...journal, status: 'restored', restoredAt: new Date().toISOString(), restoreResult: result });
    log('info', `Posisi canvas dikembalikan: ${moves.length} node dipindah ke posisi sebelum Rapikan. Tetap ada: ${journal.created.uploads.length} gambar unggahan, ${journal.created.labels.length} label.`, { projectId });
    return result;
  } finally {
    unlock();
  }
}

export function tidyStatus(projectId) {
  const project = store.getProject(projectId);
  const { canvasId } = project.settings;
  if (!canvasId) return { canvasId: null, running: running.has(projectId), journal: null, drift: null };
  const journal = readJournal(projectId, canvasId);
  // KN6: tanpa panggilan Topview. Hanya Rapikan yang selesai yang menjadi patokan.
  const drift = canvasDrift(project, canvasId, journal?.snapshot || null);
  if (journal?.status === 'restored') Object.assign(drift, { stale: true, reasons: ['Posisi dikembalikan ke sebelum Rapikan.', ...drift.reasons] });
  return { canvasId, running: running.has(projectId), journal: journalSummary(journal), drift };
}

async function execute(projectId, canvasId, plan, journal) {
  const startedMs = Date.now();
  let step = 'mulai';
  Object.assign(journal, { status: 'running', startedAt: new Date().toISOString(), finishedAt: null, failedStep: null, error: null, steps: [] });
  const progress = (name) => {
    step = name;
    emit('canvas-tidy', { projectId, step: name, status: 'running' });
  };
  const done = (name, detail = {}) => {
    journal.steps.push({ step: name, at: new Date().toISOString(), ...detail });
    writeJournal(journal);
  };
  const remember = (moves) => {
    for (const move of moves) journal.original[move.nodeId] ??= move.from;
  };
  try {
    // Jurnal ditulis sebelum panggilan tulis pertama, berisi rencana dan posisi awal.
    seededLedger(canvasId, store.allProjects(), { persist: true });
    remember(plan.moves);
    journal.plan = { planSha: plan.planSha, counts: plan.counts };
    writeJournal(journal);
    log('info', `Rapikan canvas mulai: ${countsLine(plan.counts)}.`, { projectId });

    progress('kartu');
    for (const card of plan.cardUpdates) {
      if (card.type === 'asset') await mountAsset(projectId, card.assetId);
      else await mountOutfit(projectId, card.assetId, card.outfitId);
      journal.created.cards.push({ type: card.type, assetId: card.assetId, outfitId: card.outfitId || null, title: card.title });
      done('kartu', { title: card.title });
    }

    progress('unggah');
    for (const upload of plan.uploads) {
      const { panel } = store.findPanel(projectId, upload.panelId);
      const image = panel.images.find((item) => item.id === upload.imageId);
      // Lanjutkan setelah gagal: gambar yang sudah bernode tidak diunggah lagi.
      if (!image || (image.nodeId && image.canvasId === canvasId)) continue;
      const bytes = await fsp.readFile(path.join(imagesDir(projectId), image.file));
      const objectKey = await topview.uploadImage({ canvasId, fileName: image.file, bytes, mime: upload.mime });
      const media = await topview.createMediaNode({ canvasId, url: objectKey, mimeType: upload.mime, title: upload.title, x: upload.x ?? 0, y: upload.y ?? 0 });
      store.setPanelImageNode(upload.panelId, upload.imageId, { canvasId, nodeId: media.nodeId });
      journal.created.uploads.push({ imageId: upload.imageId, nodeId: media.nodeId, title: upload.title });
      done('unggah', { imageId: upload.imageId });
    }

    progress('baca');
    const fresh = await readPlan(projectId, canvasId);
    remember(fresh.moves);
    writeJournal(journal);

    progress('arsip');
    const archived = new Set(fresh.archive.map((item) => item.nodeId));
    const archiveMoves = fresh.moves.filter((move) => archived.has(move.nodeId));
    await topview.moveNodes(canvasId, archiveMoves.map((move) => ({ nodeId: move.nodeId, ...move.to })));
    done('arsip', { moved: archiveMoves.length });

    progress('pindah');
    const usedMoves = fresh.moves.filter((move) => !archived.has(move.nodeId));
    await topview.moveNodes(canvasId, usedMoves.map((move) => ({ nodeId: move.nodeId, ...move.to })));
    done('pindah', { moved: usedMoves.length });

    progress('label');
    let labelsUpdated = 0;
    for (const label of fresh.labels) {
      if (label.action === 'create') {
        const created = await topview.createTextNode({ canvasId, title: label.title, content: label.title, x: label.x, y: label.y, key: label.key });
        journal.created.labels.push({ key: label.key, nodeId: created.nodeId, title: label.title });
        done('label', { key: label.key });
      } else if (label.action === 'update') {
        await topview.updateTextNode({ canvasId, nodeId: label.nodeId, title: label.title, content: label.title });
        labelsUpdated += 1;
        done('label', { key: label.key });
      }
    }

    progress('cocokkan');
    const check = await readPlan(projectId, canvasId);
    const seconds = Math.round((Date.now() - startedMs) / 100) / 10;
    const result = {
      moved: archiveMoves.length + usedMoves.length,
      archived: fresh.counts.archive,
      uploaded: journal.created.uploads.length,
      cardsUpdated: journal.created.cards.length,
      labelsCreated: journal.created.labels.length,
      labelsUpdated,
      counts: fresh.counts,
      leftover: check.empty ? null : check.counts,
      seconds,
    };
    Object.assign(journal, { status: 'done', finishedAt: new Date().toISOString(), result, snapshot: canvasSnapshot(store.getProject(projectId)) });
    writeJournal(journal);
    log('info', `Rapikan canvas selesai dalam ${seconds} detik: ${countsLine(fresh.counts)}; ${result.moved} node dipindah, ${result.labelsCreated} label dibuat.${check.empty ? '' : ' Masih ada yang belum sesuai; buka pratinjau lagi.'}`, { projectId });
    emit('canvas-tidy', { projectId, step: 'selesai', status: 'done' });
    return { status: 'done', result, journal: journalSummary(journal) };
  } catch (err) {
    Object.assign(journal, { status: 'failed', failedStep: step, error: err.message, finishedAt: new Date().toISOString() });
    try {
      writeJournal(journal);
    } catch {
      // galat aslinya yang dilaporkan
    }
    log('error', `Rapikan canvas gagal di langkah "${step}": ${err.message}`, { projectId });
    emit('canvas-tidy', { projectId, step, status: 'failed', error: err.message });
    throw err;
  }
}
