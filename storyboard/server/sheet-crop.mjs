// Potong lembar storyboard menjadi frame (docs/kontrak-sub-adegan.md bagian 4). Fungsi murni atas
// `{ width, height, channels, data }` dari png.mjs; tidak membaca atau menulis berkas. Sengaja tanpa impor plan.mjs:
// modul ini diimpor tes sebelum STORYBOARD_DATA_DIR dan STORYBOARD_PORT disetel, dan plan.mjs memuat config.mjs.

// Piksel "putih": kanal tergelapnya paling sedikit WHITE, atau hampir transparan.
const WHITE = 235;
// Kolom atau baris gutter: paling sedikit 90% pikselnya putih.
const GUTTER = 0.9;
// Batas antarframe dicari di sekitar posisi bagi rata, sejauh 25% lebar atau tinggi satu frame.
const SEARCH = 0.25;
// Tepi putih di dalam satu frame dibuang paling banyak 15% sisinya, supaya langit putih tidak ikut terpotong habis.
const TRIM_MAX = 0.15;

/** Bagian putih tiap kolom dan tiap baris (0 sampai 1). */
function whiteProfiles({ width, height, channels, data }) {
  const columns = new Float64Array(width);
  const rows = new Float64Array(height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * channels;
      const white = (channels === 4 && data[at + 3] < 16) || Math.min(data[at], data[at + 1], data[at + 2]) >= WHITE;
      if (white) {
        columns[x] += 1;
        rows[y] += 1;
      }
    }
  }
  for (let x = 0; x < width; x += 1) columns[x] /= height;
  for (let y = 0; y < height; y += 1) rows[y] /= width;
  return { columns, rows };
}

/**
 * Bentang `parts` frame sepanjang satu sumbu: [{ start, end }] (end tidak termasuk). Tiap batas dalam memakai deretan
 * gutter yang paling dekat dengan posisi bagi rata; tanpa gutter di jendela cari, batasnya posisi bagi rata (`approx`).
 */
function spans(profile, parts) {
  const size = profile.length;
  const cell = size / parts;
  const window = Math.max(1, Math.round(cell * SEARCH));
  const cuts = [];
  let approx = false;
  for (let k = 1; k < parts; k += 1) {
    const expected = Math.round(k * cell);
    let best = null;
    for (let i = Math.max(1, expected - window); i <= Math.min(size - 2, expected + window); i += 1) {
      if (profile[i] < GUTTER) continue;
      let start = i;
      while (start > 0 && profile[start - 1] >= GUTTER) start -= 1;
      let end = i;
      while (end + 1 < size && profile[end + 1] >= GUTTER) end += 1;
      const distance = Math.abs((start + end) / 2 - expected);
      if (!best || distance < best.distance) best = { start, end: end + 1, distance };
      i = end;
    }
    if (best) cuts.push(best);
    else {
      approx = true;
      cuts.push({ start: expected, end: expected });
    }
  }
  const out = [];
  let from = 0;
  for (const cut of cuts) {
    out.push({ start: from, end: Math.max(from + 1, cut.start) });
    from = cut.end;
  }
  out.push({ start: Math.min(from, size - 1), end: size });
  return { spans: out.map((span) => trim(profile, span)), approx };
}

/** Buang deretan putih di kedua ujung bentang, paling banyak TRIM_MAX panjangnya per ujung. */
function trim(profile, { start, end }) {
  const limit = Math.floor((end - start) * TRIM_MAX);
  let from = start;
  let to = end;
  while (from - start < limit && profile[from] >= GUTTER) from += 1;
  while (end - to < limit && profile[to - 1] >= GUTTER) to -= 1;
  return { start: from, end: Math.max(from + 1, to) };
}

/** Persegi panjang terbesar berasio `ratio` (lebar / tinggi) yang muat di `{ width, height }`, dalam piksel bulat. */
export function largestRect({ width, height }, ratio) {
  return width / height > ratio
    ? { width: Math.max(1, Math.round(height * ratio)), height }
    : { width, height: Math.max(1, Math.round(width / ratio)) };
}

/** Bagian sel yang bukan baris atau kolom putih; seluruh sel bila semuanya putih. */
function contentBox(image, cell) {
  const { columns, rows } = whiteProfiles(cutRect(image, cell));
  const first = (profile) => profile.findIndex((value) => value < GUTTER);
  const last = (profile) => profile.length - 1 - [...profile].reverse().findIndex((value) => value < GUTTER);
  const left = first(columns);
  const top = first(rows);
  if (left < 0 || top < 0) return cell;
  return { x: cell.x + left, y: cell.y + top, width: last(columns) - left + 1, height: last(rows) - top + 1 };
}

/**
 * Kotak berasio `ratio` terbesar di dalam sel, digeser ke tengah isinya. Laporan Ay 29 Nov 2026: Codex mengisi sel 3:2
 * penuh walau prompt meminta frame 16:9, jadi potongannya 3:2 dan bar sinema memakan lebih banyak. Dengan ini potongan
 * selalu berasio frame: sel yang terisi penuh dipotong rata atas bawah (atau kiri kanan), pita putih sisa di satu sisi
 * ikut terbuang.
 */
function fitCell(image, cell, ratio) {
  const size = largestRect(cell, ratio);
  const content = contentBox(image, cell);
  const place = (start, length, from, room) => Math.min(Math.max(Math.round(from - length / 2), start), start + room - length);
  return {
    x: place(cell.x, size.width, content.x + content.width / 2, cell.width),
    y: place(cell.y, size.height, content.y + content.height / 2, cell.height),
    ...size,
  };
}

/**
 * Kotak tiap frame lembar `{ frames, columns, rows }`, urut kiri ke kanan lalu atas ke bawah: `cells` berisi
 * `{ x, y, width, height }` sebanyak `frames` (sel kosong di baris terakhir tidak ikut). `approx` true bila ada batas
 * yang dibagi rata karena gutter putihnya tidak ditemukan. `ratio` (lebar / tinggi frame, misalnya 16 / 9): tiap kotak
 * dipersempit ke rasio itu (fitCell); tanpa `ratio` kotak apa adanya.
 */
export function sheetCells(image, { frames, columns, rows }, ratio = null) {
  const profiles = whiteProfiles(image);
  const across = spans(profiles.columns, columns);
  const down = spans(profiles.rows, rows);
  const cells = [];
  for (const row of down.spans) {
    for (const column of across.spans) {
      cells.push({ x: column.start, y: row.start, width: column.end - column.start, height: row.end - row.start });
    }
  }
  const used = cells.slice(0, frames);
  return { cells: ratio ? used.map((cell) => fitCell(image, cell, ratio)) : used, approx: across.approx || down.approx };
}

/** Bagian persegi panjang `{ x, y, width, height }` dari gambar, sebagai gambar baru. */
export function cutRect(image, { x, y, width, height }) {
  const { channels } = image;
  const data = Buffer.allocUnsafe(width * height * channels);
  for (let row = 0; row < height; row += 1) {
    const from = ((y + row) * image.width + x) * channels;
    image.data.copy(data, row * width * channels, from, from + width * channels);
  }
  return { width, height, channels, data };
}
