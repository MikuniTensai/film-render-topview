# Kontrak Tandai: buat ulang satu bagian gambar panel lewat Codex atau Topview

- Dasar: keputusan Ay no. 42 dan 43 di `docs/rencana-ui-referensi-4/KEPUTUSAN-G0.md` (repo utama), `RENCANA-TANDAI.md`
  (Sulastri, 26 Nov), mockup Tandai v1 yang sudah SETUJU (`mockup/2026-11-26-tandai/`), dan uji bukti
  `uji-codex/2026-11-26-tandai/`. Ditulis Tia, 2026-11-26, cabang `jalur/tandai` (dari `jalur/tauri` 5fbd0a3).
- Sisi server (paket TD0 sampai TD3 dan bagian server TD6). Teks di bawah adalah pesan server, bukan label layar,
  kecuali tabel label job gagal di "Perubahan saat integrasi tampilan".
- Lanjutan `kontrak-busana.md` (v8) dan `kontrak-musik.md` (v9). Yang tidak disebut di sini tetap berlaku.
- Skema proyek tetap **versi 9**. Semua yang baru berupa field opsional; data tanpa field itu berarti belum pernah
  ditandai.
- Status tiap bagian (sudah dibangun dan diuji, atau belum) ada di bagian 11.

## Perubahan untuk UI (ringkas)

1. Hasil tandai **tidak** menjadi gambar aktif. Versi baru masuk `panel.images`, `panel.activeImageId` tetap. Versi yang
   baru jadi dan belum diputuskan Ay dikenali dari `image.mark.decision === null` (bagian 6).
2. "Pakai versi N" dan "Tetap pakai versi lama" di layar hasil = `POST panels/<pid>/marks/<imageId>/decision` dengan
   `{ decision: "used" }` atau `{ decision: "kept" }`. Cara lama mengaktifkan versi (`PATCH panels/<pid>` dengan
   `{ activeImageId }`, dipakai deretan versi) tetap berlaku untuk versi hasil tandai dan server mencatat
   `decision: "used"` sendiri. Yang dipakai layar dicatat di "Perubahan saat integrasi tampilan".
3. Tanda dikirim sebagai larik `marks` berisi **tepat satu** tanda. Bentuk larik dipakai sejak sekarang supaya TD8
   (beberapa tanda sekali kirim) cukup menaikkan `limits.marksPerSend`.
4. Semua angka batas ada di satu tempat (`MARK_LIMITS`, bagian 2) dan dikirim lewat `GET panels/<pid>/marks/options`
   serta ikut di tiap `plan`. Layar tidak menulis angka itu sendiri.
5. `GET panels/<pid>/marks/options?imageId=` memberi ukuran piksel gambar, rentang sisi kotak, dan daftar Karakter
   beserta acuan yang akan dikirim untuk tiap cakupan (bagian 3.1).
6. Status job tandai ada di `panel.job` dengan `kind: "mark"` (bagian 5). Event `panel` yang ada sudah membawanya.
7. Berkas potongan dan hasil Codex ukuran penuh: `GET /mark-files/<id proyek>/<berkas>` (bagian 3.5).

## Perubahan 27 Nov 2026: aset objek sebagai sasaran tanda (Tia)

Bentuk rute tetap. Yang baru (rincian di bagian 12):

1. `GET panels/<pid>/marks/options` bertambah `objects`: aset Prop, Lokasi, dan Lainnya beserta acuan gambar utamanya.
   `characters` tidak berubah.
2. Cakupan baru `object` untuk aset non-Karakter: isi kotak diganti dengan aset itu memakai gambar utama aset sebagai
   acuan dan deskripsi aset. `scope` yang tidak dikirim kini bawaannya mengikuti jenis aset (`face` untuk Karakter,
   `object` untuk aset lain).
3. Pesan galat berubah: aset Gaya "Tanda hanya bisa ditujukan ke aset Karakter, Prop, Lokasi, atau Lainnya. "<nama>"
   aset Gaya." dan cakupan tidak dikenal "Cakupan tanda harus "face", "region", atau "object"." (sebelumnya "… bukan
   Karakter." dan "… "face" atau "region"."). Cakupan yang tidak cocok dengan jenis aset 400.
4. Lampiran tanda objek ber-`role: "object"`, juga di `job.marks[i].attachments` dan `image.mark.marks[i].references`.
5. `POST claude/mark-text` menerima aset objek dengan cakupan `object` (bahan Claude berbeda, bagian 12.4).

## Perubahan 27 Nov 2026: Tandai lewat model gambar Topview (Tia)

Permintaan Ay: hasil Codex kurang presisi dan kurang mirip, jadi Tandai juga bisa dikirim ke model gambar Topview.
Bentuk rute tetap. Yang baru (rincian di bagian 13):

1. Badan `marks/preview` dan `marks` menerima `model` (opsional). Tanpa `model` atau `"codex"`: Codex, sama persis dengan
   sebelumnya (badan, `plan`, dan `planSha` tidak berubah). Lainnya: id model gambar Topview.
2. `plan` Topview: `engine: "topview"`, `taskType: "image_edit"`, `parameters` dari capabilities (`aspectRatio` selalu
   `1:1`), `referenceMax` dari role `reference_image` model itu, `costEstimate`/`estimate`, dan `balance` baru.
3. Job Topview masuk antrean generate Topview yang ada (`generate.mjs`), bukan antrean Codex. Gagalnya memakai tahap
   generate (`submit`, `poll`, `generate`, `download`) plus `mark`.
4. Rekaman versi hasil tandai Topview: `model` dan `modelName` model Topview, `cost` Topview, dan `marks[i].engine:
   "topview"` dengan node dan task. Tanpa `engine` berarti Codex.
5. `settings.markModel` (opsional): pilihan terakhir di layar Tandai.

## Perubahan 29 Nov 2026: tanda berupa coretan kuas (Tia)

Permintaan Ay: "Ukuran tanda pada wajah bisa tidak dibuat coretan agar sesuai yang dirubah." Bentuk rute tetap.
Yang baru (rincian di bagian 14):

1. Tiap tanda di `marks` membawa **`box` atau `mask`**, tidak keduanya. `mask: { strokes: [ { points, radius, erase? } ] }`
   dalam piksel gambar asal. Dengan `mask`, `box` di `plan` dihitung server (kotak pelingkup coretan).
2. Tempel hanya mengubah piksel di dalam coretan, dengan transisi `maskFeather` px ke dalam dari tepi coretan.
3. Codex menerima lampiran terakhir baru, petunjuk area hitam-putih (`inputs[i].role: "mask"`, tanpa `file`). Topview
   tidak (hanya kalimat). `composedPrompt` bertambah satu kalimat area coretan.
4. `limits` bertambah `brushRadiusMin`, `brushRadiusMax`, `maskFeather`, `maskStrokesMax`, `maskPointsMax`.
5. Rekaman `image.mark.marks[i]` dan `job.marks[i]` membawa `mask`; `feather` tanda coretan = `maskFeather`.
6. `POST claude/mark-text` menerima `mask` opsional.
7. Tanpa `mask` semuanya sama dengan sebelumnya: badan, `plan`, `planSha`, dan piksel hasil tempel (byte demi byte).

## Perubahan dari rencana

| No | Rencana | Kontrak ini | Alasan |
|---|---|---|---|
| 1 | TK5, TQ2: versi baru langsung jadi gambar aktif | Tidak aktif. `image.mark.decision` (`null`, `used`, `kept`) dan rute `decision` | Keputusan Ay no. 43 butir 2 |
| 2 | Badan satu tanda di tingkat atas: `{ imageId, box, assetId, scope, instruction }` | `{ imageId, marks: [ { box, assetId, scope, instruction } ] }`, panjang larik tepat 1. Di `plan` dan di rekaman juga larik `marks` | Keputusan 43 butir 4: TD8 menyusul dan bentuk rute serta rekaman tidak boleh menutup jalannya |
| 3 | `plan.crop`, `plan.inputs`, `plan.composedPrompt`, `plan.prompt` di tingkat atas | Di dalam `plan.marks[i]` | Akibat no. 2: tiap tanda punya potongan, acuan, dan instruksinya sendiri |
| 4 | Tidak ada rute untuk batas dan daftar karakter | `GET panels/<pid>/marks/options` | Layar butuh ukuran piksel gambar dan rentang sisi sebelum pratinjau pertama, dan aturan acuan TK3 cukup ditulis sekali di server |
| 5 | Sisi kotak 96 px sampai 77% sisi pendek | 120 px sampai setengah sisi pendek gambar (470 px pada gambar 941) | Dikunci dari uji bukti kedua (U1, lima kasus lolos), pesan Nisa 26 Nov. Sama dengan mockup |
| 6 | Ruang konteks 15% tiap sisi, digeser masuk bila kena tepi | Ditambah batas: ruang konteks tidak lebih dari `floor((sisi pendek - sisi kotak) / 2)` | Dengan batas setengah sisi pendek batas ini tidak pernah kena. Ia menjaga potongan tetap di dalam gambar bila `maxSideRatio` kelak dinaikkan di atas 1 / 1,3 |
| 6b | Peringatan "sambungan mungkin terlihat" bila selisih transisi melewati ambang | Angka selisih dicatat di rekaman, peringatan belum ada (`seamWarnMean: null`) | U1: lima contoh semuanya mulus, jadi ambang belum bisa ditetapkan (pesan Nisa 26 Nov) |
| 7 | Potongan dan hasil Codex disimpan di `marks/` | Disimpan di `marks/` hanya saat versi baru jadi. Hasil Codex yang tidak bisa ditempel disimpan ke `trash/` proyek dan namanya ditulis di log | Rencana meminta hasil yang ditolak tetap disimpan tapi tidak menyebut tempat. Di `trash/` tidak perlu aturan pembersihan untuk berkas milik job yang gagal |
| 8 | `execCodex` membaca lampiran di luar `assets/` | Potongan ditulis ke folder sementara tersendiri (`<tmp>/storyboard-codex-masuk-…/potongan.png`), bukan ke folder proyek dan bukan ke folder job, lalu dilampirkan pertama. Folder itu dibuang bersama folder job | Job yang dibatalkan atau gagal tidak meninggalkan berkas di folder proyek. Tidak di folder job karena pencari hasil mengambil gambar terbaru di sana: potongan akan terbaca sebagai hasil saat Codex selesai tanpa gambar (tertangkap tes, 26 Nov) |
| 9 | Cakupan busana tanpa gambar setelan: tidak disebut | Ditahan di `problems` bila Karakter tidak punya gambar setelan maupun gambar utama | Busana tanpa acuan gambar berarti Codex mengarang; lebih baik Ay tahu sebelum kirim |
| 10 | Teks dasar memakai kalimat `BRIEF.md` | Ditambah satu kalimat yang menyebut letak kotak di dalam potongan (persen) dan kata "every other person" | Dengan ruang konteks 15%, potongan bisa memuat orang di sebelahnya, jadi Codex perlu tahu siapa yang diedit. U1 memakai kalimat "yang diedit: orang di tengah potongan" yang ditulis tangan per kasus; kalimat persen adalah padanannya yang bisa dihitung server dan belum diuji lewat Codex (bagian 10) |
| 11 | Folder `marks/` | Dibuat saat versi hasil tandai pertama disimpan, bukan saat proyek dimuat | Tolok ukur 4: proyek Ay tidak berubah selama Tandai belum dipakai |
| 12 | Hapus versi hasil tandai memindahkan tiga berkasnya | Sama, dan hapus panel atau scene juga memindahkan potongan serta hasil Codex milik gambar-gambarnya | Tanpa ini berkas di `marks/` tertinggal tanpa pemilik |
| 13 | `POST claude/mark-text` dengan `{ panelId, imageId, assetId, scope, draft? }`; bahan: nama dan deskripsi karakter, setelan, cakupan, catatan Ay | Dibangun (bagian 3.6). `draft` berupa teks (catatan yang sedang tampil di isian), `scope` boleh tidak dikirim (bawaan `face`). Bahan ditambah gaya visual proyek; setelan hanya ikut pada cakupan `region` | Rencana tidak menyebut bentuk `draft`. Gaya proyek ikut supaya instruksi tidak melanggar aturan busana (pola `claude/outfit-text`). Pada cakupan wajah, busana tidak boleh diubah, jadi setelan tidak perlu dikirim |
| 14 | Bukti per paket, commit lokal di `jalur/tandai` | Satu berkas bukti `~/.agents/evidence/2026-11-26-tia-tandai-server.md`, tanpa commit | Brief Nisa untuk putaran ini |

