// Antrean generate global (docs/kontrak-antrean.md). Fungsi murni tanpa impor browser supaya bisa diuji dengan node --test.
// Sumber kebenarannya tetap job di state yang sudah ada: panel.job, clip.job, asset.job, outfit.job, music.job, dan
// snapshot job Claude. Berkas ini hanya menyusunnya menjadi baris, lalu mencatat yang sudah lewat sebagai riwayat sesi.
import { panelCode } from './pohon.js';

export const HISTORY_MAX = 30;
export const ERROR_MAX = 160;

export const STATUS_TEXT = { queued: 'Antre', running: 'Proses', done: 'Selesai', failed: 'Gagal', cancelled: 'Dibatalkan' };

const CLAUDE_KIND = {
  scenes: 'Tulis isi scene',
  'panel-polish': 'Sempurnakan panel',
  'scene-command': 'Perintah ke Claude',
  'mark-text': 'Instruksi tandai',
  assets: 'Usulan aset',
  'asset-description': 'Deskripsi aset',
  'outfit-text': 'Teks setelan',
  'music-lyrics': 'Lirik lagu',
  'music-style': 'Style, Tema, dan Tag lagu',
};

export const isActive = (entry) => entry.status === 'queued' || entry.status === 'running';

const shorten = (text) => {
  const value = String(text ?? '').trim().replace(/\s+/g, ' ');
  return value.length > ERROR_MAX ? `${value.slice(0, ERROR_MAX - 1)}…` : value;
};

// Status job gambar, video, dan lagu: submitting, running, dan downloading sama-sama "sedang dikerjakan".
const itemStatus = (job) => (job.status === 'queued' ? 'queued' : job.status === 'failed' ? 'failed' : 'running');

const engineName = (job) => job.modelName || job.model || (job.engine === 'codex' ? 'Codex' : 'Topview');

function locatePanel(project, panelId) {
  for (const [index, scene] of project.scenes.entries()) {
    const panel = scene.panels.find((item) => item.id === panelId);
    if (panel) return { scene, panel, target: `Scene ${index + 1} / Panel ${panelCode(scene.panels, panelId)}` };
  }
  return null;
}

const sceneTarget = (project, sceneId) => {
  const index = project.scenes.findIndex((scene) => scene.id === sceneId);
  return index < 0 ? null : `Scene ${index + 1}`;
};

/** Satu baris dari job yang menempel di panel, klip, aset, setelan, atau lagu. */
function itemEntry(owner, job, fields) {
  const status = itemStatus(job);
  return {
    // queuedAt atau startedAt membedakan job baru di pemilik yang sama dari job lama yang gagal.
    id: `${owner}:${job.queuedAt || job.startedAt || ''}`,
    owner,
    engine: engineName(job),
    status,
    startedAt: job.startedAt || job.queuedAt || null,
    finishedAt: null,
    error: status === 'failed' ? shorten(job.error || 'Gagal tanpa keterangan.') : '',
    ...fields,
  };
}

function claudeEntry(project, job) {
  let kind = CLAUDE_KIND[job.kind] || 'Permintaan Claude';
  let target = '';
  let go = null;
  const panel = job.panelId ? locatePanel(project, job.panelId) : null;
  if (job.kind === 'scenes') {
    const ids = (job.items || []).map((item) => item.sceneId);
    const names = ids.map((id) => sceneTarget(project, id)).filter(Boolean);
    target = names.length > 3 ? `${names.length} scene` : names.join(', ');
    if (ids.length) go = { tab: 'scene', sceneId: ids[0] };
  } else if (job.kind === 'scene-panels') {
    const parent = job.parentId ? locatePanel(project, job.parentId) : null;
    kind = job.parentId ? 'Sub adegan' : 'Tambah adegan';
    target = parent?.target || sceneTarget(project, job.sceneId) || '';
    go = parent ? { tab: 'scene', panelId: job.parentId } : { tab: 'scene', sceneId: job.sceneId };
  } else if (job.kind === 'scene-command' && !panel) {
    target = sceneTarget(project, job.sceneId) || '';
    go = { tab: 'scene', sceneId: job.sceneId };
  } else if (panel) {
    target = panel.target;
    go = { tab: 'scene', panelId: job.panelId };
  } else if (job.assetId) {
    const asset = (project.assets || []).find((item) => item.id === job.assetId);
    const outfit = job.outfitId ? asset?.outfits?.find((item) => item.id === job.outfitId) : null;
    target = asset ? (outfit ? `${asset.name} / ${outfit.name}` : asset.name) : 'Aset yang sudah dihapus';
    go = asset ? { tab: 'aset', assetId: asset.id } : null;
  } else if (job.kind === 'assets') {
    target = 'Pustaka aset';
    go = { tab: 'aset' };
  } else if (job.kind === 'music-lyrics' || job.kind === 'music-style') {
    target = 'Musik';
    go = { tab: 'musik', step: job.kind === 'music-lyrics' ? 'lirik' : 'lagu' };
  }
  const { status } = job; // running, done, failed, atau cancelled: sama dengan STATUS_TEXT
  return {
    id: `claude:${job.id}`,
    owner: `claude:${job.id}`,
    kind,
    engine: 'Claude',
    target: target || 'Proyek ini',
    detail: '',
    status,
    startedAt: job.startedAt || null,
    finishedAt: job.finishedAt || null,
    error: status === 'failed' ? shorten(job.error?.message || 'Gagal tanpa keterangan.') : '',
    go,
    cancel: status === 'running' ? { type: 'claude', jobId: job.id } : null,
    progress: 0,
  };
}

