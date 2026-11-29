# Kontrak Bar Hitam Sinema

Ditulis Tia, 28 Nov 2026, atas permintaan Ay: hasil generate otomatis diberi bar hitam atas dan bawah supaya bagian
yang terlihat berasio sinema, tanpa mengubah rasio berkasnya.

Skema proyek tetap **versi 9**. Semua yang baru berupa isian opsional; proyek dan gambar tanpa isian itu tetap sah.

## 1. Setelan proyek

| Isian `settings` | Nilai | Tanpa isian |
| --- | --- | --- |
| `cinemaBars` | `true` atau `false` | dianggap `true` |
| `cinemaBarsRatio` | `"2.39:1"`, `"2:1"`, atau `"1.85:1"` | dianggap `"2.39:1"` |

- Bawaan berlaku untuk proyek baru dan proyek lama sekaligus, karena dibaca saat dipakai (`cinemaSettings` di
  `server/plan.mjs`, salinan di `public/js/versi.js`). Tidak ada migrasi dan proyek lama tidak ditulis ulang.
- `PATCH settings` menerima kedua isian. Nilai lain ditolak 400: `Isian "cinemaBars" harus true atau false.` dan
  `Rasio bar sinema harus salah satu dari: 2.39:1, 2:1, 1.85:1.`
- Layar Pengaturan, bagian "Bar hitam sinema": centang "Tempel bar hitam atas dan bawah ke hasil generate" dan pilihan
  "Rasio bagian yang terlihat". Disimpan dengan simpan tertunda yang sama dengan setelan lain.

## 2. Kapan bar berlaku

`cinemaBand(settings, rasioFrame)` mengembalikan pita `{ ratio, band, frame, percent }` atau `null`.

- Bar hanya untuk frame **landscape yang lebih tinggi daripada pita**. Frame tegak atau persegi (9:16, 1:1, 3:4) akan
  tertutup hampir seluruhnya, jadi tidak diberi bar walau centangnya hidup. Ini keputusan Tia supaya bawaan "tercentang"
  tidak merusak proyek berasio tegak.
- `percent`: tebal tiap bar terhadap tinggi frame, satu angka di belakang koma.

| Frame | 2.39:1 | 2:1 | 1.85:1 |
| --- | --- | --- | --- |
| 16:9 | 12,8% | 5,6% | 2% (tepatnya 1,95%) |
| 4:3 | 22,1% | 16,7% | 14% |
| 9:16, 1:1, 3:4, "auto" | tanpa bar | tanpa bar | tanpa bar |

## 3. Kalimat di prompt

Satu kalimat, bahasa Inggris, tanpa kata penguat. Gambar tetap diminta penuh; bar ditempel aplikasi sesudah gambar jadi.

- Panel tunggal (Topview dan Codex), sesudah prompt panel dan sebelum deskripsi aset:
  `Compose for a 2.39:1 cinema crop: the top and bottom 12.8% of the image will be covered by black bars afterwards, so keep every face, eye line, hand action and key prop inside the central horizontal band, and fill the whole image with the scene without drawing the bars.`
- Lembar storyboard (Topview dan Codex), di kepala prompt grid sesudah kalimat bentuk frame:
  `Compose every frame for a 2.39:1 cinema crop: the top and bottom 12.8% of each frame will be covered by black bars afterwards, so keep every face, eye line, hand action and key prop inside the central horizontal band of its frame, and fill the whole frame with the scene without drawing the bars.`
- Tidak bertentangan dengan kalimat bentuk frame (`one landscape 16:9 picture`): frame tetap 16:9, kalimat ini hanya
  mengatur isi di dalamnya.
- Panel Topview memakai rasio yang benar-benar diminta ke model (hasil `resolveParameters`). Panel Codex memakai rasio
  frame; lihat bagian 4 untuk hasil 3:2.
- Kalimat ini ikut dihitung di batas prompt Topview. Pesan batas ditambah
  `Kalimat bar sinema menyumbang <n> karakter; centangnya ada di Pengaturan.`
- Rencana (`generate/preview`) membawa `cinema: { ratio, percent }` bila bar berlaku; tanpa bar isian itu tidak ada.
- Pratinjau "Prompt akhir" di panel (`finalPrompt` di `public/js/aset.js`) menyisipkan kalimat yang sama. Pratinjau itu
  tampil di semua panel, termasuk panel tanpa aset dan proyek tanpa aset (29 Nov 2026).
