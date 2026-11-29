// Susun gambar sub adegan menjadi satu lembar grid (docs/kontrak-sub-adegan.md bagian 10), dan pola tata letak lembar
// Codex (layoutGuide). Fungsi murni atas
// `{ width, height, channels, data }` dari png.mjs; tidak membaca atau menulis berkas.
import { resize } from './mark-image.mjs';
import { ratioValue } from './plan.mjs';
import { cutRect, largestRect } from './sheet-crop.mjs';

// Cara gambar ditaruh di sel (placeFrame). Dicatat di rekaman lembar (`composedFit`), supaya lembar yang disusun dengan
// cara lain (lembar pertama memakai contain, tanpa catatan ini) disusun ulang, bukan dianggap sudah sama.
export const SHEET_FIT = 'cover';

// Sisi panjang satu sel. Lembar terbesar (3 x 3 sel 1:1) menjadi 2368 x 2368 px, sekitar 17 MB piksel RGB di memori.
export const CELL_LONG = 768;
// Gutter antarsel dan tepi luar, putih seperti lembar hasil generate.
export const GUTTER = 16;
const WHITE = 255;
// Sel sub yang belum punya gambar: abu terang, beda dari gutter, supaya urutan frame tetap sama dengan nomor sub.
export const EMPTY_CELL = 208;

/** Ukuran sel untuk rasio "16:9": sisi panjangnya CELL_LONG. Rasio yang tidak terbaca ("auto") dianggap 16:9. */
export function cellSize(ratio) {
  const value = ratioValue(ratio) ?? 16 / 9;
  return value >= 1
    ? { width: CELL_LONG, height: Math.max(1, Math.round(CELL_LONG / value)) }
    : { width: Math.max(1, Math.round(CELL_LONG * value)), height: CELL_LONG };
}

function fill(image, { x, y, width, height }, value) {
  for (let row = y; row < y + height; row += 1) {
    image.data.fill(value, (row * image.width + x) * image.channels, (row * image.width + x + width) * image.channels);
  }
}

// Pola tata letak lembar Codex: kotak abu terang bergaris abu tua, beda jelas dari latar putih dan dari isi frame.
export const GUIDE_FILL = 228;
export const GUIDE_LINE = 150;
const GUIDE_LINE_WIDTH = 2;

/**
 * Pola tata letak lembar Codex (kontrak-aset.md 10.10) seukuran kanvas `{ width, height }`: latar putih, satu kotak
 * berasio `frameRatio` di tengah tiap sel grid `{ columns, rows }` untuk `frames` frame (kiri ke kanan, atas ke
 * bawah), gutter GUTTER di antara sel dan di tepi. Sel sisa di baris terakhir tetap putih. Hasil: `{ image, boxes }`.
 */
export function layoutGuide({ width, height }, { columns, rows }, frameRatio, frames) {
  const ratio = ratioValue(frameRatio) ?? 16 / 9;
  const cellWidth = (width - GUTTER * (columns + 1)) / columns;
  const cellHeight = (height - GUTTER * (rows + 1)) / rows;
  const size = largestRect({ width: Math.floor(cellWidth), height: Math.floor(cellHeight) }, ratio);
  const boxes = Array.from({ length: frames }, (_, index) => ({
    x: Math.round(GUTTER + (index % columns) * (cellWidth + GUTTER) + (cellWidth - size.width) / 2),
    y: Math.round(GUTTER + Math.floor(index / columns) * (cellHeight + GUTTER) + (cellHeight - size.height) / 2),
    ...size,
  }));
  const image = { width, height, channels: 3, data: Buffer.alloc(width * height * 3, WHITE) };
  const line = GUIDE_LINE_WIDTH;
  for (const box of boxes) {
    fill(image, box, GUIDE_LINE);
    fill(image, { x: box.x + line, y: box.y + line, width: box.width - 2 * line, height: box.height - 2 * line }, GUIDE_FILL);
  }
  return { image, boxes };
}

/** Ukuran lembar `{ columns, rows }` dengan sel berasio `ratio`, termasuk gutter dan tepi luar. */
export function sheetSize({ columns, rows }, ratio) {
  const cell = cellSize(ratio);
  return { width: GUTTER * (columns + 1) + cell.width * columns, height: GUTTER * (rows + 1) + cell.height * rows };
}

/**
 * Lembar kosong `{ columns, rows }` untuk `frames` sel berasio `ratio`: latar putih, sel ke-1 sampai `frames` (kiri ke
 * kanan, atas ke bawah) berwarna EMPTY_CELL, sel sisa di baris terakhir tetap putih. `cells`: kotak tiap sel.
 */
export function blankSheet({ columns, rows }, ratio, frames) {
  const cell = cellSize(ratio);
  const { width, height } = sheetSize({ columns, rows }, ratio);
  const image = { width, height, channels: 3, data: Buffer.alloc(width * height * 3, WHITE) };
  const cells = Array.from({ length: frames }, (_, index) => ({
    x: GUTTER + (index % columns) * (cell.width + GUTTER),
    y: GUTTER + Math.floor(index / columns) * (cell.height + GUTTER),
    ...cell,
  }));
  for (const box of cells) fill(image, box, EMPTY_CELL);
  return { image, cells };
}

/**
 * Menaruh `picture` di sel `cell` lembar `sheet` sampai sel terisi penuh (cover): gambar yang rasionya berbeda dari sel
 * dipotong di tengah (atas bawah atau kiri kanan), jadi semua frame sama besar. Piksel transparan gambar RGBA dicampur
 * ke putih.
 */
export function placeFrame(sheet, cell, picture) {
  // Bagian sumber yang berasio sama dengan sel dipotong dulu, supaya bagian yang dibuang tidak ikut diskalakan.
  const scale = Math.max(cell.width / picture.width, cell.height / picture.height);
  const cropWidth = Math.max(1, Math.min(picture.width, Math.round(cell.width / scale)));
  const cropHeight = Math.max(1, Math.min(picture.height, Math.round(cell.height / scale)));
  const part =
    cropWidth === picture.width && cropHeight === picture.height
      ? picture
      : cutRect(picture, { x: Math.floor((picture.width - cropWidth) / 2), y: Math.floor((picture.height - cropHeight) / 2), width: cropWidth, height: cropHeight });
  const { width, height } = cell;
  const { channels, data } = part.width === width && part.height === height ? part : resize(part, width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = (y * width + x) * channels;
      const at = ((cell.y + y) * sheet.width + cell.x + x) * 3;
      const alpha = channels === 4 ? data[from + 3] / 255 : 1;
      for (let c = 0; c < 3; c += 1) sheet.data[at + c] = Math.round(data[from + c] * alpha + WHITE * (1 - alpha));
    }
  }
}