Selisih label untuk Uci: batas instruksi tambahan 600 karakter (rencana TK4), mockup menulis 300. Layar membaca
`limits.instructionMax`.

## Perubahan saat integrasi tampilan (TD7, 26 Nov 2026)

Dicocokkan dengan menjalankan tampilan (jalur `tandai-ui`) melawan server ini di salinan data Ay, dengan Codex dan
Claude tiruan. Bentuk rute tidak berubah dan `server/**` tidak disentuh di putaran ini. Yang berubah adalah klien, dan
di sini dicatat apa yang dilakukan layar terhadap tiap rute.

1. **Keputusan dari layar hasil lewat rute `decision`.** "Pakai versi N" mengirim `{ decision: "used" }` dan "Tetap
   pakai versi lama" mengirim `{ decision: "kept" }`, keduanya ke `POST panels/<pid>/marks/<iid>/decision`: satu rute,
   satu bentuk balasan, dan server menolak gambar yang bukan hasil tandai. Mengaktifkan versi hasil tandai dari deretan
   versi tetap lewat `PATCH panels/<pid>` `{ activeImageId }`, dan server mencatat `used` di sana juga (bagian 6),
   termasuk untuk versi yang tadinya `kept`. Kedua jalan berakhir di keadaan yang sama.
2. **"Tandai lagi bagian ini" dan "Tandai bagian lain di versi N"** (tombol di layar hasil). Layar lebih dulu mengirim
   `{ decision: "kept" }` untuk versi N, baru membuka mode menandai **di versi N**, bukan di gambar aktif. "Tandai
   lagi" membawa kotak, karakter, cakupan, dan instruksi tanda yang sama; "Tandai bagian lain" mulai tanpa tanda.
   Kiriman berikutnya ber-`imageId` N, jadi versi sesudahnya tercatat `mark.fromImageId` = N. `panel.activeImageId`
   tidak berubah sepanjang rantai itu. Alasannya: layar memperlakukan versi ber-`decision: null` yang bukan gambar
   aktif sebagai hasil yang menunggu keputusan dan menanyakannya lagi di panel, jadi tanpa `kept` tiap versi antara
   ditanyakan satu per satu. Akibat untuk pembaca data: `kept` berarti "tidak dijadikan gambar aktif saat itu",
   termasuk versi antara yang dilanjutkan ditandai. Mengaktifkannya kemudian tetap mengubahnya menjadi `used`.
3. **`POST claude/mark-text`.** Layar mengirim `draft` sebagai teks isian "Instruksi tambahan" apa adanya (bagian 3.6).
   Bentuk objek `{ instruction }` yang dipakai tampilan sebelum integrasi ditolak 400.
4. **Label job gagal di layar.** Judul mengikuti `stage`, keterangan mengikuti `errorCode`, dan `job.error` dari server
   ditampilkan utuh di antara keduanya (tabel di bawah). Teksnya tulisan Tia, belum ditinjau Uci.
5. **Urutan event dan balasan.** Server mengirim event `panel` sebelum menjawab `decision` atau `PATCH`
   (`emitPanel` lalu `send`), dan di browser event itu diproses lebih dulu daripada lanjutan permintaannya (teramati
   26 Nov pada `decision`). Layar tidak boleh bergantung pada urutannya; keduanya membawa `job`, `images`, dan
   `activeImageId` yang sama.

| `stage` | `errorCode` | Judul di layar | Keterangan di layar | Ajakan "Buat ulang" di kartu tanda |
|---|---|---|---|---|
| apa pun | `usage-limit` | Codex kena batas pemakaian, bagian bertanda belum dibuat. | Aplikasi berhenti dan tidak mencoba ulang sendiri, supaya jatah Codex untuk pekerjaan lain tidak ikut habis. Tidak ada versi baru; tanda dan isinya masih ada. Coba lagi setelah batasnya pulih, atau masuk dengan akun Codex lain lewat "codex login". | tidak |
| `codex` | `not-installed`, `not-logged-in`, `timeout`, `no-image`, `failed`, `interrupted` | Codex gagal membuat ulang bagian bertanda. | Tidak ada versi baru dan gambar panel tidak berubah. Tanda dan isinya masih ada. | ya |
| `mark` | `source-missing` | Bagian bertanda tidak bisa ditempel ke gambar. | Tandai lagi di versi yang masih ada. | tidak |
| `mark` | `bad-source` | Bagian bertanda tidak bisa ditempel ke gambar. | Tidak ada versi baru dan gambar panel tidak berubah. | tidak |
| `mark` | `not-png`, `bad-result`, `not-square` | Bagian bertanda tidak bisa ditempel ke gambar. | Tidak ada versi baru dan gambar panel tidak berubah. Tanda dan isinya masih ada. Percobaan ini tetap memakai jatah Codex. | ya |

Kode tahap `mark` yang belum dikenal layar memakai judul tahap `mark` dan keterangan baris `codex`.

## 1. Keputusan teknis TK1 sampai TK8

- **TK1 (dipilih: server).** Memotong, memperbesar, dan menempel dikerjakan di server dengan modul PNG tulis sendiri
  (`server/png.mjs`, hanya `node:zlib`). Tanpa paket npm baru, tanpa ImageMagick, tanpa canvas di jendela aplikasi.
  Alasan: janji inti (0 piksel berubah di luar kotak) bisa dibuktikan dengan `node --test`, piksel di luar kotak disalin
  apa adanya dari gambar asal tanpa lewat pengelolaan warna WebKitGTK, dan job selesai di server seperti job Codex
  lain. Layar cukup menggambar kotak dan mengirim koordinatnya.
- **TK2 (bentuk tanda).** Bagian 2.
- **TK3 (acuan).** Bagian 4.1.
- **TK4 (instruksi).** Bagian 4.2 dan 4.3.
- **TK5 (penyimpanan).** Bagian 6. Tanpa skema v10.
- **TK6 (antrean).** Bagian 5.
- **TK7 (beberapa tanda).** Satu tanda per kirim. Larik `marks` sudah disiapkan untuk TD8.
- **TK8 (klip).** Versi hasil tandai tercatat `model: "codex"` tanpa node, jadi `clip-plan.mjs` yang ada menandainya
  `codex_upload` dan mengunggahnya saat klip dikirim. Karena versi baru tidak aktif, klip baru tetap memakai gambar
  aktif (versi lama) sampai Ay memilih "Pakai versi N". Klip lama tidak diganti otomatis. Keterangan di pemilih frame
  adalah TD4, belum dibangun.

## 2. Bentuk tanda dan batas (`MARK_LIMITS`)

Satu tempat: `server/mark-image.mjs`. Nilainya dikirim apa adanya sebagai `limits`.

| Kunci | Nilai awal | Arti |
|---|---|---|
| `minSide` | 120 | Sisi kotak terkecil, piksel gambar asal |
| `maxSideRatio` | 0.5 | Sisi terbesar = `floor(maxSideRatio * min(lebar, tinggi))` |
| `contextRatio` | 0.15 | Ruang konteks tiap sisi, bagian dari sisi kotak |
| `featherRatio` | 0.07 | Lebar transisi tepi, bagian dari sisi kotak |
| `featherMin` | 6 | Lebar transisi terkecil, piksel |
| `sendSize` | 1024 | Potongan dikirim ke Codex sebagai PNG persegi sebesar ini |
| `squareTolerance` | 0.02 | Hasil Codex masih diterima bila `abs(lebar - tinggi) / max(lebar, tinggi)` tidak lebih dari ini |
| `seamWarnMean` | `null` | Ambang peringatan sambungan terhadap `seam.mean`. **Belum ditetapkan**: layar tidak menampilkan peringatan selama nilainya `null` |
| `instructionMax` | 600 | Panjang instruksi tambahan |
| `marksPerSend` | 1 | Jumlah tanda per kirim |

`minSide`, `maxSideRatio`, `contextRatio`, `featherRatio`, `featherMin`, dan `sendSize` dikunci dari uji bukti kedua
(`uji-codex/2026-11-26-tandai/u1/PENILAIAN-U1.md`: lima kasus, 0 piksel beda di luar kotak, sambungan tidak terlihat).
`squareTolerance` masih angka usulan rencana. Selisih transisi di U1 (diukur ImageMagick pada selisih abu-abu):
rata-rata 2,4 sampai 6,3 dan terbesar 70 sampai 161, semuanya mulus, jadi ambang peringatan belum bisa ditetapkan.
Ukuran hasil Codex tidak tetap (1024 x 1024 atau 1254 x 1254 di U1): hasil selalu diskalakan ke ukuran potongan.

Rumus (fungsi murni di `server/mark-image.mjs`; `round` = `Math.round`, `w` dan `h` ukuran gambar asal):

- **Kotak** `box: { x, y, side }`: bilangan bulat, piksel gambar asal, persegi. Sah bila `x >= 0`, `y >= 0`,
  `x + side <= w`, `y + side <= h`, dan `minSide <= side <= floor(maxSideRatio * min(w, h))`. `sideRange(w, h)`
  mengembalikan `{ min, max }`. Bila `max < min` gambar terlalu kecil untuk ditandai.
- **Potongan** `crop: { x, y, side }` = `cropFor(box, w, h)`:
  `pad = min(round(side * contextRatio), floor((min(w, h) - side) / 2))`, `crop.side = side + 2 * pad`,
  `crop.x = clamp(box.x - pad, 0, w - crop.side)`, `crop.y = clamp(box.y - pad, 0, h - crop.side)`.
  Potongan selalu persegi, di dalam gambar, dan memuat kotak. Yang dikirim ke Codex adalah potongan ini, diskalakan
  ke `sendSize` x `sendSize`. Ruang konteks tidak pernah ditempel.