/**
 * Semua job proyek yang terbuka. `counts`: jumlah hasil tiap pemilik (gambar, video, lagu), dipakai `advance` untuk
 * membedakan job yang selesai dari yang dibatalkan setelah job-nya hilang dari pemilik.
 */
export function collectJobs({ project, music = null, claudeJobs = {} }) {
  const entries = [];
  const counts = {};
  // Varian lembar yang gagal lalu dilewati (kontrak-sub-adegan.md bagian 13): job-nya hilang dari panel tanpa menambah
  // gambar, jadi `advance` butuh catatan ini supaya barisnya berakhir "Gagal", bukan "Dibatalkan".
  const failures = {};
  if (!project) return { entries, counts };
  project.scenes.forEach((scene, sceneIndex) => {
    for (const panel of scene.panels) {
      const owner = `panel:${panel.id}`;
      counts[owner] = panel.images.length;
      const variantKey = (index) => `${owner}:${panel.variants?.batchId}:${index}`;
      for (const item of panel.variants?.failed || []) failures[variantKey(item.index)] = item.error;
      const { job } = panel;
      if (!job) continue;
      const codex = job.engine === 'codex';
      const variant = job.variant ? `Varian ${job.variant.index} dari ${job.variant.total}` : '';
      entries.push(
        itemEntry(owner, job, {
          kind: job.kind === 'mark' ? 'Tandai' : job.storyboard ? 'Lembar storyboard' : 'Gambar panel',
          target: `Scene ${sceneIndex + 1} / Panel ${panelCode(scene.panels, panel.id)}`,
          detail: [variant, panel.title].filter(Boolean).join(' · '),
          go: { tab: 'scene', panelId: panel.id },
          // Aturan server (generate.cancelQueued): Codex bisa dihentikan kapan saja, pesanan Topview hanya selagi antre.
          cancel: (codex ? job.status !== 'failed' : job.status === 'queued') ? { type: 'panel', panelId: panel.id } : null,
          progress: panel.images.length,
          ...(job.variant ? { variantKey: variantKey(job.variant.index) } : {}),
        }),
      );
    }
    (scene.clips || []).forEach((clip, clipIndex) => {
      const owner = `clip:${clip.id}`;
      counts[owner] = (clip.videos || []).length;
      if (!clip.job) return;
      entries.push(
        itemEntry(owner, clip.job, {
          kind: 'Klip video',
          target: `Scene ${sceneIndex + 1} / Klip ${clipIndex + 1}`,
          detail: clip.title || '',
          go: { tab: 'scene', clipId: clip.id },
          cancel: clip.job.status === 'queued' ? { type: 'clip', clipId: clip.id } : null,
          progress: counts[owner],
        }),
      );
    });
  });
  for (const asset of project.assets || []) {
    const owner = `asset:${asset.id}`;
    counts[owner] = (asset.images || []).length;
    if (asset.job) {
      entries.push(itemEntry(owner, asset.job, { kind: 'Gambar aset', target: asset.name, detail: '', go: { tab: 'aset', assetId: asset.id }, cancel: null, progress: counts[owner] }));
    }
    for (const outfit of asset.outfits || []) {
      const outfitOwner = `outfit:${outfit.id}`;
      counts[outfitOwner] = (outfit.images || []).length;
      if (!outfit.job) continue;
      entries.push(
        itemEntry(outfitOwner, outfit.job, {
          kind: 'Desain ulang busana',
          target: `${asset.name} / ${outfit.name}`,
          detail: '',
          go: { tab: 'aset', assetId: asset.id },
          cancel: outfit.job.status !== 'failed' ? { type: 'outfit', assetId: asset.id, outfitId: outfit.id } : null,
          progress: counts[outfitOwner],
        }),
      );
    }
  }
  if (music) {
    counts.music = (music.tracks || []).length;
    if (music.job) {
      entries.push(itemEntry('music', music.job, { kind: 'Lagu', target: 'Musik', detail: '', go: { tab: 'musik', step: 'lagu' }, cancel: null, progress: counts.music }));
    }
  }
  // Job tanpa projectId (survei proyek baru) berjalan di menu proyek, bukan di dalam proyek.
  for (const job of Object.values(claudeJobs)) if (job.projectId === project.id) entries.push(claudeEntry(project, job));
  return Object.keys(failures).length ? { entries, counts, failures } : { entries, counts };
}

