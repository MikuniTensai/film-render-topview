// Olah gambar Tandai (docs/kontrak-tandai.md bagian 2, paket TD1): baca dan tulis PNG, hitung potongan, skala, tempel.
// Fungsi murni, tanpa server dan tanpa Codex. Bukti pada berkas uji nyata ada di berkas bukti Tia, bukan di sini.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PngError, decodePng, encodePng, pngChunk, pngInfo } from '../server/png.mjs';
import { MARK_LIMITS, MarkImageError, boxProblem, cropFor, cropForCodex, cut, featherFor, isSquare, pasteMark, resize, sideRange } from '../server/mark-image.mjs';
import { FILTERED, HEIGHT, RGBA, UNSUPPORTED, WIDTH, WITH_CHUNKS, pixels } from './fixtures/png-uji.mjs';
import { changedOutside, noise, solid } from './fixtures/tandai-proyek.mjs';

/** Chunk sebuah PNG sebagai [{ type, data }]. */
function chunksOf(bytes) {
  const chunks = [];
  for (let offset = 8; offset < bytes.length; ) {
    const length = bytes.readUInt32BE(offset);
    chunks.push({ type: bytes.toString('latin1', offset + 4, offset + 8), data: bytes.subarray(offset + 8, offset + 8 + length) });
    offset += 12 + length;
  }
  return chunks;
}

/** Byte filter tiap baris, dibaca langsung dari data terkompresi. */
function rowFilters(bytes, stride, height) {
  const raw = zlib.inflateSync(Buffer.concat(chunksOf(bytes).filter((chunk) => chunk.type === 'IDAT').map((chunk) => chunk.data)));
  return Array.from({ length: height }, (_, y) => raw[y * (stride + 1)]);
}

const at = (image, x, y) => [...image.data.subarray((y * image.width + x) * image.channels, (y * image.width + x + 1) * image.channels)];

// ---------- PNG ----------

test('pembaca PNG: kelima jenis filter baris buatan ffmpeg terbaca menjadi piksel yang sama', () => {
  for (const type of [0, 1, 2, 3, 4]) {
    assert.ok(rowFilters(FILTERED[type], WIDTH * 3, HEIGHT).includes(type), `fixture ${type} memang memakai filter ${type}`);
    const image = decodePng(FILTERED[type]);
    assert.deepEqual({ width: image.width, height: image.height, channels: image.channels }, { width: WIDTH, height: HEIGHT, channels: 3 });
    assert.ok(image.data.equals(pixels(3)), `filter ${type}`);
  }
});

test('pembaca PNG: RGBA dan berkas dengan chunk tambahan (cHRM, bKGD, tEXt, caBX, eXIf)', () => {
  const rgba = decodePng(RGBA);
  assert.equal(rgba.channels, 4);
  assert.ok(rgba.data.equals(pixels(4)));

  assert.deepEqual(chunksOf(WITH_CHUNKS).map((chunk) => chunk.type).slice(0, 3), ['IHDR', 'cHRM', 'bKGD']);
  assert.ok(decodePng(WITH_CHUNKS).data.equals(pixels(3)));

  // Bentuk PNG Codex: wadah kredensial konten sekitar 22 KB di depan data gambar.
  const [header, ...rest] = chunksOf(FILTERED[4]).map((chunk) => pngChunk(chunk.type, chunk.data));
  const extra = Buffer.concat([FILTERED[4].subarray(0, 8), header, pngChunk('caBX', noise(100, 75).data), pngChunk('eXIf', Buffer.from('II*\0')), ...rest]);
  assert.ok(extra.length > 22_000);
  assert.ok(decodePng(extra).data.equals(pixels(3)));
});

test('tulis lalu baca ulang: piksel RGB dan RGBA sama persis, untuk tiap filter paksa dan pilihan otomatis', () => {
  for (const channels of [3, 4]) {
    const image = noise(33, 17, channels);
    // Baris bergradasi supaya pilihan otomatis tidak selalu jatuh ke filter 0.
    for (let x = 0; x < 33 * channels; x += 1) image.data[5 * 33 * channels + x] = x;
    for (const filter of [null, 0, 1, 2, 3, 4]) {
      const bytes = encodePng(image, { filter });
      if (filter !== null) assert.deepEqual(rowFilters(bytes, 33 * channels, 17), Array(17).fill(filter));
      const back = decodePng(bytes);
      assert.deepEqual({ width: back.width, height: back.height, channels: back.channels }, { width: 33, height: 17, channels });
      assert.ok(back.data.equals(image.data), `${channels} saluran, filter ${filter}`);
    }
  }
  assert.deepEqual(chunksOf(encodePng(noise(4, 4))).map((chunk) => chunk.type), ['IHDR', 'IDAT', 'IEND'], 'tanpa chunk tambahan');
  // Penulis sendiri dibaca ulang oleh fixture pihak ketiga: piksel rumus ditulis lalu dibandingkan dengan berkas ffmpeg.
  assert.ok(decodePng(encodePng({ width: WIDTH, height: HEIGHT, channels: 3, data: pixels(3) })).data.equals(decodePng(FILTERED[3]).data));
  assert.throws(() => encodePng({ width: 4, height: 4, channels: 3, data: Buffer.alloc(10) }), RangeError);
});

