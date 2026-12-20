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
- `npm test` menjalankan lebih dari 1.000 tes (1.026 pada 20 Desember 2026, semua lulus di Linux dengan Node 24), termasuk alur generate melawan server MCP tiruan. Tes tidak memakai kredit dan butuh Node 22 ke atas. `npm test` menjalankan empat berkas sekaligus; dengan semua inti CPU sibuk, tes berbatas waktu gagal bergantian. Dua tes yang dulu gagal di Windows karena path (`test/codex-api.test.mjs`, `test/kanvas-topview.test.mjs`) sudah diubah pada 20 Desember 2026, tetapi perbaikannya belum dijalankan di Windows.
- Dengan akun Topview asli: login, saldo, daftar canvas, daftar model, dan perkiraan biaya sudah jalan lewat aplikasi (24 November 2026). Submit, pemantauan, dan unduhan klip video sudah jalan sampai berkas tersimpan (29 November 2026, dua klip Seedance 2.5). Generate asli dilakukan Ay dari tombol di aplikasi, bukan oleh agen.
- Cek kemiripan wajah untuk gambar hasil generate jalan lokal (YuNet + SFace). Bobot model tidak ada di git: jalankan `npm run model:wajah` sekali. Rincian di `storyboard/docs/kontrak-kemiripan-wajah.md`.

## Aplikasi desktop NiteMovie (Windows)

- Aplikasi `storyboard/` dibungkus Tauri sebagai NiteMovie. Terpasang di `%LOCALAPPDATA%\NiteMovie`, installer dari `npm run tauri:build` (butuh `~/.cargo/bin` di PATH pada Git Bash).
- Data yang dipakai Ay ada di `%APPDATA%\NiteMovie`, bukan di `storyboard/data/`. Proyek aktif di sana bernama "Goal Setting". Token ada di `%APPDATA%\NiteMovie\auth.json`: aturan yang sama, jangan dibaca atau ditampilkan.
- NiteMovie yang dijalankan dari perintah agen berkali-kali mati sendiri pada 29 November 2026, beberapa kali tepat sekitar 10 menit sesudah dibuka, tanpa catatan crash. Membuka lewat `explorer.exe` tidak menyelesaikannya (satu instans bertahan 95 menit, instans berikutnya mati sesudah 10 menit). Penyebabnya belum diketahui. Cara paling aman: Ay membuka aplikasinya sendiri. Membuka lewat tugas terjadwal sekali pakai (induk proses `svchost.exe`) sudah dicoba, tetapi ketahanannya belum terbukti.
- Jangan membaca `project.json` yang sedang dipakai aplikasi berulang-ulang: di Windows rename simpan aplikasi bisa gagal (EPERM) dan perubahan terakhir menggantung. Ubah data lewat API di `http://127.0.0.1:4317`, atau kerja dari salinan.
- Sebelum menutup atau memasang ulang, cek `busyCount` di `GET /api/projects`. Jangan menutup aplikasi selagi ada job.

## Repo, lisensi, dan rilis

- Repo publik: `MikuniTensai/film-render-topview` (remote `origin`), dibuat 20 Desember 2026 dari riwayat `main` yang ditulis ulang supaya author memakai email noreply GitHub. Lisensi Apache-2.0.
- Repo lama menjadi `MikuniTensai/film-render-topview-arsip` (remote `arsip`, private). Di sana ada PR #1 berisi `StoryBOT.exe` (perangkat lunak pihak lain) dan branch `jalur/*` lama.
- Jangan push branch atau commit dari riwayat lama (`arsip/*`, `jalur/*` yang belum di-rebase) ke `origin`: riwayat itu memuat alamat email pribadi. Commit baru memakai email noreply.
- Rilis: samakan versi di `storyboard/package.json`, `storyboard/src-tauri/tauri.conf.json`, dan `storyboard/src-tauri/Cargo.toml`, lalu push tag `v<versi>`. `.github/workflows/rilis.yml` membangun paket Linux, Windows, dan macOS, menjalankan `storyboard/scripts/uji-paket.mjs` di tiap runner, lalu membuat draf rilis. Workflow yang sama jalan tanpa membuat rilis pada PR yang mengubah pemaketan. Pada 20 Desember 2026 keempat job lulus: Linux x64 (AppImage, `.deb`, `.rpm`), Windows x64 (NSIS), macOS Apple Silicon, dan macOS Intel.
- macOS: paket terbangun dan lulus uji paket di runner GitHub macOS 15 (20 Desember 2026). Belum pernah dipakai di Mac sungguhan. Tanda tangan ad-hoc, jadi Gatekeeper menolak saat pertama dibuka.
- AppImage rilis tidak membawa dekoder H.264 dan AAC (libav sengaja tidak dipaketkan: GPL dan paten), jadi klip MP4 tidak bisa diputar di dalamnya. `.deb`, `.rpm`, dan build lokal memakai GStreamer sistem.
- Bagian Musik butuh `ffprobe` (paket ffmpeg) di PATH. Runner GitHub tidak membawanya, jadi `tes.yml` memasang ffmpeg dulu.
- Kalau semua job Actions gagal dalam beberapa detik tanpa satu langkah pun jalan, penyebabnya ada di anotasi job (`gh api repos/<repo>/check-runs/<id job>/annotations`), bukan di log.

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
