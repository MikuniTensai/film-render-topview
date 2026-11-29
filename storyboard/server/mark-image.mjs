// Olah gambar Tandai: batas kotak, hitung potongan, skala, dan tempel (docs/kontrak-tandai.md bagian 2).
// Fungsi murni atas `{ width, height, channels, data }` dari png.mjs; tidak membaca atau menulis berkas.

// Satu-satunya tempat angka batas Tandai. Dikirim apa adanya ke layar sebagai `limits`.
// Sisi kotak, konteks, transisi, dan ukuran kirim dikunci dari uji bukti kedua
// (uji-codex/2026-11-26-tandai/u1/PENILAIAN-U1.md).
export const MARK_LIMITS = Object.freeze({
  minSide: 120,
  maxSideRatio: 0.5,
  contextRatio: 0.15,
  featherRatio: 0.07,
  featherMin: 6,
  sendSize: 1024,
  squareTolerance: 0.02,
  // Belum ditetapkan: lima contoh U1 semuanya mulus, jadi belum ada angka yang membedakan sambungan terlihat.
  seamWarnMean: null,
  instructionMax: 600,
  marksPerSend: 1,
});

export class MarkImageError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Rentang sisi kotak untuk gambar berukuran ini. `max < min` berarti gambar terlalu kecil untuk ditandai. */
export const sideRange = (width, height) => ({
  min: MARK_LIMITS.minSide,
  max: Math.floor(MARK_LIMITS.maxSideRatio * Math.min(width, height)),
});

const isCount = (value) => Number.isInteger(value) && value >= 0;

/** Bentuk `{ x, y, side }` bilangan bulat tidak negatif; belum memeriksa ukuran gambar. */
export const isBox = (box) => Boolean(box) && typeof box === 'object' && isCount(box.x) && isCount(box.y) && isCount(box.side) && box.side > 0;

export const BOX_SHAPE_PROBLEM = 'Kotak tanda harus berisi x, y, dan side berupa bilangan bulat tidak negatif.';

/** Alasan kotak tidak sah untuk gambar `width` x `height`, atau null. */
export function boxProblem(box, width, height) {
  if (!isBox(box)) return BOX_SHAPE_PROBLEM;
  const { min, max } = sideRange(width, height);
  if (box.side < min) return `Kotak tanda terlalu kecil: ${box.side} px, paling kecil ${min} px.`;
  if (box.side > max) return `Kotak tanda terlalu besar: ${box.side} px, paling besar ${max} px untuk gambar ini.`;
  if (box.x + box.side > width || box.y + box.side > height) return 'Kotak tanda keluar dari gambar.';
  return null;
}

/** Potongan yang dikirim ke Codex: kotak ditambah ruang konteks, tetap persegi, digeser masuk bila kena tepi gambar. */
export function cropFor(box, width, height) {
  const pad = Math.min(Math.round(box.side * MARK_LIMITS.contextRatio), Math.floor((Math.min(width, height) - box.side) / 2));
  const side = box.side + 2 * pad;
  const inside = (start, size) => Math.max(0, Math.min(start - pad, size - side));
  return { x: inside(box.x, width), y: inside(box.y, height), side };
}

export const featherFor = (side) => Math.max(MARK_LIMITS.featherMin, Math.round(side * MARK_LIMITS.featherRatio));

export const isSquare = (width, height) => Math.abs(width - height) / Math.max(width, height) <= MARK_LIMITS.squareTolerance;

/** Bagian persegi `{ x, y, side }` dari gambar, sebagai gambar baru. */
export function cut(image, { x, y, side }) {
  const { channels } = image;
  const data = Buffer.allocUnsafe(side * side * channels);
  for (let row = 0; row < side; row += 1) {
    const from = ((y + row) * image.width + x) * channels;
    image.data.copy(data, row * side * channels, from, from + side * channels);
  }
  return { width: side, height: side, channels, data };
}

// Catmull-Rom: melewati piksel aslinya (ukuran sama berarti gambar sama) dan cukup tajam untuk wajah.
function kernel(x) {
  const t = Math.abs(x);
  if (t < 1) return 1.5 * t * t * t - 2.5 * t * t + 1;
  if (t < 2) return -0.5 * t * t * t + 2.5 * t * t - 4 * t + 2;
  return 0;
}

