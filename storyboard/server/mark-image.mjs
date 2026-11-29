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
  // Coretan (kontrak bagian 14). Usulan 29 Nov, belum diuji dengan Codex atau Topview asli. Transisi = featherMin (angka
  // U1 terkecil); jari-jari terkecil di atasnya supaya goresan tertipis masih punya inti berbobot penuh.
  brushRadiusMin: 8,
  brushRadiusMax: 96,
  maskFeather: 6,
  maskStrokesMax: 100,
  maskPointsMax: 4000,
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

// ---------- Coretan: `mask: { strokes: [ { points: [[x, y], ...], radius, erase? } ] }` (kontrak bagian 14) ----------
// Titik adalah piksel gambar asal. Piksel (i, j) tercoret bila jaraknya ke ruas goresan tidak lebih dari `radius`.
// Goresan digambar urut; goresan `erase` mengosongkan lagi.

export const MASK_SHAPE_PROBLEM =
  'Coretan tanda harus berisi strokes: daftar goresan { points: [[x, y], ...], radius, erase? } dengan bilangan bulat tidak negatif.';

/** Alasan bentuk coretan tidak sah tanpa melihat ukuran gambar, atau null. */
export function maskShapeProblem(mask) {
  if (!mask || typeof mask !== 'object' || Array.isArray(mask) || Object.keys(mask).some((key) => key !== 'strokes') || !Array.isArray(mask.strokes)) {
    return MASK_SHAPE_PROBLEM;
  }
  const { strokes } = mask;
  const { brushRadiusMin, brushRadiusMax, maskStrokesMax, maskPointsMax } = MARK_LIMITS;
  if (!strokes.length) return 'Coretan tanda kosong. Coret dulu bagian yang mau diubah.';
  if (strokes.length > maskStrokesMax) return `Coretan tanda paling banyak ${maskStrokesMax} goresan, ini ${strokes.length}. Hapus coretan lalu coret lebih sedikit.`;
  let total = 0;
  for (const stroke of strokes) {
    if (!stroke || typeof stroke !== 'object' || Array.isArray(stroke) || Object.keys(stroke).some((key) => !['points', 'radius', 'erase'].includes(key))) {
      return MASK_SHAPE_PROBLEM;
    }
    if (stroke.erase !== undefined && typeof stroke.erase !== 'boolean') return MASK_SHAPE_PROBLEM;
    const { points, radius } = stroke;
    if (!Array.isArray(points) || !points.length || !points.every((point) => Array.isArray(point) && point.length === 2 && isCount(point[0]) && isCount(point[1]))) {
      return MASK_SHAPE_PROBLEM;
    }
    if (!Number.isInteger(radius) || radius < brushRadiusMin || radius > brushRadiusMax) {
      return `Jari-jari kuas harus bilangan bulat ${brushRadiusMin} sampai ${brushRadiusMax} px.`;
    }
    total += points.length;
  }
  if (total > maskPointsMax) return `Coretan tanda paling banyak ${maskPointsMax} titik, ini ${total}. Hapus coretan lalu coret lebih sedikit.`;
  return null;
}

/** Salinan bersih coretan yang sudah lolos maskShapeProblem: hanya field yang dikenal, `erase` hanya bila true. */
export const cleanMask = (mask) => ({
  strokes: mask.strokes.map(({ points, radius, erase }) => ({ points: points.map(([x, y]) => [x, y]), radius, ...(erase ? { erase: true } : {}) })),
});

/** Batas piksel [x0, x1) x [y0, y1) semua goresan kuas (bukan penghapus), dijepit ke gambar. null bila tidak ada. */
function paintBounds(strokes, width, height) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { points, radius, erase } of strokes) {
    if (erase) continue;
    for (const [x, y] of points) {
      x0 = Math.min(x0, x - radius);
      y0 = Math.min(y0, y - radius);
      x1 = Math.max(x1, x + radius + 1);
      y1 = Math.max(y1, y + radius + 1);
    }
  }
  if (x0 === Infinity) return null;
  return { x0: Math.max(0, x0), y0: Math.max(0, y0), x1: Math.min(width, x1), y1: Math.min(height, y1) };
}

