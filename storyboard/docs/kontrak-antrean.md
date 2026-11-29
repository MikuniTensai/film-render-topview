# Kontrak antrean generate global

Permintaan Ay (27 November 2026): semua yang di-generate terlihat di satu antrean di pojok kanan bawah, supaya jelas mana yang selesai dan mana yang masih proses.

## 1. Letak dan perilaku

- Tombol ikon (`stack`) tetap di pojok kanan bawah semua layar proyek (dipasang di `ProjectShell`, `public/js/kerangka.js`). Menu proyek tidak memakainya.
- Lencana di tombol: jumlah job yang tersisa (kuning), yaitu yang antre atau berjalan ditambah varian lembar yang belum
  masuk antrean (bagian 5). Bila tidak ada yang berjalan, lencana menunjukkan yang baru selesai (terang) atau baru gagal (merah) sejak pop up terakhir dibuka. Ada yang gagal selagi tertutup: bingkai tombol merah walau lencana masih menghitung yang berjalan.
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

`test/antrean-codex.test.mjs` (bagian 5): kasus Ay 5 lembar x 6 varian, urutan giliran, kalimat pop up, kelompok varian, dan dialog Generate, antrean kosong, kelompok batal, gagal, atau diganti, dan jalur selain lembar tanpa perkiraan waktu.

## 5. Sisa varian dan giliran Codex (29 Nov 2026)

Keluhan Ay: "saya generate 6 tapi yang masuk cuma 2". Dari log aplikasinya, 6 varian di 5 lembar sekaligus (30 job
Codex) dikerjakan bergiliran antarlembar, sekitar 2 menit per job, sehingga sesudah 15 menit baru 7 yang jadi. Lencana
saat itu sekitar 5 karena varian berikutnya baru masuk antrean sesudah varian sebelumnya tersimpan (kontrak-sub-adegan.md
13.2), padahal masih ada 23 job. Urutan dan jumlah proses Codex tidak diubah; yang diperbaiki informasinya. Ditulis Tia.

- **Sisa varian** (`pendingVariants(panel)`): `job.variant.total - job.variant.index` untuk kelompok yang sama dengan
  `panel.variants`, belum dibatalkan, dan job-nya belum gagal. Selain itu 0. Berlaku untuk Codex dan Topview.
- **Baris**: detail baris varian menjadi `Varian 3 dari 6, 3 menunggu giliran · <judul panel>`; field `pending` ikut di
  baris.
- **Lencana dan label tombol**: lencana = baris berjalan atau antre + jumlah `pending`. Label tombol:
  `Antrean generate: 23 job tersisa (5 berjalan atau antre, 18 varian menunggu giliran)`. Tanpa sisa varian label lama
  tidak berubah. Judul kelompok "Sedang berjalan (n)" tetap menghitung baris, karena itu yang tampil di daftar.
- **Jalur Codex** (`codexLanes(project)`): satu jalur per panel atau setelan dengan job Codex antre atau berjalan,
  `remaining` = 1 + sisa varian. Job gagal tidak ikut. `noun`: `lembar` (job ber-`storyboard`, bukan Tandai), `panel`,
  atau `setelan`.
- **Giliran** (`codexTurns(lanes)`): tiruan antrean server (`server/codex-image.mjs` pump dan nextVariant): yang berjalan
  dulu, lalu urut `queuedAt`; jalur yang masih punya varian kembali ke ujung sesudah tiap job. Menghasilkan jumlah job dan
  nomor giliran job terakhir tiap jalur.
- **Waktu**: giliran x `CODEX_SHEET_SECONDS` (108 sampai 135 detik, log lembar Codex 28 Nov), hanya bila semua jalur yang
  dihitung adalah lembar. Gambar panel, Tandai, dan setelan Codex belum pernah diukur, jadi kalimatnya menyebut jumlah dan
  menulis bahwa perkiraan waktunya belum ada. Job yang sedang berjalan dihitung satu giliran penuh, jadi perkiraannya
  condong ke atas paling banyak satu job.
- **Pop up** (`codexQueueText`, `data-testid="antrean-codex"`, di bawah judul "Sedang berjalan"): contoh kasus Ay
  `Codex: 23 job tersisa dari 5 lembar, termasuk 18 varian yang belum masuk antrean. Satu proses, bergiliran satu job tiap giliran, jadi semuanya kira-kira selesai dalam 41,4 sampai 51,8 menit (108 sampai 135 detik per lembar, menurut log lembar Codex 28 Nov).`
- Dialog Generate dan kelompok varian memakai jalur yang sama: kontrak-sub-adegan.md 13.2 dan 13.4.
- **Batas**: Codex menjalankan satu proses untuk semua proyek, sedangkan klien hanya memegang proyek yang terbuka. Job
  Codex proyek lain tidak terhitung, jadi perkiraannya terlalu cepat bila ada proyek lain yang sedang memakai Codex.