test('kepala berkas saja cukup untuk ukuran gambar', () => {
  assert.deepEqual(pngInfo(RGBA.subarray(0, 33)), { width: WIDTH, height: HEIGHT, channels: 4 });
});

test('PNG yang tidak didukung, bukan PNG, dan berkas rusak ditolak dengan alasannya', () => {
  const rejects = (bytes, code, pattern, label) => {
    assert.throws(() => decodePng(bytes), (err) => err instanceof PngError && err.code === code && pattern.test(err.message), label);
    if (code !== 'broken') assert.throws(() => pngInfo(bytes), (err) => err.code === code, `${label} (kepala)`);
  };
  rejects(UNSUPPORTED['16-bit'], 'unsupported', /16-bit belum didukung/, '16-bit');
  rejects(UNSUPPORTED.berpalet, 'unsupported', /berpalet belum didukung/, 'berpalet');
  rejects(UNSUPPORTED.interlace, 'unsupported', /interlace belum didukung/, 'interlace');
  rejects(UNSUPPORTED['abu-abu'], 'unsupported', /abu-abu belum didukung/, 'abu-abu');
  rejects(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]), 'not-png', /JPEG, bukan PNG/, 'JPEG');
  rejects(Buffer.from('RIFF\x24\0\0\0WEBPVP8 ', 'latin1'), 'not-png', /WebP, bukan PNG/, 'WebP');
  rejects(Buffer.from('bukan gambar sama sekali'), 'not-png', /bukan PNG/, 'teks');
  rejects(Buffer.alloc(0), 'not-png', /bukan PNG/, 'kosong');

  const good = FILTERED[1];
  rejects(good.subarray(0, 20), 'broken', /kepala berkas tidak lengkap/, 'terpotong di kepala');
  rejects(good.subarray(0, good.length - 20), 'broken', /terpotong/, 'terpotong di data');
  const flipped = Buffer.from(good);
  flipped[flipped.length - 20] ^= 0xff;
  rejects(flipped, 'broken', /CRC/, 'satu byte data berubah');
  const badHeader = Buffer.from(good);
  badHeader[17] ^= 1; // lebar berubah, CRC kepala tidak lagi cocok
  rejects(badHeader, 'broken', /CRC/, 'kepala berubah');

  const [header, , ...tail] = chunksOf(good).filter((chunk) => chunk.type !== 'pHYs').map((chunk) => pngChunk(chunk.type, chunk.data));
  const rebuild = (data) => Buffer.concat([good.subarray(0, 8), header, pngChunk('IDAT', data), ...tail]);
  rejects(rebuild(Buffer.from('ini bukan zlib')), 'broken', /tidak bisa dibuka/, 'data bukan zlib');
  rejects(rebuild(zlib.deflateSync(Buffer.alloc(10))), 'broken', /panjang data gambar/, 'data terlalu pendek');
  rejects(rebuild(zlib.deflateSync(Buffer.alloc((WIDTH * 3 + 1) * HEIGHT * 2))), 'broken', /tidak bisa dibuka/, 'data lebih panjang dari ukuran gambar');
  rejects(rebuild(zlib.deflateSync(Buffer.alloc((WIDTH * 3 + 1) * HEIGHT, 9))), 'broken', /filter baris 9/, 'jenis filter tidak dikenal');
  rejects(Buffer.concat([good.subarray(0, 8), header, ...tail]), 'broken', /tidak ada data gambar/, 'tanpa IDAT');
});

// ---------- Batas dan potongan ----------