- **Transisi** `featherFor(side) = max(featherMin, round(side * featherRatio))` piksel, di sisi dalam tepi kotak.
  Bobot hasil pada kolom ke-`d` dari tepi (0 = kolom terluar) adalah `min(1, d / feather)`, jadi kolom terluar kotak
  masih sama dengan gambar asal dan bobot penuh dicapai `feather` piksel ke dalam. Bobot piksel = bobot mendatar x
  bobot tegak. Sisi kotak yang menempel di tepi gambar tidak diberi transisi (bobot 1 sampai tepi).
- **Tempel.** Hasil Codex diskalakan ke `crop.side` x `crop.side`, lalu hanya bagian di dalam kotak yang dicampur ke
  gambar asal dengan bobot di atas. Piksel di luar kotak disalin dari gambar asal tanpa dihitung ulang. Saluran alfa
  gambar asal (bila ada) tidak diubah.
- **Bar sinema (28 Nov 2026, kontrak-bar-sinema.md bagian 5).** Sesudah tempel, hasil mengikuti aturan bar sinema:
  gambar asal yang ber-bar dihitamkan lagi di baris bar yang sama; gambar asal tanpa bar mendapat bar bila centang
  proyek hidup dan ukurannya berasio frame, dengan tempelan tanpa bar disimpan sebagai `unboxedFile`. Aturan "di luar
  kotak tidak berubah" berlaku untuk gambar sebelum bar ditempel.
- **Selisih sambungan** `seam: { mean, max }`: rata-rata dan nilai terbesar `abs(hasil - asal)` per saluran warna
  (0 sampai 255) pada piksel kotak yang bobotnya kurang dari 1. `mean` dibulatkan dua desimal. `{ mean: 0, max: 0 }`
  bila tidak ada jalur transisi.

Contoh pada gambar 1672 x 941, kotak `{ x: 385, y: 0, side: 300 }`: `pad = 45`, `crop = { x: 340, y: 0, side: 390 }`,
`feather = 21`, sisi atas tanpa transisi. Rentang sisi `{ min: 120, max: 470 }`.

Jenis gambar yang bisa ditandai: PNG 8-bit RGB atau RGBA tanpa interlace. PNG 16-bit, berpalet, abu-abu, interlace,
JPEG, dan WebP tidak bisa; alasannya dikirim di `problems`.

## 3. Rute

Di bawah `/api/projects/<id>/`, kena penjaga Host dan Origin yang ada. Galat berbentuk `{ error, code? }`.

| Rute | Badan | Balasan |
|---|---|---|
| `GET panels/<pid>/marks/options?imageId=<iid>` | | `{ limits, referenceMax, image, characters, problems }` |
| `POST panels/<pid>/marks/preview` | `{ imageId, marks: [ { box, assetId, scope, instruction? } ] }` | `{ plan }` |
| `POST panels/<pid>/marks` | badan preview + `{ confirm: true, planSha }` | `{ job }` |
| `POST panels/<pid>/marks/<iid>/decision` | `{ decision: "used" \| "kept" }` | `{ ok: true, panel }` |
| `POST panels/<pid>/cancel` (sudah ada) | | `{ ok: true }`; batal saat antre maupun berjalan |
| `PATCH panels/<pid>` (sudah ada) | `{ activeImageId }` | mengaktifkan versi; bila itu versi hasil tandai, `decision` menjadi `"used"` |
| `DELETE panels/<pid>/images/<iid>` (sudah ada) | | versi hasil tandai: berkas versi, potongan, dan hasil Codex pindah ke `trash/` |
| `GET /mark-files/<id proyek>/<berkas>` | | berkas PNG di `marks/`, baca saja |
| `POST claude/mark-text` | `{ panelId, imageId, assetId, scope?, draft? }` | `{ job }` (job Claude, kind `mark-text`); hasil di `job.result.text` |

Tidak ada event baru. Event `panel` (`job`, `images`, `activeImageId`) dikirim saat job berubah, saat versi baru masuk,
dan saat keputusan dicatat.

### 3.1 `GET panels/<pid>/marks/options?imageId=<iid>`

Tidak menjalankan Codex, tidak menulis berkas, tidak memeriksa login Codex (itu di preview).

```json
{
  "limits": { "minSide": 120, "maxSideRatio": 0.5, "contextRatio": 0.15, "featherRatio": 0.07, "featherMin": 6,
              "sendSize": 1024, "squareTolerance": 0.02, "seamWarnMean": null, "instructionMax": 600, "marksPerSend": 1 },
  "referenceMax": 5,
  "image": { "id": "img_35f4c9e0a15d", "width": 1672, "height": 941, "side": { "min": 120, "max": 470 } },
  "characters": [
    {
      "assetId": "as_b0a0c5dd35df", "name": "Fara", "inImage": true,
      "identity": { "kind": "face", "imageId": "ai_1e77d817073f", "file": "ai_1e77d817073f.png" },
      "wardrobe": { "kind": "recorded", "outfitId": "os_f7aa0cf8a0ff", "outfitName": "style rock",
                    "imageId": "ai_58153845faa6", "file": "ai_58153845faa6.png" },
      "note": null, "problem": null
    }
  ],
  "problems": []
}
```

- `image`: gambar yang tidak didukung dijawab `{ id, width: null, height: null, side: null }` dan alasannya masuk
  `problems`. Gambar yang terlalu kecil (`side.max < side.min`) juga masuk `problems`.
- `characters`: hanya aset Karakter. Yang tercatat di gambar itu (`image.assetIds`) lebih dulu dengan `inImage: true`,
  lalu Karakter lain urut proyek. Aset Prop, Lokasi, dan Lainnya ada di `objects` (bagian 12.1).
- `identity.kind`: `face` (detail wajah pertama) atau `main` (gambar utama, cadangan). `null` berarti tidak bisa dipilih
  dan `problem` berisi alasannya. `note` terisi pada cadangan `main`.
- `wardrobe.kind`: `recorded` (setelan yang tercatat di gambar asal), `main-outfit` (setelan utama saat ini), atau
  `asset-main` (gambar utama aset; `outfitId` dan `outfitName` `null`). `null` berarti cakupan `region` akan ditahan.
- Berkas acuan dilayani `/asset-images/<id proyek>/<file>` seperti gambar aset lain.
- 400 tanpa `imageId`; 404 bila proyek, panel, atau gambar tidak ada.

### 3.2 `POST panels/<pid>/marks/preview`

```json
{ "imageId": "img_35f4c9e0a15d",
  "marks": [ { "box": { "x": 385, "y": 0, "side": 300 }, "assetId": "as_b0a0c5dd35df", "scope": "face", "instruction": "" } ] }
```

`scope`: `face` (wajah saja, bawaan bila tidak dikirim) atau `region` (wajah dan busana di dalam kotak; centang setelan
di mockup). `instruction` boleh tidak dikirim. Tidak menjalankan Codex dan tidak menulis berkas.

Balasan `{ plan }`:

```json
{
  "panelId": "pn_6225bf547f42", "imageId": "img_35f4c9e0a15d",
  "engine": "codex", "model": "codex", "modelName": "Codex", "taskType": "mark",
  "parameters": { "aspectRatio": "1:1" },
  "image": { "width": 1672, "height": 941 },
  "limits": { "...": "sama dengan options" },
  "referenceMax": 5,
  "marks": [
    {
      "box": { "x": 385, "y": 0, "side": 300 },
      "crop": { "x": 340, "y": 0, "side": 390 },
      "feather": 21,
      "assetId": "as_b0a0c5dd35df", "assetName": "Fara",
      "scope": "face", "instruction": "", "outfitId": null,
      "inputs": [
        { "role": "crop", "text": "The image to edit: a square crop of a music video still." },
        { "role": "identity", "kind": "face", "imageId": "ai_1e77d817073f", "file": "ai_1e77d817073f.png",
          "text": "Identity reference for \"Fara\": face detail sheet. Use it for the face identity only." }
      ],
      "composedPrompt": "Edit attachment 1. ...",
      "prompt": "Edit exactly one image with the image_gen tool: ..."
    }
  ],
  "estimate": null, "costEstimate": null,
  "notes": [ "Tanpa kredit Topview. Memakai jatah Codex di PC ini. Satu tanda sekitar 1 sampai 2 menit (uji 26 Nov lewat tab worker: 95 detik; lewat aplikasi belum diukur)." ],
  "problems": [],
  "planSha": "…"
}
```

- `inputs` urut lampiran `--image`. Lampiran pertama selalu potongan (`role: "crop"`, tanpa `file`: layar menggambarnya
  sendiri dari gambar asal dan `crop`). Paling banyak 3 lampiran dari batas 5.
- Butir acuan busana (hanya cakupan `region`): `{ role: "wardrobe", kind, outfitId, imageId, file, text }`, dengan
  `kind` seperti `wardrobe.kind` di options.
- `composedPrompt` teks edit (bagian 4.3); `prompt` teks lengkap yang masuk ke Codex, dengan
  `<folder sementara job>/hasil.png` sebagai tempat simpan.
- `problems` menahan kirim. `notes` hanya keterangan.
- `planSha` berubah bila gambar, kotak, karakter, cakupan, instruksi, berkas acuan, atau teks instruksi berubah.
- Gambar yang tidak didukung: `image` berisi `{ width: null, height: null }`, `marks[i].crop` dan `feather` `null`,
  alasannya di `problems`.
- `marks[i].composedPrompt` dan `prompt` `null` bila tanda itu belum bisa dikirim (gambar tidak didukung, karakter
  tanpa acuan wajah, atau cakupan `region` tanpa acuan busana): teksnya menyebut nomor lampiran, jadi tidak disusun
  tanpa lampirannya.

Urutan pemeriksaan dan galat:

| Keadaan | Jawaban |
|---|---|
| Badan bukan objek, isian tidak dikenal, `imageId` bukan teks | 400 |
| `marks` bukan larik berisi tepat `marksPerSend` tanda | 400 |
| `box` bukan `{ x, y, side }` bilangan bulat tidak negatif, `scope` tidak dikenal, `assetId` bukan teks | 400 |
| `instruction` bukan teks atau lebih dari `instructionMax` karakter | 400 |
| Proyek, panel, gambar, atau aset tidak ada | 404 |
| Aset Gaya, atau cakupan yang tidak cocok dengan jenis aset (bagian 12.2) | 400 |
| Kotak di bawah `side.min`, di atas `side.max`, atau keluar dari gambar | 400 (hanya bisa dicek pada gambar yang didukung) |
| Gambar bukan PNG yang didukung, atau terlalu kecil | 200, `problems` |
| Karakter tanpa detail wajah maupun gambar utama | 200, `problems` |
| Cakupan `region` tanpa gambar setelan maupun gambar utama | 200, `problems` |
| Berkas gambar atau berkas acuan tidak ada di disk | 200, `problems` |
| Panel masih punya job aktif (generate atau tandai) | 200, `problems` |
| Panel punya job gagal yang masih bisa dilanjutkan (pesanan Topview dengan `nodeId` dan `taskId`, `stage` `poll` atau `download`) | 200, `problems`: job tandai akan menimpa catatan pesanan yang sudah dibayar itu |
| Codex belum terpasang, belum login, atau statusnya tidak terbaca | 200, `problems` |

### 3.3 `POST panels/<pid>/marks`

Badan preview ditambah `confirm: true` dan `planSha` dari `plan` terakhir. Balasan `{ job }` (bagian 5).

