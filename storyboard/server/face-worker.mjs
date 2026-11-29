// Worker thread mesin ukur wajah: baca gambar, deteksi, dan sidik berjalan di sini supaya server tetap menjawab
// (satu gambar butuh 0,2 sampai 1 detik hitung penuh). Pesan masuk `{ id, job }`, pesan keluar `{ id, result }` atau
// `{ id, error: { message, code } }`. Dijalankan face-similarity.mjs.
import { parentPort, workerData } from 'node:worker_threads';
import { createEngine } from './face-engine.mjs';

let engine = null;

parentPort.on('message', async ({ id, job }) => {
  try {
    engine ??= createEngine(workerData.modelsDir);
    parentPort.postMessage({ id, result: await (await engine).measure(job) });
  } catch (err) {
    // Model yang belum ada bisa menyusul (unduh selesai belakangan), jadi dimuat ulang di permintaan berikutnya.
    if (err.code === 'no-model') engine = null;
    parentPort.postMessage({ id, error: { message: err.message, code: err.code } });
  }
});