test('rentang sisi kotak: 120 px sampai setengah sisi pendek gambar', () => {
  assert.deepEqual(sideRange(1672, 941), { min: 120, max: 470 });
  assert.deepEqual(sideRange(1280, 720), { min: 120, max: 360 });
  assert.deepEqual(sideRange(720, 1280), { min: 120, max: 360 });
  assert.ok(sideRange(200, 300).max < sideRange(200, 300).min, 'gambar terlalu kecil');
  assert.equal(MARK_LIMITS.seamWarnMean, null, 'ambang peringatan sambungan belum ditetapkan');
});

test('potongan: selalu persegi, di dalam gambar, dan memuat kotak (tengah, empat tepi, empat sudut, terkecil, terbesar)', () => {
  const [W, H] = [1672, 941];
  for (const side of [120, 300, 470]) {
    const xs = [0, Math.floor((W - side) / 2), W - side];
    const ys = [0, Math.floor((H - side) / 2), H - side];
    for (const x of xs) {
      for (const y of ys) {
        const box = { x, y, side };
        assert.equal(boxProblem(box, W, H), null, JSON.stringify(box));
        const crop = cropFor(box, W, H);
        const label = `${JSON.stringify(box)} -> ${JSON.stringify(crop)}`;
        assert.deepEqual(Object.keys(crop), ['x', 'y', 'side'], label);
        assert.equal(crop.side, side + 2 * Math.round(side * 0.15), label);
        assert.ok(crop.x >= 0 && crop.y >= 0 && crop.x + crop.side <= W && crop.y + crop.side <= H, `di dalam gambar: ${label}`);
        assert.ok(crop.x <= x && crop.y <= y && crop.x + crop.side >= x + side && crop.y + crop.side >= y + side, `memuat kotak: ${label}`);
      }
    }
  }
  // Kasus uji bukti: potongannya sama dengan yang dipakai uji Codex (kasus.json U1).
  assert.deepEqual(cropFor({ x: 385, y: 0, side: 300 }, W, H), { x: 340, y: 0, side: 390 });
  assert.deepEqual(cropFor({ x: 629, y: 0, side: 470 }, W, H), { x: 558, y: 0, side: 612 });
  assert.deepEqual(cropFor({ x: 1372, y: 6, side: 300 }, W, H), { x: 1282, y: 0, side: 390 });
  assert.deepEqual(cropFor({ x: 525, y: 75, side: 120 }, W, H), { x: 507, y: 57, side: 156 });
  // Ruang konteks dipersempit bila sisi pendek gambar tidak cukup: potongan tetap di dalam gambar.
  assert.deepEqual(cropFor({ x: 10, y: 0, side: 120 }, 400, 130), { x: 5, y: 0, side: 130 });
});

test('kotak di luar batas ditolak dengan alasan', () => {
  const [W, H] = [1672, 941];
  assert.equal(boxProblem({ x: 0, y: 0, side: 120 }, W, H), null);
  assert.equal(boxProblem({ x: W - 470, y: H - 470, side: 470 }, W, H), null);
  assert.match(boxProblem({ x: 0, y: 0, side: 119 }, W, H), /terlalu kecil: 119 px, paling kecil 120 px/);
  assert.match(boxProblem({ x: 0, y: 0, side: 471 }, W, H), /terlalu besar: 471 px, paling besar 470 px/);
  assert.match(boxProblem({ x: W - 299, y: 0, side: 300 }, W, H), /keluar dari gambar/);
  assert.match(boxProblem({ x: 0, y: H - 299, side: 300 }, W, H), /keluar dari gambar/);
  for (const box of [{ x: -1, y: 0, side: 200 }, { x: 1.5, y: 0, side: 200 }, { x: 0, y: 0, side: '200' }, { x: 0, y: 0 }, { x: 0, y: 0, side: 0 }, null, 'kotak', [0, 0, 200]]) {
    assert.match(boxProblem(box, W, H), /bilangan bulat tidak negatif/, JSON.stringify(box));
  }
});

test('lebar transisi 7% sisi kotak, paling kecil 6 px; toleransi persegi 2%', () => {
  assert.deepEqual([120, 180, 300, 470].map(featherFor), [8, 13, 21, 33]); // sama dengan UKURAN.tsv U1
  assert.equal(featherFor(60), 6);
  assert.ok(isSquare(1254, 1254) && isSquare(1024, 1004) && isSquare(1004, 1024));
  assert.ok(!isSquare(1024, 1000) && !isSquare(1536, 1024));
});

// ---------- Skala ----------

