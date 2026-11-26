// Rapikan canvas di klien (KN5, mockup/2026-11-26-kanvas v1): fungsi murni yang mengubah `plan`, status, dan hasil
// dari server (docs/kontrak-kanvas.md bagian 3 dan 4) menjadi isi layar. Tanpa DOM dan tanpa jaringan, untuk tes.

const pad2 = (number) => String(number).padStart(2, '0');

/** "26 Nov 14.10" dalam waktu lokal. */
export function shortTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const month = date.toLocaleString('id-ID', { month: 'short' }).replace('.', '');
  return `${date.getDate()} ${month} ${pad2(date.getHours())}.${pad2(date.getMinutes())}`;
}

const activeJob = (owner) => Boolean(owner?.job && owner.job.status !== 'failed');

/** Alasan Rapikan ditahan karena pekerjaan aktif (sama dengan server `busyReason`), atau null. */
export function tidyBusyReason(project) {
  if (!project) return null;
  for (const scene of project.scenes) {
    const panel = scene.panels.find(activeJob);
    if (panel) return `gambar panel ${scene.title || 'Tanpa judul'} / ${panel.title || 'Tanpa judul'} sedang dibuat.`;
    const clip = (scene.clips || []).find(activeJob);
    if (clip) return `klip ${clip.title || 'Klip'} di scene ${scene.title || 'Tanpa judul'} sedang dibuat.`;
  }
  for (const asset of project.assets || []) {
    if (activeJob(asset)) return `gambar aset ${asset.name} sedang dibuat.`;
    const outfit = (asset.outfits || []).find(activeJob);
    if (outfit) return `gambar setelan ${asset.name} · ${outfit.name} sedang dibuat.`;
  }
  return null;
}

/** Tujuh langkah jalan, urut seperti server (`canvas-tidy.mjs`), dengan jumlah dari rencana. */
export function tidySteps(plan) {
  const archived = new Set((plan?.archive || []).map((item) => item.nodeId));
  const moves = plan?.moves || [];
  const count = (value) => (plan ? value : null);
  return [
    { key: 'kartu', name: 'Perbarui kartu aset dan setelan', count: count(plan?.cardUpdates.length) },
    { key: 'unggah', name: 'Unggah gambar aktif', count: count(plan?.uploads.length) },
    { key: 'baca', name: 'Baca canvas lagi', count: null },
    { key: 'arsip', name: 'Pindahkan ke area arsip', count: count(moves.filter((move) => archived.has(move.nodeId)).length) },
    { key: 'pindah', name: 'Pindahkan ke baris scene dan area aset', count: count(moves.filter((move) => !archived.has(move.nodeId)).length) },
    { key: 'label', name: 'Buat label scene, aset, dan arsip', count: count(plan ? plan.counts.labelsCreate + plan.counts.labelsUpdate : 0) },
    { key: 'cocokkan', name: 'Cocokkan hasil dengan rencana', count: null },
  ];
}

const STEP_WORD = { done: 'Selesai', run: 'Berjalan', wait: 'Menunggu', fail: 'Gagal' };

/** Keadaan tiap langkah: `current` = langkah yang sedang berjalan, `failed` = langkah tempat berhenti. */
export function stepStates(steps, { current = null, failed = null } = {}) {
  const at = steps.findIndex((step) => step.key === (failed || current));
  return steps.map((step, index) => {
    let state = 'wait';
    if (at === -1) state = current === 'selesai' ? 'done' : 'wait';
    else if (index < at) state = 'done';
    else if (index === at) state = failed ? 'fail' : 'run';
    return { ...step, state, word: STEP_WORD[state] };
  });
}

const ARCHIVE_NOTE = {
  'Versi lama gambar panel': 'Bukan gambar aktif dan bukan frame klip.',
  'Versi lama video klip': 'Bukan video aktif klip.',
  'Detail wajah yang sudah dihapus di NiteMovie': 'Gambarnya sudah dihapus di NiteMovie, nodenya tertinggal di canvas.',
  'Pemiliknya sudah dihapus di NiteMovie': 'Gambar, panel, scene, atau aset pemiliknya sudah tidak ada.',
  'Label scene yang sudah dihapus': 'Scene-nya sudah dihapus.',
};

