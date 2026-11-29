// Mesin ukur kemiripan wajah (docs/kontrak-kemiripan-wajah.md bagian 3): YuNet mencari wajah, SFace membuat sidik
// 128 angka per wajah, lalu sidik dibandingkan dengan cosine. Semua berjalan di PC ini lewat ONNX Runtime (wasm);
// tidak ada gambar yang dikirim ke luar.
// Langkah pra dan pasca model di sini adalah salinan langkah OpenCV (FaceDetectorYN, FaceRecognizerSF) yang dipakai uji
// Python 29 Nov 2026, supaya skornya sama dengan hasil uji itu. Fungsi murni diekspor untuk tes; paket onnxruntime-web
// baru dimuat di createEngine.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { decodePng } from './png.mjs';
import { cutRect, sheetCells } from './sheet-crop.mjs';
import { FACE_MODELS } from './face-models.mjs';
import { faceProblem } from './face-score.mjs';

// Sisi panjang gambar saat deteksi. Wajah kecil baru terlihat di skala besar, wajah besar di skala kecil.
const SCALES = [320, 640, 1280];
const SCALE_LARGE = 2560; // ditambahkan untuk gambar yang sisi panjangnya lebih dari LARGE_FROM
const LARGE_FROM = 1600;
const REFERENCE_SCALES = [160, 320, 640]; // detail wajah: wajahnya besar, jadi skalanya lebih kecil
const SHEET_FROM = 1.5; // lebar dibagi tinggi; dari sini detail wajah dianggap lembar tiga sudut
const SCORE_MIN = 0.7; // ambang YuNet; kotak di bawah ini dibuang sebelum NMS
const NMS_IOU = 0.3;
const NMS_TOP = 5000;
const MERGE_IOU = 0.4; // wajah yang sama dari dua skala dihitung sekali
const STRIDES = [8, 16, 32];
const FACE_SIZE = 112;
// Letak mata kanan, mata kiri, hidung, dan dua sudut mulut di potongan 112 x 112 yang diharapkan SFace.
const FACE_TEMPLATE = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];
const TEMPLATE_MEAN = [56.0262, 71.9008];

/** Pembulatan ke genap terdekat seperti round() Python dan cvRound, supaya ukuran skala sama dengan uji. */
export function roundEven(value) {
  const rounded = Math.round(value);
  return Math.abs(value % 1) === 0.5 && rounded % 2 ? rounded - 1 : rounded;
}

/** PNG atau JPEG menjadi `{ width, height, channels, data }` (RGB atau RGBA berselang). */
export async function decodeImage(bytes) {
  if (bytes.length > 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    const { default: jpeg } = await import('jpeg-js');
    try {
      const { width, height, data } = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: false });
      // Buffer di atas memori yang sama: cutRect dan sheetCells memakai Buffer seperti hasil decodePng.
      return { width, height, channels: 3, data: Buffer.from(data.buffer, data.byteOffset, data.length) };
    } catch (err) {
      throw new Error(`Berkas JPEG tidak bisa dibaca (${err.message}).`);
    }
  }
  return decodePng(bytes); // PngError sudah membawa alasannya, termasuk "Berkas ini WebP, bukan PNG."
}

/**
 * Skala bilinear seperti cv2.resize bawaan: pusat piksel, dua kali dua piksel, tanpa perata, dengan bobot bilangan
 * bulat 11 bit dan pembulatan yang sama dengan OpenCV supaya pikselnya sama dengan uji. Hasil 3 saluran.
 */