export function emptyMemo(projectId = null) {
  return { projectId, known: new Map(), history: [], finishedAt: {}, dismissed: new Set() };
}

/**
 * Langkah berikutnya dari `memo` ke keadaan `collected`. Mengembalikan memo baru dan `fresh`: baris yang baru selesai,
 * gagal, atau batal di langkah ini (untuk lencana dan pengumuman). `now`: waktu ISO.
 */
export function advance(memo, { entries, counts, failures = {} }, now) {
  const known = new Map(entries.map((entry) => [entry.id, entry]));
  const finishedAt = { ...memo.finishedAt };
  const fresh = [];
  for (const entry of entries) {
    const before = memo.known.get(entry.id);
    if (isActive(entry)) delete finishedAt[entry.id]; // job gagal yang dilanjutkan
    else if (before && isActive(before)) {
      finishedAt[entry.id] ??= entry.finishedAt || now;
      fresh.push(entry);
    }
  }
  let history = memo.history;
  for (const [id, before] of memo.known) {
    if (known.has(id)) continue;
    let { status, error } = before;
    if (isActive(before)) {
      const count = counts[before.owner];
      if (count === undefined) [status, error] = ['cancelled', 'Sasarannya sudah dihapus.'];
      else if (before.variantKey && failures[before.variantKey]) [status, error] = ['failed', shorten(failures[before.variantKey])];
      else status = count > before.progress ? 'done' : 'cancelled';
    }
    const ended = { ...before, status, error, finishedAt: before.finishedAt || finishedAt[id] || now, cancel: null };
    history = [ended, ...history.filter((item) => item.id !== id)];
    if (isActive(before)) fresh.push(ended);
  }
  return { memo: { ...memo, known, history: history.slice(0, HISTORY_MAX), finishedAt }, fresh };
}

const order = (entry) => entry.finishedAt || entry.startedAt || '';

/** Dua kelompok untuk layar: yang berjalan (proses dulu, lalu antre, yang tertua di atas) dan riwayat terbaru dulu. */
export function queueView(memo) {
  const current = [...memo.known.values()];
  const active = current
    .filter(isActive)
    .sort((a, b) => (a.status === b.status ? (a.startedAt || '').localeCompare(b.startedAt || '') : a.status === 'running' ? -1 : 1));
  const finished = [
    ...current.filter((entry) => !isActive(entry)).map((entry) => ({ ...entry, finishedAt: entry.finishedAt || memo.finishedAt[entry.id] || null, cancel: null })),
    ...memo.history.filter((entry) => !memo.known.has(entry.id)),
  ]
    .filter((entry) => !memo.dismissed.has(entry.id))
    .sort((a, b) => order(b).localeCompare(order(a)))
    .slice(0, HISTORY_MAX);
  return { active, finished };
}

/** Bersihkan riwayat: yang selesai, gagal, atau batal disembunyikan; yang masih berjalan tetap. */
export function clearHistory(memo) {
  const { finished } = queueView(memo);
  return { ...memo, history: [], dismissed: new Set([...memo.dismissed, ...finished.map((entry) => entry.id)]) };
}

/** Lama berjalan sebagai m:ss atau j:mm:ss. */
export function elapsed(startedAt, now) {
  const seconds = Math.max(0, Math.floor((Date.parse(now) - Date.parse(startedAt)) / 1000));
  if (!Number.isFinite(seconds)) return '';
  const two = (n) => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}

/** Kalimat pendek untuk pengumuman aria-live, satu per baris yang baru lewat. */
export function announcement(fresh) {
  return fresh.map((entry) => `${entry.kind} ${entry.target}: ${STATUS_TEXT[entry.status].toLowerCase()}.`).join(' ');
}
