// Logika Tandai (docs/kontrak-tandai.md) tanpa impor browser supaya bisa diuji dengan node --test.
// Kotak tanda selalu persegi, bilangan bulat, dalam piksel gambar asal: { x, y, side }. `natural` = { w, h } gambar itu.

const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
const shortSide = (natural) => Math.min(natural.w, natural.h);

// Cadangan selama `limits` dari GET marks/options belum terbaca. Angka dikunci Ay sesudah uji bukti kedua
// (26 Nov 2026): paling kecil 120 px, paling besar setengah sisi pendek gambar. Sumber kebenarannya tetap server.
export const MARK_LIMITS = { minSide: 120, maxSideRatio: 0.5, contextRatio: 0.15, instructionMax: 600 };

// ---------- Kotak dan potongan (rumus kontrak bagian 2, sama dengan server/mark-image.mjs) ----------

/** Sisi terkecil dan terbesar tanda. `max < min` berarti gambar terlalu kecil untuk ditandai. */
export function sideRange(natural, limits = MARK_LIMITS) {
  return { min: limits.minSide, max: Math.floor(limits.maxSideRatio * shortSide(natural)) };
}

/** Potongan yang dikirim ke Codex: kotak ditambah ruang konteks, digeser masuk bila kena tepi gambar. */
export function cropFor(box, natural, limits = MARK_LIMITS) {
  const pad = Math.min(Math.round(box.side * limits.contextRatio), Math.floor((shortSide(natural) - box.side) / 2));
  const side = box.side + 2 * pad;
  return { x: clamp(box.x - pad, 0, natural.w - side), y: clamp(box.y - pad, 0, natural.h - side), side };
}

/** Kotak dibulatkan, sisinya dijepit ke batas, lalu digeser masuk ke dalam gambar. */
export function fitBox(box, natural, range) {
  const side = Math.round(clamp(box.side, range.min, range.max));
  return {
    x: Math.round(clamp(box.x, 0, natural.w - side)),
    y: Math.round(clamp(box.y, 0, natural.h - side)),
    side,
  };
}

/** Kotak sementara selama menyeret dari `from` ke `to`: persegi, tumbuh ke arah seretan, berhenti di tepi gambar. */
export function drawnBox(from, to, natural) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const side = Math.min(
    Math.max(Math.abs(dx), Math.abs(dy)),
    dx >= 0 ? natural.w - from.x : from.x,
    dy >= 0 ? natural.h - from.y : from.y,
  );
  return { side, x: dx >= 0 ? from.x : from.x - side, y: dy >= 0 ? from.y : from.y - side };
}

/**
 * Seretan yang dilepas menjadi tanda. Di luar batas tidak ditolak: tanda disesuaikan ke batas terdekat dan
 * `note` menyebut ukuran yang diseret (keputusan visual 7 mockup).
 */
export function placeDrawn(drawn, natural, range) {
  const side = Math.round(drawn.side);
  const kind = side < range.min ? 'kecil' : side > range.max ? 'besar' : null;
  return { box: fitBox(drawn, natural, range), note: kind ? { kind, drawn: side } : null };
}

/** Ukuran baru dengan titik tengah tetap (penggeser Ukuran, tombol plus dan minus). */
export function resizeBox(box, side, natural, range) {
  const next = clamp(side, range.min, range.max);
  return fitBox({ side: next, x: box.x + (box.side - next) / 2, y: box.y + (box.side - next) / 2 }, natural, range);
}

/** Ukuran baru dari pegangan sudut kanan bawah: sudut kiri atas `start` tetap. */
export function cornerBox(start, pointer, natural, range) {
  const want = Math.max(pointer.x - start.x, pointer.y - start.y);
  const most = Math.min(range.max, natural.w - start.x, natural.h - start.y);
  return { x: start.x, y: start.y, side: Math.round(clamp(want, Math.min(range.min, most), most)) };
}

/** Tanda dari tombol "Tambah tanda" (jalan keyboard): sepertiga atas, di tengah, seperti kotak potong wajah. */
export function defaultBox(natural, range) {
  const side = Math.round(shortSide(natural) * 0.3);
  return fitBox({ side, x: (natural.w - side) / 2, y: (natural.h - side) / 3 }, natural, range);
}

/**
 * Panah menggeser 1% sisi pendek gambar (Shift 5%), plus dan minus mengubah ukuran 2%.
 * null = tombol itu bukan untuk kotak.
 */
export function boxAfterKey(box, key, shift, natural, range) {
  const short = shortSide(natural);
  const step = Math.max(1, Math.round(short * (shift ? 0.05 : 0.01)));
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (moves[key]) return fitBox({ ...box, x: box.x + moves[key][0], y: box.y + moves[key][1] }, natural, range);
  const grow = Math.max(1, Math.round(short * 0.02));
  if (key === '+' || key === '=') return resizeBox(box, box.side + grow, natural, range);
  if (key === '-' || key === '_') return resizeBox(box, box.side - grow, natural, range);
  return null;
}