- Pratinjau dihitung `panelFinalPrompt` (`public/js/aset.js`) dengan urutan `planPanel` dan `planCodexPanel` (29 Nov
  2026, putaran kedua):
  - Panel tunggal Topview: kalimat dari rasio yang diminta ke model, `requestedRatio` (salinan bagian rasio
    `resolveParameters`, task `image_edit` bila ada acuan siap, selain itu `text_to_image`). Contoh: model tanpa 16:9
    dengan default 4:3 mendapat kalimat 22.1%, bukan 12.8%; default 1:1 berarti tanpa kalimat. Panel Codex: rasio frame.
  - Panel bercentang lembar storyboard: prompt grid yang dikirim, dengan kalimat versi lembar di kepalanya
    (`kontrak-sub-adegan.md` bagian 7). Pesan batasnya pesan lembar server ditambah `Kalimat bar sinema menyumbang …`.
    Di lembar kalimat itu disambung dengan satu spasi, jadi angka di pesan (panjang + 2, sama dengan server) lebih satu
    dari sumbangan sebenarnya.

## 4. Bar di berkas (`server/letterbox.mjs`)

Fungsi murni atas piksel, tanpa paket baru (pembaca dan penulis PNG sendiri di `server/png.mjs`).

- Sumber yang sudah berasio frame (selisih paling banyak 2%, mis. 1376 x 768 untuk 16:9): ukuran tidak berubah. Tinggi
  pita `round(lebar / rasio pita)`, sisanya dibagi dua; bila ganjil, bar bawah satu piksel lebih tebal. Baris bar
  dihitamkan pekat (alfa 255 di PNG RGBA), baris pita tidak disentuh.
- Sumber berasio lain: pita tengah selebar gambar diambil, lalu diberi bar sampai kanvasnya berasio frame. Jadi tidak
  ada hasil yang kotak. Contoh untuk frame 16:9 dan pita 2.39:1:
  - potongan lembar persegi 512 x 512 menjadi 512 x 288, pita 512 x 214 dari tengah (58% tinggi gambar asal hilang);
  - hasil 3:2 dari image_gen Codex 1536 x 1024 menjadi 1536 x 864, pita 1536 x 643 (18,6% per sisi terpotong, lebih
    banyak daripada 12,8% yang disebut di prompt);
  - sumber yang lebih lebar daripada pita dipotong kiri dan kanannya, tinggi pita utuh.
- Gambar yang terlalu kecil untuk punya pita dan dua bar setebal paling sedikit 1 px tidak diolah.

## 5. Yang diberi bar

| Hasil | Bar | Berkas asli |
| --- | --- | --- |
| Gambar panel tunggal (Topview, Codex) | ya, setelan proyek saat disimpan | `<id>-asli.<png>` |
| Lembar storyboard hasil generate, termasuk varian | tidak, disimpan apa adanya | tidak perlu |
| Potongan lembar di sub adegan (otomatis, "Pakai lembar ini", tombol potong di Galeri) | ya, setelan proyek saat dipotong, rasio frame panel induk | potongan utuh `<id>-asli.png` |
| Lembar susunan ("Perbarui lembar dari gambar sub") | tidak ditambah; sel memakai gambar sub yang sudah ber-bar | tidak perlu |
| Hasil Tandai | lihat di bawah | lihat di bawah |
| Gambar yang sudah ada sebelum fitur ini | tidak diubah | tidak ada |

Hasil Tandai (`server/mark-result.mjs`):

- Gambar asal ber-bar: baris bar yang sama dihitamkan lagi sesudah tempel, karena kotak tanda bisa menyentuh bar.
  Tidak ada berkas asli, sebab tempelannya dibuat di atas gambar yang sudah ber-bar.
- Gambar asal tanpa bar: mengikuti setelan proyek. Bar ditempel hanya bila ukurannya tidak berubah (gambar asal berasio
  frame), supaya kotak tanda tetap pas; tempelan tanpa bar disimpan sebagai berkas asli. Aturan kontrak-tandai "di luar
  kotak 0 piksel berbeda" berlaku untuk berkas asli itu, bukan untuk berkas ber-bar.
- Gambar asal tanpa bar yang tidak berasio frame (mis. hasil 3:2 lama): tidak diberi bar, bertanda `skipped`.

## 6. Rekaman gambar

| Isian `panel.images[]` | Arti |
| --- | --- |
| `file` | berkas yang ditampilkan dan dipakai di semua tempat; ber-bar bila bar ditempel |
| `unboxedFile` | berkas asli tanpa bar di folder `images/` proyek; hanya ada bila bar ditempel dan aslinya tersedia |
| `cinemaBars: { ratio, top, bottom }` | bar menempel di `file`; `top` dan `bottom` tebal bar dalam piksel |
| `cinemaBars: { ratio, skipped }` | bar seharusnya ditempel tetapi tidak bisa; `skipped` alasannya |
| tanpa `cinemaBars` | bar tidak berlaku (centang mati, frame tegak, lembar, atau gambar lama) |

- `bytes` ukuran `file`.
- Hapus versi, hapus panel, hapus scene, dan "Hapus varian lain" memindah `file` dan `unboxedFile` ke `trash/`.
- "Jadikan aset" menyalin `unboxedFile` bila ada, supaya acuan aset tidak membawa bar hitam ke generate berikutnya.
- Berkas asli dibuka lewat rute gambar yang sama (`/images/<id proyek>/<unboxedFile>`): tautan "Buka berkas tanpa bar" di
  dialog Gambar dan di pulau gambar Galeri.

