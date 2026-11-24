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
- `npm test` menjalankan 43 tes, termasuk alur generate melawan server MCP tiruan. Tes tidak memakai kredit.
- Dengan akun Topview asli (24 November 2026): login, saldo, daftar canvas, daftar model, dan perkiraan biaya sudah jalan lewat aplikasi. Jawaban asli submit yang diterima, refresh, dan download belum pernah terlihat. Generate asli dilakukan Ay dari tombol di aplikasi, bukan oleh agen.

## Batasan yang sudah diketahui (dicek 24 November 2026)

- Akun belum berlangganan paket: Topview menolak pesanan gambar dengan "Please subscribe to generate." tanpa memotong kredit. Saldo 10 kredit tidak bisa dipakai generate sebelum berlangganan.
- Saldo akun 10 kredit, tanpa kuota gratis MCP.
- Gambar murah: Seedream 5.5 text-to-image 16:9 diperkirakan 0,2 kredit (1K) atau 0,3 kredit (2K) per gambar. GPT Image 2 1K medium 0,2 kredit. Model gambar default versi Topview adalah GPT Image 2, bukan Seedream.
- Server MCP Topview (`https://mcp-browser.topview.ai`) bersifat remote dengan OAuth dan menerima pendaftaran klien dinamis.

- Seedance 2.5 menghasilkan 4 sampai 30 detik per generate. Di topview.ai, 30 detik 720p tercatat 45 kredit.
- Paket Business yang direncanakan berisi 250 kredit per bulan, setara sekitar 166 detik Seedance 2.5 720p. Lagu 3 menit butuh 180 detik, belum termasuk klip yang diulang.
- Referensi audio di topview.ai maksimal 30 detik gabungan per generate. Lip sync ke lagu yang diunggah belum terbukti, jadi uji dulu satu klip pendek.
- Seedance tidak membuat lagu utuh. Pilihan untuk lagu: generator musik di Canvas Topview (model dan biaya kreditnya belum dicek) atau Suno Pro.

## Aturan kerja

- Jangan submit generasi berbayar tanpa persetujuan Ay. Pakai mode konfirmasi tiap submit.
- Cek sisa kredit dan kapabilitas model dulu sebelum menyusun jumlah klip.
- Arti Hero, Key, dan Box di lirik belum dikonfirmasi. Saat ini dipakai sebagai kata biasa.
