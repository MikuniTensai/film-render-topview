# Film Render TOPVIEW

Proyek pembuatan video musik (MV) AI "Great To Grow" untuk kegiatan Goal Setting 2027.

## Bahan

- `Konsep Great To Grow.txt`: konsep lagu, pembagian vokal 5 member (kode M1 sampai M5, nama belum ditentukan), konsep video per bagian lagu, gerakan senam, prompt video, deskripsi gaya musik, dan lirik bersih.

## Alat

- Plugin Topview (`topview-browser`, versi 1.0.6) untuk Canvas di topview.ai: gambar, video, musik, dan Timeline.
- Rencana pemakaian: Seedream 5.5 untuk gambar per scene, Seedance 2.5 untuk mengubah gambar jadi klip video.

## Aplikasi storyboard (`storyboard/`)

- Aplikasi lokal (Node, tanpa build) untuk scene, panel, dan generate gambar lewat MCP Topview. Jalankan dengan `npm start` di `storyboard/`, buka http://localhost:4317. Rincian di `storyboard/README.md`.
- Multi-proyek: halaman awal adalah menu proyek, isi tiap proyek ada di `storyboard/data/projects/<id>/`. Koneksi Topview dan saldo dipakai bersama semua proyek. Rute API proyek berawalan `/api/projects/<id>/`.
- Aplikasi punya login OAuth sendiri ke Topview, terpisah dari login plugin di Claude Code. Token ada di `storyboard/data/auth.json`: jangan dibaca, ditampilkan, atau di-commit.
- `npm test` menjalankan lebih dari 1.000 tes (1.024 pada 29 November 2026), termasuk alur generate melawan server MCP tiruan. Tes tidak memakai kredit. Di Windows dua tes gagal karena path, bukan karena kode aplikasi: `test/codex-api.test.mjs` dan `test/kanvas-topview.test.mjs`.
- Dengan akun Topview asli: login, saldo, daftar canvas, daftar model, dan perkiraan biaya sudah jalan lewat aplikasi (24 November 2026). Submit, pemantauan, dan unduhan klip video sudah jalan sampai berkas tersimpan (29 November 2026, dua klip Seedance 2.5). Generate asli dilakukan Ay dari tombol di aplikasi, bukan oleh agen.
- Cek kemiripan wajah untuk gambar hasil generate jalan lokal (YuNet + SFace). Bobot model tidak ada di git: jalankan `npm run model:wajah` sekali. Rincian di `storyboard/docs/kontrak-kemiripan-wajah.md`.

## Aplikasi desktop NiteMovie (Windows)

- Aplikasi `storyboard/` dibungkus Tauri sebagai NiteMovie. Terpasang di `%LOCALAPPDATA%\NiteMovie`, installer dari `npm run tauri:build` (butuh `~/.cargo/bin` di PATH pada Git Bash).
- Data yang dipakai Ay ada di `%APPDATA%\NiteMovie`, bukan di `storyboard/data/`. Proyek aktif di sana bernama "Goal Setting". Token ada di `%APPDATA%\NiteMovie\auth.json`: aturan yang sama, jangan dibaca atau ditampilkan.
- NiteMovie yang dijalankan dari perintah agen berkali-kali mati sendiri pada 29 November 2026, beberapa kali tepat sekitar 10 menit sesudah dibuka, tanpa catatan crash. Membuka lewat `explorer.exe` tidak menyelesaikannya (satu instans bertahan 95 menit, instans berikutnya mati sesudah 10 menit). Penyebabnya belum diketahui. Cara paling aman: Ay membuka aplikasinya sendiri. Membuka lewat tugas terjadwal sekali pakai (induk proses `svchost.exe`) sudah dicoba, tetapi ketahanannya belum terbukti.
- Jangan membaca `project.json` yang sedang dipakai aplikasi berulang-ulang: di Windows rename simpan aplikasi bisa gagal (EPERM) dan perubahan terakhir menggantung. Ubah data lewat API di `http://127.0.0.1:4317`, atau kerja dari salinan.
- Sebelum menutup atau memasang ulang, cek `busyCount` di `GET /api/projects`. Jangan menutup aplikasi selagi ada job.

## Batasan yang sudah diketahui

- Saldo akun terbaca 198,35 kredit pada 29 November 2026. Generate video sudah diterima Topview pada tanggal itu. Catatan 24 November 2026 (saldo 10 kredit, pesanan gambar ditolak "Please subscribe to generate.") tidak berlaku lagi untuk video; untuk gambar lewat Topview belum dicek ulang.
- Gambar murah (dicek 24 November 2026): Seedream 5.5 text-to-image 16:9 diperkirakan 0,2 kredit (1K) atau 0,3 kredit (2K) per gambar. GPT Image 2 1K medium 0,2 kredit. Model gambar default versi Topview adalah GPT Image 2, bukan Seedream.
- Server MCP Topview (`https://mcp-browser.topview.ai`) bersifat remote dengan OAuth dan menerima pendaftaran klien dinamis.

- Seedance 2.5 menghasilkan 4 sampai 30 detik per generate, resolusi 480 sampai 2160. Perkiraan biaya dari aplikasi (29 November 2026): 30 detik 480p 21 kredit; 720p 1,5 kredit per detik (4 detik 6 kredit, 30 detik 45 kredit).
- Kapabilitas Seedance 2.5 (dicek 29 November 2026): `image_to_video` hanya menerima frame awal dan frame akhir, jadi gambar wajah aset tidak bisa ikut. `video_edit` menerima 0 sampai 16 gambar acuan, 0 sampai 1 video acuan, 0 sampai 16 audio acuan. Klip berkarakter memakai `video_edit` supaya wajah aset terkirim. Kemiripan wajah di hasil `video_edit` belum dinilai.
- Paket Business yang direncanakan berisi 250 kredit per bulan, setara sekitar 166 detik Seedance 2.5 720p. Lagu 3 menit butuh 180 detik, belum termasuk klip yang diulang.
- Referensi audio di topview.ai maksimal 30 detik gabungan per generate. Lip sync ke lagu yang diunggah belum terbukti, jadi uji dulu satu klip pendek.
- Seedance tidak membuat lagu utuh. Pilihan untuk lagu: generator musik di Canvas Topview (model dan biaya kreditnya belum dicek) atau Suno Pro.

## Aturan kerja

- Jangan submit generasi berbayar tanpa persetujuan Ay. Pakai mode konfirmasi tiap submit.
- Cek sisa kredit dan kapabilitas model dulu sebelum menyusun jumlah klip.
- Arti Hero, Key, dan Box di lirik belum dikonfirmasi. Saat ini dipakai sebagai kata biasa.