export function resize(image, width, height) {
  const { channels, data } = image;
  const taps = (size, from) => {
    const first = new Int32Array(size);
    const second = new Int32Array(size);
    const near = new Int32Array(size);
    const far = new Int32Array(size);
    for (let i = 0; i < size; i += 1) {
      let at = Math.fround(((i + 0.5) * from) / size - 0.5);
      let index = Math.floor(at);
      at = Math.fround(at - index);
      if (index < 0) [index, at] = [0, 0];
      if (index >= from - 1) [index, at] = [from - 1, 0];
      first[i] = index;
      second[i] = Math.min(index + 1, from - 1);
      near[i] = roundEven((1 - at) * 2048);
      far[i] = roundEven(at * 2048);
    }
    return { first, second, near, far };
  };
  const xs = taps(width, image.width);
  const ys = taps(height, image.height);
  const out = Buffer.allocUnsafe(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    const top = ys.first[y] * image.width;
    const bottom = ys.second[y] * image.width;
    for (let x = 0; x < width; x += 1) {
      const a = (top + xs.first[x]) * channels;
      const b = (top + xs.second[x]) * channels;
      const c = (bottom + xs.first[x]) * channels;
      const d = (bottom + xs.second[x]) * channels;
      const at = (y * width + x) * 3;
      for (let k = 0; k < 3; k += 1) {
        const upper = data[a + k] * xs.near[x] + data[b + k] * xs.far[x];
        const lower = data[c + k] * xs.near[x] + data[d + k] * xs.far[x];
        out[at + k] = (((ys.near[y] * (upper >> 4)) >> 16) + ((ys.far[y] * (lower >> 4)) >> 16) + 2) >> 2;
      }
    }
  }
  return { width, height, channels: 3, data: out };
}

/**
 * Gambar menjadi masukan model: angka 0 sampai 255 per saluran, saluran demi saluran. `order` 'bgr' untuk YuNet,
 * 'rgb' untuk SFace. `padTo`: lebar dan tinggi dibulatkan naik ke kelipatan itu, sisanya nol (YuNet butuh kelipatan 32).
 */
export function toPlanes(image, order, padTo = 1) {
  const width = Math.ceil(image.width / padTo) * padTo;
  const height = Math.ceil(image.height / padTo) * padTo;
  const planes = new Float32Array(3 * width * height);
  const pick = order === 'bgr' ? [2, 1, 0] : [0, 1, 2];
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const from = (y * image.width + x) * image.channels;
      const at = y * width + x;
      for (let k = 0; k < 3; k += 1) planes[k * width * height + at] = image.data[from + pick[k]];
    }
  }
  return { planes, width, height };
}

/**
 * Keluaran YuNet (cls, obj, bbox, kps per langkah 8, 16, 32) menjadi kotak wajah berpiksel masukan model.
 * Hasil `[{ box: [x, y, lebar, tinggi], kps: [[x, y] x 5], det }]`, belum disaring NMS.
 */
export function decodeYunet(outputs, width, height) {
  const faces = [];
  const limit = Math.fround(SCORE_MIN);
  for (const stride of STRIDES) {
    const cols = Math.floor(width / stride);
    const rows = Math.floor(height / stride);
    const [cls, obj, bbox, kps] = ['cls', 'obj', 'bbox', 'kps'].map((name) => outputs[`${name}_${stride}`]);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const i = r * cols + c;
        const clamp = (value) => Math.min(Math.max(value, 0), 1);
        const det = Math.fround(Math.sqrt(Math.fround(clamp(cls[i]) * clamp(obj[i]))));
        if (det < limit) continue;
        const w = Math.exp(bbox[i * 4 + 2]) * stride;
        const h = Math.exp(bbox[i * 4 + 3]) * stride;
        const box = [(c + bbox[i * 4]) * stride - w / 2, (r + bbox[i * 4 + 1]) * stride - h / 2, w, h];
        const points = [];
        for (let n = 0; n < 5; n += 1) points.push([(kps[i * 10 + 2 * n] + c) * stride, (kps[i * 10 + 2 * n + 1] + r) * stride]);
        faces.push({ box, kps: points, det });
      }
    }
  }
  return faces;
}

const overlap = (a, b) => {
  const inter = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
  return inter / (a[2] * a[3] + b[2] * b[3] - inter + 1e-9);
};