// Bobot tiap piksel tujuan. Saat memperkecil, jangkauan penyaring ikut melebar supaya tidak bergerigi.
function taps(from, to) {
  const scale = from / to;
  const spread = Math.max(1, scale);
  return Array.from({ length: to }, (_, index) => {
    const center = (index + 0.5) * scale;
    const first = Math.max(0, Math.floor(center - 2 * spread));
    const last = Math.min(from - 1, Math.ceil(center + 2 * spread));
    const weights = [];
    let sum = 0;
    for (let j = first; j <= last; j += 1) {
      const weight = kernel((j + 0.5 - center) / spread);
      weights.push(weight);
      sum += weight;
    }
    return { first, weights: weights.map((weight) => weight / sum) };
  });
}

/** Skala ke `width` x `height`, memperbesar maupun memperkecil. */
export function resize(image, width, height) {
  const { channels } = image;
  const across = taps(image.width, width);
  const down = taps(image.height, height);
  // Mendatar dulu ke bilangan pecahan, baru tegak, supaya pembulatan ke 0..255 hanya terjadi sekali.
  const mid = new Float32Array(width * image.height * channels);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const { first, weights } = across[x];
      for (let c = 0; c < channels; c += 1) {
        let sum = 0;
        for (let k = 0; k < weights.length; k += 1) sum += weights[k] * image.data[(y * image.width + first + k) * channels + c];
        mid[(y * width + x) * channels + c] = sum;
      }
    }
  }
  const out = new Uint8ClampedArray(width * height * channels); // membulatkan dan menjepit ke 0..255
  for (let y = 0; y < height; y += 1) {
    const { first, weights } = down[y];
    for (let x = 0; x < width; x += 1) {
      for (let c = 0; c < channels; c += 1) {
        let sum = 0;
        for (let k = 0; k < weights.length; k += 1) sum += weights[k] * mid[((first + k) * width + x) * channels + c];
        out[(y * width + x) * channels + c] = sum;
      }
    }
  }
  return { width, height, channels, data: Buffer.from(out.buffer) };
}

/** Potongan `crop` dari gambar asal pada ukuran kirim. */
export const cropForCodex = (image, crop) => resize(cut(image, crop), MARK_LIMITS.sendSize, MARK_LIMITS.sendSize);

/**
 * Menempel hasil Codex atau Topview (`who`, untuk pesan galat) ke salinan gambar asal. `result` mewakili area `crop` pada ukuran apa pun (1024 atau 1254
 * di uji); yang ditempel hanya isi `box`, dengan transisi di sisi dalam tepinya. Piksel di luar kotak disalin
 * dari gambar asal tanpa dihitung ulang. `seam`: selisih hasil terhadap gambar asal di jalur transisi.
 */
export function pasteMark(source, result, box, crop, who = 'Codex') {
  if (!isSquare(result.width, result.height)) {
    throw new MarkImageError('not-square', `Hasil ${who} tidak persegi (${result.width} x ${result.height}), jadi tidak bisa ditempel ke kotak tanda.`);
  }
  const { width, height, channels } = source;
  const scaled = resize(result, crop.side, crop.side);
  const data = Buffer.from(source.data);
  const feather = featherFor(box.side);
  // Sisi kotak di tepi gambar tidak punya piksel luar untuk disambung, jadi langsung berbobot penuh.
  const ramp = (distance, atEdge) => (atEdge ? 1 : Math.min(1, distance / feather));
  const last = box.side - 1;
  const [left, top, right, bottom] = [box.x === 0, box.y === 0, box.x + box.side === width, box.y + box.side === height];
  let sum = 0;
  let count = 0;
  let max = 0;
  for (let j = 0; j <= last; j += 1) {
    const down = Math.min(ramp(j, top), ramp(last - j, bottom));
    for (let i = 0; i <= last; i += 1) {
      const weight = down * Math.min(ramp(i, left), ramp(last - i, right));
      const at = ((box.y + j) * width + box.x + i) * channels;
      const from = ((box.y - crop.y + j) * crop.side + box.x - crop.x + i) * scaled.channels;
      // Hanya tiga saluran warna: alfa gambar asal (bila ada) tidak diubah.
      for (let c = 0; c < 3; c += 1) {
        const before = source.data[at + c];
        const after = scaled.data[from + c];
        if (weight < 1) {
          const diff = Math.abs(after - before);
          sum += diff;
          count += 1;
          if (diff > max) max = diff;
        }
        data[at + c] = Math.round(before + (after - before) * weight);
      }
    }
  }
  return { image: { width, height, channels, data }, seam: { mean: count ? Math.round((sum / count) * 100) / 100 : 0, max } };
}
