// Aturan dan teks versi gambar panel yang dipakai beberapa layar: tinggi dan berat badan Karakter di prompt, bar hitam
// sinema, varian lembar, dan dialog hapus versi. Tanpa impor browser supaya bisa diuji dengan node --test. Yang
// bertanda "salinan" harus sama dengan server (diuji di test/).

// ---------- Hapus satu versi (docs/kontrak-sub-adegan.md bagian 12) ----------

/** Jenis versi gambar untuk kalimat di layar. */
export function imageKind(image) {
  if (image.composedOf) return 'Lembar susunan';
  if (image.storyboard) return image.variantOf ? 'Varian lembar storyboard' : 'Lembar storyboard';
  if (image.cropOf) return 'Potongan lembar';
  if (image.mark) return 'Hasil Tandai';
  return 'Gambar panel';
}

/** Isi dialog konfirmasi hapus satu versi: tombol Hapus di panel, dialog Gambar, dan Galeri. */
export function deleteImageBody(panel, image) {
  const number = panel.images.findIndex((item) => item.id === image.id) + 1;
  const lines = [`${imageKind(image)} ini (versi ${number}) dikeluarkan dari panel. Berkasnya dipindah ke folder trash proyek, jadi masih bisa diambil lagi secara manual.`];
  if (image.mark) lines.push('Potongan dan hasil mentah Tandai-nya ikut dipindah.');
  if (image.composedOf) lines.push('Gambar sub adegan tidak berubah.');
  else if (image.storyboard?.subs) lines.push('Potongannya di sub adegan tidak ikut terhapus.');
  if (panel.activeImageId === image.id) {
    lines.push(panel.images.length > 1 ? 'Versi terakhir yang tersisa menjadi gambar aktif panel ini.' : 'Panel ini jadi tanpa gambar.');
  }
  return lines.join(' ');
}

// ---------- Varian lembar storyboard (docs/kontrak-sub-adegan.md bagian 13) ----------

/** Salinan VARIANTS_MAX di server/store.mjs. */
export const VARIANTS_MAX = 12;

/** Salinan `label` VARIATIONS di server/store.mjs: arahan variasi varian 2 sampai VARIANTS_MAX, urut indeks. */
export const VARIATION_LABELS = [
  'Kamera dari sisi berlawanan',
  'Ukuran shot dan lensa ditukar',
  'Blocking, pose, dan ekspresi baru',
  'Aksen cahaya lain',
  'Kamera rendah, lensa lebar',
  'Kamera tinggi atau dari atas',
  'Lewat foreground, lensa panjang',
  'Komposisi tidak di tengah, arah hadap lain',
  'Sisi kamera lain, shot lebih rapat, ekspresi lain',
  'Shot lebih lebar, kamera rendah, cahaya dari sisi lain',
  'Sudut tinggi, pose baru, cahaya dari belakang',
];

/** Arahan varian ke-`index` untuk layar: varian 1 memakai prompt apa adanya. */
export const variationLabel = (index) => (index < 2 ? 'Prompt apa adanya' : VARIATION_LABELS[index - 2]);

// Lama satu lembar Codex: 108 sampai 135 detik per job, dari log lembar Codex Ay 28 Nov 2026 (angka di brief Nisa,
// bukan hasil ukur di kode ini). Dipakai hanya untuk kalimat perkiraan di dialog Generate.
export const CODEX_SHEET_SECONDS = { min: 108, max: 135 };

const minutesText = (seconds) => String(Math.round(seconds / 6) / 10).replace('.', ',');

/** "21,6 sampai 27 menit" untuk `count` job Codex yang dikerjakan satu per satu. */
export const codexVariantTime = (count) =>
  `${minutesText(count * CODEX_SHEET_SECONDS.min)} sampai ${minutesText(count * CODEX_SHEET_SECONDS.max)} menit`;