/**
 * Kotak pelingkup coretan: persegi yang memuat semua goresan kuas ditambah `maskFeather` di tiap sisi, sisinya dijepit
 * ke sideRange dan digeser masuk gambar. Coretan yang lebih lebar dari sisi terbesar ditolak. `{ box }` atau `{ problem }`.
 */
export function maskBox(mask, width, height) {
  const bounds = paintBounds(mask.strokes, width, height);
  if (!bounds) return { problem: 'Coretan tanda hanya berisi penghapus. Coret dulu bagian yang mau diubah.' };
  const extent = Math.max(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0);
  const { min, max } = sideRange(width, height);
  if (extent > max) {
    return { problem: `Coretan tanda terlalu lebar: ${extent} px, paling besar ${max} px untuk gambar ini. Coret bagian yang lebih kecil, atau Generate versi baru untuk perubahan sebesar itu.` };
  }
  const side = Math.min(max, Math.max(min, extent + 2 * MARK_LIMITS.maskFeather));
  // Ruang dibagi rata di kedua sisi coretan, lalu digeser masuk gambar; sisi >= lebar coretan, jadi coretan tetap di dalam.
  const place = (start, end, size) => Math.max(0, Math.min(start - Math.floor((side - (end - start)) / 2), size - side));
  return { box: { x: place(bounds.x0, bounds.x1, width), y: place(bounds.y0, bounds.y1, height), side } };
}

// Satu tanda dihitung beberapa kali per kiriman (pratinjau, kirim, potong, tempel), jadi cakupan disimpan per isi coretan
// dan kotak. Larik hasil dipakai bersama: pemanggil tidak boleh mengubahnya.
const COVERAGE_KEEP = 4;
const coverageCache = new Map();

/** Piksel kotak yang tercoret (1) atau tidak (0), urut baris. */
export function maskCoverage(mask, box) {
  const key = `${box.x},${box.y},${box.side}|${JSON.stringify(mask.strokes)}`;
  const kept = coverageCache.get(key);
  if (kept) return kept;
  const out = rasterize(mask, box);
  coverageCache.set(key, out);
  if (coverageCache.size > COVERAGE_KEEP) coverageCache.delete(coverageCache.keys().next().value);
  return out;
}

/**
 * Per ruas dan per baris: kapsul (cembung) memotong baris menjadi satu rentang. Rentang kapsul selebar jari-jari + 1
 * dihitung dari dua lingkaran ujung dan pita tengah (selalu memuat rentang sebenarnya walau ada galat pembulatan), lalu
 * kedua ujungnya disusutkan dengan uji jarak per piksel yang sama dengan rumus kontrak. Hasilnya sama persis dengan
 * menguji tiap piksel, tetapi hanya beberapa piksel per baris yang diuji.
 */