## 7. Berkas bukan PNG

Topview bisa mengirim JPEG atau WebP. Server hanya punya pembaca PNG, jadi berkas itu **disimpan tanpa bar**:

- rekaman: `cinemaBars: { ratio, skipped: "Berkas JPG tidak bisa diolah di server (hanya PNG)." }`, tanpa `unboxedFile`;
- log proyek (peringatan): `<scene> / <panel>: bar sinema 2.39:1 tidak ditempel ke <berkas>, berkas disimpan apa adanya. <alasan>`;
- layar: keterangan gambar menjadi `· bar sinema 2.39:1 belum menempel di berkas ini`, dan di bawah gambar, dialog Gambar,
  serta Galeri tertulis `Bar sinema 2.39:1 belum menempel di berkas ini. <alasan> Gambarnya disimpan apa adanya.`

PNG yang tidak didukung pembaca (16-bit, berpalet, interlace) dan gambar terlalu kecil diperlakukan sama. Jalur ubah
JPEG ke PNG belum dibuat (putusan Ay 28 Nov 2026).

## 8. Lembar susunan dan `cover`

Sel lembar susunan berasio frame panel induk, dan gambar sub yang ber-bar juga berasio frame, jadi `cover` tidak
memotong apa pun dan bar tetap setebal aslinya. Bila rasionya berbeda (sub punya rasio panel sendiri):

- gambar lebih tinggi daripada sel (gambar 4:3 ber-bar 22,1% di sel 16:9): `cover` memotong atas dan bawah, dan bar
  menipis tepat menjadi 12,8%, karena pita dihitung dari lebar;
- gambar lebih lebar daripada sel (gambar 16:9 di sel 4:3): `cover` memotong kiri dan kanan, tebal bar terhadap tinggi
  tetap 12,8%, jadi bagian terlihat di sel itu tidak lagi 2.39:1;
- bar tidak pernah hilang selama sel lebih tinggi daripada pita. Skala gambar bisa meninggalkan satu baris peralihan di
  tepi bar.

## 9. Layar

- Pengaturan: bagian 1. Keterangan di bawahnya menyebut persen bar untuk rasio default proyek, atau bahwa bar tidak
  ditempel bila rasio default bukan landscape.
- Dialog Generate, per panel: `Bar sinema 2.39:1: hasilnya diberi bar hitam atas dan bawah (masing-masing 12,8% tinggi gambar). Berkas asli tanpa bar tetap disimpan.`
  Untuk lembar: `Bar sinema 2.39:1: lembarnya disimpan apa adanya, potongan tiap frame diberi bar hitam atas dan bawah (masing-masing 12,8% tinggi frame). Potongan asli tanpa bar tetap disimpan.`
- Keterangan gambar di tab Scene dan kartu Galeri: `· bar sinema 2.39:1`.
- Dialog Gambar dan pulau gambar Galeri: baris fakta "Bar sinema" dan tautan "Buka berkas tanpa bar".

## 10. Akibat untuk pemakai lain

- Frame klip dari gambar Codex atau hasil Tandai diunggah dari `file`, jadi ber-bar. Gambar panel buatan Topview
  dipakai lewat node canvas-nya, yang tetap tanpa bar. Belum diputuskan mana yang diinginkan untuk klip.
- Detail wajah yang dipotong dari gambar panel memakai `file` (koordinat potongnya dari gambar yang tampil).
- Rapikan canvas dan biaya tidak membaca isian baru.

## 11. Bukti dan yang belum

- Tes: `test/bar-sinema.test.mjs` (ukuran bar per rasio, piksel hitam penuh, bagian tengah tidak berubah, RGB dan
  RGBA; sumber persegi, 3:2, dan lebih lebar daripada pita; setelan dan bawaan proyek lama; kalimat prompt; alur
  generate panel dan lembar lewat Topview tiruan; JPEG dan WebP; hapus; lembar susunan; hasil Tandai; prompt akhir dan
  pesan batas di panel tanpa aset sama dengan rencana server, Topview dan Codex; prompt akhir lembar storyboard dan
  pesan batasnya sama dengan rencana server di 24 keadaan; kalimat bar dari rasio yang diminta model Topview tiruan yang
  tidak punya 16:9; salinan `sheetGrid`, `sheetLayout`, `sheetPanel`, panel semu `sheetOf`, `CODEX_CANVASES`,
  `ratioValue`, dan bagian rasio `resolveParameters` sama dengan server).
- Belum terbukti: generate asli (tidak ada di putaran ini), ukuran hasil panel tunggal Codex (16:9 atau 3:2), dan apakah
  model benar-benar mengosongkan pita atas dan bawah dari hal penting.