| Keadaan | Jawaban |
|---|---|
| Tanpa `confirm: true` | 400, tidak ada proses Codex |
| Galat 400 dan 404 bagian 3.2 | sama |
| `plan.problems` tidak kosong | 400 dengan `problems[0]` |
| `planSha` tidak sama dengan rencana terbaru | 409 `{ error, code: "plan-changed", plan }`, tidak ada proses Codex |

### 3.4 `POST panels/<pid>/marks/<iid>/decision`

`<iid>` id gambar versi hasil tandai. Badan `{ decision: "used" }` mengaktifkan versi itu dan mencatat keputusannya;
`{ decision: "kept" }` hanya mencatat (gambar aktif tidak berubah). Balasan `{ ok: true, panel }`.
400 bila gambar itu bukan hasil tandai atau `decision` tidak dikenal; 404 bila panel atau gambar tidak ada.
Keputusan yang sudah tercatat boleh ditimpa (misalnya `kept` lalu `used`).

### 3.5 `GET /mark-files/<id proyek>/<berkas>`

Nama berkas buatan server: `mk_<12 hex>-potongan.png` (potongan yang dikirim, `sendSize` x `sendSize`) dan
`mk_<12 hex>-hasil.png` (hasil Codex apa adanya, termasuk chunk tambahannya). Nama lain dijawab 400. Berkas tidak ada
404. `Cache-Control` sama dengan `/images/` (nama unik, tidak pernah ditulis ulang).

### 3.6 `POST claude/mark-text` (tulis instruksi tambahan dengan Claude)

Alamat lengkap `POST /api/projects/<id>/claude/mark-text`. Pola `claude/outfit-text` (`kontrak-busana.md` bagian 9.1).

```json
{ "panelId": "pn_6225bf547f42", "imageId": "img_35f4c9e0a15d", "assetId": "as_b0a0c5dd35df",
  "scope": "face", "draft": "bros bintang tetap, senyum tipis" }
```

- `scope`: `face` (bawaan bila tidak dikirim) atau `region`. `draft`: teks yang sedang tampil di isian "Instruksi
  tambahan" (catatan singkat Ay, boleh kosong atau tidak dikirim), maksimal `limits.instructionMax` karakter. Kotak
  tanda tidak dikirim: Claude tidak melihat gambarnya.
- Balasan `{ job }`: job Claude biasa (`id`, `kind: "mark-text"`, `status`, `projectId`), ditambah `panelId`, `imageId`,
  `assetId`, `scope`. Dipantau dan dibatalkan lewat rute yang ada: `GET /api/claude/jobs/<id>`,
  `POST /api/claude/jobs/<id>/cancel`, dan event `claude`.
- Hasil hanya di `job.result.text` (di-trim), bahasa Inggris, 1 sampai `limits.instructionMax` karakter. Keluaran yang
  lebih panjang tidak dipotong: job gagal dengan `error.code: "invalid-output"`. Tidak ada yang tersimpan di proyek;
  layar menaruh teksnya di isian dan Ay yang menekan kirim.
- Bahan yang dikirim ke Claude hanya teks: nama proyek, gaya visual proyek (aturan busananya wajib), nama dan deskripsi
  karakter sasaran, cakupan, catatan Ay, dan hanya pada cakupan `region` nama serta deskripsi setelan acuan (setelan
  yang sama dengan acuan busana di bagian 4.1; bila acuannya gambar utama aset, tertulis tidak ada setelan bernama).
  Tidak ada gambar, nama berkas, atau path berkas, dan Claude dijalankan tanpa tool baca berkas.

| Keadaan | Jawaban |
|---|---|
| Isian tidak dikenal; `panelId`, `imageId`, atau `assetId` kosong atau bukan teks | 400, Claude tidak dipanggil |
| `scope` tidak dikenal; `draft` bukan teks atau lebih dari `instructionMax` karakter | 400 |
| Proyek, panel, gambar (termasuk gambar milik panel lain), atau aset tidak ada | 404 |
| Aset Gaya, atau cakupan yang tidak cocok dengan jenis aset | 400 |
| Claude masih mengerjakan permintaan lain | 409 `{ error, code: "busy", jobId }` |
| Claude belum terpasang, belum login, kena batas, atau batas waktu | 200 `{ job }`, lalu job `failed` dengan `error.code` yang ada (`not-installed`, `not-logged-in`, `usage-limit`, `timeout`) |

Tes: `test/tandai-claude.test.mjs` (Claude tiruan).

## 4. Acuan dan instruksi

### 4.1 Acuan per tanda (TK3)

Urut kirim, paling banyak 3 dari batas 5 (`CODEX_REFERENCE_MAX`):

1. Potongan, selalu pertama.
2. Identitas wajah: detail wajah pertama Karakter yang berkasnya ada (urut `faceImages`). Bila tidak ada: gambar
   utama aset, dengan catatan di `notes` ("wajah di sana kecil, hasil bisa kurang mirip"). Bila keduanya tidak ada:
   `problems`.
3. Hanya cakupan `region`: gambar aktif setelan yang tercatat di gambar asal (`image.outfitIds[assetId]`). Bila setelan
   itu sudah tidak ada atau tidak bergambar: setelan utama Karakter saat ini, lalu gambar utama aset. Bila tidak ada
   satu pun: `problems`. Bila berkasnya sama dengan acuan identitas (cadangan gambar utama untuk keduanya), lampiran
   digabung jadi satu: `inputs` hanya berisi potongan dan satu butir `role: "identity"`.

Aturan di atas untuk sasaran Karakter. Sasaran Prop, Lokasi, dan Lainnya memakai cakupan `object` (bagian 12). Aset
Gaya tidak bisa jadi sasaran.

### 4.2 Teks pembungkus (`prompt`)

Pola `codexInstruction` yang ada, dengan jenis job `mark` dan rasio `1:1`:

```
Edit exactly one image with the image_gen tool: redo one marked part of a music video still.
Aspect ratio: 1:1 (square). Use the image_gen size closest to this ratio.

Attached images, in attachment order:
1. The image to edit: a square crop of a music video still.
2. Identity reference for "<nama>": face detail sheet. Use it for the face identity only.
3. Wardrobe reference for "<nama>", wardrobe "<nama setelan>". Use it for the clothing only.
Pass every attached image to image_gen as a reference image (at most 5, which this list never exceeds).
Attachment 1 is the image to edit. Every other attachment is a reference only: do not copy its pose, framing, background, or lighting.

Save the final image as a PNG file at exactly this path: <folder sementara job>/hasil.png
If image_gen stores the file somewhere else, copy it to that path.
Do not create or change any other file, and do not run commands other than what is needed to save the image there.
When finished, reply with one line: the path of the saved image.

Image prompt:
<composedPrompt>
```

Ragam baris lampiran:

- Identitas dari gambar utama: `Identity reference for "<nama>": main character image. Use it for the face identity only.`
- Acuan busana dari gambar utama aset: `Wardrobe reference for "<nama>": main character image. Use it for the clothing only.`
- Satu berkas untuk keduanya: `Identity and wardrobe reference for "<nama>": main character image.`
- Baris 3 hanya ada pada cakupan `region`.

### 4.3 Teks edit (`composedPrompt`)

`<l>`, `<r>`, `<t>`, `<b>` letak kotak di dalam potongan, dalam persen bulat: `round((box.x - crop.x) / crop.side * 100)`
dan seterusnya. Kata khusus proyek (hijab, jaket) tidak ditulis di kode.

Cakupan `face`:

```
Edit attachment 1. The person to edit is "<nama>": the one whose head is inside the square area from <l>% to <r>% of the width and from <t>% to <b>% of the height of attachment 1. The rest of attachment 1 is surrounding context.
Replace only the face of that person (the visible skin area of the face) so that its identity matches the person in attachment 2: face shape, eyes, eyebrows, nose, lips, cheeks, and skin tone follow attachment 2 as they are, not beautified.
Keep everything else from attachment 1 exactly as it is: position and size of the head in the frame, head direction and gaze direction, expression, head covering or hair, clothing, accessories, every other person, background, lighting, colors, and sharpness.
Do not shift, zoom, or re-crop the composition: the edges of the result must still match the edges of attachment 1.
No text, no watermark.
```

Cakupan `region` (`<n>` nomor lampiran acuan busana: 3, atau 2 bila digabung dengan identitas):

```
Edit attachment 1. The person to edit is "<nama>": the one whose head is inside the square area from <l>% to <r>% of the width and from <t>% to <b>% of the height of attachment 1. The rest of attachment 1 is surrounding context.
Replace the face of that person (the visible skin area of the face) so that its identity matches the person in attachment 2: face shape, eyes, eyebrows, nose, lips, cheeks, and skin tone follow attachment 2 as they are, not beautified.
Also correct the clothing of that person inside the square area so that it matches the wardrobe in attachment <n>: garments, head covering, colors, materials, and accessories follow attachment <n>.
Keep everything else from attachment 1 exactly as it is: position and size of the head and body in the frame, pose, head direction and gaze direction, expression, every other person, background, lighting, colors, and sharpness.
Do not shift, zoom, or re-crop the composition: the edges of the result must still match the edges of attachment 1.
No text, no watermark.
```

Tambahan sesudah blok di atas, urut:

1. Bila `instruction` terisi: `Additional instruction: <instruction>`.
2. Hanya `region`, sesudah satu baris kosong:
   - bila acuan busananya setelan: `Wardrobe "<nama setelan>": <deskripsi setelan>` (atau `Wardrobe "<nama setelan>".`
     bila deskripsinya kosong);
   - bila `settings.stylePrompt` terisi: baris
     `Project style rules. Follow every clothing, wardrobe, and modesty rule below. Ignore set, location, lighting, and camera directions in them for this edit:`
     lalu isi `stylePrompt`.

## 5. Job tandai (`panel.job`)

Job tandai memakai `panel.job` dan antrean Codex yang sama dengan gambar panel dan desain ulang setelan (satu proses
Codex untuk semua proyek, urut masuk). Satu panel satu job aktif: Generate dan Tandai tidak bisa bersamaan di panel
yang sama.

```json
{
  "engine": "codex", "kind": "mark", "status": "queued",
  "queuedAt": "2026-11-26T04:00:00.000Z",
  "model": "codex", "modelName": "Codex", "taskType": "mark",
  "parameters": { "aspectRatio": "1:1" },
  "fromImageId": "img_35f4c9e0a15d",
  "marks": [
    { "id": "mk_0a1b2c3d4e5f", "box": { "x": 385, "y": 0, "side": 300 }, "crop": { "x": 340, "y": 0, "side": 390 },
      "assetId": "as_b0a0c5dd35df", "assetName": "Fara", "scope": "face", "instruction": "", "outfitId": null,
      "prompt": "Edit attachment 1. ...",
      "attachments": [ { "role": "identity", "kind": "face", "imageId": "ai_1e77d817073f", "file": "ai_1e77d817073f.png", "text": "Identity reference ..." } ] }
  ],
  "planSha": "…"
}
```

- `kind: "mark"` membedakannya dari job Generate (yang tidak punya `kind`). `engine: "codex"` membuat teks status dan
  tombol "Hentikan Codex" yang ada tetap berlaku.
