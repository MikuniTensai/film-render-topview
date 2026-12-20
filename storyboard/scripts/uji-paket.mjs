// Uji asap paket NiteMovie yang sudah jadi: buka aplikasinya, tunggu server lokal menjawab, ambil tangkapan layar,
// lalu matikan aplikasinya mendadak dan pastikan server ikut berhenti (PR_SET_PDEATHSIG di Linux, pipa stdin di
// macOS, Job Object di Windows). Dipakai .github/workflows/rilis.yml di tiap OS, bisa juga dijalankan lokal:
//
//   node scripts/uji-paket.mjs <berkas aplikasi> [--layar hasil.png] [--proses nitemovie]
//
// Data memakai folder sementara lewat STORYBOARD_DATA_DIR, jadi data NiteMovie yang terpasang tidak tersentuh.
// Port mengikuti STORYBOARD_PORT (bawaan 4317). Uji menolak jalan bila port itu sudah dipakai: NiteMovie hanya
// boleh satu instans, jadi instans kedua langsung keluar dan yang terjawab adalah server milik instans pertama.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const START_TIMEOUT_MS = 120_000;
const STOP_TIMEOUT_MS = 30_000;
// Jeda supaya halaman sempat tampil sebelum layar ditangkap.
const RENDER_WAIT_MS = 10_000;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { layar: { type: 'string' }, proses: { type: 'string', default: 'nitemovie' } },
});
const app = positionals[0];
if (!app) {
  console.error('Pakai: node scripts/uji-paket.mjs <berkas aplikasi> [--layar hasil.png] [--proses nitemovie]');
  process.exit(2);
}

const WINDOWS = process.platform === 'win32';
const port = Number(process.env.STORYBOARD_PORT || 4317);
const url = `http://127.0.0.1:${port}/api/projects`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function portOpen() {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/** PID semua proses bernama `values.proses`, supaya nanti hanya proses yang dibuka uji ini yang dimatikan. */
function appPids() {
  try {
    if (WINDOWS) {
      const out = execFileSync('tasklist', ['/FI', `IMAGENAME eq ${values.proses}.exe`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
      return out.split(/\r?\n/).map((line) => Number(line.split('","')[1])).filter(Boolean);
    }
    return execFileSync('pgrep', ['-x', values.proses], { encoding: 'utf8' }).split('\n').map(Number).filter(Boolean);
  } catch {
    return []; // pgrep keluar 1 bila tidak ada proses
  }
}

function screenshot(file) {
  mkdirSync(path.dirname(file), { recursive: true });
  if (process.platform === 'darwin') {
    execFileSync('screencapture', ['-x', file]);
  } else if (WINDOWS) {
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
      '$layar = [System.Windows.Forms.SystemInformation]::VirtualScreen',
      '$gambar = New-Object System.Drawing.Bitmap $layar.Width, $layar.Height',
      '[System.Drawing.Graphics]::FromImage($gambar).CopyFromScreen($layar.Left, $layar.Top, 0, 0, $gambar.Size)',
      '$gambar.Save($env:UJI_PAKET_LAYAR)',
    ].join('; ');
    execFileSync('powershell', ['-NoProfile', '-Command', script], { env: { ...process.env, UJI_PAKET_LAYAR: file } });
  } else {
    execFileSync('import', ['-window', 'root', file]); // ImageMagick
  }
}

function fail(message) {
  console.error(`GAGAL: ${message}`);
  process.exitCode = 1;
}

if (await portOpen()) {
  console.error(`GAGAL: port ${port} sudah dipakai. Tutup NiteMovie atau Papan Storyboard yang sedang jalan, lalu ulangi.`);
  process.exit(1);
}

const dataDir = mkdtempSync(path.join(os.tmpdir(), 'nitemovie-uji-paket-'));
const before = new Set(appPids());
const started = Date.now();
// detached: di Linux dan macOS aplikasi jadi pemimpin grup proses, supaya sisa prosesnya bisa dibersihkan sekaligus.
const child = spawn(path.resolve(app), [], {
  detached: !WINDOWS,
  stdio: 'inherit',
  env: { ...process.env, STORYBOARD_DATA_DIR: dataDir, STORYBOARD_PORT: String(port) },
});
let exited = null;
child.once('exit', (code, signal) => {
  exited = signal ?? code;
});
child.once('error', (err) => {
  exited = err.message;
});

try {
  let answer = null;
  while (Date.now() - started < START_TIMEOUT_MS) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.ok) {
        answer = await res.json();
        break;
      }
    } catch {
      // server belum mendengarkan
    }
    // Bukan syarat gagal: peluncur AppImage boleh keluar sesudah menyerahkan ke aplikasi. Yang dihitung server.
    if (exited !== null && appPids().every((pid) => before.has(pid))) {
      fail(`aplikasi keluar sebelum server menjawab (${exited}).`);
      break;
    }
    await sleep(500);
  }
  if (process.exitCode) {
    // sudah dilaporkan
  } else if (!answer) {
    fail(`server belum menjawab ${url} setelah ${START_TIMEOUT_MS / 1000} detik.`);
  } else {
    console.log(`Server menjawab setelah ${((Date.now() - started) / 1000).toFixed(1)} detik: ${JSON.stringify(answer).slice(0, 200)}`);
    const mine = appPids().filter((pid) => !before.has(pid));
    if (mine.length === 0) fail(`proses "${values.proses}" tidak ditemukan padahal server menjawab.`);

    if (values.layar) {
      await sleep(RENDER_WAIT_MS);
      try {
        screenshot(path.resolve(values.layar));
        console.log(`Tangkapan layar: ${values.layar}`);
      } catch (err) {
        console.warn(`Tangkapan layar gagal (uji tetap lanjut): ${err.message}`);
      }
    }

    // Mati mendadak, tanpa kesempatan menjalankan stop_server: yang diuji justru pengaman untuk keadaan ini.
    for (const pid of mine) {
      if (WINDOWS) execFileSync('taskkill', ['/F', '/PID', String(pid)], { stdio: 'ignore' });
      else process.kill(pid, 'SIGKILL');
    }
    const killed = Date.now();
    while ((await portOpen()) && Date.now() - killed < STOP_TIMEOUT_MS) await sleep(250);
    if (await portOpen()) fail(`server masih mendengarkan port ${port}, ${STOP_TIMEOUT_MS / 1000} detik sesudah aplikasi dimatikan.`);
    else console.log(`Server berhenti ${((Date.now() - killed) / 1000).toFixed(1)} detik sesudah aplikasi dimatikan.`);
  }
} finally {
  if (!WINDOWS) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // grupnya sudah habis
    }
  } else if (exited === null) {
    child.kill();
  }
  try {
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  } catch (err) {
    console.warn(`Folder data sementara tidak terhapus: ${err.message}`);
  }
}
if (!process.exitCode) console.log('Uji paket lulus.');
