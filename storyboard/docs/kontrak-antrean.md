# Kontrak antrean generate global

Permintaan Ay (27 November 2026): semua yang di-generate terlihat di satu antrean di pojok kanan bawah, supaya jelas mana yang selesai dan mana yang masih proses.

## 1. Letak dan perilaku

- Tombol ikon (`stack`) tetap di pojok kanan bawah semua layar proyek (dipasang di `ProjectShell`, `public/js/kerangka.js`). Menu proyek tidak memakainya.
- Lencana di tombol: jumlah job yang antre atau berjalan (kuning). Bila tidak ada yang berjalan, lencana menunjukkan yang baru selesai (terang) atau baru gagal (merah) sejak pop up terakhir dibuka. Ada yang gagal selagi tertutup: bingkai tombol merah walau lencana masih menghitung yang berjalan.
- Klik tombol membuka pop up di atasnya; klik lagi, tombol tutup, atau Escape menutup dan fokus kembali ke tombol. Status buka atau tutup diingat per browser di `localStorage` kunci `antrean-terbuka` (gagal baca atau tulis diabaikan, pop up mulai tertutup).
- Job yang lewat saat pop up tertutup diumumkan lewat `role="status"` (aria-live polite). Tidak ada notifikasi OS.
- `.app-frame` diberi ruang bawah setinggi tombol, supaya tombol tidak menutup kontrol lain (termasuk tombol Hapus di ujung rel kanan di layar lebar). Akibatnya kolom di layar 1240px ke atas lebih pendek sekitar 76px.

## 2. Sumber state

Tidak ada endpoint baru. Semua job sudah ada di state klien yang diisi server lewat `/api/events`:

| Jenis di antrean | Sumber | Batal |
| --- | --- | --- |
| Gambar panel, Lembar storyboard, Tandai (Topview dan Codex) | `panel.job` (event `panel`) | Codex: selama belum gagal. Topview: hanya selagi antre (`POST panels/<pid>/cancel`) |
| Klip video | `clip.job` (event `clip`) | Hanya selagi antre (`POST clips/<cid>/cancel`) |
| Desain ulang busana (Codex) | `outfit.job` (event `asset`) | Selama belum gagal (`POST .../redesign/cancel`) |
| Gambar aset | `asset.job` bila ada | Tidak ada |
| Lagu | `music.job` dari `GET /music` (dimuat ulang tiap event `music`) | Tidak ada |
| Permintaan Claude (tulis scene, sempurnakan panel, tambah adegan, sub adegan, perintah, instruksi tandai, usulan aset, deskripsi aset, teks setelan, lirik, Style/Tema/Tag) | `state.claudeJobs` (event `claude`, plus `activeJob` dari `GET /api/claude/status` saat proyek dibuka) | Selama berjalan (`POST /api/claude/jobs/<id>/cancel`) |

Tidak tercakup: potong lembar ke sub (`POST .../crops`) karena berjalan sekali panggil tanpa job; survei proyek baru karena berjalan di menu proyek (job tanpa `projectId`).

## 3. Penyusunan baris (`public/js/antrean.js`)

- `collectJobs({ project, music, claudeJobs })`: satu baris per job dengan jenis, mesin atau model, sasaran (`Scene 1 / Panel 01.2`, `Scene 4 / Klip 1`, `Afris / Seragam`, `Musik`), status (`queued`, `running`, `done`, `failed`, `cancelled`), waktu, galat dipotong 160 karakter, tujuan klik, dan aksi batal.
- Status job gambar, video, dan lagu: `queued` menjadi Antre, `submitting`, `running`, `downloading` menjadi Proses, `failed` menjadi Gagal.
- `advance(memo, collected, now)`: job yang hilang dari pemiliknya menjadi riwayat. Hasil pemilik bertambah (gambar, video, atau versi lagu) berarti Selesai; tidak bertambah berarti Dibatalkan; pemilik terhapus berarti Dibatalkan dengan keterangan "Sasarannya sudah dihapus."
- Riwayat hanya untuk sesi halaman ini dan proyek yang terbuka, paling banyak `HISTORY_MAX` (30) baris. Bersihkan riwayat menyembunyikan baris selesai, gagal, dan batal; yang berjalan tetap. Job gagal yang tersimpan di panel tetap tampil setelah dimuat ulang sampai dibersihkan.
- Klik baris: panel atau klip dipilih di tab Scene, aset dibuka di tab Aset, lagu ke Musik langkah Lagu, lirik ke langkah Lirik. Di layar di bawah 860px pop up menutup sesudah klik.

## 4. Tes

`test/antrean.test.mjs`: penyusunan dan pengelompokan, status, label sasaran per jenis, batal sesuai aturan server, riwayat dan batasnya, Bersihkan riwayat, waktu berjalan.