/** Dari skor tertinggi: kotak dipertahankan bila tumpang tindihnya dengan semua yang sudah dipertahankan `keeps`. */
function greedy(faces, boxOf, keeps) {
  const kept = [];
  // Array.prototype.sort stabil: yang sama skornya tetap berurutan seperti aslinya.
  for (const face of [...faces].sort((a, b) => b.det - a.det)) {
    if (kept.every((other) => keeps(overlap(boxOf(face), boxOf(other))))) kept.push(face);
  }
  return kept;
}

/** NMS seperti cv::dnn::NMSBoxes di FaceDetectorYN: kotak dipotong ke bilangan bulat, tumpang tindih di atas 0,3 dibuang. */
export function nms(faces) {
  const top = faces.filter((face) => face.det > Math.fround(SCORE_MIN)).sort((a, b) => b.det - a.det).slice(0, NMS_TOP);
  return greedy(top, (face) => face.box.map(Math.trunc), (iou) => iou <= NMS_IOU);
}

/** Gabungan deteksi beberapa skala: wajah yang sama (tumpang tindih 0,4 ke atas) diambil yang skor deteksinya tertinggi. */
export const mergeScales = (faces) => greedy(faces, (face) => face.box, (iou) => iou < MERGE_IOU);

/**
 * Matriks 2 x 3 `[a, b, tx, c, d, ty]` yang menggeser, memutar, dan menskala lima titik wajah ke FACE_TEMPLATE
 * (kuadrat terkecil, tanpa cermin). Sama dengan getSimilarityTransformMatrix OpenCV; untuk dua dimensi rotasi
 * terbaiknya punya rumus langsung, jadi tidak perlu SVD.
 */
export function alignMatrix(kps) {
  const mean = [0, 1].map((k) => kps.reduce((sum, point) => sum + point[k], 0) / 5);
  let dot = 0;
  let cross = 0;
  let spread = 0;
  for (let i = 0; i < 5; i += 1) {
    const sx = kps[i][0] - mean[0];
    const sy = kps[i][1] - mean[1];
    const dx = FACE_TEMPLATE[i][0] - TEMPLATE_MEAN[0];
    const dy = FACE_TEMPLATE[i][1] - TEMPLATE_MEAN[1];
    dot += dx * sx + dy * sy;
    cross += dy * sx - dx * sy;
    spread += sx * sx + sy * sy;
  }
  const a = dot / spread;
  const c = cross / spread;
  return [a, -c, TEMPLATE_MEAN[0] - (a * mean[0] - c * mean[1]), c, a, TEMPLATE_MEAN[1] - (c * mean[0] + a * mean[1])];
}

/**
 * Potongan wajah FACE_SIZE x FACE_SIZE yang sudah diluruskan, seperti cv2.warpAffine bilinear dengan tepi hitam:
 * letak sumber dibulatkan ke 1/32 piksel seperti OpenCV, supaya potongannya sama dengan uji.
 */
export function alignFace(image, kps) {
  const [a, b, tx, c, d, ty] = alignMatrix(kps);
  const det = a * d - b * c;
  const inverse = [d / det, -b / det, 0, -c / det, a / det, 0];
  inverse[2] = -(inverse[0] * tx + inverse[1] * ty);
  inverse[5] = -(inverse[3] * tx + inverse[4] * ty);
  const { width, height, channels, data } = image;
  const out = Buffer.alloc(FACE_SIZE * FACE_SIZE * 3);
  const tap = (x, y, k) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : data[(y * width + x) * channels + k]);
  for (let y = 0; y < FACE_SIZE; y += 1) {
    const rowX = roundEven((inverse[1] * y + inverse[2]) * 1024) + 16;
    const rowY = roundEven((inverse[4] * y + inverse[5]) * 1024) + 16;
    for (let x = 0; x < FACE_SIZE; x += 1) {
      const fixedX = (rowX + roundEven(inverse[0] * x * 1024)) >> 5;
      const fixedY = (rowY + roundEven(inverse[3] * x * 1024)) >> 5;
      const sx = fixedX >> 5;
      const sy = fixedY >> 5;
      const wx = (fixedX & 31) / 32;
      const wy = (fixedY & 31) / 32;
      for (let k = 0; k < 3; k += 1) {
        const upper = tap(sx, sy, k) * (1 - wx) + tap(sx + 1, sy, k) * wx;
        const lower = tap(sx, sy + 1, k) * (1 - wx) + tap(sx + 1, sy + 1, k) * wx;
        out[(y * FACE_SIZE + x) * 3 + k] = Math.round(upper * (1 - wy) + lower * wy);
      }
    }
  }
  return { width: FACE_SIZE, height: FACE_SIZE, channels: 3, data: out };
}

