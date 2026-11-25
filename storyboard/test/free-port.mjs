import net from 'node:net';

// Port tetap bentrok dengan proses lain di PC (server mockup memakai 4399), dan
// server keluar saat EADDRINUSE. Tes meminta port kosong ke OS.
// shortcut: port bisa direbut proses lain di antara close dan listen server, cukup untuk PC lokal.
export function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}