function rasterize(mask, box) {
  const { side } = box;
  const out = new Uint8Array(side * side);
  const [first, last] = [box.x, box.x + side - 1];
  for (const { points, radius, erase } of mask.strokes) {
    const value = erase ? 0 : 1;
    const reach = radius * radius;
    const wide = radius + 1;
    for (let k = 0; k < Math.max(1, points.length - 1); k += 1) {
      const [ax, ay] = points[k];
      const [bx, by] = points[Math.min(k + 1, points.length - 1)];
      const [dx, dy] = [bx - ax, by - ay];
      const length = dx * dx + dy * dy;
      const span = Math.sqrt(length);
      if (Math.max(ax, bx) + radius < first || Math.min(ax, bx) - radius > last) continue;
      const top = Math.max(0, Math.min(ay, by) - radius - box.y);
      const bottom = Math.min(side - 1, Math.max(ay, by) + radius - box.y);
      const inside = (x, py) => {
        const px = x - ax;
        const t = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0;
        const ex = px - t * dx;
        const ey = py - t * dy;
        return ex * ex + ey * ey <= reach;
      };
      for (let j = top; j <= bottom; j += 1) {
        const py = box.y + j - ay;
        let lo = Infinity;
        let hi = -Infinity;
        const restA = wide * wide - py * py;
        if (restA >= 0) {
          const half = Math.sqrt(restA);
          lo = ax - half;
          hi = ax + half;
        }
        const qy = box.y + j - by;
        const restB = wide * wide - qy * qy;
        if (restB >= 0) {
          const half = Math.sqrt(restB);
          lo = Math.min(lo, bx - half);
          hi = Math.max(hi, bx + half);
        }
        if (length) {
          // Pita tengah: 0 <= t <= 1 dan jarak tegak lurus <= radius + 1, keduanya linear dalam x - ax.
          let from = -Infinity;
          let to = Infinity;
          // t: dx * (x - ax) di antara -py*dy dan length - py*dy.
          if (dx !== 0) {
            const [p, q] = [-py * dy / dx, (length - py * dy) / dx];
            from = Math.min(p, q);
            to = Math.max(p, q);
          } else if (-py * dy > 0 || length - py * dy < 0) to = -Infinity;
          // Jarak tegak lurus: dy * (x - ax) di antara py*dx - wide*span dan py*dx + wide*span.
          if (dy !== 0) {
            const [p, q] = [(py * dx - wide * span) / dy, (py * dx + wide * span) / dy];
            from = Math.max(from, Math.min(p, q));
            to = Math.min(to, Math.max(p, q));
          } else if (py * dx - wide * span > 0 || py * dx + wide * span < 0) to = -Infinity;
          if (from <= to) {
            lo = Math.min(lo, ax + from);
            hi = Math.max(hi, ax + to);
          }
        }
        if (lo > hi) continue;
        let left = Math.max(first, Math.floor(lo));
        let right = Math.min(last, Math.ceil(hi));
        while (left <= right && !inside(left, py)) left += 1;
        while (right >= left && !inside(right, py)) right -= 1;
        if (left <= right) out.fill(value, j * side + left - box.x, j * side + right - box.x + 1);
      }
    }
  }
  return out;
}

/** Batas piksel [x0, x1) x [y0, y1) yang benar-benar tercoret (sesudah penghapus) dan bagian kotak yang tercoret. */
export function maskBounds(mask, box) {
  const covered = maskCoverage(mask, box);
  let [x0, y0, x1, y1, count] = [Infinity, Infinity, -Infinity, -Infinity, 0];
  for (let j = 0; j < box.side; j += 1) {
    for (let i = 0; i < box.side; i += 1) {
      if (!covered[j * box.side + i]) continue;
      count += 1;
      x0 = Math.min(x0, i);
      y0 = Math.min(y0, j);
      x1 = Math.max(x1, i + 1);
      y1 = Math.max(y1, j + 1);
    }
  }
  if (!count) return null;
  return { x0: box.x + x0, y0: box.y + y0, x1: box.x + x1, y1: box.y + y1, share: count / (box.side * box.side) };
}

/** Alasan coretan tidak sah untuk gambar `width` x `height`, atau null. */
export function maskProblem(mask, width, height) {
  const shape = maskShapeProblem(mask);
  if (shape) return shape;
  if (mask.strokes.some(({ points }) => points.some(([x, y]) => x >= width || y >= height))) return 'Coretan tanda keluar dari gambar.';
  const placed = maskBox(mask, width, height);
  if (placed.problem) return placed.problem;
  if (!maskBounds(mask, placed.box)) return 'Coretan tanda kosong: semua goresan kuas sudah terhapus. Coret lagi bagian yang mau diubah.';
  return null;
}

/**
 * Bobot hasil tiap piksel kotak untuk tempel bercoretan: 0 di luar coretan, naik ke 1 sejauh `maskFeather` piksel ke
 * dalam dari tepi coretan. Jarak dihitung chamfer 3-4 (dibagi 3, kira-kira jarak lurus). Tepi gambar tidak dihitung
 * tepi coretan, sama dengan sisi kotak yang menempel tepi gambar.
 */