/**
 * Arah hadap dari letak hidung di antara dua mata: 0 menghadap kamera, 0,5 ke atas berarti hidung di luar garis mata
 * (profil). 9 bila kedua mata berimpit.
 */
export function facing(kps) {
  const span = kps[1][0] - kps[0][0];
  return Math.abs(span) > 1e-6 ? Math.abs((kps[2][0] - kps[0][0]) / span - 0.5) : 9;
}

export const cosine = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);

async function loadModel(ort, dir, { file, sha256 }) {
  let bytes;
  try {
    bytes = await fsp.readFile(path.join(dir, file));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    throw Object.assign(new Error(`Model wajah ${file} tidak ada di ${dir}.`), { code: 'no-model' });
  }
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw Object.assign(new Error(`Model wajah ${file} di ${dir} bukan berkas resmi (sha256 tidak cocok).`), { code: 'no-model' });
  }
  // logSeverityLevel 3: hanya galat. SFace memicu peringatan "initializer appears in graph inputs" yang tidak berarti.
  return ort.InferenceSession.create(bytes, { logSeverityLevel: 3 });
}

/**
 * Memuat kedua model dari `dir`. Hasil `{ detect, embed, measure }`. Melempar galat ber-`code` 'no-model' bila berkas
 * model tidak ada atau bukan berkas resmi.
 */