const percent = (value) => `${(value * 100).toFixed(3)}%`;

/** Letak kotak di atas gambar yang lebarnya mengikuti wadah. */
export function boxStyle(box, natural) {
  return { left: percent(box.x / natural.w), top: percent(box.y / natural.h), width: percent(box.side / natural.w) };
}

/** Isi kotak sebagai gambar kecil persegi: gambar asal jadi latar yang digeser dan diperbesar. */
export function thumbStyle(box, natural, src) {
  const at = (offset, room) => (room > 0 ? percent(offset / room) : '0%');
  return {
    backgroundImage: `url(${JSON.stringify(src)})`,
    backgroundSize: `${percent(natural.w / box.side)} ${percent(natural.h / box.side)}`,
    backgroundPosition: `${at(box.x, natural.w - box.side)} ${at(box.y, natural.h - box.side)}`,
  };
}

/**
 * Tempat gambar di dalam bingkai ber-`object-fit: contain`, supaya kotak tanda di bingkai panel tetap pas walau
 * rasio bingkai berbeda dari rasio gambar. `frameAspect` = lebar dibagi tinggi bingkai.
 */
export function containStyle(frameAspect, natural) {
  const ratio = natural.w / natural.h / frameAspect;
  const width = Math.min(1, ratio);
  const height = Math.min(1, 1 / ratio);
  return { left: percent((1 - width) / 2), top: percent((1 - height) / 2), width: percent(width), height: percent(height) };
}

/** Letak tanda dalam kata, untuk pembaca layar. */
export function boxPlace(box, natural) {
  const cx = (box.x + box.side / 2) / natural.w;
  const cy = (box.y + box.side / 2) / natural.h;
  const across = cx < 1 / 3 ? 'kiri' : cx > 2 / 3 ? 'kanan' : 'tengah';
  const down = cy < 1 / 3 ? 'atas' : cy > 2 / 3 ? 'bawah' : 'tengah';
  return across === 'tengah' && down === 'tengah' ? 'di tengah gambar' : `di ${across} ${down}`;
}

export const sizeText = (side) => `${side} × ${side} px`;

/** Batas atas dalam kata: "setengah tinggi gambar" pada gambar mendatar dengan batas yang dikunci Ay. */
export function maxSideText(natural, limits = MARK_LIMITS) {
  const part = limits.maxSideRatio === 0.5 ? 'setengah' : `${Math.round(limits.maxSideRatio * 100)}%`;
  return `${part} ${natural.h <= natural.w ? 'tinggi' : 'lebar'} gambar`;
}

// ---------- Tanda yang belum dikirim, job, dan versi hasil ----------
// Tanda di klien: { box, assetId, target, withOutfit, instruction, note }. `target`: 'character' atau 'object' (aset Prop,
// Lokasi, Lainnya; kontrak bagian 12), tanpa nilai berarti Karakter. Draf per panel: { imageId, mark, undo, notice, sentId }.

export const markScope = (mark) => (mark.target === 'object' ? 'object' : mark.withOutfit ? 'region' : 'face');
export const scopeText = (scope) => ({ region: 'wajah dan busana', object: 'isi tanda' })[scope] || 'wajah';

/**
 * Badan POST marks/preview dan marks (kontrak 3.2): larik `marks` berisi tepat satu tanda. `model`: id model gambar
 * Topview (kontrak bagian 13); tanpa nilai berarti Codex dan badannya sama dengan sebelum ada pilihan mesin.
 */
export function markBody(imageId, mark, model = null) {
  const body = { imageId, marks: [{ box: mark.box, assetId: mark.assetId, scope: markScope(mark), instruction: mark.instruction.trim() }] };
  return model ? { ...body, model } : body;
}

// ---------- Mesin tanda: Codex atau model gambar Topview (kontrak bagian 13.1) ----------

/** Model dari GET models yang bisa mengedit gambar dengan acuan: task `image_edit` dengan role `reference_image`. */
export function markModels(list) {
  return list.flatMap((item) => {
    const role = item.tasks?.image_edit?.roles?.find((entry) => entry.role === 'reference_image');
    return role ? [{ model: item.model, displayName: item.displayName, referenceMax: role.max, preferred: Boolean(item.preferred) }] : [];
  });
}

/** Model Topview yang dipakai: pilihan tersimpan bila masih ada, lalu model `preferred` Topview, lalu yang pertama. */
export function pickMarkModel(saved, models) {
  if (models.some((item) => item.model === saved)) return saved;
  return (models.find((item) => item.preferred) || models[0])?.model ?? null;
}

/** `settings.markModel` null atau "codex" berarti Codex. */
export const isTopviewChoice = (saved) => Boolean(saved) && saved !== 'codex';

