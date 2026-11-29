// Antrean generate global (docs/kontrak-antrean.md). Fungsi murni tanpa impor browser supaya bisa diuji dengan node --test.
// Sumber kebenarannya tetap job di state yang sudah ada: panel.job, clip.job, asset.job, outfit.job, music.job, dan
// snapshot job Claude. Berkas ini hanya menyusunnya menjadi baris, lalu mencatat yang sudah lewat sebagai riwayat sesi.
import { panelCode } from './pohon.js';
import { CODEX_SHEET_SECONDS, codexVariantTime } from './versi.js';

export const HISTORY_MAX = 30;
export const ERROR_MAX = 160;

export const STATUS_TEXT = { queued: 'Antre', running: 'Proses', done: 'Selesai', failed: 'Gagal', cancelled: 'Dibatalkan' };

const CLAUDE_KIND = {
  scenes: 'Tulis isi scene',
  'panel-polish': 'Sempurnakan panel',
  'clip-polish': 'Sempurnakan klip',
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

/**
 * Varian kelompok panel ini yang belum masuk antrean (kontrak-sub-adegan.md bagian 13.2): server baru memasang job varian
 * berikutnya sesudah varian yang sekarang selesai. Kelompok yang dibatalkan, diganti, atau berhenti gagal: 0.
 */
export function pendingVariants(panel) {
  const variant = panel.job?.variant;
  if (!variant || panel.job.status === 'failed') return 0;
  if (panel.variants?.batchId !== variant.batchId || panel.variants.cancelled) return 0;
  return Math.max(0, variant.total - variant.index);
}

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
  } else if (job.clipId) {
    const sceneIndex = project.scenes.findIndex((scene) => (scene.clips || []).some((clip) => clip.id === job.clipId));
    const clipIndex = sceneIndex < 0 ? -1 : project.scenes[sceneIndex].clips.findIndex((clip) => clip.id === job.clipId);
    target = sceneIndex < 0 ? 'Klip yang sudah dihapus' : `Scene ${sceneIndex + 1} / Klip ${clipIndex + 1}`;
    go = sceneIndex < 0 ? null : { tab: 'scene', clipId: job.clipId };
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
      const pending = pendingVariants(panel);
      const variant = job.variant
        ? `Varian ${job.variant.index} dari ${job.variant.total}${pending ? `, ${pending} menunggu giliran` : ''}`
        : '';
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
          ...(pending ? { pending } : {}),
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

// ---------- Sisa job Codex (kontrak-antrean.md bagian 5) ----------
// Server menjalankan satu proses Codex untuk semua panel, dan varian berikutnya baru masuk antrean sesudah varian
// sebelumnya tersimpan (server/codex-image.mjs pump dan nextVariant). Jadi kelompok varian di beberapa lembar dikerjakan
// bergiliran. Fungsi di bawah hanya menghitung dari state klien; urutan dan jumlah proses di server tidak diubah.

/**
 * Satu jalur per panel atau setelan yang punya job Codex antre atau berjalan di proyek ini: `{ owner, noun, status,
 * queuedAt, remaining, pending }`. `remaining` = job sekarang + varian yang belum masuk antrean (`pending`). Job gagal
 * tidak ikut. Job Codex proyek lain tidak terlihat dari klien.
 */
export function codexLanes(project) {
  const lanes = [];
  if (!project) return lanes;
  const lane = (owner, job, noun, pending = 0) => {
    if (job?.engine !== 'codex' || job.status === 'failed') return;
    lanes.push({ owner, noun, status: job.status === 'queued' ? 'queued' : 'running', queuedAt: job.queuedAt || '', remaining: 1 + pending, pending });
  };
  for (const scene of project.scenes) {
    for (const panel of scene.panels) {
      const { job } = panel;
      lane(`panel:${panel.id}`, job, job?.storyboard && job.kind !== 'mark' ? 'lembar' : 'panel', pendingVariants(panel));
    }
  }
  for (const asset of project.assets || []) for (const outfit of asset.outfits || []) lane(`outfit:${outfit.id}`, outfit.job, 'setelan');
  return lanes;
}

/**
 * Giliran antrean Codex: yang berjalan dulu, lalu urut masuk antrean; jalur yang masih punya varian kembali ke ujung
 * antrean sesudah tiap job. `{ total, finish }`: jumlah job, dan nomor giliran job terakhir tiap jalur.
 */
export function codexTurns(lanes) {
  const queue = [...lanes]
    .sort((a, b) => (a.status === b.status ? a.queuedAt.localeCompare(b.queuedAt) : a.status === 'running' ? -1 : 1))
    .map((item) => ({ owner: item.owner, left: item.remaining }));
  const finish = {};
  let total = 0;
  while (queue.length) {
    const item = queue.shift();
    total += 1;
    item.left -= 1;
    if (item.left > 0) queue.push(item);
    else finish[item.owner] = total;
  }
  return { total, finish };
}

const NOUNS = ['lembar', 'panel', 'setelan'];

/** "4 lembar", "3 lembar dan 1 setelan", "2 lembar, 1 panel, dan 1 setelan". */
export function lanesText(lanes) {
  const parts = NOUNS.map((noun) => [lanes.filter((item) => item.noun === noun).length, noun])
    .filter(([count]) => count)
    .map(([count, noun]) => `${count} ${noun}`);
  return parts.length < 3 ? parts.join(' dan ') : `${parts.slice(0, -1).join(', ')}, dan ${parts.at(-1)}`;
}

const sum = (lanes, key) => lanes.reduce((total, item) => total + item[key], 0);
const pendingText = (lanes) => {
  const pending = sum(lanes, 'pending');
  return pending ? `, termasuk ${pending} varian yang belum masuk antrean` : '';
};
// Durasi hanya diketahui untuk lembar storyboard (CODEX_SHEET_SECONDS); gambar panel dan setelan Codex belum diukur.
const timed = (lanes) => lanes.every((item) => item.noun === 'lembar');
const timeText = (turns) =>
  `kira-kira selesai dalam ${codexVariantTime(turns)} (${CODEX_SHEET_SECONDS.min} sampai ${CODEX_SHEET_SECONDS.max} detik per lembar, menurut log lembar Codex 28 Nov)`;
const UNTIMED = 'Lama gambar Codex selain lembar storyboard belum pernah diukur, jadi belum ada perkiraan waktunya.';

/**
 * Kalimat dialog Generate: job Codex lain yang akan menunda kiriman ini. `adding`: jalur kiriman ini
 * `{ owner, noun, remaining, pending }`. `subject` dan `last`: "Varian ini" dan "varian terakhirnya". Kosong bila tidak
 * ada job Codex lain.
 */
export function codexWaitText(lanes, adding, { subject, last }) {
  const owners = adding.map((item) => item.owner);
  const others = lanes.filter((item) => !owners.includes(item.owner));
  if (!others.length) return '';
  const head = `Codex masih punya ${sum(others, 'remaining')} job lain dari ${lanesText(others)}${pendingText(others)}.`;
  const turn = `${subject} dikerjakan bergiliran dengan job itu, satu job tiap giliran`;
  const all = [...others, ...adding.map((item) => ({ ...item, status: 'queued', queuedAt: '￿' }))];
  if (!timed(all)) return `${head} ${turn}. ${UNTIMED}`;
  const { finish } = codexTurns(all);
  return `${head} ${turn}, jadi ${last} ${timeText(Math.max(...owners.map((owner) => finish[owner])))}.`;
}

/** Kalimat ringkas di pop up antrean: semua job Codex yang tersisa di proyek ini. Kosong bila tidak ada. */
export function codexQueueText(lanes) {
  if (!lanes.length) return '';
  const head = `Codex: ${sum(lanes, 'remaining')} job tersisa dari ${lanesText(lanes)}${pendingText(lanes)}. Satu proses, bergiliran satu job tiap giliran`;
  return timed(lanes) ? `${head}, jadi semuanya ${timeText(codexTurns(lanes).total)}.` : `${head}. ${UNTIMED}`;
}

/** Kalimat di kelompok varian panel `owner` yang masih dikerjakan Codex. Kosong bila panel ini tidak punya jalur. */
export function codexGroupText(lanes, owner) {
  const mine = lanes.find((item) => item.owner === owner);
  if (!mine) return '';
  // Varian terakhir, atau sisanya sudah dibatalkan: tidak ada varian berikutnya yang menunggu giliran.
  if (!mine.pending) return timed(lanes) ? `Varian terakhir lembar ini ${timeText(codexTurns(lanes).finish[owner])}.` : UNTIMED;
  const others = lanes.filter((item) => item !== mine);
  const left = `Sisa ${mine.remaining} varian lembar ini`;
  const head = others.length
    ? `Codex bergiliran dengan ${sum(others, 'remaining')} job dari ${lanesText(others)} lain${pendingText(others)}, satu job tiap giliran, jadi varian berikutnya di sini menunggu giliran job itu.`
    : 'Codex mengerjakan varian satu per satu.';
  if (!timed(lanes)) return `${head} ${UNTIMED}`;
  return `${head} ${left} ${timeText(codexTurns(lanes).finish[owner])}.`;
}
