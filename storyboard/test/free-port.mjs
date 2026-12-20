import net from 'node:net';

// Port tetap bentrok dengan proses lain di PC (server mockup memakai 4399), dan
// server keluar saat EADDRINUSE. Tes memilih port kosong sendiri.
//
// Port diambil dari 20000-29999, di bawah rentang efemeral Linux (32768 ke atas), macOS, dan Windows (49152 ke atas).
// Versi lama meminta port ke OS (listen 0) lalu menutupnya. Di runner CI port itu sempat diambil proses tes lain
// (sambungan keluar memakai rentang yang sama) sebelum server mendengarkan, dan server keluar dengan
// "Port sedang dipakai". Titik awal tiap proses diturunkan dari pid supaya berkas tes yang jalan bersamaan
// tidak memeriksa port yang sama pada saat yang sama.
const AWAL = 20000;
const JUMLAH = 10000;
let berikut = (process.pid * 61) % JUMLAH;

function kosong(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
  });
}

export async function freePort() {
  for (let coba = 0; coba < JUMLAH; coba += 1) {
    const port = AWAL + berikut;
    berikut = (berikut + 1) % JUMLAH;
    if (await kosong(port)) return port;
  }
  throw new Error(`Tidak ada port kosong di ${AWAL}-${AWAL + JUMLAH - 1}.`);
}
