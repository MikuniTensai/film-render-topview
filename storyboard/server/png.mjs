// Baca dan tulis PNG 8-bit RGB atau RGBA tanpa interlace untuk Tandai (docs/kontrak-tandai.md TK1).
// Hanya node:zlib: tanpa paket npm dan tanpa ImageMagick, supaya janji "piksel di luar kotak tidak berubah"
// bisa dibuktikan dengan node --test.
import zlib from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 2: 3, 6: 4 };
const COLOR_NAME = { 0: 'abu-abu', 3: 'berpalet', 4: 'abu-abu beralfa' };
// Batas ukuran supaya berkas rusak atau jahil tidak membuat server memesan memori raksasa.
const MAX_SIDE = 16_384;
const MAX_PIXELS = 100_000_000;

/** `code`: not-png (bukan PNG sama sekali), unsupported (PNG yang belum didukung), broken (rusak). */
export class PngError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const broken = (detail) => new PngError('broken', `Berkas PNG rusak: ${detail}.`);

// zlib.crc32 baru ada di Node 20.15, sedangkan aplikasi menerima Node 20 mana pun.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Satu chunk PNG: panjang, jenis, isi, CRC. */
export function pngChunk(type, data = Buffer.alloc(0)) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function foreignKind(bytes) {
  if (bytes.length > 2 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'JPEG';
  if (bytes.length > 11 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'WebP';
  return null;
}

/**
 * Ukuran dan jumlah saluran dari kepala berkas (33 byte pertama sudah cukup). Melempar PngError dengan alasan
 * bila berkas bukan PNG 8-bit RGB atau RGBA tanpa interlace.
 */
export function pngInfo(bytes) {
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(SIGNATURE)) {
    const kind = foreignKind(bytes);
    throw new PngError('not-png', kind ? `Berkas ini ${kind}, bukan PNG.` : 'Berkas ini bukan PNG.');
  }
  if (bytes.length < 33 || bytes.readUInt32BE(8) !== 13 || bytes.toString('latin1', 12, 16) !== 'IHDR') throw broken('kepala berkas tidak lengkap');
  if (crc32(bytes.subarray(12, 29)) !== bytes.readUInt32BE(29)) throw broken('kepala berkas tidak cocok dengan CRC');
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const [depth, color, compression, filter, interlace] = bytes.subarray(24, 29);
  if (!width || !height || compression || filter) throw broken('ukuran atau metode di kepala berkas tidak sah');
  if (COLOR_NAME[color]) throw new PngError('unsupported', `PNG ${COLOR_NAME[color]} belum didukung (hanya RGB atau RGBA 8-bit).`);
  if (!CHANNELS[color]) throw broken(`jenis warna ${color} tidak dikenal`);
  if (depth !== 8) throw new PngError('unsupported', `PNG ${depth}-bit belum didukung (hanya 8-bit).`);
  if (interlace) throw new PngError('unsupported', 'PNG interlace belum didukung.');
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new PngError('unsupported', `Gambar ${width} x ${height} terlalu besar untuk diolah.`);
  }
  return { width, height, channels: CHANNELS[color] };
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** PNG menjadi `{ width, height, channels, data }`; `data` piksel berurutan baris demi baris tanpa byte filter. */
export function decodePng(bytes) {
  const { width, height, channels } = pngInfo(bytes);
  const parts = [];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    const end = offset + 12 + length;
    if (end > bytes.length) throw broken(`chunk ${type} terpotong`);
    if (type === 'IEND') break;
    if (type === 'IDAT') {
      // Chunk lain (caBX, cHRM, eXIf, dan sejenisnya) dilewati tanpa dibaca; hanya data gambar yang dicek CRC-nya.
      if (crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) throw broken('data gambar tidak cocok dengan CRC');
      parts.push(bytes.subarray(offset + 8, end - 4));
    }
    offset = end;
  }
  if (!parts.length) throw broken('tidak ada data gambar');
  const stride = width * channels;
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(parts), { maxOutputLength: (stride + 1) * height });
  } catch (err) {
    throw broken(`data gambar tidak bisa dibuka (${err.code || err.message})`);
  }
  if (raw.length !== (stride + 1) * height) throw broken('panjang data gambar tidak sesuai ukurannya');

  const data = Buffer.allocUnsafe(stride * height);
  for (let y = 0; y < height; y += 1) {
    const type = raw[y * (stride + 1)];
    if (type > 4) throw broken(`jenis filter baris ${type} tidak dikenal`);
    const from = y * (stride + 1) + 1;
    const at = y * stride;
    for (let i = 0; i < stride; i += 1) {
      const a = i >= channels ? data[at + i - channels] : 0;
      const b = y ? data[at + i - stride] : 0;
      const c = y && i >= channels ? data[at + i - stride - channels] : 0;
      const predicted = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >> 1 : paeth(a, b, c);
      data[at + i] = raw[from + i] + predicted; // Buffer menyimpan 8 bit terbawah (modulo 256)
    }
  }
  return { width, height, channels, data };
}

/**
 * `{ width, height, channels, data }` menjadi PNG tanpa chunk tambahan. Tiap baris memakai filter dengan jumlah
 * selisih terkecil (anjuran spesifikasi PNG), supaya ukuran berkas setara PNG foto biasa. `filter` (0 sampai 4)
 * memaksa satu jenis filter untuk semua baris.
 */
export function encodePng({ width, height, channels, data }, { filter = null } = {}) {
  const color = Number(Object.keys(CHANNELS).find((key) => CHANNELS[key] === channels));
  if (!color || data.length !== width * height * channels) throw new RangeError('Piksel tidak sesuai ukuran gambar.');
  const stride = width * channels;
  const raw = Buffer.allocUnsafe((stride + 1) * height);
  const types = filter == null ? [0, 1, 2, 3, 4] : [filter];
  const rows = types.map(() => Buffer.allocUnsafe(stride));
  for (let y = 0; y < height; y += 1) {
    const at = y * stride;
    let best = 0;
    let bestSum = Infinity;
    for (let t = 0; t < types.length; t += 1) {
      const type = types[t];
      const row = rows[t];
      let sum = 0;
      for (let i = 0; i < stride; i += 1) {
        const a = i >= channels ? data[at + i - channels] : 0;
        const b = y ? data[at + i - stride] : 0;
        const c = y && i >= channels ? data[at + i - stride - channels] : 0;
        const predicted = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >> 1 : paeth(a, b, c);
        const value = (data[at + i] - predicted) & 0xff;
        row[i] = value;
        sum += value < 128 ? value : 256 - value;
      }
      if (sum < bestSum) {
        bestSum = sum;
        best = t;
      }
    }
    raw[y * (stride + 1)] = types[best];
    rows[best].copy(raw, y * (stride + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, color, 0, 0, 0], 8);
  return Buffer.concat([SIGNATURE, pngChunk('IHDR', header), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND')]);
}
