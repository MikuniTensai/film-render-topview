// Aplikasi desktop NiteMovie (Papan Storyboard): server Node yang sama dengan `npm start`
// berjalan di proses utama Electron, jendela hanya menampilkan halaman lokalnya.
import net from 'node:net';
import { app, BrowserWindow, dialog, shell } from 'electron';

// Nama di menu aplikasi Ay. Ditetapkan sebelum kunci instans karena nama ini juga
// menentukan folder userData (~/.config/NiteMovie) tempat kunci itu disimpan.
app.setName('NiteMovie');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  let server = null;

  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  // Cek port sebelum server diimpor: server memanggil process.exit(1) bila port
  // terpakai, dan itu menutup aplikasi tanpa pesan yang terlihat.
  // shortcut: masih ada jeda kecil antara cek ini dan listen, cukup untuk satu pengguna di satu PC.
  const portFree = (port) =>
    new Promise((resolve) => {
      const probe = net.createServer();
      probe.once('error', () => resolve(false));
      probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
    });

  const openExternal = (url) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  };

  async function start() {
    const { PORT, ORIGIN } = await import('../server/config.mjs');
    if (!(await portFree(PORT))) {
      dialog.showErrorBox(
        'Port sedang dipakai',
        `Port ${PORT} sudah dipakai program lain, kemungkinan NiteMovie atau Papan Storyboard yang dijalankan dengan "npm start" atau "npm run desktop" di terminal lain.\n\n` +
          `Aplikasi tidak pindah port, karena alamat kembali login Topview terdaftar ke port ${PORT}. ` +
          `Tutup program itu, lalu buka aplikasi lagi. Untuk melihat siapa yang memakainya: ss -ltnp | grep ${PORT}`,
      );
      app.quit();
      return;
    }

    server = await import('../server/index.mjs');
    await server.ready;

    win = new BrowserWindow({
      title: 'NiteMovie',
      width: 1440,
      height: 900,
      minWidth: 360,
      backgroundColor: '#0A0902', // warna latar tema, supaya tidak berkedip putih saat memuat
      autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });

    // Navigasi hanya di dalam aplikasi. Alamat luar (login Topview, canvas, gambar
    // di tab baru) dibuka di browser bawaan. Login tetap selesai: Topview kembali ke
    // localhost:PORT/oauth/callback, lalu server memberi tahu jendela lewat /api/events.
    const isApp = (url) => {
      try {
        return new URL(url).origin === ORIGIN;
      } catch {
        return false;
      }
    };
    win.webContents.on('will-navigate', (event, url) => {
      if (isApp(url)) return;
      event.preventDefault();
      openExternal(url);
    });
    win.webContents.on('will-redirect', (event, url) => {
      if (isApp(url)) return;
      event.preventDefault();
      openExternal(url);
    });
    win.webContents.setWindowOpenHandler(({ url }) => {
      openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));

    // Halaman menamai dirinya "Papan Storyboard"; judul jendela memakai nama aplikasi
    // tanpa mengubah public/, nama proyek di depannya tetap terlihat.
    win.on('page-title-updated', (event, title) => {
      event.preventDefault();
      win.setTitle(title.replace('Papan Storyboard', 'NiteMovie'));
    });
    win.on('closed', () => {
      win = null;
    });
    await win.loadURL(ORIGIN);
  }

  let stopping = false;
  app.on('window-all-closed', async () => {
    if (stopping) return;
    stopping = true;
    try {
      await server?.stop();
    } finally {
      app.quit();
    }
  });

  app.whenReady().then(start).catch((err) => {
    dialog.showErrorBox('NiteMovie gagal dibuka', String(err?.stack || err));
    app.exit(1);
  });
}