/**
 * Kalimat perkiraan `count` varian di dialog Generate. `credit`: biaya satu gambar Topview yang sudah diformat, atau null.
 * `queued`: Codex punya job lain; perkiraan waktu panel ini saja dibuang, karena kalimat antreannya (codexWaitText di
 * antrean.js) tampil terpisah di luar `role="status"` supaya tidak dibacakan ulang tiap job lain maju.
 */
export function variantEstimateText(engine, count, credit = null, totalCredit = null, queued = false) {
  if (count < 2) return 'Satu lembar, seperti biasa: langsung dipotong ke sub adegan.';
  const kept = 'Varian tidak dipotong ke sub adegan dan tidak mengganti gambar aktif sampai kamu menekan "Pakai lembar ini".';
  if (engine === 'codex') {
    const time = queued
      ? `Memakai jatah Codex ${count} kali.`
      : `Menurut log lembar Codex 28 Nov (${CODEX_SHEET_SECONDS.min} sampai ${CODEX_SHEET_SECONDS.max} detik per job) butuh kira-kira ${codexVariantTime(count)}, dan memakai jatah Codex ${count} kali.`;
    return `${count} varian berarti ${count} job Codex, dikerjakan satu per satu karena antrean Codex hanya menjalankan satu proses. ${time} ${kept}`;
  }
  const cost = credit ? ` Perkiraan ${count} x ${credit} = ${totalCredit} kredit.` : '';
  return `${count} varian berarti ${count} pesanan Topview, dikirim satu per satu.${cost} Lama per gambar di Topview belum pernah diukur di aplikasi ini. ${kept}`;
}

export const VARIANT_STATUS = { done: 'Selesai', failed: 'Gagal', running: 'Berjalan', waiting: 'Menunggu', skipped: 'Tidak dijalankan' };

/**
 * Kelompok varian lembar di panel, terbaru dulu: `{ batchId, total, running, cancelled, directed, chosen, tiles }`
 * (`directed`: kelompok berarahan variasi, variationLabel per varian). Tiap tile
 * `{ index, status, image?, error? }` dengan status kunci VARIANT_STATUS. Varian yang gambarnya sudah dihapus tidak
 * ditampilkan. Kelompok lama (bukan `panel.variants`) hanya menampilkan gambarnya yang masih ada. `running`: kelompok
 * masih punya job yang antre atau berjalan. `chosen`: gambar varian yang terakhir dipakai lewat "Pakai lembar ini".
 */
export function variantGroups(panel) {
  const ids = [];
  for (const image of panel.images) if (image.variantOf && !ids.includes(image.variantOf.batchId)) ids.push(image.variantOf.batchId);
  if (panel.variants && !ids.includes(panel.variants.batchId)) ids.push(panel.variants.batchId);
  return ids.reverse().map((batchId) => {
    const images = panel.images.filter((image) => image.variantOf?.batchId === batchId);
    const state = panel.variants?.batchId === batchId ? panel.variants : null;
    const job = panel.job?.variant?.batchId === batchId ? panel.job : null;
    const running = Boolean(job) && job.status !== 'failed';
    const total = state?.total ?? images[0].variantOf.total;
    const tiles = [];
    for (let index = 1; index <= total; index += 1) {
      const image = images.find((item) => item.variantOf.index === index);
      const failed = state?.failed.find((item) => item.index === index);
      if (image) tiles.push({ index, status: 'done', image });
      else if (failed) tiles.push({ index, status: 'failed', error: failed.error });
      else if (job?.variant.index === index) {
        tiles.push({ index, status: job.status === 'failed' ? 'failed' : job.status === 'queued' ? 'waiting' : 'running', error: job.error || null });
      } else if (state && !state.done.includes(index)) {
        tiles.push({ index, status: running && !state.cancelled && index > job.variant.index ? 'waiting' : 'skipped' });
      }
    }
    const used = images.filter((image) => image.variantOf.usedAt).sort((a, b) => (a.variantOf.usedAt < b.variantOf.usedAt ? 1 : -1));
    const directed = Boolean(job?.variant.directed) || images.some((image) => image.variantOf.directed);
    return { batchId, total, running, cancelled: Boolean(state?.cancelled), directed, chosen: used[0] || null, tiles };
  });
}

