// Dimuat lewat `node --import` oleh `npm test`, di proses runner dan di tiap proses berkas tes.
//
// 1. Tes tidak pernah menjalankan `claude` atau `codex` asli. resolveBin dan resolveCodexBin menemukan biner asli lewat
//    PATH (di Windows claude.exe di folder npm dan codex.exe di PATH), jadi tes yang lupa memasang tiruan bisa
//    menjalankannya. Bila STORYBOARD_CLAUDE_BIN atau STORYBOARD_CODEX_BIN belum diisi, keduanya diisi path yang tidak
//    ada: tanpa tiruan hasilnya "tidak terpasang", tidak pernah biner asli. Tes yang memasang tiruan menimpanya sendiri;
//    tes lokasi biner menghapusnya dan memakai PATH tiruan.
// 2. Windows tidak bisa menjalankan berkas .mjs langsung lewat spawn tanpa shell (EFTYPE), jadi tiruan `claude` dan
//    `codex` (fake-claude.mjs, fake-codex.mjs) dijalankan lewat node. Di Linux dan macOS bagian ini tidak berbuat apa-apa.
// Aplikasi sendiri tidak memuat berkas ini, jadi perilakunya tidak berubah.
import { createRequire, syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const missing = path.join(os.tmpdir(), 'storyboard-tes-tanpa-cli-asli');
process.env.STORYBOARD_CLAUDE_BIN ||= path.join(missing, 'claude.exe');
process.env.STORYBOARD_CODEX_BIN ||= path.join(missing, 'codex.exe');
// 3. Cek kemiripan wajah otomatis mati di tes, supaya rekaman gambar tes lain tidak bertambah isian `similarity` dan
//    model ONNX tidak ikut jalan. Tes kemiripan menyalakannya sendiri dengan mesin ukur tiruan.
process.env.STORYBOARD_FACE_CHECK ||= 'off';

if (process.platform === 'win32') {
  const childProcess = createRequire(import.meta.url)('node:child_process');
  const spawn = childProcess.spawn;
  childProcess.spawn = function spawnFake(file, args, options) {
    if (typeof file === 'string' && /\.m?js$/i.test(file)) return spawn.call(this, process.execPath, [file, ...(Array.isArray(args) ? args : [])], Array.isArray(args) ? options : args);
    return spawn.apply(this, arguments);
  };
  syncBuiltinESMExports();
}