const TYPE_LABEL = { image: 'gambar', video: 'video', audio: 'audio', text: 'teks', group: 'kelompok', asset: 'kartu aset', file: 'berkas' };

function countBy(list, key) {
  const out = new Map();
  for (const item of list) out.set(key(item), (out.get(key(item)) || 0) + 1);
  return [...out.entries()];
}

/** Golongan pratinjau: satu baris per golongan dengan angka di kanan, daftar `[judul, keterangan]` bila dibuka. */
export function planGroups(plan) {
  const sceneItems = [];
  const emptyRows = [];
  for (const row of plan.rows) {
    const uploads = plan.uploads.filter((item) => row.items.includes(`upload:${item.imageId}`));
    for (const upload of uploads) sceneItems.push([upload.title, `Belum ada di canvas. Diunggah lalu ditaruh di baris ${row.title}.`]);
    const existing = row.items.length - uploads.length;
    if (existing) sceneItems.push([`${row.title}: ${existing} node`, 'Disusun dari kiri: gambar aktif tiap panel, frame klip, lalu video klip.']);
    if (!row.items.length) emptyRows.push(row.title);
  }
  if (emptyRows.length) {
    sceneItems.push([
      emptyRows.length === 1 ? emptyRows[0] : `${emptyRows[0]} sampai ${emptyRows.at(-1)} (${emptyRows.length} scene)`,
      'Belum bergambar. Barisnya tetap disiapkan supaya gambar baru jatuh di tempat yang benar.',
    ]);
  }

  const labels = plan.labels.filter((item) => item.action !== 'none');
  const assetItems = plan.assetRows.map((row) => {
    const cards = row.items.filter((item) => item.shape === 'kartu').length;
    const faces = row.items.filter((item) => item.shape === 'wajah').length;
    const parts = ['kartu aset'];
    if (cards > 1) parts.push(`${cards - 1} kartu setelan`);
    if (faces) parts.push(`${faces} detail wajah`);
    return [`${row.title}: ${parts.join(', ')}`, row.kind === 'character' ? 'Satu baris per karakter. Gambar di dalam kartu ikut bergerak bersama kartunya.' : 'Satu baris per jenis aset.'];
  });

  const archiveItems = countBy(plan.archive, (item) => item.reason).map(([reason, count]) => [`${count} node: ${reason}`, ARCHIVE_NOTE[reason] || '']);
  const oldInCard = plan.inCard.filter((item) => !item.used);
  if (oldInCard.length) archiveItems.push([`${oldInCard.length} gambar lama di dalam kartu`, 'Tetap di dalam kartunya dan tidak dipindah sendiri.']);

  const skipped = [...plan.skipped.map((item) => [item.title || 'Node di canvas', item.reason]), ...plan.notMounted.map((item) => [`Aset ${item.title} belum pernah dipasang`, item.reason])];

  const unknownItems = [];
  for (const [type, count] of Object.entries(plan.unknown.byType)) unknownItems.push([`${count} ${TYPE_LABEL[type] || type}`, 'Bukan buatan NiteMovie, misalnya ditaruh Ay di topview.ai. Tidak dipindah.']);
  for (const node of plan.unknown.inside) unknownItems.push([node.title || TYPE_LABEL[node.type] || 'Node tanpa judul', 'Berada di area scene atau aset. Node NiteMovie disusun menghindarinya.']);
  if (plan.otherProject.length) unknownItems.push([`${plan.otherProject.length} node milik proyek lain di canvas ini`, 'Tidak disentuh.']);

  return [
    { key: 'scene', name: 'Ke baris scene', n: plan.counts.scene + plan.counts.uploads, items: sceneItems },
    { key: 'label', name: 'Label dibuat atau diperbarui', n: labels.length, items: labels.map((item) => [item.title, item.action === 'create' ? 'Dibuat di kiri barisnya.' : 'Judul label diganti.']) },
    { key: 'aset', name: 'Ke area aset', n: plan.counts.asset, items: assetItems.length ? assetItems : [['Belum ada kartu aset di canvas ini.', 'Aset dipasang lewat tab Aset, tombol Pasang ke canvas.']] },
    { key: 'kartu', name: 'Kartu diperbarui', n: plan.cardUpdates.length, items: plan.cardUpdates.map((card) => [card.title, [card.reason, ...card.also.map((item) => `Ikut: ${item}.`)].join(' ')]) },
    { key: 'arsip', name: 'Ke area arsip', n: plan.counts.archive, items: archiveItems },
    { key: 'lewat', name: 'Tidak dikerjakan', n: skipped.length, items: skipped },
    {
      key: 'asing',
      name: 'Dibiarkan, tidak dikenal NiteMovie',
      n: plan.unknown.count,
      open: plan.unknown.count > 0,
      items: unknownItems.length ? unknownItems : [['Tidak ada.', 'Semua node di canvas ini dibuat NiteMovie.']],
    },
  ];
}