- `status`: `queued`, `running` (ditambah `startedAt`), `failed` (ditambah `stage`, `error`, `errorCode`). Job yang
  selesai atau dibatalkan menjadi `null`.
- `marks[i].attachments` hanya acuan dari folder aset; potongan dibuat saat job berjalan.
- Selesai: versi baru masuk `panel.images`, `panel.job` jadi `null`, `panel.activeImageId` tidak berubah.
- Job `failed` tidak menahan kirim berikutnya; kirim baru menggantinya.

Galat job (`status: "failed"`), tidak ada versi baru dan gambar aktif tidak berubah:

| `errorCode` | `stage` | Kapan |
|---|---|---|
| `not-installed`, `not-logged-in`, `usage-limit`, `timeout`, `no-image`, `failed` | `codex` | Galat Codex yang sudah ada; pesan Codex dikutip di `error` |
| `interrupted` | `codex` | Aplikasi ditutup saat job berjalan. Pesannya menyebut Tandai |
| `source-missing` | `mark` | Gambar asal dihapus saat job antre atau berjalan |
| `bad-source` | `mark` | Gambar asal tidak bisa dibaca lagi sebagai PNG yang didukung |
| `not-png` | `mark` | Hasil Codex bukan PNG. Berkasnya disimpan ke `trash/` |
| `bad-result` | `mark` | Hasil Codex PNG tapi tidak bisa dibaca (16-bit, berpalet, rusak). Disimpan ke `trash/` |
| `not-square` | `mark` | Hasil Codex tidak persegi (di luar `squareTolerance`). Disimpan ke `trash/` |

Batal: `POST panels/<pid>/cancel`. Antre: job dibuang. Berjalan: proses Codex dihentikan, job jadi `null`, tidak ada
berkas yang tertinggal di folder proyek. Job antre yang tertinggal saat aplikasi ditutup dibuang saat aplikasi mulai
(perilaku yang ada untuk semua job antre).

Log satu baris per job dengan `ms` dan `threadId` (pola `execCodex`). Batas waktu `CODEX_TIMEOUT_MS` (5 menit).

Batas waktu habis tetapi gambarnya sudah jadi (ditambahkan 2026-11-27, laporan Ay: sesi Codex macet menunggu modelnya
sesudah `image_gen` selesai). Berlaku untuk semua job lewat `runCodexImage`: gambar panel, lembar storyboard, Tandai,
dan setelan.

- Proses Codex tetap dihentikan pada batas waktu. Sesudah itu gambar dicari hanya di tempat milik job itu: `hasil.png`
  atau gambar lain di folder job, lalu `$CODEX_HOME/generated_images/<thread_id>/` yang dibuat sejak job mulai.
- Ada dan utuh (PNG berakhir dengan chunk IEND, JPEG dengan EOI): job berhasil dan gambar itu disimpan seperti biasa.
  Log `warn`, "gambar sudah jadi, tetapi Codex tidak menutup sesinya sampai batas waktu …", dengan `timedOut: true` di
  `detail.codex`.
- Tidak ada, terpotong, atau `thread_id` tidak terbaca dari `--json`: tetap `timeout` seperti sebelumnya. Cadangan
  "gambar `exec-*.png` terbaru" tidak dipakai di jalur ini, karena tanpa `thread_id` gambar baru itu bisa milik sesi
  Codex lain. Cadangan itu tetap berlaku saat Codex keluar sendiri.
- Dibatalkan tetap dibatalkan, walau gambarnya sudah ada.

## 6. Rekaman versi hasil tandai

Versi baru adalah rekaman gambar panel biasa dengan field tambahan `mark`:

```json
{
  "id": "img_aaaaaaaaaaaa", "file": "img_aaaaaaaaaaaa.png", "bytes": 2400000,
  "model": "codex", "modelName": "Codex", "taskType": "mark",
  "parameters": { "aspectRatio": "16:9" }, "prompt": "<prompt gambar asal>",
  "assetIds": ["..."], "outfitIds": { "...": "..." },
  "referenceNodeIds": [], "canvasId": null, "nodeId": null, "taskId": null,
  "createdAt": "2026-11-26T04:02:00.000Z",
  "cost": { "quota": "codex", "estimate": null, "actual": null },
  "mark": {
    "fromImageId": "img_35f4c9e0a15d",
    "decision": null, "decidedAt": null,
    "marks": [
      { "id": "mk_0a1b2c3d4e5f",
        "box": { "x": 385, "y": 0, "side": 300 }, "crop": { "x": 340, "y": 0, "side": 390 }, "feather": 21,
        "assetId": "as_b0a0c5dd35df", "assetName": "Fara", "scope": "face", "instruction": "", "outfitId": null,
        "prompt": "Edit attachment 1. ...",
        "references": [ { "role": "identity", "kind": "face", "imageId": "ai_1e77d817073f", "file": "ai_1e77d817073f.png" } ],
        "cropFile": "mk_0a1b2c3d4e5f-potongan.png", "resultFile": "mk_0a1b2c3d4e5f-hasil.png",
        "resultSize": { "width": 1254, "height": 1254 },
        "seam": { "mean": 3.2, "max": 41 },
        "ms": 95000, "threadId": "0199…" }
    ]
  }
}
```

- `parameters`, `prompt`, `assetIds`, `outfitIds` disalin dari gambar asal. `canvasId`, `nodeId`, `taskId` selalu
  `null` walau gambar asalnya buatan Topview dan punya node. `cost.quota` selalu `codex`.
- **Belum diputuskan:** `mark.decision === null`. `"used"` berarti Ay memilih memakai versi itu (lewat rute `decision`
  atau dengan mengaktifkannya lewat `PATCH panels/<pid>`, juga bila sebelumnya `"kept"`), `"kept"` berarti Ay memilih
  tetap memakai versi lama. `decidedAt` waktu ISO keputusan terakhir. Mengaktifkan versi lain sesudahnya tidak
  mengubah `decision`: field ini mencatat jawaban Ay atas versi itu, bukan gambar mana yang sedang aktif
  (`panel.activeImageId`).
- Gambar tanpa `mark` bukan hasil tandai. `mark.fromImageId` bisa menunjuk gambar yang sudah dihapus; layar memeriksa
  keberadaannya di `panel.images`.
- `mark.marks[i].references` acuan yang dikirim, urut lampiran, tanpa potongan. Berkasnya bisa sudah tidak ada bila
  aset dihapus kemudian.
- Berkas versi baru PNG dengan lebar, tinggi, dan jumlah saluran yang sama dengan gambar asal, ditulis tanpa chunk
  tambahan gambar asal (`caBX`, `cHRM`, dan sejenisnya tidak disalin: kredensial konten terikat pada isi lama). Hasil
  Codex asli tetap utuh di `marks/`.
- Versi lama: berkasnya tidak dibuka untuk ditulis dan rekamannya tidak disentuh.

Berkas per proyek:

| Tempat | Isi |
|---|---|
| `images/img_<id>.png` | versi baru, dilayani `/images/<id proyek>/<berkas>` |
| `marks/mk_<id>-potongan.png` | potongan yang dikirim |
| `marks/mk_<id>-hasil.png` | hasil Codex apa adanya |
| `trash/mk_<id>-hasil-ditolak.<ext>` | hasil Codex yang tidak bisa ditempel |

Folder `marks/` dibuat saat pertama kali dibutuhkan.

## 7. Hapus

- `DELETE panels/<pid>/images/<iid>` pada versi hasil tandai: berkas versi, `cropFile`, dan `resultFile` pindah ke
  `trash/`. Aturan gambar aktif yang ada tetap (bila yang dihapus gambar aktif, versi terakhir jadi aktif).
- Hapus panel dan hapus scene memindahkan juga berkas `marks/` milik gambar-gambarnya.
- Menghapus gambar asal sesudah versi hasil jadi: versi hasil tetap ada, `mark.fromImageId` menunjuk id yang sudah
  tidak ada.
- Menghapus gambar asal saat job antre atau berjalan: job gagal `source-missing`, server tetap jalan.

## 8. Tolok ukur dan cara membuktikannya

1. Di luar kotak 0 piksel berbeda: `test/tandai-gambar.test.mjs` (gambar sintetis) dan `test/tandai-api.test.mjs`
   (alur lengkap, membaca kedua PNG).
2. Versi lama tidak berubah: sha256 berkas dan rekaman dibandingkan di `test/tandai-api.test.mjs`.
3. Tanpa konfirmasi tidak ada proses Codex, lampiran tidak lebih dari 5: hitungan panggilan `test/fake-codex.mjs`.
4. Data berbentuk data Ay (skema 9) dimuat tanpa ditulis ulang selama Tandai belum dipakai.
5. Uji asli oleh Ay dari tombol di aplikasi: BELUM TERVERIFIKASI.

## 9. Belum di paket ini

- TD4: keterangan frame versi lama dan tombol "Pakai gambar aktif" di pemilih frame klip.
- TD8: beberapa tanda per kirim.
- Titik masuk Tandai dari Galeri dan dari dialog Gambar, build, dan pasang ke aplikasi Ay.
- Kotak tidak persegi, tanda tanpa aset sasaran. (Model Topview untuk tandai: bagian 13.)

## 10. needs-verification

- `codex exec --image` dari aplikasi untuk mengedit potongan belum pernah dijalankan dengan Codex asli. Yang terbukti
  baru lewat tab worker Codex (uji 26 Nov dan U1), dengan instruksi berbahasa Indonesia yang ditulis tangan.
- Kalimat letak kotak dalam persen, terjemahan Inggris teks edit, dan seluruh teks cakupan `region` belum pernah diuji
  lewat Codex.
- `seamWarnMean` belum ditetapkan. `squareTolerance` 2% masih usulan rencana.
- Angka `seam` server dihitung per saluran warna, sedangkan U1 mengukur selisih abu-abu dengan ImageMagick, jadi
  keduanya tidak bisa dibandingkan angka demi angka.
- Mutu skala (penyaring Catmull-Rom tulis sendiri, U1 memakai Lanczos ImageMagick) dinilai mata oleh Ay. Pada lima
  kasus U1, angka `seam` server dan ukuran UKURAN.tsv berdekatan (misalnya kasus besar 5,62 / 156 terhadap 5,7 / 161).
- Belum diuji di U1: wajah profil 90 derajat, kotak menempel tepi kiri atau bawah (di server keduanya hanya diuji
  pada gambar sintetis).
- Waktu satu tanda lewat aplikasi dengan Codex asli belum diukur. Bagian server (baca, potong, skala, tempel, tulis)
  sekitar 1,5 sampai 1,8 detik pada gambar 1672 x 941 dan berjalan sinkron: selama itu server tidak menjawab
  permintaan lain (diukur 26 Nov dengan Codex tiruan).
- Hasil Codex yang tidak persegi (misalnya lanskap) ditolak, tidak dipotong tengah.

## 11. Status bangun