export function maskWeights(mask, box, width, height) {
  const { side } = box;
  const covered = maskCoverage(mask, box);
  // Grid berpinggir satu piksel: pinggiran di dalam gambar tidak tercoret (0), di luar gambar tidak pernah lebih dekat
  // (Infinity), jadi kedua lintasan tidak perlu memeriksa batas.
  const wide = side + 2;
  const dist = new Float64Array(wide * wide);
  for (let j = -1; j <= side; j += 1) {
    for (let i = -1; i <= side; i += 1) {
      const at = (j + 1) * wide + i + 1;
      if (i >= 0 && j >= 0 && i < side && j < side) dist[at] = covered[j * side + i] ? Infinity : 0;
      else {
        const [x, y] = [box.x + i, box.y + j];
        dist[at] = x < 0 || y < 0 || x >= width || y >= height ? Infinity : 0;
      }
    }
  }
  for (let j = 0; j < side; j += 1) {
    for (let i = 0; i < side; i += 1) {
      if (!covered[j * side + i]) continue;
      const at = (j + 1) * wide + i + 1;
      dist[at] = Math.min(dist[at], dist[at - 1] + 3, dist[at - wide] + 3, dist[at - wide - 1] + 4, dist[at - wide + 1] + 4);
    }
  }
  for (let j = side - 1; j >= 0; j -= 1) {
    for (let i = side - 1; i >= 0; i -= 1) {
      if (!covered[j * side + i]) continue;
      const at = (j + 1) * wide + i + 1;
      dist[at] = Math.min(dist[at], dist[at + 1] + 3, dist[at + wide] + 3, dist[at + wide + 1] + 4, dist[at + wide - 1] + 4);
    }
  }
  const weights = new Float64Array(side * side);
  for (let j = 0; j < side; j += 1) {
    for (let i = 0; i < side; i += 1) {
      const k = j * side + i;
      weights[k] = covered[k] ? Math.min(1, dist[(j + 1) * wide + i + 1] / 3 / MARK_LIMITS.maskFeather) : 0;
    }
  }
  return weights;
}

/** Petunjuk area untuk Codex: potongan `crop` pada ukuran kirim, putih di dalam coretan dan hitam di luarnya. */
export function maskGuide(mask, box, crop) {
  const size = MARK_LIMITS.sendSize;
  const covered = maskCoverage(mask, box);
  const data = Buffer.alloc(size * size * 3);
  const inBox = (index, start) => Math.floor(((index + 0.5) * crop.side) / size) + start;
  for (let v = 0; v < size; v += 1) {
    const j = inBox(v, crop.y) - box.y;
    if (j < 0 || j >= box.side) continue;
    for (let u = 0; u < size; u += 1) {
      const i = inBox(u, crop.x) - box.x;
      if (i >= 0 && i < box.side && covered[j * box.side + i]) data.fill(255, (v * size + u) * 3, (v * size + u + 1) * 3);
    }
  }
  return { width: size, height: size, channels: 3, data };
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
 * `mask` (coretan, bagian 14): hanya piksel tercoret yang ditempel, dengan bobot maskWeights; sisanya tetap gambar asal.
 */
export function pasteMark(source, result, box, crop, who = 'Codex', mask = null) {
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
  const weights = mask ? maskWeights(mask, box, width, height) : null;
  let sum = 0;
  let count = 0;
  let max = 0;
  for (let j = 0; j <= last; j += 1) {
    const down = Math.min(ramp(j, top), ramp(last - j, bottom));
    for (let i = 0; i <= last; i += 1) {
      const weight = weights ? weights[j * box.side + i] : down * Math.min(ramp(i, left), ramp(last - i, right));
      // Di luar coretan: piksel asal tetap, dan tidak dihitung sebagai jalur transisi.
      if (weights && weight === 0) continue;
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