/** Ringkasan satu kelompok: "4 varian: 2 selesai, 1 berjalan, 1 menunggu". */
export function variantSummary(group) {
  const count = (status) => group.tiles.filter((tile) => tile.status === status).length;
  const parts = Object.keys(VARIANT_STATUS)
    .map((status) => (count(status) ? `${count(status)} ${VARIANT_STATUS[status].toLowerCase()}` : ''))
    .filter(Boolean);
  return `${group.total} varian${parts.length ? `: ${parts.join(', ')}` : ''}`;
}

/** Isi dialog konfirmasi "Hapus varian lain". `others`: jumlah varian yang akan dipindah. */
export const deleteOthersBody = (group, others) =>
  `${others} varian lain di kelompok ini dipindah ke folder trash proyek, jadi masih bisa diambil lagi secara manual. Varian ${group.chosen.variantOf.index} yang sedang dipakai tetap ada. Potongan varian yang dihapus di sub adegan tidak ikut terhapus.`;

// ---------- Pilih frame per sub (docs/kontrak-sub-adegan.md bagian 13.6) ----------

/** Varian selesai di kelompok, urut nomor varian: kolom "Pilih frame per sub". */
export const doneVariants = (group) => group.tiles.filter((tile) => tile.image).map((tile) => tile.image);

/**
 * Navigasi varian di dialog Gambar (bagian 13.4): `{ group, position, count, prev, next }` untuk gambar varian `image`,
 * atau null bila bukan varian. Hanya varian selesai di kelompok yang sama yang ikut, urut nomor varian; di ujung
 * `prev` atau `next` null (tidak berputar).
 */
export function variantNav(panel, image) {
  if (!image?.variantOf) return null;
  const group = variantGroups(panel).find((item) => item.batchId === image.variantOf.batchId);
  const list = group ? doneVariants(group) : [];
  const at = list.findIndex((item) => item.id === image.id);
  if (at === -1) return null;
  return { group, position: at + 1, count: list.length, prev: list[at - 1] || null, next: list[at + 1] || null };
}

/** Teks posisi di dialog Gambar: "Varian 4 dari 4", ditambah jumlah yang sudah jadi bila ada yang dilewati. */
export function variantNavText(nav, image) {
  const { index } = image.variantOf;
  const base = `Varian ${index} dari ${nav.group.total}`;
  return nav.count < nav.group.total ? `${base} (${nav.count} yang sudah jadi bisa dibuka)` : base;
}

/** Keterangan gambar aktif sub yang bukan potongan varian kelompok ini. */
function currentLabel(image) {
  if (!image) return 'Belum punya gambar aktif';
  if (image.mark) return 'Sekarang memakai hasil Tandai';
  if (image.cropOf) return 'Sekarang memakai potongan lembar lain';
  if (image.storyboard) return 'Sekarang memakai lembar milik sub ini';
  return 'Sekarang memakai gambar buatan sub ini';
}

/**
 * Baris "Pilih frame per sub": satu per sub di lembar varian (urut frame), sub yang sudah dihapus tidak ikut.
 * `{ sub, frame, active, current }`: `active` varian yang potongannya jadi gambar aktif sub, atau null; `current`
 * keterangan gambar aktif bila bukan dari kelompok ini.
 */
export function frameRows(panels, group) {
  const variants = doneVariants(group);
  const ids = variants[0]?.storyboard?.panelIds ?? [];
  const rows = [];
  ids.forEach((id, index) => {
    const sub = panels.find((item) => item.id === id);
    if (!sub) return;
    const image = sub.images.find((item) => item.id === sub.activeImageId) || null;
    const active = variants.find((variant) => image?.cropOf?.imageId === variant.id) || null;
    rows.push({ sub, frame: index + 1, active, current: active ? null : currentLabel(image) });
  });
  return rows;
}

const joinNumbers = (list) => (list.length < 3 ? list.join(' dan ') : `${list.slice(0, -1).join(', ')}, dan ${list.at(-1)}`);