| Bagian | Status (26 Nov 2026, cabang `jalur/tandai`, belum di-commit) |
|---|---|
| Kontrak ini (TD0) | ditulis sebelum kode, lalu disesuaikan dengan angka U1 dan temuan tes (baris 5, 6b, 8 tabel perubahan) |
| Olah gambar (TD1) | dibangun: `server/png.mjs`, `server/mark-image.mjs`; tes `test/tandai-gambar.test.mjs` |
| Options, preview (TD2) | dibangun: `server/mark.mjs`, `server/mark-routes.mjs`; tes `test/tandai-rencana.test.mjs` |
| Kirim, antrean, simpan, keputusan, hapus, `/mark-files/` (TD3) | dibangun: `server/codex-image.mjs`, `server/store.mjs`, `server/index.mjs`; tes `test/tandai-api.test.mjs` |
| Tulis instruksi dengan Claude (TD6, bagian server) | dibangun: `server/mark.mjs` (`markTextRequest`), `server/claude-content.mjs`, `server/claude-jobs.mjs`, `server/claude-routes.mjs`; tes `test/tandai-claude.test.mjs`. Tombolnya bagian TD5 |
| Tampilan (TD5) dan tombol tulis dengan Claude (TD6) | disalin dari jalur `tandai-ui` ke worktree ini dan dicocokkan (bagian "Perubahan saat integrasi tampilan"): `public/js/tandai.js`, `public/js/tandai-view.js`, `public/css/tandai.css`, dan tujuh berkas `public/` yang diubah; tes `test/tandai-ui.test.mjs` |
| Integrasi (TD7, tanpa build dan tanpa pasang) | alur di browser dengan server ini, salinan data Ay, Codex tiruan, dan Claude tiruan sudah dijalankan. Gabung ke `jalur/tauri`, build, dan pasang belum |
| Uji dengan Codex asli dan Claude asli | belum (dilakukan Ay dari tombol di aplikasi) |
| Aset objek sebagai sasaran (bagian 12, 27 Nov) | dibangun: `server/mark.mjs`, `server/claude-content.mjs`, `public/js/tandai.js`, `public/js/tandai-view.js`; tes `test/tandai-objek.test.mjs` |
| Tandai lewat Topview (bagian 13, 27 Nov) | dibangun: `server/mark.mjs`, `server/mark-topview.mjs`, `server/mark-result.mjs`, `server/generate.mjs`, `server/codex-image.mjs`, `server/store.mjs`, `server/clip-plan.mjs`, `public/js/tandai.js`, `public/js/tandai-view.js`, `public/js/komponen.js`; tes `test/tandai-topview.test.mjs`. Topview asli belum |
| Tanda coretan (bagian 14, 29 Nov) | dibangun: `server/mark-image.mjs`, `server/mark.mjs`, `server/mark-result.mjs`, `server/codex-image.mjs`, `server/claude-content.mjs`, `public/js/tandai.js`, `public/js/tandai-view.js`, `public/css/tandai.css`; tes `test/tandai-coretan.test.mjs`, `test/tandai-coretan-api.test.mjs`, e2e `e2e/tests/smoke/tandai-coretan.e2e.ts`, `e2e/tests/rilis/tandai-coretan-sempit.e2e.ts`. Codex, Topview, dan Claude asli belum |
| e2e | sebelum 29 Nov belum ada e2e khusus Tandai; e2e coretan di baris atas |

Bukti dan keluaran tes: `~/.agents/evidence/2026-11-26-tia-tandai-server.md` (server) dan
`~/.agents/evidence/2026-11-26-tia-tandai-ui.md` (tampilan dan integrasi).

## 12. Aset objek sebagai sasaran tanda (Prop, Lokasi, Lainnya)

Permintaan Ay 27 Nov 2026 (lewat Nisa). Ditulis Tia. Skema tetap versi 9; semua yang baru field opsional.

### 12.1 `objects` di `GET panels/<pid>/marks/options`

```json
"objects": [
  { "assetId": "as_0b0b0b0b0b02", "name": "Kursi Kantor", "kind": "prop", "inImage": true,
    "reference": { "kind": "main", "imageId": "ai_0b0b0b0b0b12", "file": "ai_0b0b0b0b0b12.png" }, "problem": null },
  { "assetId": "as_0b0b0b0b0b04", "name": "Logo Panggung", "kind": "custom", "inImage": false,
    "reference": null, "problem": "Logo Panggung belum punya gambar utama, jadi isi tanda tidak punya acuan. Tambahkan gambarnya dulu di tab Aset." }
]
```

- Urut kelompok `prop`, `environment`, `custom` (label layar Prop, Lokasi, Lainnya). Di tiap kelompok, yang tercatat di
  gambar (`image.assetIds`) lebih dulu, lalu urut proyek. Aset Gaya tidak ditawarkan.
- `reference`: gambar utama aktif aset yang berkasnya ada. `null` berarti aset belum bisa dipilih dan `problem` berisi
  alasannya.

### 12.2 Cakupan `object`

| Jenis aset | Cakupan yang diterima | Tanpa `scope` |
|---|---|---|
| Karakter | `face`, `region` | `face` |
| Prop, Lokasi, Lainnya | `object` | `object` |
| Gaya | tidak bisa jadi sasaran | |

Cakupan yang tidak cocok dijawab 400 sebelum apa pun dijalankan, di `marks/preview`, `marks`, dan `claude/mark-text`.

**Aset tanpa gambar utama ditahan** (`problems`, sama seperti busana tanpa gambar di baris 9 tabel perubahan). Alasan:
tanda objek mengganti isi kotak; tanpa gambar Codex harus mengarang bentuknya dari teks, hasilnya tidak cocok dengan
panel lain yang memakai gambar aset itu, dan jatah Codex terpakai untuk hasil yang hampir pasti ditolak. Deskripsi aset
tetap ikut sebagai pelengkap gambar.

### 12.3 Lampiran dan teks

Lampiran (paling banyak 2 dari batas 5): potongan, lalu gambar utama aset.

| Jenis | Baris lampiran 2 |
|---|---|
| Prop | `Object reference for "<nama>": main asset image. Use it for the look of the object only.` |
| Lokasi | `Location reference for "<nama>": main asset image. Use it for the look of the place only.` |
| Lainnya | `Reference for "<nama>": main asset image. Use it for the look of that element only.` |

Butir `inputs`: `{ role: "object", kind: "main", imageId, file, text }`. `outfitId` selalu `null`.

`composedPrompt` (`markObjectPrompt`), `<l> <r> <t> <b>` seperti bagian 4.3:

```
Edit attachment 1. The area to edit is the square from <l>% to <r>% of the width and from <t>% to <b>% of the height of attachment 1. The rest of attachment 1 is surrounding context.
Replace what is inside that area with "<nama>" so that it matches attachment 2: shape, proportions, colors, materials, and details follow attachment 2. Fit it into the scene with the same perspective, a scale that suits the surroundings, and the lighting and colors of attachment 1.
Do not change any person, inside or outside that area: face, body, clothing, and pose stay exactly as they are.
Keep everything outside that area exactly as it is: background, lighting, colors, and sharpness.
Do not shift, zoom, or re-crop the composition: the edges of the result must still match the edges of attachment 1.
No text, no watermark.
```

- Lokasi mengganti baris kedua dengan: `Inside that area, replace the setting (background, walls, floor, and set pieces)
  with the location "<nama>" so that it matches attachment 2: architecture, materials, colors, and details follow
  attachment 2. Match the perspective, lighting, and colors of attachment 1.`
- Sesudahnya: `Additional instruction: <instruction>` bila terisi, lalu baris kosong dan
  `Description of "<nama>": <deskripsi aset>` bila deskripsinya terisi.
- Aturan gaya proyek tidak ikut: gambar asal sudah membawa gayanya, dan teks objek meminta pencahayaan dan warna
  mengikuti potongan.
- Teks pembungkus (`prompt`) sama dengan bagian 4.2.
- `composedPrompt` dan `prompt` `null` bila aset tanpa gambar utama atau gambar panel tidak didukung.

### 12.4 `POST claude/mark-text` untuk objek

Badan sama (bagian 3.6), `assetId` aset objek, `scope` `object` atau tidak dikirim. Bahan ke Claude: nama proyek, gaya
visual proyek, jenis aset (Prop (benda), Lokasi, Lainnya), nama dan deskripsi aset, cakupan "isi kotak tanda diganti
dengan aset ini", dan catatan Ay. Instruksinya meminta ciri yang perlu tepat (bentuk, bahan, warna, ukuran relatif;
untuk lokasi arsitektur dan suasana), melarang perubahan pada orang dan di luar kotak, dan tetap tanpa gambar, nama
berkas, atau path.

### 12.5 Layar

- Di bawah daftar "Karakter yang seharusnya di tanda ini" ada kelompok "Atau benda, lokasi, dan aset lain" dengan
  subjudul Prop, Lokasi, Lainnya. Pilihan memakai grup radio yang sama dengan karakter, jadi satu tanda tetap satu
  sasaran. Aset tanpa gambar tampil nonaktif dengan alasan dan tautan "Buka aset <nama>".
- Tanda di klien bertambah `target: "character" | "object"`; `markScope` mengirim `object` untuk target objek.
- Acuan yang dikirim: gambar utama aset dengan keterangan "Isi tanda diganti mengikuti gambar ini dan deskripsi aset."
  Kartu tanda menulis "<nama> · isi tanda". Layar hasil dan dialog Perbesar memakai acuan `role: "object"`.

### 12.6 Bukti dan yang belum

- Tes: `test/tandai-objek.test.mjs` (options, pratinjau Prop dan Lokasi, aset tanpa gambar, cakupan salah, bahan
  Claude, dan alur lengkap lewat antrean Codex tiruan sampai versi baru dengan 0 piksel berbeda di luar kotak).
- Belum terverifikasi: Codex asli mengganti benda atau latar di dalam kotak sesuai acuan (teks edit objek belum pernah
  diuji lewat Codex), dan instruksi Claude asli untuk objek.

## 13. Tandai lewat model gambar Topview

Permintaan Ay 27 Nov 2026 (lewat Nisa). Ditulis Tia. Skema tetap versi 9; semua yang baru field opsional. Batas kotak,
potongan, skala, dan tempel sama dengan Codex (`MARK_LIMITS`, bagian 2); yang berbeda hanya siapa yang membuat ulang
potongan.

### 13.1 Pilihan mesin dan model

- Layar Tandai punya kelompok "Dibuat ulang oleh": Codex di PC ini, atau Model gambar Topview. Dengan Topview, pemilih
  model (`ModelPicker` yang sama dengan Pengaturan) hanya menawarkan model dari `GET models` (capabilities hidup canvas
  proyek) yang punya task `image_edit` dengan role `reference_image`. Catatan tiap model: "default Topview" untuk model
  `preferred` dan "acuan paling banyak N" dari `max` role itu (batas efektif, `reference-limits.mjs`). Tidak ada nama
  model yang ditulis di kode.
- Pilihan disimpan di `settings.markModel` lewat `PATCH settings` yang ada: `null` (atau `"codex"`) berarti Codex,
  lainnya id model Topview. Panjang paling banyak 160 karakter; teks kosong menjadi `null`. Bila model tersimpan tidak
  ada lagi di daftar, layar memakai model `preferred` lalu model pertama.
- Topview tidak bisa dipilih (radio nonaktif dengan alasan) bila Topview belum terhubung, canvas belum dipilih, daftar
  model gagal dibaca (tombol "Muat ulang daftar model"), atau tidak ada model yang memenuhi syarat.

### 13.2 Pratinjau (`POST panels/<pid>/marks/preview` dengan `model`)