export const creditText = (value) => `${Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 })} kredit`;

/** Kalimat biaya rencana Topview untuk baris kirim dan dialog konfirmasi. */
export function markCostText(plan) {
  const estimate = Number.isFinite(plan?.estimate) ? `Perkiraan ${creditText(plan.estimate)}` : 'Perkiraan biaya belum terbaca';
  const balance = Number.isFinite(plan?.balance) ? `, saldo ${creditText(plan.balance)}` : '';
  return `${estimate}${balance}.`;
}

/** Tanda dari job atau rekaman versi (bentuk server) kembali ke bentuk isian, untuk "Tandai lagi bagian ini". */
export function markFromRecord(record) {
  return {
    box: { ...record.box },
    assetId: record.assetId,
    target: record.scope === 'object' ? 'object' : 'character',
    withOutfit: record.scope === 'region',
    instruction: record.instruction || '',
    note: null,
  };
}

export const isMarkJob = (job) => job?.kind === 'mark';
export const activeMarkJob = (panel) => (isMarkJob(panel.job) && panel.job.status !== 'failed' ? panel.job : null);
export const failedMarkJob = (panel) => (isMarkJob(panel.job) && panel.job.status === 'failed' ? panel.job : null);

export const versionNumber = (panel, imageId) => panel.images.findIndex((image) => image.id === imageId) + 1;

/** Sambungan keterangan gambar untuk versi hasil tandai, mis. " · 1 bagian dibuat ulang dari versi 14". */
export function markCaption(panel, image) {
  if (!image.mark) return '';
  const from = versionNumber(panel, image.mark.fromImageId);
  return ` · ${image.mark.marks.length} bagian dibuat ulang${from ? ` dari versi ${from}` : ''}`;
}

/** Versi hasil tandai yang belum diputuskan Ay (`mark.decision === null`), yang terbaru lebih dulu. */
export function pendingResult(panel) {
  return panel.images.findLast((image) => image.mark && image.mark.decision === null && image.id !== panel.activeImageId) || null;
}

/** Versi yang dibuat dari tanda ber-id `markId` (id tanda di job sama dengan di rekaman versi). */
export function resultOfMark(panel, markId) {
  return panel.images.find((image) => image.mark?.marks.some((mark) => mark.id === markId)) || null;
}

/**
 * Draf yang masih berlaku untuk panel ini. Draf hilang bila gambar asalnya dihapus atau tandanya sudah menjadi
 * versi baru. Job dan event `panel` lain tidak mengubah draf, jadi isian yang sedang diketik tidak tertimpa.
 */
export function liveDraft(draft, panel) {
  if (!draft || !panel.images.some((image) => image.id === draft.imageId)) return null;
  if (draft.sentId && resultOfMark(panel, draft.sentId)) return null;
  return draft;
}

/**
 * Isi mode Tandai untuk panel ini: job yang berjalan, versi hasil yang menunggu keputusan, atau draf (urut itu).
 * `open` null berarti mode sudah ditutup: event `panel` bisa tiba lebih dulu dari balasan keputusan, lalu tampilan
 * menutup mode sebelum render berikutnya. `lost`: mode masih terbuka tetapi tidak ada lagi yang bisa ditampilkan
 * (gambarnya dihapus, atau versi hasilnya sudah diputuskan), jadi tampilan menutupnya.
 */
export function modeContent(open, raw, panel) {
  if (!open) return { job: null, result: null, draft: null, lost: false };
  const job = activeMarkJob(panel);
  const made = raw?.sentId ? resultOfMark(panel, raw.sentId) : null;
  const picked = open.view === 'hasil' ? panel.images.find((image) => image.id === open.imageId) || null : made?.mark.decision === null ? made : null;
  const result = picked?.mark && picked.id !== panel.activeImageId ? picked : null;
  const draft = liveDraft(raw, panel);
  return { job, result, draft, lost: !job && !result && !draft };
}

/**
 * Draf saat mode Tandai dibuka dari tombol di panel. Job tandai yang dikirim sebelum halaman dimuat ulang (atau yang
 * gagal) dikenali lagi dari `panel.job`, supaya tanda dan isinya masih ada.
 */
export function draftForOpen(draft, panel) {
  const job = isMarkJob(panel.job) ? panel.job : null;
  const adopted = job && { imageId: job.fromImageId, mark: markFromRecord(job.marks[0]), undo: null, notice: null, sentId: job.marks[0].id };
  if (job && job.status !== 'failed') return draft?.sentId === adopted.sentId ? draft : adopted;
  const live = liveDraft(draft, panel);
  if (live?.mark && live.imageId === panel.activeImageId) return live;
  if (adopted && adopted.imageId === panel.activeImageId) return adopted;
  return { imageId: panel.activeImageId, mark: null, undo: null, notice: null, sentId: null };
}