/**
 * Kalimat sesudah pilihan frame bila lembar induk tidak lagi sama dengan gambar sub: ada sub yang memakai frame varian
 * lain daripada lembar aktif induk, atau lembar susunan aktif belum memuat gambar aktif sub. Null bila tidak perlu.
 */
export function sheetOutdatedNote(rows, parentActive) {
  const picked = rows.filter((row) => row.active);
  if (!picked.length) return null;
  const outdated = parentActive?.composedOf
    ? picked.some((row) => !parentActive.composedOf.some((cell) => cell?.imageId === row.sub.activeImageId))
    : picked.some((row) => row.active.id !== parentActive?.id);
  if (!outdated) return null;
  const numbers = [...new Set(picked.map((row) => row.active.variantOf.index))].sort((a, b) => a - b);
  const now = parentActive?.variantOf ? `masih varian ${parentActive.variantOf.index}` : parentActive?.composedOf ? 'masih lembar susunan yang lama' : 'tidak ikut berubah';
  return `Gambar aktif sub sekarang diambil dari varian ${joinNumbers(numbers)}. Lembar induk ${now}. Tekan "Perbarui lembar dari gambar sub" bila lembarnya perlu disusun dari pilihan ini.`;
}

/**
 * Thumbnail satu frame dipotong lewat CSS dari lembar utuh `size` ({ width, height }) di kotak `box`: wadahnya berasio
 * kotak itu, gambar lembar digeser dan diperbesar di dalamnya, jadi tidak ada berkas potongan untuk sel yang tidak dipilih.
 */
export function frameCropStyle(size, box) {
  const percent = (value) => `${Number((value * 100).toFixed(4))}%`;
  return {
    frame: { aspectRatio: `${box.width} / ${box.height}` },
    image: { width: percent(size.width / box.width), left: percent(-box.x / box.width), top: percent(-box.y / box.height) },
  };
}

// ---------- Bar hitam sinema (docs/kontrak-bar-sinema.md) ----------

/** Salinan CINEMA_RATIOS, ratioValue, cinemaSettings, cinemaBand, cinemaSentence, dan cinemaCharsText di server/plan.mjs. */
export const CINEMA_RATIOS = ['2.39:1', '2:1', '1.85:1'];

export const ratioValue = (ratio) => {
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ratio || '');
  return match && Number(match[1]) > 0 && Number(match[2]) > 0 ? Number(match[1]) / Number(match[2]) : null;
};

export const cinemaSettings = (settings) => ({
  enabled: settings.cinemaBars ?? true,
  ratio: CINEMA_RATIOS.includes(settings.cinemaBarsRatio) ? settings.cinemaBarsRatio : CINEMA_RATIOS[0],
});

export function cinemaBand(settings, frameRatio) {
  const { enabled, ratio } = cinemaSettings(settings);
  const frame = ratioValue(frameRatio);
  const band = ratioValue(ratio);
  if (!enabled || !frame || frame <= 1 || frame >= band) return null;
  return { ratio, band, frame, percent: Math.round((1 - frame / band) * 500) / 10 };
}

export function cinemaSentence(band, sheet = false) {
  if (!band) return '';
  return sheet
    ? `Compose every frame for a ${band.ratio} cinema crop: the top and bottom ${band.percent}% of each frame will be covered by black bars afterwards, so keep every face, eye line, hand action and key prop inside the central horizontal band of its frame, and fill the whole frame with the scene without drawing the bars.`
    : `Compose for a ${band.ratio} cinema crop: the top and bottom ${band.percent}% of the image will be covered by black bars afterwards, so keep every face, eye line, hand action and key prop inside the central horizontal band, and fill the whole image with the scene without drawing the bars.`;
}

export const cinemaCharsText = (sentence) => `Kalimat bar sinema menyumbang ${sentence.length + 2} karakter; centangnya ada di Pengaturan.`;

/** Persen dengan koma desimal untuk kalimat di layar: 12.8 menjadi "12,8". */
export const percentText = (value) => String(value).replace('.', ',');