export async function createEngine(dir) {
  const ort = await import('onnxruntime-web');
  // Satu thread: mesin ini sudah berjalan di worker sendiri, dan wasm berthread membuat worker di dalam worker.
  ort.env.wasm.numThreads = 1;
  const detector = await loadModel(ort, dir, FACE_MODELS.detector);
  const recognizer = await loadModel(ort, dir, FACE_MODELS.recognizer);

  /** Wajah di gambar, dalam piksel gambar asli: `[{ box, kps, det, scale }]`, skor deteksi tertinggi dulu. */
  async function detect(image, scales = null) {
    const long = Math.max(image.width, image.height);
    const found = [];
    for (const scale of scales || (long > LARGE_FROM ? [...SCALES, SCALE_LARGE] : SCALES)) {
      const factor = scale / long;
      const small = resize(image, Math.max(1, roundEven(image.width * factor)), Math.max(1, roundEven(image.height * factor)));
      const { planes, width, height } = toPlanes(small, 'bgr', 32);
      const result = await detector.run({ input: new ort.Tensor('float32', planes, [1, 3, height, width]) });
      const outputs = Object.fromEntries(Object.entries(result).map(([name, tensor]) => [name, tensor.data]));
      for (const face of nms(decodeYunet(outputs, width, height))) {
        found.push({ box: face.box.map((value) => value / factor), kps: face.kps.map((point) => point.map((value) => value / factor)), det: face.det, scale });
      }
    }
    return mergeScales(found);
  }

  /** Sidik wajah (128 angka, panjang 1) dari gambar asli dan lima titik wajahnya. */
  async function embed(image, face) {
    const { planes } = toPlanes(alignFace(image, face.kps), 'rgb');
    const { fc1 } = await recognizer.run({ data: new ort.Tensor('float32', planes, [1, 3, FACE_SIZE, FACE_SIZE]) });
    const length = Math.hypot(...fc1.data);
    return Array.from(fc1.data, (value) => value / length);
  }

  // Sidik acuan per berkas. Nama berkas aset unik per unggahan, jadi tidak pernah basi.
  const references = new Map();

  /** Wajah terbesar di satu bagian gambar bila memenuhi batas wajah terukur (deteksi kuat, cukup besar, tidak profil). */
  async function frontFace(part) {
    const faces = await detect(part, REFERENCE_SCALES);
    if (!faces.length) return null;
    const face = faces.reduce((a, b) => (b.box[2] * b.box[3] > a.box[2] * a.box[3] ? b : a));
    return faceProblem({ det: face.det, side: Math.min(face.box[2], face.box[3]), facing: facing(face.kps) }) ? null : { part, face };
  }

  /**
   * Sidik acuan satu detail wajah: wajah depan di berkas itu. Berkas melebar dianggap lembar tiga sudut (3-in-1) dan
   * dibagi tiga sama lebar seperti di uji, lalu diambil wajah terbesar yang menghadap kamera; profil kiri dan kanan
   * tidak dipakai (kontrak bagian 4). Berkas lain, atau lembar yang pembagiannya tidak menemukan wajah, dibaca utuh.
   * Hasil `{ vector }` atau `{ problem }`.
   */
  async function reference(file) {
    if (!references.has(file)) {
      let entry;
      try {
        const image = await decodeImage(await fsp.readFile(file));
        const third = Math.floor(image.width / 3);
        const parts = image.width >= image.height * SHEET_FROM ? [0, 1, 2].map((i) => cutRect(image, { x: i * third, y: 0, width: third, height: image.height })) : [];
        let found = [];
        for (const part of parts) found.push(await frontFace(part));
        found = found.filter(Boolean);
        if (!found.length) found = [await frontFace(image)].filter(Boolean);
        const front = found.sort((a, b) => b.face.box[2] * b.face.box[3] - a.face.box[2] * a.face.box[3])[0];
        entry = front ? { vector: await embed(front.part, front.face) } : { problem: 'Tidak ada wajah menghadap kamera yang terbaca di detail wajah.' };
      } catch (err) {
        entry = { problem: err.code === 'ENOENT' ? 'Berkas detail wajah tidak ada di folder proyek.' : err.message };
      }
      references.set(file, entry);
    }
    return references.get(file);
  }

  /**
   * Satu gambar panel terhadap acuan beberapa Karakter. `characters`: `[{ id, files }]` (path detail wajah).
   * `sheet`: `{ frames, columns, rows }` lembar storyboard, supaya tiap wajah tahu frame-nya.
   * Hasil `{ faces: [{ box, det, side, facing, frame, scores: { id: cosine } }], references: { id: problem | null }, ms }`;
   * `frame` mulai 1, null bila bukan lembar atau wajahnya di luar semua kotak frame.
   */
  async function measure({ file, characters, sheet = null }) {
    const started = performance.now();
    const vectors = new Map();
    const problems = {};
    for (const { id, files } of characters) {
      const entries = await Promise.all(files.map(reference));
      vectors.set(id, entries.flatMap((entry) => (entry.vector ? [entry.vector] : [])));
      problems[id] = vectors.get(id).length ? null : entries[0]?.problem || 'Karakter ini belum punya detail wajah.';
    }
    const image = await decodeImage(await fsp.readFile(file));
    const cells = sheet ? sheetCells(image, sheet).cells : null;
    const faces = [];
    for (const face of await detect(image)) {
      const vector = await embed(image, face);
      const [x, y, w, h] = face.box;
      const inside = (cell) => x + w / 2 >= cell.x && x + w / 2 < cell.x + cell.width && y + h / 2 >= cell.y && y + h / 2 < cell.y + cell.height;
      const frame = cells ? cells.findIndex(inside) + 1 || null : null;
      const scores = {};
      for (const [id, list] of vectors) if (list.length) scores[id] = Math.max(...list.map((item) => cosine(vector, item)));
      faces.push({ box: face.box, det: face.det, side: Math.min(w, h), facing: facing(face.kps), frame, scores });
    }
    return { faces, references: problems, ms: Math.round(performance.now() - started) };
  }

  return { detect, embed, measure };
}
