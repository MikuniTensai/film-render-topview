// Berkas audio proyek: unggahan lagu dan audio acuan (docs/kontrak-musik.md bagian 6 dan 7).
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { musicDir } from './config.mjs';
import { InputError, UploadError, newId } from './store.mjs';

/** Menjalankan program dengan argv tetap tanpa shell (aturan claude-runner.test). Gagal start atau kode keluar bukan 0: reject. */
function run(bin, args, { timeout }) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'], timeout });
    let stdout = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.resume();
    child.on('error', reject);
    child.on('close', (code, signal) => (code === 0 ? resolve({ stdout }) : reject(Object.assign(new Error(`${bin} keluar ${code ?? signal}`), { code }))));
  });
}

// Batas audio unggah canvas Topview di dokumen plugin (local-media-bridge.md): potongan lagu nanti diunggah ke sana.
export const TRACK_MAX_BYTES = 100 * 1024 * 1024;
export const REFERENCE_MAX_BYTES = 20 * 1024 * 1024;

// shortcut: jalur fileId audio (ta_upload_credential) baru terbaca di skema tool, belum dibuktikan (docs/s0-musik.md
// bagian 2). Jadikan true setelah Ay mengizinkan satu panggilan uji dan unggahnya ditulis di topview.mjs.
export const REFERENCE_SENDABLE = false;

/** Jenis audio dari byte awal: WAV (RIFF/WAVE), M4A (kotak ftyp), MP3 (tag ID3 atau frame MPEG). */
export function detectAudioType(head) {
  const text = (from, to) => head.subarray(from, to).toString('latin1');
  if (head.length >= 12 && text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') return { mime: 'audio/wav', extension: 'wav' };
  if (head.length >= 12 && text(4, 8) === 'ftyp') return { mime: 'audio/mp4', extension: 'm4a' };
  if (head.length < 3) return null;
  // Frame MPEG audio: 11 bit sync, lalu versi, layer, bitrate, dan sample rate yang bukan nilai cadangan.
  const frame = head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x18) !== 0x08 && (head[1] & 0x06) !== 0 && (head[2] & 0xf0) !== 0xf0 && (head[2] & 0x0c) !== 0x0c;
  return text(0, 3) === 'ID3' || frame ? { mime: 'audio/mpeg', extension: 'mp3' } : null;
}

/** Durasi audio (detik, dibulatkan ke milidetik) dari ffprobe. Byte awal saja bisa cocok kebetulan, jadi isinya dibaca. */
export async function probeAudio(file) {
  const unreadable = () => new UploadError(415, 'Berkas ini tidak terbaca sebagai audio.');
  let info;
  try {
    const { stdout } = await run(
      process.env.STORYBOARD_FFPROBE || 'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type:stream_disposition=attached_pic', '-of', 'json', file],
      { timeout: 30_000 },
    );
    info = JSON.parse(stdout);
  } catch (err) {
    if (err.code === 'ENOENT') throw new UploadError(503, 'ffprobe tidak ditemukan di komputer ini. Pasang ffmpeg, lalu unggah lagi.');
    throw unreadable();
  }
  const streams = info.streams || [];
  const duration = Number(info.format?.duration);
  if (!streams.some((stream) => stream.codec_type === 'audio') || !(duration > 0)) throw unreadable();
  // Gambar sampul M4A dan MP3 terbaca sebagai stream video `attached_pic`; itu bukan video.
  if (streams.some((stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic)) {
    throw new UploadError(415, 'Berkas ini berisi video. Unggah berkas audio MP3, WAV, atau M4A.');
  }
  return Math.round(duration * 1000) / 1000;
}

/**
 * Mengalirkan unggahan ke `<id>.part`, memeriksa batas ukuran, byte awal, dan ffprobe, lalu rename
 * (pola saveVideo di video.mjs). Gagal di tahap mana pun: tidak ada berkas tersisa.
 */
export async function saveAudioUpload(req, projectId, prefix, maxBytes) {
  const tooBig = () => new UploadError(413, `Berkas lebih dari ${maxBytes / 1024 / 1024} MB.`);
  if (Number(req.headers['content-length'] || 0) > maxBytes) throw tooBig();
  const dir = musicDir(projectId);
  const id = newId(prefix);
  await fsp.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `${id}.part`);
  const handle = await fsp.open(tmp, 'w');
  let size = 0;
  let head = Buffer.alloc(0);
  try {
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBytes) throw tooBig();
        if (head.length < 16) head = Buffer.concat([head, chunk]).subarray(0, 16);
        await handle.write(chunk);
      }
    } finally {
      await handle.close();
    }
    if (!size) throw new InputError('Berkas kosong.');
    const type = detectAudioType(head);
    if (!type) throw new UploadError(415, 'Hanya audio MP3, WAV, atau M4A yang bisa diunggah.');
    const durationSec = await probeAudio(tmp);
    const file = `${id}.${type.extension}`;
    await fsp.rename(tmp, path.join(dir, file));
    return { id, file, mime: type.mime, bytes: size, durationSec };
  } catch (err) {
    await fsp.rm(tmp, { force: true });
    throw err;
  }
}
