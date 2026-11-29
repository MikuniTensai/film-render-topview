// Bar hitam sinema yang ditempel ke piksel (docs/kontrak-bar-sinema.md). Fungsi murni atas
// `{ width, height, channels, data }` dari png.mjs; tidak membaca atau menulis berkas. Setelan proyek dan kalimat
// prompt-nya ada di plan.mjs (cinemaBand, cinemaSentence).
import { PngError, decodePng, encodePng } from './png.mjs';

// Sumber dianggap sudah berasio frame bila selisihnya paling banyak 2% (model sering memberi 1376 x 768 untuk 16:9).
const SAME_SHAPE = 0.02;

/** Baris `top` teratas dan `bottom` terbawah dihitamkan pekat (alfa 255 di PNG RGBA); sisanya disalin apa adanya. */
export function blackBars(image, top, bottom) {
  const { width, height, channels } = image;
  const data = Buffer.from(image.data);
  const fill = (from, rows) => {
    for (let at = from * width * channels; at < (from + rows) * width * channels; at += channels) {
      data[at] = 0;
      data[at + 1] = 0;
      data[at + 2] = 0;
      if (channels === 4) data[at + 3] = 255;
    }
  };
  fill(0, Math.min(top, height));
  fill(Math.max(0, height - bottom), Math.min(bottom, height));
  return { width, height, channels, data };
}

/**
 * Gambar ber-bar untuk pita `band` (hasil cinemaBand): kanvas berasio frame dengan pita terlihat berasio `band.band` di
 * tengah, bar hitam penuh di atas dan bawah. Sumber yang sudah berasio frame tidak berubah ukuran dan pita tengahnya
 * tidak disentuh. Sumber berasio lain (potongan lembar yang persegi, hasil 3:2) diambil pita tengahnya selebar gambar,
 * lalu diberi bar sampai berasio frame, supaya tidak ada hasil yang kotak. Sumber yang lebih lebar daripada pita
 * dipotong kiri dan kanannya. Hasil `{ image, top, bottom }`, atau null bila gambar terlalu kecil untuk punya pita dan
 * dua bar setebal paling sedikit 1 px.
 */
export function letterbox(image, { band, frame }) {
  const { width, height, channels } = image;
  const sameShape = Math.abs(width / height / frame - 1) <= SAME_SHAPE;
  const bandWidth = sameShape || width / height < band ? width : Math.round(height * band);
  const bandHeight = Math.min(height, Math.round(bandWidth / band));
  const outHeight = sameShape ? height : Math.max(bandHeight, Math.round(bandWidth / frame));
  const top = Math.floor((outHeight - bandHeight) / 2);
  const bottom = outHeight - bandHeight - top;
  if (bandHeight < 1 || top < 1 || bottom < 1) return null;
  if (sameShape) return { image: blackBars(image, top, bottom), top, bottom };
  const left = Math.floor((width - bandWidth) / 2);
  const from = Math.floor((height - bandHeight) / 2);
  const out = blackBars({ width: bandWidth, height: outHeight, channels, data: Buffer.alloc(bandWidth * outHeight * channels) }, top, bottom);
  for (let row = 0; row < bandHeight; row += 1) {
    const start = ((from + row) * width + left) * channels;
    image.data.copy(out.data, (top + row) * bandWidth * channels, start, start + bandWidth * channels);
  }
  return { image: out, top, bottom };
}

/**
 * Bar untuk berkas PNG: `{ bytes, top, bottom, width, height }`, atau `{ skipped: alasan }` bila berkasnya tidak bisa
 * diolah (PNG yang tidak didukung pembaca server, atau gambar terlalu kecil).
 */
export function letterboxPng(bytes, band) {
  let picture;
  try {
    picture = decodePng(bytes);
  } catch (err) {
    if (err instanceof PngError) return { skipped: err.message };
    throw err;
  }
  const boxed = letterbox(picture, band);
  if (!boxed) return { skipped: `Gambar ${picture.width} x ${picture.height} terlalu kecil untuk diberi bar.` };
  return { bytes: encodePng(boxed.image), top: boxed.top, bottom: boxed.bottom, width: boxed.image.width, height: boxed.image.height };
}