Urutan: 400 dan 404 bagian 3.2 lebih dulu (tanpa panggilan Topview), lalu capabilities dibaca, lalu perkiraan.

```json
{
  "engine": "topview", "model": "gpt-image-2", "modelName": "GPT Image 2", "taskType": "image_edit",
  "parameters": { "aspectRatio": "1:1", "resolution": "1K", "quality": "medium" },
  "referenceMax": 16,
  "marks": [ { "...": "sama dengan bagian 3.2", "prompt": "Reference images, in input order:\nimage 1 <<@ref1>>: ..." } ],
  "costEstimate": { "credits": 0.4, "...": "bentuk readEstimate" }, "estimate": 0.4, "balance": 10,
  "notes": [ "Memakai kredit Topview (kredit biasa). ..." ], "problems": [], "planSha": "…"
}
```

- `parameters`: `resolveParameters` dengan pengaturan resolusi dan kualitas proyek dan rasio `1:1`. Model yang tidak
  menawarkan `1:1` ditahan: hasil yang tidak persegi tidak bisa ditempel, sedangkan kreditnya tetap terpotong.
- `inputs` dan `composedPrompt` sama dengan Codex (bagian 4 dan 12). `prompt` untuk Topview (`topviewMarkPrompt`):
  daftar acuan di awal dengan satu penanda per gambar (`image N <<@refN>>: <teks lampiran>`), kalimat "Image 1 is the
  image to edit. Every other image is a reference only: ...", baris kosong, lalu `composedPrompt` dengan "attachment N"
  menjadi "image N". Aturan satu token per acuan mengikuti `renderMentions` (kontrak-aset.md bagian 8).
- Perkiraan: `topview_estimate_task_credits` dengan `taskType: "image_edit"`, model, `inputImageCount` = jumlah gambar
  yang dikirim (potongan ditambah acuan), dan `parameters`. Saldo dari `topview_get_credit` (`null` bila tidak terbaca).
  Angka perkiraan ikut `planSha`, jadi harga yang berubah antara konfirmasi dan kirim dijawab 409 `plan-changed`.
- Rencana Codex tidak memanggil Topview dan `planSha`-nya sama dengan sebelum bagian ini.

Masuk `problems` (200, kirim ditahan), urut kira-kira:

| Keadaan | Pesan (awal) |
|---|---|
| Topview belum terhubung | `Topview belum terhubung. Hubungkan di Pengaturan, atau pilih Codex.` |
| Canvas belum dipilih | `Canvas tujuan belum dipilih. ...` |
| Capabilities gagal dibaca | `Daftar model Topview tidak terbaca: <pesan Topview>` |
| Model tidak ada di daftar | `Model "<id>" tidak ada di daftar model gambar Topview untuk canvas ini. ...` |
| Model tanpa `image_edit` atau tanpa role `reference_image` | `<nama> tidak bisa mengedit gambar dengan acuan, jadi tidak bisa dipakai Tandai. ...` |
| Rasio `1:1` tidak ada | `<nama> tidak menawarkan rasio 1:1, padahal potongan tanda persegi. ...` |
| Jumlah gambar di atas `max` role | `Tanda ini mengirim <n> gambar (potongan dan <n-1> acuan), <nama> menerima paling banyak <max>. ...` |
| Berkas acuan bukan PNG atau JPEG | `Gambar acuan <file> bukan PNG atau JPEG, jadi tidak bisa diunggah ke Topview. ...` |
| `prompt` lebih dari `PROMPT_MAX` (4000) | `Prompt tanda <n> karakter, batas Topview 4000. ...` |
| Perkiraan gagal dibaca | `Perkiraan biaya Topview tidak terbaca, jadi tanda belum bisa dikirim. ...` |

`model` yang bukan teks, kosong, atau lebih dari 160 karakter: 400.

### 13.3 Konfirmasi dan kirim

- Layar: tombol "Buat ulang 1 bagian" untuk Topview membuka dialog "Kirim tanda ke Topview?" (dialog `confirm` yang
  ada) berisi model, perkiraan, saldo, jumlah acuan yang diunggah, nomor versi hasil, dan bahwa pesanan yang sudah
  diterima tidak bisa dihentikan. Tombolnya "Kirim, perkiraan <n> kredit". Tanpa menekannya tidak ada unggah atau
  submit. Baris di bawah tombol kirim menulis model dan perkiraan.
- Server: `POST panels/<pid>/marks` sama dengan bagian 3.3 (`confirm: true`, `planSha` terbaru). Job:

```json
{ "engine": "topview", "kind": "mark", "status": "queued", "canvasId": "canvas_a",
  "model": "gpt-image-2", "modelName": "GPT Image 2", "taskType": "image_edit", "parameters": { "aspectRatio": "1:1", "...": "" },
  "fromImageId": "img_…", "marks": [ { "id": "mk_…", "...": "", "prompt": "<prompt dengan penanda <<@refN>>>", "attachments": [ "..." ] } ],
  "planSha": "…", "costEstimate": { "credits": 0.4, "...": "" } }
```

- Job masuk antrean generate Topview (`enqueueTopviewMark`, paling banyak 3 pesanan berjalan). Saat giliran:
  1. Potongan dibuat dari gambar asal (sama dengan Codex, `sendSize` 1024) dan diunggah bersama tiap berkas acuan lewat
     `prepare_topview_canvas_media_upload`, PUT, dan `create_topview_canvas_media_node` (pola frame Codex), satu node
     gambar per berkas di baris scene panel itu. Tanpa kredit. Job mencatat `marks[i].inputNodes`.
  2. Penanda `<<@refN>>` diganti `<<@shortCode>>` node ke-N, dan tiap input `{ role: "reference_image", source:
     { kind: "canvas_node", nodeId }, mention: { shortCode } }`. Bila satu node tidak punya shortCode (dibaca ulang
     sekali), penanda dibuang dan input dikirim tanpa mention.
  3. Submit `image_edit` dengan `capabilityVersion` terbaru, lalu refresh dan unduh seperti generate panel (termasuk
     batas acuan yang dipelajari, coba ulang `CAPABILITY_VERSION_EXPIRED`, dan "Cek lagi" untuk tahap `poll`/`download`).
  4. Hasil unduhan ditempel dengan aturan yang sama (`storeMarkResult` di `server/mark-result.mjs`, dipakai juga job
     Codex). Potongan kirim dan hasil Topview apa adanya disimpan di `marks/`.
- Batal: yang masih antre bisa dibatalkan (`POST panels/<pid>/cancel`). Yang sudah terkirim tidak; layar tidak
  menampilkan tombol hentikan untuk pesanan Topview yang berjalan.

### 13.4 Gagal

| `stage` | `errorCode` | Kapan | Kredit |
|---|---|---|---|
| `submit` | dari Topview | Penolakan submit, termasuk `Please subscribe to generate.` (disimpan apa adanya, tanpa coba ulang) | tidak terpotong |
| `mark` | `source-missing`, `bad-source` | Gambar asal hilang atau berubah sebelum unggah | tidak terpotong |
| `mark` | `reference-missing` | Berkas acuan hilang sebelum unggah | tidak terpotong |
| `poll`, `download` | | Pemantauan atau unduh terhenti; "Cek lagi tanpa kredit baru" melanjutkan pesanan yang sama | sudah terpotong |
| `generate` | | Topview melaporkan generate gagal | menurut Topview |
| `mark` | `source-missing`, `not-png`, `bad-result`, `not-square` | Sesudah unduh, hasil tidak bisa ditempel. Hasil disimpan ke `trash/mk_<id>-hasil-ditolak.<ext>`; pesan "Hasil Topview ..." | sudah terpotong |

Layar (`markFailure`): penolakan langganan berjudul "Topview menolak tanda ini: akun belum berlangganan paket." dengan
keterangan bahwa kredit tidak terpotong, tanpa ajakan kirim ulang. Tahap `poll`/`download` bernode menampilkan tombol
"Cek lagi tanpa kredit baru", bukan ajakan kirim ulang. Teks belum ditinjau Uci.

### 13.5 Rekaman versi

Sama dengan bagian 6, dengan perbedaan:

- `model`, `modelName`: model Topview. `taskType: "mark"`. `canvasId`, `nodeId`, `taskId` versi tetap `null` (node
  Topview berisi potongan, bukan gambar gabungan).
- `cost: { estimate, actual }` seperti gambar Topview lain (`actual` dari log kredit, bisa "belum terkonfirmasi").
- `mark.marks[i]` ditambah `engine: "topview"`, `model`, `canvasId`, `nodeId`, `taskId`, `inputNodeIds`, `ms`; `prompt`
  berisi teks yang benar-benar dikirim (dengan shortCode). Tidak ada `threadId`.
- Frame klip: versi hasil tandai (Codex maupun Topview) diunggah ke canvas saat klip dikirim (`clip-plan.mjs` dan
  `placeCodexFrames` kini memeriksa `image.mark` selain `model: "codex"`).

### 13.6 Bukti dan yang belum

- Tes: `test/tandai-topview.test.mjs` (MCP Topview tiruan, tanpa kredit): pratinjau dengan capabilities dan perkiraan
  tanpa unggah atau submit, model yang tidak bisa dipakai, batas acuan dari capabilities, tanpa konfirmasi dan
  `planSha` lama, alur lengkap sampai versi baru dengan 0 piksel berbeda di luar kotak, `Please subscribe to generate.`
  tanpa task dan tanpa potongan kredit, hasil tidak persegi dan JPEG ke `trash/`, `settings.markModel`, dan logika
  layar.
- Alur layar dijalankan di Chrome headless melawan server uji (port 4391, MCP tiruan, data sementara): pilih Topview,
  dialog konfirmasi berisi perkiraan dan saldo, kirim, layar hasil "dibuat ulang oleh Topview (GPT Image 2)".
- needs-verification: belum pernah dengan Topview asli. Belum terbukti: model mana yang benar-benar mengikuti
  instruksi edit potongan dan wajah acuan; format berkas hasil (bila Topview mengirim JPEG atau WebP, hasil ditolak
  `not-png` setelah kredit terpotong, karena `png.mjs` hanya membaca PNG); ukuran hasil `1:1` per model; apakah token
  `<<@shortCode>>` node gambar unggahan diterima seperti kartu aset; dan apakah node unggahan langsung punya shortCode.
  Uji pertama sebaiknya satu tanda dengan model murah sesudah akun berlangganan.
- Node unggahan (potongan dan acuan, 2 sampai 3 per tanda) menumpuk di canvas proyek; belum ada pembersihan.

## 14. Coretan: tanda berupa goresan kuas

Permintaan Ay 29 Nov 2026 (lewat Nisa): menandai dengan coretan tepat di bagian yang diubah (misalnya hanya mata, bibir,
atau rambut sisi kiri), supaya yang berubah hanya area coretan, bukan seluruh kotak. Ditulis Tia. Skema tetap versi 9;
semua yang baru field opsional. Tanda tanpa `mask` berperilaku persis seperti bagian 2 sampai 13.

### 14.1 Bentuk dan batas

```json
{ "imageId": "img_…",
  "marks": [ { "mask": { "strokes": [ { "points": [[150, 120], [175, 118], [200, 122]], "radius": 10 },
                                      { "points": [[175, 118]], "radius": 8, "erase": true } ] },
               "assetId": "as_…", "scope": "face", "instruction": "" } ] }
```