/** Sambungan keterangan gambar: " · bar sinema 2.39:1". Berkas yang bar-nya tidak bisa ditempel disebut apa adanya. */
export const barsCaption = (image) =>
  !image.cinemaBars ? '' : ` · bar sinema ${image.cinemaBars.ratio}${image.cinemaBars.skipped ? ' belum menempel di berkas ini' : ''}`;

/** Catatan di bawah gambar yang bar-nya tidak ditempel (JPEG atau WebP dari Topview, gambar terlalu kecil), atau null. */
export const barsProblem = (image) =>
  image.cinemaBars?.skipped ? `Bar sinema ${image.cinemaBars.ratio} belum menempel di berkas ini. ${image.cinemaBars.skipped} Gambarnya disimpan apa adanya.` : null;

/** Keterangan rencana di dialog Generate (`item.cinema` dari generate/preview), atau null. */
export function cinemaPlanText(item) {
  if (!item.cinema) return null;
  const { ratio, percent } = item.cinema;
  return item.storyboard
    ? `Bar sinema ${ratio}: lembarnya disimpan apa adanya, potongan tiap frame diberi bar hitam atas dan bawah (masing-masing ${percentText(percent)}% tinggi frame). Potongan asli tanpa bar tetap disimpan.`
    : `Bar sinema ${ratio}: hasilnya diberi bar hitam atas dan bawah (masing-masing ${percentText(percent)}% tinggi gambar). Berkas asli tanpa bar tetap disimpan.`;
}

// ---------- Tinggi dan berat badan Karakter (docs/kontrak-aset.md bagian 11) ----------

/** Batas isian; salinan BODY_FIELDS di server/store.mjs. */
export const BODY_FIELDS = [
  { key: 'heightCm', label: 'Tinggi badan (cm)', min: 50, max: 250 },
  { key: 'weightKg', label: 'Berat badan (kg)', min: 20, max: 250 },
];

/**
 * Isi kotak angka menjadi nilai simpan: kosong = null, angka yang ditulis dengan digit saja (nol di depan boleh) di
 * dalam batas = angka itu. Selain itu `undefined` (belum sah, tidak dikirim), supaya ketikan "1" menuju "158" tidak
 * ditolak server di tengah jalan.
 */
export function bodyValue(text, { min, max }) {
  const trimmed = String(text).trim();
  if (!trimmed) return null;
  // Number() juga menerima "1e2", "60.", "+60", dan "0x64"; yang tersimpan harus angka yang terlihat di kotak.
  if (!/^\d+$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return value >= min && value <= max ? value : undefined;
}

/** Salinan bodyText di server/plan.mjs. */
export function bodyText(asset) {
  if (asset.kind !== 'character') return '';
  const parts = [asset.heightCm && `about ${asset.heightCm} cm tall`, asset.weightKg && `about ${asset.weightKg} kg`].filter(Boolean);
  return parts.length ? `${asset.name}: ${parts.join(', ')}.` : '';
}

/** Salinan heightOrderText di server/plan.mjs. */
export function heightOrderText(assets) {
  const steps = new Map();
  for (const asset of assets) {
    if (asset.kind === 'character' && asset.heightCm) steps.set(asset.heightCm, [...(steps.get(asset.heightCm) || []), asset.name]);
  }
  const sorted = [...steps].sort((a, b) => b[0] - a[0]);
  if (sorted.reduce((sum, [, names]) => sum + names.length, 0) < 2) return '';
  const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
  if (sorted.length === 1) return `Height when they stand together: ${list(sorted[0][1])} are the same height (${sorted[0][0]} cm).`;
  const parts = sorted.map(([cm, names], index) => {
    if (index) return `then ${list(names)}${names.length > 1 ? ' at the same height' : ''} (${cm} cm)`;
    return names.length > 1 ? `${list(names)} are the tallest, at the same height (${cm} cm)` : `${names[0]} is the tallest (${cm} cm)`;
  });
  return `Height order when they stand together: ${parts.join(', ')}.`;
}