/** Yang menahan kirim sebelum server ditanya. Pesan server (`plan.problems`) ditambahkan pemanggil. */
export function draftProblems(mark) {
  if (!mark) return ['Buat satu tanda di gambar dulu.'];
  if (!mark.assetId) return ['Tanda 1: pilih karakter atau asetnya.'];
  return [];
}

const LIMIT_HINT =
  'Aplikasi berhenti dan tidak mencoba ulang sendiri, supaya jatah Codex untuk pekerjaan lain tidak ikut habis. Tidak ada versi baru; tanda dan isinya masih ada. Coba lagi setelah batasnya pulih, atau masuk dengan akun Codex lain lewat "codex login".';
const KEPT_HINT = 'Tidak ada versi baru dan gambar panel tidak berubah. Tanda dan isinya masih ada.';
// Codex sudah menjawab tetapi hasilnya ditolak server: jatahnya sudah terpakai (hasilnya disimpan server di trash/).
const SPENT_HINT = `${KEPT_HINT} Percobaan ini tetap memakai jatah Codex.`;
// Job yang gagal di tahap "mark" (di luar Codex): pesan server di `job.error` sudah menyebut sebabnya, ini lanjutannya.
const MARK_STAGE_HINT = {
  'source-missing': 'Tandai lagi di versi yang masih ada.',
  'bad-source': 'Tidak ada versi baru dan gambar panel tidak berubah.',
  'not-png': SPENT_HINT,
  'bad-result': SPENT_HINT,
  'not-square': SPENT_HINT,
};

/**
 * Judul dan keterangan job tandai yang gagal (kontrak bagian 5). Judul mengikuti tahapnya (`job.stage`), seperti job
 * gambar lain; sebab persisnya adalah pesan asli server atau Codex di `job.error`. `retry`: mengirim tanda yang sama
 * sekali lagi masuk akal (bukan kena batas, bukan gambar asal yang hilang atau tidak terbaca).
 */
export function markFailure(job) {
  if (job.engine === 'topview') return topviewFailure(job);
  if (job.errorCode === 'usage-limit') return { title: 'Codex kena batas pemakaian, bagian bertanda belum dibuat.', hint: LIMIT_HINT, retry: false };
  if (job.stage === 'mark') {
    const noSource = job.errorCode === 'source-missing' || job.errorCode === 'bad-source';
    return { title: 'Bagian bertanda tidak bisa ditempel ke gambar.', hint: MARK_STAGE_HINT[job.errorCode] || KEPT_HINT, retry: !noSource };
  }
  return { title: 'Codex gagal membuat ulang bagian bertanda.', hint: KEPT_HINT, retry: true };
}

const TOPVIEW_SPENT_HINT = `${KEPT_HINT} Percobaan ini tetap memakai kredit Topview.`;

/**
 * Job tandai Topview yang gagal (kontrak bagian 13.4). `resume`: pesanan sudah diterima Topview, hasilnya bisa diambil
 * lagi tanpa kredit baru, jadi mengirim ulang tidak ditawarkan.
 */
function topviewFailure(job) {
  if (/subscribe/i.test(job.error || '')) {
    return {
      title: 'Topview menolak tanda ini: akun belum berlangganan paket.',
      hint: `Pesanan ditolak sebelum gambar dibuat, jadi kredit tidak terpotong. ${KEPT_HINT} Setelah berlangganan di topview.ai, kirim lagi, atau pilih Codex.`,
      retry: false,
      resume: false,
    };
  }
  if (['poll', 'download'].includes(job.stage) && job.nodeId && job.taskId) {
    return {
      title: 'Hasil tandai dari Topview belum tersalin ke aplikasi.',
      hint: 'Pesanan sudah diterima Topview. Tekan Cek lagi untuk mengambil hasilnya tanpa kredit baru; mengirim tanda lagi berarti membayar lagi.',
      retry: false,
      resume: true,
    };
  }
  if (job.stage === 'mark') {
    const noSource = job.errorCode === 'source-missing' || job.errorCode === 'bad-source';
    if (job.errorCode === 'reference-missing') return { title: 'Acuan tanda tidak bisa diunggah ke Topview.', hint: `${KEPT_HINT} Tidak ada kredit terpakai.`, retry: true, resume: false };
    return { title: 'Bagian bertanda tidak bisa ditempel ke gambar.', hint: noSource ? MARK_STAGE_HINT[job.errorCode] : TOPVIEW_SPENT_HINT, retry: !noSource, resume: false };
  }
  if (job.stage === 'generate') return { title: 'Topview gagal membuat ulang bagian bertanda.', hint: KEPT_HINT, retry: true, resume: false };
  return { title: 'Topview menolak pesanan tandai.', hint: KEPT_HINT, retry: true, resume: false };
}