/** Baris status di bagian Canvas tujuan. `kind`: run | busy | failed | drift | restored | done | never. */
export function tidyStatusLine({ status, running = false, busy = null }) {
  const journal = status?.journal;
  const drift = status?.drift;
  if (running || status?.running) return { kind: 'run' };
  if (busy) return { kind: 'busy', text: `Rapikan menunggu pekerjaan yang sedang berjalan selesai: ${busy} Node yang sedang dipakai pekerjaan tidak boleh dipindah.` };
  if (journal?.status === 'failed' || journal?.status === 'running') {
    return { kind: 'failed', title: 'Rapikan terakhir berhenti di tengah', text: `Berhenti ${journal.startedAt ? `${shortTime(journal.startedAt)} ` : ''}di langkah "${journal.failedStep || 'tidak diketahui'}". Tidak ada yang hilang. Buka Rapikan canvas untuk melanjutkan atau mengembalikan posisi.` };
  }
  if (journal?.status === 'restored') return { kind: 'restored', text: 'Posisi node dikembalikan ke sebelum dirapikan. Unggahan dan label tetap ada.' };
  if (drift?.tidiedBefore && drift.stale) {
    const at = journal?.finishedAt ? ` (${shortTime(journal.finishedAt)})` : '';
    return { kind: 'drift', title: 'Canvas belum sesuai proyek', text: `Sejak dirapikan${at}: ${drift.reasons.join(' ')} Rapikan lagi supaya canvas mengikuti proyek.` };
  }
  if (journal?.status === 'done' || drift?.tidiedBefore) {
    return { kind: 'done', text: `Terakhir dirapikan${journal?.finishedAt ? ` ${shortTime(journal.finishedAt)}` : ''}. Tidak ada node yang dihapus.` };
  }
  return { kind: 'never', text: 'Belum pernah dirapikan. Rapikan menyusun node NiteMovie per scene, memasang gambar terbaru, dan memindah yang tidak dipakai ke area arsip. Ada pratinjau dulu.' };
}

/** Bentuk node arsip di skema: wajah persegi, gambar 16:9, lainnya kotak biasa. */
export function archiveShape(reason) {
  if (/wajah/i.test(reason || '')) return 'wajah';
  if (/gambar|video/i.test(reason || '')) return 'gambar';
  return '';
}

/** Ringkasan teks skema untuk `role="img"`. */
export function mapSummary(plan, { after = false } = {}) {
  const parts = [];
  if (plan.assetRows.length) parts.push(`area aset di atas dengan ${plan.assetRows.length} baris, satu per aset`);
  parts.push(`${plan.rows.length} baris scene${plan.uploads.length ? `, ${plan.uploads.length} gambar diunggah` : ''}`);
  if (plan.counts.archiveMoved) parts.push(`area arsip berisi ${plan.counts.archiveMoved} node di bawah`);
  return `Skema canvas ${after ? 'sekarang' : 'sesudah dirapikan'}: ${parts.join(', ')}.`;
}