test('skala: ukuran sama tidak mengubah piksel, warna rata tetap rata, potongan untuk Codex 1024 x 1024', () => {
  const image = noise(40, 30);
  assert.ok(resize(image, 40, 30).data.equals(image.data));
  for (const [w, h] of [[1024, 1024], [300, 300], [37, 91]]) {
    const scaled = resize(solid(156, 156, [200, 50, 10]), w, h);
    assert.deepEqual([scaled.width, scaled.height, scaled.channels], [w, h, 3]);
    assert.ok(scaled.data.equals(solid(w, h, [200, 50, 10]).data), `${w} x ${h}`);
  }
  const sent = cropForCodex(noise(400, 300, 4), { x: 82, y: 62, side: 156 });
  assert.deepEqual([sent.width, sent.height, sent.channels], [1024, 1024, 4]);
  assert.deepEqual(at(cut(noise(400, 300), { x: 82, y: 62, side: 156 }), 3, 5), at(noise(400, 300), 85, 67));
});

// ---------- Tempel ----------

test('tempel: 0 byte berbeda di luar kotak, tengah kotak sama dengan hasil, gambar asal tidak ikut berubah', () => {
  const source = noise(400, 300);
  const original = Buffer.from(source.data);
  const box = { x: 100, y: 80, side: 120 };
  const crop = cropFor(box, 400, 300);
  const { image, seam } = pasteMark(source, solid(1024, 1024, [200, 50, 10]), box, crop);
  assert.deepEqual([image.width, image.height, image.channels], [400, 300, 3]);
  assert.equal(changedOutside(source, image, box), 0);
  assert.ok(source.data.equals(original), 'penyangga gambar asal tidak ditulis');
  assert.deepEqual(at(image, 160, 140), [200, 50, 10]);
  assert.deepEqual(at(image, 100 + 8, 80 + 8), [200, 50, 10], 'bobot penuh tepat selebar transisi dari tepi');
  assert.deepEqual(at(image, 100, 140), at(source, 100, 140), 'kolom terluar kotak masih gambar asal');
  assert.ok(seam.mean > 0 && seam.max > 0 && seam.max <= 255);
});

test('tempel: transisi naik terus dari tepi ke dalam, di keempat sisi', () => {
  const box = { x: 100, y: 80, side: 120 };
  const feather = featherFor(120);
  const { image } = pasteMark(solid(400, 300, [0, 0, 0]), solid(1024, 1024, [255, 255, 255]), box, cropFor(box, 400, 300));
  const walks = {
    kiri: (d) => at(image, 100 + d, 140)[0],
    kanan: (d) => at(image, 219 - d, 140)[0],
    atas: (d) => at(image, 160, 80 + d)[0],
    bawah: (d) => at(image, 160, 199 - d)[0],
  };
  for (const [name, read] of Object.entries(walks)) {
    const values = Array.from({ length: feather + 3 }, (_, d) => read(d));
    assert.equal(values[0], 0, name);
    for (let d = 1; d <= feather; d += 1) assert.ok(values[d] > values[d - 1], `${name}: ${values.join(',')}`);
    assert.deepEqual(values.slice(feather), [255, 255, 255], name);
  }
  assert.ok(at(image, 104, 84)[0] < at(image, 104, 140)[0], 'sudut lebih tipis daripada sisi');
});

test('tempel: sisi kotak yang menempel di tepi gambar tanpa transisi', () => {
  const white = solid(512, 512, [255, 255, 255]);
  const corner = { x: 0, y: 0, side: 120 };
  let { image, seam } = pasteMark(solid(400, 300, [0, 0, 0]), white, corner, cropFor(corner, 400, 300));
  assert.deepEqual(at(image, 60, 0), [255, 255, 255], 'tepi atas');
  assert.deepEqual(at(image, 0, 60), [255, 255, 255], 'tepi kiri');
  assert.deepEqual(at(image, 0, 0), [255, 255, 255], 'sudut gambar');
  assert.deepEqual(at(image, 119, 60), [0, 0, 0], 'sisi kanan di dalam gambar tetap bertransisi');
  assert.deepEqual(at(image, 60, 119), [0, 0, 0], 'sisi bawah di dalam gambar tetap bertransisi');
  assert.equal(seam.max, 255);

  const far = { x: 280, y: 180, side: 120 };
  ({ image } = pasteMark(solid(400, 300, [0, 0, 0]), white, far, cropFor(far, 400, 300)));
  assert.deepEqual(at(image, 399, 240), [255, 255, 255], 'tepi kanan');
  assert.deepEqual(at(image, 340, 299), [255, 255, 255], 'tepi bawah');
  assert.deepEqual(at(image, 280, 240), [0, 0, 0], 'sisi kiri bertransisi');
  assert.equal(changedOutside(solid(400, 300, [0, 0, 0]), image, far), 0);
});