- Titik `[x, y]` adalah piksel gambar asal, bilangan bulat tidak negatif, di dalam gambar. Piksel `(i, j)` tercoret bila
  jaraknya ke ruas goresan (titik berurutan; satu titik berarti lingkaran) tidak lebih dari `radius`. Goresan digambar
  urut; `erase: true` mengosongkan lagi. Bentuk ini dipilih karena kecil, mudah divalidasi, dan bisa digambar ulang sama
  di server (tempel, petunjuk area) dan di layar (SVG). Bitmap mask tidak dipilih: besar, dan butuh aturan ukuran sendiri.
- Tanda membawa `box` **atau** `mask`. Keduanya: 400 "Tanda coretan tidak membawa box: kotaknya dihitung dari coretan."

| Kunci baru `MARK_LIMITS` | Nilai | Arti |
|---|---|---|
| `brushRadiusMin` | 8 | Jari-jari kuas terkecil, px |
| `brushRadiusMax` | 96 | Jari-jari kuas terbesar, px |
| `maskFeather` | 6 | Lebar transisi ke dalam dari tepi coretan, px (sama dengan `featherMin`) |
| `maskStrokesMax` | 100 | Goresan per tanda (kuas dan penghapus) |
| `maskPointsMax` | 4000 | Titik per tanda, semua goresan |

Angka ini usulan Tia 29 Nov, belum diuji dengan Codex atau Topview asli. Layar membuang titik yang lebih dekat dari
seperempat jari-jari ke titik sebelumnya, jadi satu goresan biasa berisi puluhan titik.

**Kotak pelingkup** (`maskBox` di server, `maskBoxFor` di `public/js/tandai.js`, rumus sama): batas semua goresan kuas
(bukan penghapus) `[x0, x1) x [y0, y1)` dijepit ke gambar, `extent = max(x1 - x0, y1 - y0)`,
`side = clamp(extent + 2 * maskFeather, sideRange.min, sideRange.max)`, ruang dibagi rata di kedua sisi lalu digeser
masuk gambar. Kotak selalu memuat semua piksel tercoret. `crop`, skala, dan ukuran kirim tetap bagian 2.

Galat 400 (sebelum Codex, Topview, atau Claude dipanggil):

| Keadaan | Pesan (awal) |
|---|---|
| Bentuk salah, field tidak dikenal, titik bukan bilangan bulat tidak negatif | `Coretan tanda harus berisi strokes: …` |
| `strokes` kosong | `Coretan tanda kosong. Coret dulu bagian yang mau diubah.` |
| Lebih dari `maskStrokesMax` goresan atau `maskPointsMax` titik | `Coretan tanda paling banyak …` |
| Jari-jari di luar batas | `Jari-jari kuas harus bilangan bulat 8 sampai 96 px.` |
| Titik di luar gambar | `Coretan tanda keluar dari gambar.` |
| Hanya penghapus | `Coretan tanda hanya berisi penghapus. …` |
| Lebar coretan di atas `sideRange.max` | `Coretan tanda terlalu lebar: <n> px, paling besar <max> px untuk gambar ini. …` |
| Semua goresan kuas terhapus | `Coretan tanda kosong: semua goresan kuas sudah terhapus. …` |

### 14.2 Tempel

`pasteMark(source, result, box, crop, who, mask)`. Dengan `mask`, piksel di luar coretan berbobot 0 dan **disalin dari
gambar asal tanpa dihitung ulang**, juga yang di dalam kotak. Piksel tercoret berbobot `min(1, d / maskFeather)`, `d`
jarak ke piksel tak tercoret terdekat (chamfer 3-4 dibagi 3; piksel tercoret terluar d = 1). Di luar gambar tidak dihitung
tepi coretan (sama dengan sisi kotak di tepi gambar). `seam` dihitung pada piksel berbobot di antara 0 dan 1. Fungsi tetap
murni. Tanpa `mask` jalannya kode lama: sha256 hasil empat kasus sama dengan `HEAD ff2de6d` (`test/tandai-coretan.test.mjs`).

**Hitungan (BUG-T1, 29 Nov).** Cakupan dihitung per ruas dan per baris: rentang kapsul selebar jari-jari + 1 dihitung
langsung, lalu kedua ujungnya disusutkan dengan uji jarak per piksel yang sama, jadi hasilnya sama persis dengan menguji
tiap piksel (dibandingkan pada 126 kombinasi acak dan tepi). Cakupan disimpan per isi coretan dan kotak (4 terakhir),
jadi pratinjau, kirim, potong, petunjuk area, dan tempel menghitungnya sekali. Jarak ke tepi memakai chamfer dua lintasan
di grid berpinggir. Pada gambar 1672 x 941, coretan terbesar yang sah (100 x 40 titik, r 96): `maskProblem` 1537 ms
menjadi 195 ms (hitungan pertama), langkah berikutnya 25 sampai 78 ms; hash petunjuk area dan hasil tempel sama. Hitungan
tetap sinkron di thread utama (tanpa worker): selama hitungan pertama itu server diam sekitar 0,2 sampai 0,4 detik.

### 14.3 Ke model

- **Kalimat.** `composedPrompt` (karakter maupun objek) mendapat baris kedua:
  `Only the brushed part of attachment 1 may change: the brushed strokes lie from <l>% to <r>% of the width and from <t>% to <b>% of the height of attachment 1[, and attachment <n> shows them in white]. Change only what the strokes cover; everything outside the strokes stays exactly as in attachment 1, also inside the square area.`
  Persen dari batas piksel yang benar-benar tercoret di dalam potongan. Pada cakupan karakter, baris pertama memakai
  "whose face is at the square area" (kotak coretan bisa lebih kecil dari kepala), bukan "whose head is inside".
- **Codex: petunjuk area.** Lampiran terakhir `{ role: "mask", text: "Edit area guide: a black-and-white mask of
  attachment 1 at the same framing, white where the brushed strokes are. It is a guide only, not a picture to draw." }`,
  tanpa `file`. Gambarnya dibuat saat job berjalan (`maskGuide`: potongan 1024 x 1024, putih di piksel tercoret, hitam di
  luar), ditulis ke folder masukan sementara sebagai `area-coretan.png`, dan dibuang bersama folder itu. Paling banyak 4
  dari 5 lampiran. Hitam-putih, bukan potongan bertanda warna, supaya warna tanda tidak ikut tergambar di area yang
  justru ditempel.
- **Topview: hanya kalimat.** Tanpa gambar petunjuk: belum ada bukti model Topview membaca gambar mask sebagai acuan,
  gambar tambahan bisa menaikkan kredit (`inputImageCount`), dan bisa melewati `max` role pada model sempit. Hasilnya tetap
  dibatasi tempel ber-mask: bila model mengubah lebih luas, yang masuk hanya area coretan.
- `references` rekaman Codex memuat `{ role: "mask" }` (tanpa berkas).

### 14.4 Layar

- Kelompok "Cara menandai": Kotak (yang ada) dan Coretan. Mode disimpan di draf (`draft.mode`); pindah mode tidak
  membuang coretan maupun kotak. Mode Kotak mengirim kotak, mode Coretan mengirim coretan.
- Coretan: Kuas dan Penghapus, penggeser "Ukuran kuas" (garis tengah px, bawaan 3% sisi pendek), "Urungkan goresan"
  (riwayat per perubahan, termasuk mengembalikan sesudah Hapus coretan), "Hapus coretan". Lingkaran seukuran kuas
  mengikuti penunjuk (garis putus untuk penghapus). Pointer events untuk mouse, pena, dan sentuh; panggung
  `touch-action: none`.
- Penanda area (diubah 29 Nov sesudah catatan kontras Vinka: isian kuning 45% hanya 1,18:1 di atas putih): tepi berupa
  dua garis kira-kira 1,5 px layar, gelap `--color-matte` menempel di luar coretan lalu terang `--color-text-on-matte`
  di luarnya (filter SVG `feMorphology`, tebal dihitung dari lebar overlay yang tampil). Rasio garis gelap terhadap
  putih 19,95:1, kuning `#F9D630` 13,95:1; garis terang terhadap hitam 15,18:1; untuk latar apa pun salah satunya paling
  sedikit sekitar 3,8:1. Isian arsir kuning `--color-selected-outline` 70% dengan celah, supaya isi gambar tetap terlihat.
- Kotak pelingkup tampil garis tipis bernomor. Kartu tanda menulis "Tanda 1 · coretan" dan kotak kecilnya menampilkan
  coretan. Layar berjalan, bingkai panel, dan layar hasil menampilkan coretan (di layar hasil arsir 30% supaya isi yang
  dinilai tetap terlihat, garis tepi tetap; "Tampilkan garis tanda" menyembunyikannya).
- Keyboard: mode Kotak tetap sepenuhnya jalan keyboard. Mode Coretan menampilkan "Memakai keyboard? Mode Kotak bisa
  dipakai sepenuhnya tanpa mouse." dengan tombol "Pindah ke Kotak". Teks layar tulisan Tia, belum ditinjau Uci.

### 14.5 Rekaman dan Claude

- `job.marks[i].mask` dan `image.mark.marks[i].mask`: coretan utuh (dibatasi `maskStrokesMax` dan `maskPointsMax`),
  supaya hasil bisa ditinjau dan "Tandai lagi bagian ini" membawa coretan yang sama. `feather` = `maskFeather`.
- `POST claude/mark-text` menerima `mask` (galat 400 sama dengan 14.1). Bahan bertambah satu baris aturan dan satu baris
  `Bentuk tanda: coretan kuas, <n> goresan di bagian <letak tiap goresan di kotak> kotak tanda, sebarannya <melebar
  mendatar | memanjang tegak | membulat>, menutupi sekitar <p>% kotak. Kotak tanda ada di <letak> gambar.` Hanya letak
  relatif per sepertiga; Claude diminta tidak menebak bagian wajah atau tubuh dari letak itu. Titik coretan tidak
  dikirim. Tanpa `mask`, bahannya sama dengan sebelumnya.

### 14.6 Bukti dan yang belum

- Tes: `test/tandai-coretan.test.mjs` (murni dan logika layar), `test/tandai-coretan-api.test.mjs` (pratinjau, galat,
  alur Codex tiruan dan Topview tiruan sampai versi baru, `planSha` tanda kotak dengan rumus lama, bahan Claude tiruan),
  e2e `e2e/tests/smoke/tandai-coretan.e2e.ts` dan `e2e/tests/rilis/tandai-coretan-sempit.e2e.ts`.
- needs-verification: belum pernah dengan Codex, Topview, atau Claude asli. Belum terbukti: Codex memakai lampiran
  petunjuk hitam-putih sebagai mask (bukan sebagai gambar yang ikut digambar); model mengikuti kalimat area coretan;
  transisi 6 px tidak terlihat sebagai sambungan pada coretan tipis; tepi dua warna terbaca di gambar Ay (dilihat hanya
  pada gambar sintetis kuning, tangkapan di bukti Tia; belum ditinjau Uci). Coretan dengan jari di layar sentuh belum diuji: runner e2e tidak
  punya masukan sentuh, yang diuji hanya `touch-action: none`.
