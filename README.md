# film-render-topview

Proyek pembuatan video musik (MV) AI "Great To Grow" untuk kegiatan Goal Setting 2027, beserta aplikasi lokal Papan Storyboard (dibungkus sebagai aplikasi desktop NiteMovie) untuk menyusun scene dan panel MV lalu membuat gambar tiap panel lewat server MCP Topview.

## Isi repo

- `Konsep Great To Grow.txt`: konsep lagu, pembagian vokal lima member, konsep video per bagian lagu, gerakan senam, prompt video, gaya musik, dan lirik
- `storyboard/`: aplikasi Papan Storyboard (rincian lengkap di [`storyboard/README.md`](storyboard/README.md))
- `CLAUDE.md`: catatan kerja proyek untuk agen

## Stack aplikasi storyboard

- Node.js tanpa langkah build (`server/index.mjs`), tampilan di `public/` dengan `htm`
- `@modelcontextprotocol/sdk` untuk server MCP Topview, `onnxruntime-web` untuk cek kemiripan wajah lokal
- Desktop: Tauri 2 (utama) dan Electron 45 (cadangan)

## Menjalankan

```bash
cd storyboard
npm install
npm start        # buka http://localhost:4317
npm test
```

Perintah lain di `package.json`: `npm run model:wajah` (unduh bobot model cek wajah, sekali), `npm run desktop` (Electron), `npm run tauri:build` (paket NiteMovie).

Login ke Topview dilakukan dari aplikasi; token disimpan di folder data lokal dan tidak ikut repo.

## Status

Dalam pengembangan. Video dan audio belum termasuk di aplikasi storyboard. [perlu dilengkapi]