test('tempel: hasil berukuran 1254, 1024, dan 512 diskalakan ke potongan; hasil tidak persegi ditolak', () => {
  // Empat kuadran berwarna: letaknya di gambar akhir menunjukkan skala dan geseran yang benar.
  const quadrants = (width, height = width) => {
    const image = solid(width, height, [0, 0, 0]);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) image.data.set([x < width / 2 ? 255 : 0, y < height / 2 ? 0 : 255, x < width / 2 ? 0 : 255], (y * width + x) * 3);
    }
    return image;
  };
  const source = noise(400, 300);
  const box = { x: 140, y: 90, side: 120 };
  const crop = cropFor(box, 400, 300); // tengah potongan di (200, 150)
  assert.deepEqual(crop, { x: 122, y: 72, side: 156 });
  for (const size of [[1254], [1024], [512], [1254, 1240]]) {
    const { image } = pasteMark(source, quadrants(...size), box, crop);
    assert.deepEqual(at(image, 170, 120), [255, 0, 0], `${size}: kiri atas`);
    assert.deepEqual(at(image, 230, 120), [0, 0, 255], `${size}: kanan atas`);
    assert.deepEqual(at(image, 170, 180), [255, 255, 0], `${size}: kiri bawah`);
    assert.deepEqual(at(image, 230, 180), [0, 255, 255], `${size}: kanan bawah`);
    assert.equal(changedOutside(source, image, box), 0, String(size));
  }
  for (const [width, height] of [[1254, 1000], [1536, 1024], [1024, 1536]]) {
    assert.throws(() => pasteMark(source, quadrants(width, height), box, crop), (err) => err instanceof MarkImageError && err.code === 'not-square' && err.message.includes(`${width} x ${height}`));
  }
});

test('tempel: alfa gambar asal tidak berubah, dan hasil RGBA hanya diambil warnanya', () => {
  const source = noise(400, 300, 4);
  const box = { x: 100, y: 80, side: 120 };
  const { image } = pasteMark(source, solid(1024, 1024, [200, 50, 10]), box, cropFor(box, 400, 300));
  assert.equal(image.channels, 4);
  for (let i = 3; i < source.data.length; i += 4) assert.equal(image.data[i], source.data[i]);
  assert.deepEqual(at(image, 160, 140).slice(0, 3), [200, 50, 10]);
  assert.equal(changedOutside(source, image, box), 0);

  const onRgb = pasteMark(noise(400, 300), solid(1024, 1024, [200, 50, 10, 0]), box, cropFor(box, 400, 300));
  assert.deepEqual(at(onRgb.image, 160, 140), [200, 50, 10]);
});

test('alur gambar utuh: potong, perbesar, kembalikan apa adanya, tempel: isi kotak tetap di tempatnya', () => {
  // Gradasi curam: geser satu piksel saja berarti selisih 2 (mendatar) atau 3 (tegak).
  const source = solid(400, 300, [0, 0, 0]);
  for (let y = 0; y < 300; y += 1) for (let x = 0; x < 400; x += 1) source.data.set([(x * 2) % 256, (y * 3) % 256, 90], (y * 400 + x) * 3);
  const read = decodePng(encodePng(source));
  const box = { x: 3, y: 100, side: 120 }; // potongan digeser masuk di tepi kiri
  const crop = cropFor(box, 400, 300);
  assert.deepEqual(crop, { x: 0, y: 82, side: 156 });
  const sent = decodePng(encodePng(cropForCodex(read, crop)));
  const { image, seam } = pasteMark(read, sent, box, crop);
  assert.equal(changedOutside(read, image, box), 0);
  let worst = 0;
  // Lewati baris tempat gradasi hijau melompat dari 254 ke 1 (sekitar y = 170): di sana penyaring wajar meleset.
  for (let y = box.y; y < box.y + box.side; y += 1) {
    if (Math.abs(((y * 3) % 256) - 128) > 120) continue;
    for (let x = box.x; x < box.x + box.side; x += 1) {
      for (let c = 0; c < 3; c += 1) worst = Math.max(worst, Math.abs(image.data[(y * 400 + x) * 3 + c] - read.data[(y * 400 + x) * 3 + c]));
    }
  }
  assert.ok(worst <= 1, `selisih terbesar di dalam kotak ${worst}`);
  assert.ok(seam.mean < 1, `selisih sambungan ${seam.mean}`);
});
