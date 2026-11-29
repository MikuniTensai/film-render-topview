# Kontrak sub adegan

Permintaan Ay 27 Nov 2026 (lewat Nisa): adegan yang dibuatkan lembar storyboard menjadi induk, frame-frame lembar itu
menjadi sub adegannya, dan tiap sub bisa dibuatkan lembar lagi. Ditulis Tia, 2026-11-27. Pilihan Ay: "Lembar jadi induk"
dan "Ya, dipotong".

Skema proyek tidak naik versi (tetap 9). Semua yang baru field opsional; data lama tanpa field itu terbaca seperti dulu
(dicek dengan salinan dua `project.json` Ay: urutan, nomor, frame lembar, dan isi berkas tidak berubah).

## 1. Model data

- Panel tetap rata di `scene.panels`. Field baru `panel.parentId` (opsional) = id panel induk di scene yang sama.
  Tidak ada field = panel utama.
- Urutan simpan selalu **urutan pohon**: induk, lalu sub-subnya (rekursif), lalu saudara berikutnya. Sesama saudara
  tetap dalam urutan relatifnya. Server menjaganya dengan `treeOrder` (`server/plan.mjs`) di setiap perubahan susunan
  panel: tambah panel, tambah dari Claude, `panel-plan`, dan hapus. Akibatnya pemakai lama yang membaca `scene.panels`
  apa adanya melihat sub tepat sesudah induknya.
- `treeOrder` juga memperbaiki data rusak: `parentId` yang menunjuk panel yang tidak ada atau dirinya sendiri dihapus,
  dan lingkaran induk diputus di panel pertamanya. Proyek versi 9 tidak dinormalisasi saat dimuat (tidak ada data yang
  bisa rusak lewat API); klien (`panelTree`) menganggap induk yang tidak ada sebagai tidak ada.
- Nomor pohon: panel utama `01`, `02`; sub `01.1`, sub dari sub `01.1.2`. Dipakai di slate penampil ("Panel 01.2"),
  tombol pilih panel di layar sempit, DAFTAR SCENE, rencana Perintah ke Claude, dan prompt Claude. Strip Galeri memakai
  nomor scene di depan: `05.2.1`.
  - Keputusan: panel utama tetap bernomor dua digit, bukan huruf (A, A.1) seperti contoh di brief, supaya label
    "Panel 01" yang sudah dipakai di semua layar dan di catatan Claude tidak berubah untuk data Ay. Mengganti ke huruf
    cukup di `panelTree` (`public/js/pohon.js`) dan `panelCode` (`server/plan.mjs`).
- Batas:
  - Kedalaman `SUB_DEPTH_MAX` = 5 tingkat (panel utama tingkat 1). Panel di tingkat 5 tidak bisa punya sub. Alasan:
    indentasi 0,75rem per tingkat masih muat di kolom DAFTAR SCENE, dan rantai konteks ke Claude tetap pendek.
  - Paling banyak `SHEET_FRAMES_MAX` = 9 sub langsung per induk lewat rute sub (bagian 2), karena satu lembar paling
    banyak 9 frame dan tiap frame dipotong ke satu sub. Sejak 27 Nov 2026 adegan tambah dari `panel-plan` (sub sejajar
    sesudah sebuah sub, atau sub baru lewat `parentId`) ikut batas kedalaman dan batas 9 ini, dihitung untuk semua
    tambahan satu rencana sekaligus; melewatinya 400 dan rencana tidak diterapkan. Data lama yang sudah punya lebih dari
    9 sub tetap utuh; sub ke-10 dan seterusnya tidak ikut lembar dan disebut di catatan lembar (aturan lama `over`).

## 2. Rute

| Rute | Isi | Hasil |
| --- | --- | --- |
| `POST scenes/<sid>/panels` `{ parentId }` | satu sub kosong, judul `Sub <n>` | `{ project, panelId }` |
| `POST scenes/<sid>/panels` `{ items, parentId }` | 1 sampai 9 sub dari draf Claude (aturan `items` bagian 11 kontrak-mention-wajah) | `{ project, panelIds }` |
| `POST claude/scene-panels` `{ sceneId, parentId, count }` | draf sub dari Claude (bagian 5) | `{ job }` |
| `POST panels/<pid>/images/<imageId>/crops` | potong lembar induk ke sub yang belum punya potongannya | `{ panelIds }` |

- Tanpa `parentId` semua rute di atas berperilaku seperti dulu.
- `parentId` bukan panel di scene itu: 404. Induk di tingkat 5: 400 "Sub adegan paling dalam 5 tingkat…". Sub sesudah
  ditambah lebih dari 9: 400 "Satu panel paling banyak punya 9 sub adegan…". Satu item salah berarti tidak ada yang dibuat.
- Sub pertama sebuah induk menyalakan `parent.storyboardSheet` (centang lembar storyboard), supaya Generate induk
  langsung membuat lembar dari sub-subnya. Sesudah itu centangnya milik Ay: mematikannya lalu menambah sub tidak
  menyalakannya lagi.
- Sub baru ditaruh sesudah sub terakhir induknya (urutan pohon).
- Judul bawaan panel baru tanpa judul (tombol Tambah panel, `items`, `adds` panel-plan) mengikuti letak akhirnya:
  panel utama ke-n "Panel n" (sub tidak ikut dihitung), sub ke-n dari induknya "Sub n". Judul panel lama tidak diubah,
  juga bila nomornya bergeser.

## 3. Lembar induk

`sheetFrames(scene, panel)` (`server/plan.mjs`) dan `sheetSource` (`public/js/pohon.js`) memakai aturan yang sama:

- Panel yang punya sub: frame = sub langsungnya (cucu tidak ikut). Item rencana dan job membawa
  `storyboard.subs: true`. Aturan lain bagian 10 kontrak-aset tetap: sub tanpa Prompt visual dilewati, paling banyak 9,
  paling sedikit 2 (pesan "Lembar storyboard butuh paling sedikit 2 sub adegan berisi Prompt visual di panel ini…"),
  grid, rasio, acuan gabungan, prompt grid, Topview dan Codex.
- Panel tanpa sub: frame = panel sejajarnya (induk yang sama). Untuk panel utama ini berarti semua panel utama scene,
  yang untuk data tanpa sub sama persis dengan aturan lama (semua panel scene). Centang lama tetap ada dan tetap
  menyalin lembar utuh (bagian 4).
- Lembar tersimpan di induk sebagai versi gambar. Sejak 28 Nov 2026 lembar dari sub menjadi gambar aktif induk bila
  induk belum punya gambar aktif atau gambar aktifnya juga lembar (bagian 11); sebelumnya hanya bila belum punya gambar
  aktif.
- Grid lembar Codex dipilih bersama kanvasnya sejak 28 Nov 2026 (`kontrak-aset.md` 10.9); Topview tetap tabel grid.

## 4. Aturan potong

Sesudah lembar ber-`subs` tersimpan (Topview `download`, Codex `runJob`), `copySheetToFrames` memanggil
`cropSheetImage` (`server/store.mjs`), bukan salinan utuh. Lembar lama (frame dari panel sejajar, tanpa `subs`) tetap
disalin utuh ke panel frame lain seperti kontrak-aset 10.8, karena di sana panel frame adalah adegan yang sudah punya
gambar klip sendiri dan Ay sudah memakai perilaku itu.

- Hanya PNG 8-bit RGB atau RGBA (pembaca `server/png.mjs`, tanpa paket gambar). Codex selalu PNG. Lembar Topview
  JPEG atau WebP tidak dipotong: log `warn` "Lembar storyboard tidak bisa dipotong ke sub adegan: Lembar ini belum bisa
  dipotong. Berkas ini JPEG, bukan PNG." dan tombol Potong di Galeri menjawab 400 dengan pesan yang sama.
- Grid kolom x baris dari `storyboard.columns` dan `rows`. Cara mencari batas (`server/sheet-crop.mjs`):
  1. Piksel putih: kanal tergelap paling sedikit 235, atau alfa di bawah 16. Kolom atau baris gutter: paling sedikit
     90% pikselnya putih.
  2. Tiap batas dalam dicari di sekitar posisi bagi rata, sejauh 25% lebar atau tinggi satu frame. Deretan gutter
     yang tengahnya paling dekat dipakai; frame berakhir di awal gutter dan frame berikutnya mulai sesudahnya.
  3. Tanpa gutter di jendela itu, batasnya posisi bagi rata dan potongan ditandai `approx: true` ("batas kira-kira").
  4. Tepi putih di dalam tiap frame (bingkai luar, sisa gutter) dibuang, paling banyak 15% sisi per ujung, supaya langit
     putih di dalam frame tidak ikut terpotong habis.
  5. Sejak 29 Nov 2026 (`fitCell`, kontrak-aset.md 10.10): kotak tiap frame dipersempit ke rasio frame panel induk
     (`panel.aspectRatio` atau rasio proyek), yaitu persegi panjang berasio itu yang terbesar di dalam kotak langkah 4,
     digeser ke tengah bagian kotak yang bukan baris atau kolom putih. Frame yang mengisi sel 3:2 penuh dipotong rata
     atas bawah ke 16:9; pita putih sisa di satu sisi ikut terbuang. Rasio yang tidak terbaca ("auto") membiarkan
     kotak langkah 4 apa adanya. Berlaku untuk lembar Topview dan Codex, dengan atau tanpa pola grid. Pola grid lembar
     Codex hanya ikut bila masih ada tempat lampiran sesudah semua acuan aset dan detail wajah (kontrak-aset.md 10.10),
     jadi lembar yang acuannya penuh hanya mengandalkan langkah ini.
- Frame ke-n (kiri ke kanan, atas ke bawah) masuk ke `storyboard.panelIds[n]`. Sel kosong di baris terakhir (mis. 5 frame
  di grid 3 x 2) tidak dipakai. Ukuran potongan asli, tanpa skala.
- Rekaman potongan: salinan rekaman lembar tanpa `storyboard` dan `copyOf`, dengan id dan berkas sendiri
  (`img_<baru>.png`), `bytes` potongan, `canvasId`/`nodeId`/`taskId` null, `referenceNodeIds` kosong, `createdAt` baru,
  dan `cropOf: { panelId, imageId, frame, approx, box: { x, y, width, height }, sheetAt }` (`frame` mulai 1; `sheetAt` =
  `createdAt` lembarnya, dicatat sejak 28 Nov 2026 untuk bagian 11).
- Gambar aktif: potongan jadi aktif bila sub belum punya gambar aktif. Sejak 28 Nov 2026 potong otomatis sesudah
  generate juga menggantikan gambar aktif yang berupa potongan (bagian 11); potong manual dari Galeri tidak. Job sub
  tidak disentuh.
- Idempoten: sub yang sudah punya potongan lembar itu atau sudah dihapus dilewati; dicek ulang sesudah menulis berkas.
  Gagal memotong hanya dicatat di log; lembar induk tetap tersimpan dan job tidak gagal.
- Biaya: `projectCost` tidak menghitung rekaman ber-`cropOf`. Detail gambar potongan masih menampilkan biaya lembar
  aslinya (sama dengan salinan `copyOf`).
- Salinan utuh untuk lembar ber-`subs` ditolak: `POST …/sheet-copies` 400 "Lembar ini dari sub adegan: frame-nya dipotong
  ke sub adegan, bukan disalin utuh."
- Lembar yang disusun dari gambar sub (`composedOf`, bagian 10) tidak dipotong dan tidak disalin: `crops` dan
  `sheet-copies` menjawab 400 "Lembar ini disusun dari gambar sub adegan, jadi tidak dipotong atau disalin balik ke panel
  lain."
- Belum terbukti: apakah model benar-benar menggambar gutter putih yang rapi. Lembar tanpa gutter tetap terpotong
  (bagi rata, `approx`), tetapi bisa memotong isi frame bila model tidak membagi rata.

## 5. Draf sub dari Claude

- `POST claude/scene-panels` dengan `parentId`: job jenis sama (`scene-panels`) dengan `job.parentId`. `count` 2 sampai
  sisa tempat (9 dikurangi sub yang sudah ada); sisa 1 berarti `count` 1. Induk tanpa Judul dan Prompt visual: 400.
- Prompt `subPanelsPrompt` (`server/claude-content.mjs`): memecah PANEL INDUK menjadi `count` shot berurutan di momen,
  tempat, dan orang yang sama; variasi shot; aturan token, setelan, dan nama orang sama dengan Tambah adegan
  (`NAMED_PEOPLE_RULE`). Bahan: isian scene, rantai panel di atas induk, aset yang boleh disebut (aset induk dan scene),
  judul dan prompt induk, dan sub yang sudah ada.
- Jawaban dirapikan `scenePanelsFromClaude` (tag tervalidasi, id karangan dibuang). Draf hanya di job; layar
  menampilkan shot bercentang, Ay membuang yang tidak dipakai, lalu "Jadikan <n> sub adegan" memanggil
  `POST scenes/<sid>/panels` dengan `items` dan `parentId`.
- Tambah adegan dengan Claude (tanpa `parentId`) tetap satu tingkat: yang disebut sebagai panel yang dilanjutkan hanya
  panel utama, dan adegan baru menjadi panel utama di akhir scene.

## 6. Hapus

- `DELETE panels/<pid>` menghapus panel beserta semua turunannya dalam satu permintaan; gambar semuanya pindah ke
  `trash/` (termasuk berkas Tandai). Ditolak 400 bila panel atau salah satu turunannya sedang membuat gambar.
- Layar: dialog menyebut jumlah sub dan gambar ("Hapus panel "…" dan 3 sub adegannya?"), induk dan turunannya langsung
  hilang dari layar, dan satu Urungkan mengembalikan semuanya ke urutan pohon. Satu DELETE untuk induk terkirim sesudah
  jeda 10 detik.
- Hapus sub saja tidak menyentuh induk dan saudaranya.

## 7. Layar

- DAFTAR SCENE: baris panel bernomor pohon dengan indentasi 0,75rem per tingkat. Induk punya tombol lipat (ikon caret,
  `icon-button` selebar `--target`) di ujung kanan, `aria-expanded` dan label "Lipat 3 sub adegan Panel 02". Lipatan
  disimpan per sesi layar, tidak di data.
- Tab Scene: pulau "Sub adegan Panel <nomor>" di bawah isian panel: jumlah sub (frame lembar), "Buat sub adegan dengan
  Claude", "Tambah sub adegan kosong". Pulau ini tidak tampil sebagai formulir bila panel di tingkat 5 atau sudah punya
  9 sub (diganti kalimat alasannya). Tombol "Buat sub adegan" (di bawah 1240px) dan rel "Buat sub adegan panel ini"
  membawa fokus ke pulau itu.
- Centang lembar di panel induk berbunyi "Buat lembar storyboard dari sub adegan panel ini".
- "Generate N panel kosong" tidak menghitung sub, karena gambar sub datang dari potongan lembar induk. Sub tetap bisa
  di-generate sendiri dari isiannya.
- Penanda potongan: label "Potongan" di deretan versi, " · potongan frame N lembar induk" (ditambah "(batas kira-kira)")
  di keterangan gambar, baris "Jenis" di Galeri, dan tombol Galeri "Potong lembar ke sub adegan" di lembar induk yang
  belum terpotong ke semua sub.
- Tombol "Perbarui lembar dari gambar sub" di isian panel induk, di bawah tombol Generate (bagian 10).
- Panel bercentang lembar (induk, sub bercentang, atau panel utama): bagian "Prompt akhir" di "Aset di panel ini"
  berjudul "Prompt akhir lembar storyboard" dan menampilkan prompt grid yang dikirim, bukan prompt panel itu (29 Nov
  2026). Dihitung `panelFinalPrompt` dan `sheetPanelOf` (`public/js/aset.js`), salinan `sheetOf`, `sheetGrid`,
  `sheetLayout`, dan `sheetPanel` server dengan frame dari `sheetSource`: Topview memakai tabel grid, Codex memakai
  `sheetLayout` dengan `CODEX_CANVASES` dan daftar acuan bernama di depan. Acuan dan detail wajah dihitung dari gabungan
  aset frame. Lewat 4000 karakter di Topview: hitungan bertanda galat dan pesan "Prompt lembar storyboard <n> karakter,
  batas Topview 4000. …" yang sama dengan rencana server. Daftar aset dan hitungan gambar acuan di atasnya tetap milik
  panel itu sendiri.

## 8. Pemakai `scene.panels` lain

| Pemakai | Keputusan |
| --- | --- |
| Generate Topview dan Codex | Tidak berubah selain sumber frame lembar (bagian 3) dan potong sesudah simpan (bagian 4). Sub di-generate seperti panel biasa. |
| Tandai | Tidak berubah. Potongan PNG bisa ditandai seperti gambar lain. |
| Klip video, frame klip, clip-plan, video.mjs | Tidak berubah: frame menunjuk `panelId` dan `imageId`, jadi sub (termasuk potongannya) bisa jadi frame klip. Potongan beresolusi kecil; ini pilihan Ay di dialog klip. |
| Musik dan waktu scene (`scene-lagu`) | Tidak berubah: hanya menghitung panel dan gambar per scene. |
| Rapikan canvas (`canvas-layout`, `canvas-tidy`) | Tidak berubah: gambar aktif sub (potongan, tanpa node) ikut diunggah sebagai node seperti gambar Codex; tidak ada generate. |
| Galeri | Strip urut pohon dengan nomor `05.2.1`; tombol Potong dan baris Jenis (bagian 7). |
| Biaya | Potongan tidak dihitung sebagai pesanan. |
| Hapus dan Urungkan | Bagian 6. |
| `panel-plan` dan Perintah ke Claude | Cakupan semua panel scene, semua tingkat. Prompt menyebut nomor pohon dan induk ("--- Panel 01.2, id …, sub adegan dari Panel 01 ---") dan aturan pohon. Adegan tambah sesudah sebuah sub menjadi sub sejajarnya; sesudah panel utama atau di akhir scene menjadi panel utama; dengan `place: "sub"` dari Claude (`under` di draf, `parentId` di `panel-plan`) menjadi sub terakhir panel acuan. Urutan dari Claude dikembalikan ke urutan pohon (saudara tetap dalam urutan Claude). Catatan Claude memakai nomor pohon ("Panel 02", sebelumnya "Panel 2"). Perintah membawa panel yang sedang dibuka (`panelId`, kontrak-mention-wajah.md bagian 12): perintah "ini" dari sebuah sub berlaku untuk sub itu, dan tambah tanpa letak ditaruh sesudahnya sebagai sub sejajar. Rencana menampilkan letak tambah dengan nomor pohon ("Sub baru 01.4 di bawah Panel 01, sesudah 01.3"). |
| Seed, ekspor, aset (`assetUsers`), busana | Tidak berubah. |

## 9. Bukti dan yang belum

- Tes: `test/sub-adegan.test.mjs` (pohon dan nomor, data lama, lembar induk, potong PNG sintetis dengan gutter dan tanpa
  gutter, buat sub dari draf, bertingkat 3 dan batas, potong ke sub yang benar, hapus induk dan trash, panel-plan, Claude
  tiruan, Perintah dari panel sub), `test/hapus-urungkan.test.mjs` (hapus induk bertingkat dan satu Urungkan),
  `test/perintah-scene-claude.test.mjs` (nomor pohon di catatan dan prompt, diperbarui sengaja),
  `test/bar-sinema.test.mjs` (prompt akhir lembar di panel induk, sub, dan panel utama sama dengan rencana server,
  Topview dan Codex, termasuk pesan batas).
- Dilihat di Chrome headless (1440 dan 1024px) dengan salinan data Ay: daftar pohon, lipat, pulau sub adegan, fokus.
- Belum terverifikasi: generate asli dan potong lembar asli (Topview atau Codex), lembar Topview berformat JPEG/WebP,
  dan layar 360px.

## 10. Perbarui lembar dari gambar sub

Permintaan Ay 28 Nov 2026 (lewat Nisa): "buat button update saja berdasarkan yang terbaru dan terpilih dari sub". Aliran
bagian 3 dan 4 satu arah (lembar induk dipotong ke sub). Bila gambar sub lalu diganti (generate sub sendiri, Tandai,
memilih versi lain), lembar di induk tetap gambar lama. Tombol ini menyusun lembar induk dari gambar sub yang sekarang,
tanpa generate. Ditulis Tia, 2026-11-28. Skema proyek tetap versi 9: semua yang baru field opsional di rekaman gambar,
dan rekaman gambar tidak dinormalkan saat proyek dimuat.

### 10.1 Rute

`POST panels/<pid>/sub-sheets`, tanpa isi. Tidak memanggil Topview, Codex, atau Claude, dan tidak lewat antrean generate.

- Jawaban 200: `{ imageId, unchanged, frames, empty, over, moved }`. `frames` jumlah sel, `empty` sel tanpa gambar,
  `over` sub sesudah yang ke-9 (tidak ikut, aturan `over` bagian 1), `moved` jumlah sub yang gambar aktifnya dipindah
  (bagian 11.1).
- 400 "Panel ini belum punya sub adegan, jadi tidak ada gambar sub untuk disusun."
- 400 "Belum ada sub adegan yang punya gambar. Generate lembar storyboard atau gambar sub adegannya dulu."
- 400 "Lembar belum bisa disusun. Sub adegan 01.2: Berkas ini JPEG, bukan PNG. … Jadikan versi PNG yang bisa dibaca
  sebagai gambar aktif sub adegan itu, lalu coba lagi." Tiap sub yang bermasalah disebut dengan nomor pohonnya, dalam satu
  pesan: bukan PNG 8-bit RGB atau RGBA (batas pembaca `server/png.mjs`, sama dengan bagian 4), atau "berkas gambarnya
  tidak ada di folder proyek". Berkas diperiksa dari kepalanya sebelum ada yang disusun, jadi tidak ada lembar setengah
  jadi. PNG yang kepalanya sah tetapi isinya rusak ditolak saat dibaca, dengan bentuk pesan yang sama.
- 400 "Gambar sub adegan berubah selagi lembar disusun. Tekan "Perbarui lembar dari gambar sub" lagi." (butir balapan di
  10.3). 404 bila panel tidak ada.

### 10.2 Sumber dan penyusunan

- Sel = sub langsung panel itu, urut pohon, paling banyak `SHEET_FRAMES_MAX` (9). Cucu tidak ikut. Dasarnya gambar, bukan
  Prompt visual: sub tanpa prompt tetapi bergambar tetap ikut (berbeda dari `sheetFrames` bagian 3).
- Gambar tiap sub: "terbaru, kecuali Tandai" (bagian 11.1, putusan Ay 28 Nov 2026 yang menggantikan aturan pertama
  "gambar aktif apa adanya"). Sub yang gambar aktifnya potongan memakai potongan dari lembar terbaru; gambar aktif yang
  bukan potongan (hasil Tandai, generate di sub itu, lembar milik sub itu) dipakai apa adanya; sub tanpa gambar aktif
  memakai versi terbarunya. Berkas hasil Tandai yang dibaca adalah versi utuhnya di `images/`; `marks/` hanya berisi
  potongan dan hasil mentah.
- Sub tanpa gambar: selnya abu terang (`EMPTY_CELL` 208), supaya urutan frame tetap sama dengan nomor sub. Paling sedikit
  satu sub harus bergambar.
- Grid dari `sheetGrid(jumlah sel)`, sama dengan lembar hasil generate; satu sub memakai grid 1 x 1. Sel sisa di baris
  terakhir (mis. 5 sub di grid 3 x 2) putih.
- `server/sheet-compose.mjs` (fungsi murni di atas `png.mjs`, tanpa paket gambar): `cellSize`, `sheetSize`,
  `blankSheet`, `placeFrame`.
  - Rasio sel = rasio gambar panel induk (`panel.aspectRatio`), lain dari itu default proyek. Rasio yang tidak terbaca
    dianggap 16:9.
  - Sisi panjang sel `CELL_LONG` 768 px (16:9 menjadi 768 x 432). Gutter dan tepi luar `GUTTER` 16 px, putih. Lembar
    terbesar (3 x 3 sel 1:1) 2368 x 2368 px, sekitar 17 MB piksel di memori. Berkas sumber dibaca dulu semuanya (masih
    terkompresi), lalu diurai menjadi piksel dan disusun satu per satu.
  - Tiap gambar menutup selnya penuh (cover), jadi semua frame sama besar dan berasio sama dengan sel. Gambar yang
    rasionya berbeda dipotong di tengah: yang lebih sempit dari sel kehilangan tepi atas dan bawah, yang lebih lebar
    kehilangan tepi kiri dan kanan. Bagian sumber yang dipakai dipotong dulu (`cutRect`), baru diskalakan ke ukuran sel.
    Gambar yang serasio dengan sel tidak terpotong. Piksel transparan gambar RGBA dicampur ke putih. Lembar selalu PNG
    RGB.
  - Kenapa cover: permintaan Ay 28 November 2026 sesudah melihat hasil pertama ("buat semua frame sama besar dan juga
    seharusnya hasilnya bukan kotak ya tapi landscape per-scene"). Versi pertama memakai contain (gambar utuh di tengah,
    sisa sel putih); potongan lembar Codex berasio sekitar 1,52:1 jadi berpita putih kiri kanan di sel 16:9 dan tampak
    lebih kecil daripada gambar 16:9 di sebelahnya.
  - Cara menaruh ini bernama `SHEET_FIT` ("cover") dan dicatat di rekaman sebagai `composedFit` (bagian 10.3).
  - Skala memakai `resize` milik Tandai (`server/mark-image.mjs`, Catmull-Rom, jangkauan penyaring melebar saat
    memperkecil), bukan penyaring baru.
  - Tanpa nomor frame: server tidak punya perender huruf.
- Waktu (diukur 28 Nov 2026 di PC Ay dengan gambar sintetis gradien berderau): 9 sumber 1672 x 941 sekitar 1,4 detik,
  9 sumber 2048 x 1152 RGBA sekitar 2,4 detik, 9 sumber 2048 x 2048 ke lembar terbesar sekitar 3,1 detik. Pekerjaan
  berjalan di proses server dengan jeda giliran sesudah tiap gambar; menulis lembar (paling lama sekitar 0,8 detik) tidak
  terbagi.

### 10.3 Rekaman dan aturan

- Rekaman di `panel.images` induk: `model` null, `modelName` "Tanpa model", `taskType` "compose", `prompt` "",
  `parameters.aspectRatio` berisi ukuran lembar ("2368:912", dipakai keterangan gambar dan ukuran kartu canvas),
  `assetIds` dan `outfitIds` gabungan dari gambar sumber, `canvasId`/`nodeId`/`taskId` null, `referenceNodeIds` kosong,
  `cost: { quota: "none", estimate: null, actual: null }`, `storyboard: { panelIds, frames, columns, rows, subs: true }`
  (`panelIds` semua sub yang jadi sel, termasuk yang selnya kosong),
  `composedOf: [{ panelId, imageId } | null, …]` satu isi per sel (`null` = sel kosong), dan `composedFit: "cover"`
  (cara gambar ditaruh di sel).
- Gambar aktif: lembar susunan **menjadi gambar aktif** panel induk, apa pun gambar aktifnya sebelumnya, karena tujuan
  tombol ini membuat panel induk menampilkan yang terbaru. Gambar yang mengisi tiap sel sekaligus dijadikan gambar aktif
  sub-nya (bagian 11.1). Job panel tidak disentuh.
- Idempoten: bila lembar susunan terbaru di induk memakai `composedOf` yang persis sama (panel, gambar, urutan),
  ukuran lembar yang sama, dan `composedFit` yang sama, tidak ada versi baru. Lembar itu dijadikan gambar aktif bila
  belum, dan jawabannya `unchanged: true`. Mengganti rasio panel induk mengubah ukuran lembar, jadi membuat versi baru.
  Lembar susunan tanpa `composedFit` (dibuat installer 28 Nov 2026 15:29, yang masih contain) tidak pernah dianggap
  sama: tombol selalu menyusunnya ulang sebagai versi baru, dan versi lamanya tetap ada di deretan versi.
- Balapan: sumber dicek ulang sesudah berkas lembar ditulis. Bila sub dihapus atau gambar aktifnya berganti selama itu,
  berkas dipindah ke `trash/` dan jawabannya 400 (tidak ada lembar basi). Bila permintaan lain sudah menyusun lembar yang
  sama, berkas kedua dipindah ke `trash/` dan jawabannya `unchanged: true` dengan lembar yang pertama.
- Tidak dipotong balik (bagian 4): `cropSheetImage` dan `copySheetImage` menolak, `copySheetToFrames` hanya dipanggil
  antrean untuk lembar hasil generate, dan Galeri tidak menawarkan "Potong lembar ke sub adegan" maupun "Pasang lembar di
  panel frame lain".
- Biaya nol: `projectCost` (`public/js/biaya.js`, satu-satunya penghitung; server tidak punya) tidak menghitung rekaman
  ber-`composedOf`, dan detail gambar menulis "Tanpa biaya: disusun dari gambar sub adegan, tanpa generate".

### 10.4 Layar

- `SheetRefresh` di `PanelFields` (`public/js/scene-view.js`), tepat di bawah tombol Generate. Hanya tampil bila panel
  punya sub langsung.
- Tombol "Perbarui lembar dari gambar sub", kelas `button` biasa. Selama proses: mati, berlabel "Menyusun lembar…".
- Keterangan: "Menyusun gambar tiap sub adegan ke satu lembar baru, tanpa generate. Sub yang masih memakai potongan lama
  dipindah ke potongan lembar terbaru; hasil Tandai atau gambar yang dibuat di sub itu sendiri tetap dipakai. Tiap gambar
  mengisi satu frame penuh, jadi tepi gambar yang rasionya berbeda ikut terpotong. Tidak memakai kredit Topview atau
  jatah Codex. Hasilnya jadi gambar aktif panel ini." Bila sebagian sub belum bergambar, sebelum kalimat kredit ditambah
  "<n> dari <m> sub adegan belum punya gambar, selnya dibiarkan kosong."
- Belum ada sub yang bergambar: tombol mati dan keterangannya "Belum bisa dipakai: belum ada sub adegan yang punya
  gambar. Generate lembar storyboard atau gambar sub adegannya dulu, lalu lembar bisa disusun dari gambar itu tanpa
  generate."
- Pesan (`subSheetNotice`, `public/js/pohon.js`): berhasil "Lembar Panel 01 diperbarui dari gambar 5 sub adegan. 1 sel
  kosong karena sub adegannya belum punya gambar."; tidak berubah "Lembar Panel 01 sudah memakai gambar sub adegan yang
  sekarang. Tidak ada versi baru."; gagal = pesan server. Bila `moved` lebih dari 0, kedua pesan ditambah "Gambar aktif
  <n> sub adegan dipindah ke yang terbaru."
- Penanda: tag versi "Lembar" tetap; keterangan gambar " · lembar storyboard 6 frame, disusun dari gambar sub adegan";
  baris "Jenis" di Galeri "Lembar storyboard, 6 frame (3 x 2), disusun dari gambar sub adegan tanpa generate". Rekaman
  tanpa prompt tidak menampilkan "Lihat prompt yang dikirim" di Galeri dan dialog gambar.
- Rasio panel yang baru diganti dikirim dulu (`flushSaves`) sebelum permintaan susun.

### 10.5 Akibat untuk pemakai lain

| Pemakai | Akibat |
| --- | --- |
| Pemilih frame klip | Menawarkan gambar aktif tiap panel, jadi induk tampil sebagai lembar sesudah tombol ini dipakai. Klip yang sudah menunjuk gambar tertentu tidak berubah. |
| Pratinjau klip (`clip-plan`) | Lembar susunan tanpa node canvas ditahan dengan pesan lama "tidak dibuat di canvas proyek ini…", sama dengan potongan atau salinan dari lembar Topview. Yang diunggah saat klip dikirim hanya gambar Codex dan hasil Tandai. |
| Rapikan canvas | Gambar aktif tanpa node diunggah sebagai node (aturan lama), jadi lembar susunan ikut diunggah dan gambar aktif lama induk masuk arsip. Tanpa generate. |
| Tandai | Lembar susunan PNG bisa ditandai seperti gambar lain; hasilnya versi biasa, bukan lembar. |
| Hapus | Menghapus lembar susunan memindah berkasnya ke `trash/`; tombol lalu membuat lembar baru. |

### 10.6 Bukti dan yang belum

- Tes: `test/lembar-susun.test.mjs` (fungsi susun dengan PNG sintetis: ukuran, gutter, urutan sel, sel kosong, cover
  dengan sumber lebih sempit, lebih lebar, dan serasio, tanpa piksel putih di sel terisi, sel tegak dan persegi; lewat
  HTTP: sumber gambar aktif, cadangan versi terbaru, sub tanpa gambar, penolakan, idempoten, lembar lama tanpa
  `composedFit` disusun ulang, gambar aktif induk, tidak dipotong balik, biaya, balapan).
- Dilihat di Chrome headless 1440, 390, dan 360px dengan proyek buatan di folder data sementara: letak, label, keadaan
  memuat, berhasil, tidak berubah, gagal, mati, fokus keyboard, target sentuh 44px, tanpa overflow mendatar.
- Belum terverifikasi: gambar asli Ay (ukuran dan format hasil Topview atau Codex yang sebenarnya), WebView2 di jendela
  NiteMovie, dan pembaca layar.
- Batas yang diketahui: sub yang baru dihapus di layar tetapi DELETE-nya belum terkirim (jeda Urungkan 10 detik) masih
  ikut disusun server; tekan tombol lagi sesudah jeda itu.

## 11. Sumber "terbaru, kecuali Tandai" dan gambar aktif sesudah generate

Putusan Ay 28 Nov 2026 lewat pertanyaan langsung (dicatat Nisa). Latar dari data Ay yang dibaca Nisa: lembar baru
digenerate untuk Panel 01 sampai 03 dan potongannya masuk ke sub sebagai versi baru, tetapi semua sub Panel 01 dan 02
masih aktif di versi 1 (potongan 27 Nov, lembar sumbernya sudah dihapus dari induk). Tombol susun mengikuti gambar
aktif, jadi lembar induk keluar dengan gambar paling lama. Sub 04.3 aktif di hasil Tandai dan harus tetap terpakai.
Ditulis Tia, 2026-11-28. Skema proyek tetap versi 9.

### 11.1 Tombol "Perbarui lembar dari gambar sub" (`composeSubSheet`)

Per sub langsung:

| Gambar aktif sub | Yang dipakai di lembar | Gambar aktif sub sesudahnya |
| --- | --- | --- |
| Potongan (`cropOf`) | Potongan dari lembar yang paling baru digenerate | Dipindah ke potongan itu |
| Bukan potongan: hasil Tandai, generate di sub itu, lembar milik sub itu, lainnya | Gambar aktif itu | Tidak diubah |
| Tidak ada, tetapi sub punya gambar | Versi terbarunya | Versi itu |
| Sub tanpa gambar | Sel kosong | Tetap kosong |

- "Lembar yang paling baru digenerate" (`newestCrop` di `server/store.mjs`) dinilai dari waktu lembarnya, bukan waktu
  potong:
  1. `cropOf.sheetAt`, yaitu `createdAt` lembar yang dicatat di tiap potongan sejak 28 Nov 2026.
  2. Potongan lama tanpa catatan itu: `createdAt` lembarnya, dicari di panel induk lewat `cropOf.panelId` dan
     `cropOf.imageId`, selama lembar itu masih ada.
  3. Lembar yang sudah dihapus dan tidak tercatat waktunya dianggap paling lama.
  4. Yang sama kuat: versi yang letaknya lebih belakang di sub.
- Kenapa bukan `createdAt` potongan: potong manual dari Galeri atas lembar lama membuat potongan yang lebih baru daripada
  potongan lembar terbaru. Kenapa `sheetAt` dicatat: sesudah lembar dihapus dari induk, waktunya tidak bisa dicari lagi.
- Batas yang diketahui: potongan buatan sebelum 28 Nov 2026 tidak punya `sheetAt`. Bila dua lembar lama sama-sama sudah
  dihapus, urutannya jatuh ke butir 4 (letak di sub), yang bisa keliru bila lembar yang lebih lama dipotong manual
  belakangan. Potongan baru tidak punya batas ini.
- Gambar aktif sub dipindah hanya bila lembarnya berhasil disusun atau sudah sama (`unchanged`); permintaan yang ditolak
  tidak mengubah apa pun. Jawaban rute membawa `moved`, pesan di layar menyebutnya, dan log mencatatnya. Tekan lagi
  tanpa perubahan: `unchanged: true`, `moved: 0`.

### 11.2 Sesudah Generate lembar ber-`subs` (jalur `copySheetToFrames`, Topview dan Codex)

- Potongan baru jadi gambar aktif sub bila sub belum punya gambar aktif atau gambar aktifnya juga potongan. Gambar aktif
  yang bukan potongan tidak diganti; potongannya tetap masuk sebagai versi.
  (`cropSheetImage(…, { replaceCrops: true })`.)
- Lembar baru jadi gambar aktif panel induk bila induk belum punya gambar aktif atau gambar aktifnya juga lembar
  (`storyboard`, termasuk lembar susunan). Gambar aktif induk yang bukan lembar (frame klip) tidak diganti.
  (`sheetActivates` di `server/store.mjs`, dipakai `generate.mjs` dan `codex-image.mjs`.)
- Hanya untuk lembar ber-`subs`. Lembar lama (frame dari panel sejajar, disalin utuh) tetap aturan lama kontrak-aset
  10.3 dan 10.8.
- Potong manual dari Galeri ("Potong lembar ke sub adegan", rute `crops`) tidak menggantikan gambar aktif, supaya lembar
  lama yang dipotong belakangan tidak menimpa potongan yang lebih baru. Aturan lama untuk sub yang belum punya gambar
  aktif tetap: potongan itu jadi gambar aktifnya.
- Log `codex-image.mjs` "Gambar aktif panel tidak berubah." sekarang hanya ditulis bila memang tidak berubah
  (sebelumnya juga tertulis saat lembar pertama jadi gambar aktif).

### 11.3 Layar

- Keterangan centang lembar di panel bersub: "… Hasilnya versi baru di panel ini, dan jadi gambar aktif bila panel ini
  belum punya gambar aktif atau gambar aktifnya juga lembar. Sesudah jadi, tiap frame dipotong menjadi gambar sub
  adegannya; potongan itu jadi gambar aktif sub, kecuali sub yang sedang memakai hasil Tandai atau gambar yang dibuat di
  sub itu sendiri." Panel tanpa sub tetap "… sebagai acuan; gambar aktif yang sudah ada tidak diganti."
- Dialog Generate untuk lembar dari sub: "Lembar storyboard dari <n> sub adegan, satu gambar grid <k> kolom x <b> baris.
  Disimpan sebagai versi di panel ini, lalu tiap frame dipotong menjadi gambar sub adegannya. Lembar jadi gambar aktif
  bila panel ini belum punya gambar aktif atau gambar aktifnya juga lembar."
- Keterangan dan pesan tombol susun: bagian 10.4.

### 11.4 Bukti dan yang belum

- Tes: `test/lembar-susun.test.mjs` (sub aktif di potongan lama dengan lembar sumber sudah dihapus; lembar lama dipotong
  belakangan; kedua lembar dihapus; hasil Tandai dan gambar buatan sub tetap; potong otomatis menggantikan potongan;
  `sheetActivates`), `test/lembar-storyboard.test.mjs` (alur penuh lewat antrean generate dengan Topview tiruan: empat
  lembar berurutan, gambar buatan sub, gambar biasa induk, potong manual lembar lama, lalu tombol susun).
- Dilihat di Chrome headless dengan data buatan yang meniru keadaan di atas: lima sub pindah dari versi 1 ke versi 2,
  sub berhasil Tandai tetap, pesan menyebut "Gambar aktif 5 sub adegan dipindah ke yang terbaru."
- Belum terverifikasi: data asli Ay (tidak dibuka), jalur Codex sungguhan (aturan gambar aktifnya memakai fungsi yang
  sama dengan Topview, diuji lewat Topview tiruan dan lewat Codex tiruan untuk lembar tanpa sub).

## 12. Hapus versi yang sedang tampil (28 Nov 2026)

Permintaan Ay: membuang hasil generate yang tidak dipakai langsung dari penampil panel.

- Tombol **"Hapus versi ini"** (`button button-danger`) di sebelah tombol "Tandai bagian" di tab Scene. Yang dihapus
  gambar aktif panel, lewat rute lama `DELETE panels/<pid>/images/<iid>`: berkasnya dipindah ke `trash/` proyek, bersama
  potongan dan hasil mentah Tandai-nya (`marks/`) dan berkas asli tanpa bar (`unboxedFile`, kontrak-bar-sinema.md).
- Tombol tidak tampil bila panel belum punya gambar aktif, dan mati selama panel membuat gambar (job antre atau
  berjalan, termasuk job Tandai). Job gagal tidak mengunci.
- Selagi hasil Tandai menunggu keputusan ("Lihat hasil"), tombol tidak tampil: bila gambar aktif dihapus di keadaan itu,
  versi terakhir di daftar menjadi gambar aktif (`deleteImage`), dan itu biasanya hasil Tandai yang belum diputuskan,
  jadi hasil itu terpakai tanpa keputusan Ay. Hapus
  tetap bisa lewat dialog Gambar atau Galeri.
- Selalu lewat dialog konfirmasi. Judul "Hapus gambar ini?", tombol "Hapus gambar", isi dari `deleteImageBody`
  (`public/js/versi.js`), dipakai juga oleh tombol Hapus di dialog Gambar dan di Galeri:
  `<Jenis> ini (versi <n>) dikeluarkan dari panel. Berkasnya dipindah ke folder trash proyek, jadi masih bisa diambil lagi secara manual.`
  Jenis: "Gambar panel", "Hasil Tandai", "Potongan lembar", "Lembar storyboard", "Varian lembar storyboard", "Lembar
  susunan". Sambungannya:
  - hasil Tandai: "Potongan dan hasil mentah Tandai-nya ikut dipindah."
  - lembar dari sub adegan: "Potongannya di sub adegan tidak ikut terhapus."
  - lembar susunan: "Gambar sub adegan tidak berubah."
  - bila yang dihapus gambar aktif: "Versi terakhir yang tersisa menjadi gambar aktif panel ini." atau "Panel ini jadi
    tanpa gambar."
- **Tanpa Urungkan**, hanya konfirmasi. Pola Urungkan 10 detik (scene, panel, klip) menyembunyikan barang di layar lalu
  menunggu `DELETE` yang menjawab `{ project }`. Untuk gambar pola itu tidak cocok tanpa perubahan besar: rute hapus
  gambar hanya menjawab `ok`, event `panel` dari server mengganti seluruh `panel.images` sehingga gambar yang
  disembunyikan muncul lagi begitu ada job lain di panel itu, dan pilihan gambar aktif pengganti harus ditiru di klien.
  Berkasnya tetap di `trash/`, jadi salah hapus masih bisa dipulihkan secara manual.

Tes: `test/hapus-versi.test.mjs` (teks per jenis, keadaan tombol, `DELETE` langsung terkirim tanpa jeda),
`test/bar-sinema.test.mjs` dan `test/varian-lembar.test.mjs` (berkas pindah ke `trash/` lewat server sungguhan).

## 13. Varian lembar storyboard (28 Nov 2026)

Permintaan Ay: membuat beberapa lembar sekaligus dari prompt yang sama, lalu memilih satu. Sejak 29 Nov 2026 varian 2
dan seterusnya diberi arahan variasi (bagian 13.2), karena varian berprompt sama keluar hampir identik.

### 13.1 Rute

| Rute | Badan | Jawaban |
| --- | --- | --- |
| `POST generate/preview` | `{ panelIds, withoutReferences?, variants? }` | rencana; `items[0].variants` bila lebih dari 1, `total` = jumlah varian x biaya satu gambar |
| `POST generate` | sama | `{ queued: 1, variants: <n> }` |
| `POST panels/<pid>/images/<iid>/use` | tanpa badan | `{ panelIds, problem }` |
| `DELETE panels/<pid>/images/<iid>/other-variants` | tanpa badan | `{ deleted }` |
| `POST panels/<pid>/cancel` | tanpa badan | `ok`; juga membatalkan sisa varian |

- `variants`: bilangan bulat **1 sampai 12** (`VARIANTS_MAX`). Tanpa isian atau 1: generate seperti sebelumnya, tidak
  ada yang berubah. Selain itu 400 `Jumlah varian harus bilangan bulat 1 sampai 12.`; penjaga yang sama ada di
  `checkVariantCount` dan `startVariants` (`server/store.mjs`).
- Lebih dari 1 hanya untuk **satu** panel bercentang lembar storyboard yang frame-nya dari sub adegan. Selain itu 400:
  `Varian hanya untuk satu lembar storyboard sekali kirim.` atau `Varian hanya untuk lembar storyboard dari sub adegan: centang lembar storyboard di panel yang punya sub adegan.`
  Lembar lama (frame dari panel sejajar) tidak punya sub untuk dipotong, jadi tidak ikut.
- Mode konfirmasi tiap kirim tetap: tidak ada yang dikirim tanpa `POST generate` dari dialog.

### 13.2 Antrean

- N varian = N job dengan parameter dan acuan yang **sama persis**. Prompt (laporan Ay 29 Nov 2026: di proyek Goal
  Setting varian 1 dan 2 Codex keluar dengan sudut kamera, pose, dan cahaya yang hampir sama, karena prompt lembar
  menulis Shot, lensa, Depth, dan Light per frame dan Codex tidak punya seed):
  - Varian 1 memakai prompt lembar apa adanya, sama persis dengan generate tunggal.
  - Varian `i` (2 sampai 12) memakai `variantPrompt(prompt, i)` (`server/store.mjs`): satu paragraf arahan di **paling
    depan**, lalu baris kosong, lalu prompt lembar yang tidak diubah sedikit pun (daftar acuan Codex, grid, bar sinema,
    baris frame, gaya, deskripsi aset):
    `Alternate take <i> of this image: <arahan> Keep each frame's story beat, action, characters, faces, wardrobe, color grade, frame grid, and letterbox bars as described below. Where this direction conflicts with a frame's shot, lens, depth, framing, pose, or light notes below, follow this direction.`
  - Kenapa di depan: kalimat pertama yang dibaca model, dan kalimat terakhirnya menyatakan arahan ini menang atas catatan
    shot per frame di bawahnya. Bila ditaruh di akhir, ia kalah oleh sepuluh ribu karakter arahan frame yang rinci.
    Prompt lembar di belakangnya tetap utuh, jadi varian 1 dan bagian lain bisa dibandingkan byte per byte.
  - Arahan (`VARIATIONS`, label Indonesia disalin di `public/js/versi.js` `VARIATION_LABELS`):

    | Varian | Label | Arahan |
    | --- | --- | --- |
    | 2 | Kamera dari sisi berlawanan | Move the camera to the opposite side of the action in every frame, so each subject is seen from its other side. |
    | 3 | Ukuran shot dan lensa ditukar | Swap the shot size in every frame: a wide frame becomes a close-up, a close frame becomes a wide shot, each with a different lens. |
    | 4 | Blocking, pose, dan ekspresi baru | Restage every frame with new blocking: different body positions, poses, gestures, and facial expressions for the same action. |
    | 5 | Aksen cahaya lain | Relight every frame within the same color grade: a different key light direction and a new accent, such as a rim light or a practical lamp in the set. |
    | 6 | Kamera rendah, lensa lebar | Put the camera low and looking up in every frame, with a wider lens than written. |
    | 7 | Kamera tinggi atau dari atas | Put the camera high and looking down, or straight overhead, in every frame, with a longer lens than written. |
    | 8 | Lewat foreground, lensa panjang | Shoot every frame through something in the foreground (a shoulder, a prop, glass) with a long lens and shallow depth of field. |
    | 9 | Komposisi tidak di tengah, arah hadap lain | Place every subject off-center with more empty space, and turn each subject to face a different direction with a different expression. |
    | 10 | Sisi kamera lain, shot lebih rapat, ekspresi lain | Move the camera to another side, frame every shot tighter, and give each character a different facial expression. |
    | 11 | Shot lebih lebar, kamera rendah, cahaya dari sisi lain | Frame every shot wider, put the camera low, and bring the accent light from the other side of the frame. |
    | 12 | Sudut tinggi, pose baru, cahaya dari belakang | Use a high angle, new poses and blocking, and a backlight or partial silhouette accent within the same grade in every frame. |

  - Arahan menambah 371 sampai 440 karakter. Topview: tiap varian dicek terhadap batas 4000 di pratinjau dan di kirim
    (`variantPromptProblem`, `server/generate.mjs`). Varian yang lewat batas menahan rencana dengan pesan
    `Dengan arahan variasi, prompt varian <daftar> lewat batas Topview 4000 karakter (terpanjang <n>, prompt lembar <m>). Kurangi jumlah varian menjadi paling banyak <k>, atau pendekkan Prompt visual sub adegan sebanyak <n - 4000> karakter.`
    Codex tidak punya batas itu.
  - Prompt yang tersimpan di job dan di gambar adalah prompt varian itu, jadi tiap varian bisa ditelusuri.
  - `job.variant.directed: true` menandai kelompok berarahan. Kelompok dari versi sebelumnya (tanpa `directed`) yang masih
    berjalan sesudah aplikasi diperbarui tetap berprompt sama sampai habis.
- Panel hanya punya satu `job`, jadi varian dikerjakan **satu per satu** di kedua mesin: job varian berikutnya baru
  masuk antrean sesudah hasil sebelumnya tersimpan. Codex memang hanya menjalankan satu proses untuk semua proyek;
  Topview mengirim satu pesanan varian pada satu waktu (pesanan panel lain tetap bisa berjalan bersamaan sampai 3).
- Perkiraan di dialog: Codex `N job, 108 sampai 135 detik per job` (angka dari log lembar Codex Ay 28 Nov, tertulis di
  `CODEX_SHEET_SECONDS`), jadi 12 varian kira-kira 21,6 sampai 27 menit dan memakai jatah Codex 12 kali. Topview:
  `N x biaya satu gambar`; lama per gambar belum pernah diukur.
- Perkiraan itu hanya benar bila Codex tidak punya job lain. Varian beberapa lembar yang berjalan bersamaan dikerjakan
  **bergiliran**: sesudah satu varian tersimpan, varian berikutnya masuk ke ujung antrean, di belakang job lembar lain.
  Contoh dari log Ay 29 Nov: 6 varian di 5 lembar dikerjakan L1v1, L2v1, …, L5v1, L1v2, dan seterusnya, jadi sesudah 15
  menit baru 7 yang jadi. Sejak 29 Nov dialog menghitung job Codex lain di proyek ini, termasuk sisa varian yang belum
  masuk antrean (`codexLanes`, `codexTurns`, `codexWaitText` di `public/js/antrean.js`, kontrak-antrean.md bagian 5).
  Bila ada, kalimat waktu di atas dibuang dari ringkasan `role="status"` dan kalimat antrean tampil di baris sendiri di
  bawahnya (`#gen-varian-antrean`, `data-testid="varian-antrean"`, ikut `aria-describedby` pilihan jumlah) di luar
  wilayah live, karena kalimat itu berubah tiap job Codex lain maju dan akan dibacakan ulang tiap kali. Ringkasan hanya
  berubah saat jumlah varian diganti atau saat Codex jadi kosong. Contoh lembar kelima x 6 varian sesudah 4 lembar lain masuk:
  ringkasan `6 varian berarti 6 job Codex, dikerjakan satu per satu karena antrean Codex hanya menjalankan satu proses. Memakai jatah Codex 6 kali. Varian tidak dipotong …`,
  lalu `Codex masih punya 24 job lain dari 4 lembar, termasuk 20 varian yang belum masuk antrean. Varian ini dikerjakan bergiliran dengan job itu, satu job tiap giliran, jadi varian terakhirnya kira-kira selesai dalam 54 sampai 67,5 menit (108 sampai 135 detik per lembar, menurut log lembar Codex 28 Nov).`
  Dengan 1 varian kalimat antrean yang sama tampil di bawah "Satu lembar, seperti biasa: …" ("Lembar ini … jadi lembarnya …"). Dialog
  Generate Codex yang bukan lembar bervarian menampilkannya sebagai paragraf sendiri (`data-testid="codex-antrean"`,
  "Panel ini" atau "Kiriman ini"). Ada jalur selain lembar: jumlah tetap disebut, waktu tidak, karena belum pernah
  diukur. Tanpa job Codex lain semua kalimat sama seperti sebelumnya. Topview tidak diubah.
- `job.variant = { batchId, index, total, directed }`. `panel.variants = { batchId, total, done: [index], failed: [{ index, error }], cancelled? }`
  mencatat kelompok terakhir; ikut dikirim di event `panel`.
- Gagal:
  - Topview melaporkan generate gagal (`stage: generate`): dicatat di `failed`, varian berikutnya jalan, panel tidak
    ditinggali job gagal.
  - Gagal kirim (`submit`) berlaku untuk semua varian, dan gagal pantau atau unduh (`poll`, `download`) masih bisa
    dilanjutkan dengan "Cek lagi tanpa kredit baru": kelompok berhenti dengan job gagal seperti biasa. Melanjutkan job
    itu juga melanjutkan kelompoknya.
  - Codex: `timeout`, `no-image`, `failed` dicatat dan dilewati; `not-installed`, `not-logged-in`, `usage-limit`
    menghentikan kelompok dengan job gagal.
- Batal (`cancel`): `panel.variants.cancelled = true`, varian yang belum berjalan tidak dijalankan. Varian yang antre
  dibuang; proses Codex yang berjalan dihentikan; pesanan Topview yang sudah terkirim tetap diselesaikan dan hasilnya
  disimpan.
- Aplikasi ditutup di tengah kelompok: job antre dibuang saat mulai lagi (aturan lama), jadi sisa varian tampil "Tidak
  dijalankan". Pesanan Topview yang sedang berjalan dilanjutkan dan kelompoknya ikut lanjut.

### 13.3 Hasil

- Tiap varian disimpan sebagai versi lembar di panel induk dengan `variantOf: { batchId, index, total, directed }` dan
  `prompt` = prompt varian itu.
- Varian **tidak** dipotong ke sub adegan dan **tidak** menjadi gambar aktif induk maupun sub, juga bila induk belum
  punya gambar aktif. Lembarnya disimpan apa adanya (tanpa bar sinema).
- **"Pakai lembar ini"** (`use`): varian itu menjadi gambar aktif induk, `variantOf.usedAt` dicatat, lalu dipotong ke sub
  adegan dengan aturan potong otomatis bagian 11.2: potongannya jadi gambar aktif sub kecuali sub yang gambar aktifnya
  hasil Tandai atau gambar buatannya sendiri. Potongan varian itu yang sudah ada dipakai lagi, tidak dipotong ulang.
  `cropOf.sheetAt` potongannya diisi `usedAt`, supaya "Perbarui lembar dari gambar sub" menganggap potongan varian
  terpilih yang paling baru. Lembar yang tidak bisa dipotong (bukan PNG) tetap menjadi gambar aktif dan alasannya
  dikembalikan di `problem`. Boleh dipakai selagi kelompoknya masih berjalan.
- **"Hapus varian lain"** (`other-variants`): varian lain di kelompok yang sama dipindah ke `trash/`. Potongannya di sub
  tidak ikut. Ditolak selama kelompoknya masih dibuat: `Kelompok varian ini masih dibuat. Tunggu sampai selesai, atau batalkan sisanya dulu.`
- Varian yang gagal atau dibatalkan tidak menghalangi memilih atau membuang yang selesai.
- Potong manual dari Galeri atas satu varian tetap aturan lama (bagian 4): potongan masuk sebagai versi, jadi gambar
  aktif hanya di sub yang belum punya gambar aktif. Berguna untuk melihat frame satu varian tanpa memilihnya.
- Memilih frame per sub dari varian mana saja: bagian 13.6. "Pakai lembar ini" sesudahnya tetap memakai varian itu
  utuh untuk sub yang gambar aktifnya potongan, jadi pilihan campuran di sub itu ikut diganti.
- Lembar lama tanpa `variantOf` berperilaku seperti sebelumnya.

### 13.4 Layar

- Dialog Generate untuk lembar dari sub: pilihan "Jumlah varian lembar" 1 sampai 12 (bawaan 1), kalimat perkiraan di
  bawahnya, ringkasan lembar yang menyebut varian tidak dipotong, dan tombol "Generate <n> varian". Dengan lebih dari 1
  varian, ringkasan lembar menyebut varian 1 memakai prompt apa adanya dan mendaftar label arahan varian 2 sampai n
  (`data-testid="variation-summary"`); "Lihat prompt varian 1" menampilkan prompt varian 1.
- Penampil panel, bagian "Varian lembar storyboard" (`public/js/varian-view.js`): tiap kelompok berupa deretan ubin
  berdampingan dengan gambar, "Varian <i> dari <n>", dan status **Menunggu, Berjalan, Selesai, Gagal**, atau **Tidak
  dijalankan**; ubin gagal menampilkan pesan galatnya. Ringkasan kelompok: `4 varian: 2 selesai, 1 berjalan, 1 menunggu`.
  Tiap ubin selesai punya tombol "Pakai lembar ini" ("Sedang dipakai" bila itu gambar aktif). Di bawah kelompok: "Batalkan
  varian yang belum berjalan" (Topview) atau "Hentikan Codex dan batalkan sisa varian", dan "Hapus varian lain" dengan
  dialog konfirmasi. Panel lembar bersub yang belum punya varian menampilkan satu kalimat petunjuk. Ubin kelompok
  berarahan (`directed`) menampilkan label arahannya ("Prompt apa adanya" untuk varian 1).
- Kelompok yang sedang dikerjakan Codex (29 Nov 2026) mendapat satu kalimat di bawah ringkasan
  (`codexGroupText`, `data-testid="varian-codex-giliran"`), supaya "Menunggu" tidak terbaca sebagai macet. Contoh
  lembar 1 di kasus Ay: `Codex bergiliran dengan 19 job dari 4 lembar lain, termasuk 15 varian yang belum masuk antrean, satu job tiap giliran, jadi varian berikutnya di sini menunggu giliran job itu. Sisa 4 varian lembar ini kira-kira selesai dalam 34,2 sampai 42,8 menit (108 sampai 135 detik per lembar, menurut log lembar Codex 28 Nov).`
  Tanpa lembar lain: `Codex mengerjakan varian satu per satu. Sisa <n> varian lembar ini kira-kira selesai dalam …`.
  Kelompok di varian terakhirnya, atau yang sisanya dibatalkan, tidak punya varian berikutnya, jadi kalimat giliran
  diganti: `Varian terakhir lembar ini kira-kira selesai dalam …` (jalur selain lembar: kalimat belum diukur). Ringkasan `role="status"` tidak berubah.
- Deretan versi: varian bertanda "Varian <i>". Bingkai panel dan Antrean menyebut "Varian <i> dari <n>".
- Dialog Gambar untuk varian lembar (29 Nov 2026, `data-testid="varian-nav"`): panah kiri dan kanan, atau tombol
  "Varian sebelumnya" dan "Varian berikutnya" (tinggi minimal 44px juga untuk mouse), pindah ke varian selesai
  sebelum atau sesudahnya di kelompok yang sama (`variantOf.batchId`), urut nomor varian. Varian gagal, berjalan,
  menunggu, atau tidak dijalankan dilewati. Di ujung urutan tombolnya nonaktif dan panah tidak berbuat apa-apa; tidak
  berputar ke awal, berbeda dari Galeri, karena varian adalah satu kelompok terbatas dan teks posisinya sudah menyebut
  ujungnya. Teks posisi `role="status"`: "Varian <i> dari <n>", ditambah "(<k> yang sudah jadi bisa dibuka)" bila ada
  yang dilewati, dan "Arahan: <label>" untuk kelompok berarahan. Panah diabaikan bila fokus di input, textarea, atau
  select, atau bila ditekan bersama Alt, Ctrl, Meta, atau Shift. Aturannya `variantNav` dan `variantNavText` di
  `public/js/versi.js`. Dialog diberi kunci per panel, bukan per gambar, jadi pindah varian tidak menutup dan membuka
  ulang `<dialog>`: fokus tetap di tombol yang ditekan, dan bila tombol itu jadi nonaktif di ujung, fokus pindah ke
  tombol varian yang masih aktif. Menutup dialog mengembalikan fokus ke ubin yang membukanya. Tombol lain di dialog
  (Jadikan gambar aktif, Jadikan aset, Hapus, dan seterusnya) bekerja untuk varian yang sedang tampil. Gambar yang
  bukan varian tidak berubah.

### 13.5 Bukti dan yang belum

- Tes: `test/varian-lembar.test.mjs` (batas 1 sampai 12 di rute dan store, 3 varian berurutan lewat Topview tiruan,
  tidak dipotong dan gambar aktif tetap, "Pakai lembar ini" dengan empat keadaan sub, "Hapus varian lain", gagal
  sebagian, batal, dan jalur Codex lewat Codex tiruan). Bagian Codex dilewati di mesin yang tidak bisa menjalankan
  Codex tiruan. `test/varian-arahan.test.mjs`: varian 1 sama dengan prompt tunggal, varian 2 sampai 12 berbeda dan
  memuat arahannya dengan sisa prompt utuh, pesanan Topview dan gambar memakai prompt variannya, batas 4000 per varian
  menahan pratinjau dan kirim, `nextVariant` untuk kelompok baru dan lama, dan label klien sama dengan server.
  `test/varian-panah.test.mjs`: urutan pindah varian di dialog Gambar (gagal dan berjalan dilewati, berhenti di ujung,
  kelompok lain tidak tercampur, teks posisi). `test/antrean-codex.test.mjs`: giliran Codex dan kalimat dialog,
  antrean, dan kelompok varian (kontrak-antrean.md bagian 5).
- Belum terbukti: generate asli, lama satu lembar di Topview, dan apakah arahan variasi benar-benar membuat Codex atau
  Topview mengubah kamera, pose, dan cahaya tanpa mengubah wajah dan busana.

### 13.6 Pilih frame per sub (29 Nov 2026)

Permintaan Ay: dari varian 1 sampai 4 pasti ada frame yang kurang cocok, jadi frame tiap sub bisa diambil dari varian
mana saja (contoh: sub 1 dari varian 1, sub 2 dari varian 3, sub 3 dari varian 1, sub 4 dari varian 2). Ditulis Tia,
2026-11-29. Skema proyek tetap versi 9; tidak ada field baru.

| Rute | Badan | Jawaban |
| --- | --- | --- |
| `GET panels/<pid>/images/<iid>/frames` | tanpa badan | `{ width, height, approx, frames: [{ panelId, frame, box }] }` |
| `POST panels/<pid>/images/<iid>/frames/<subId>` | tanpa badan | `{ panelId, imageId, cropped }` |

- Keduanya untuk lembar ber-`subs` (`findSubSheet` di `server/store.mjs`, pemeriksaan yang sama dengan `crops`): varian
  atau lembar biasa, bukan salinan dan bukan lembar susunan. Galat: gambar tidak ada 404; bukan lembar sub
  `Gambar ini bukan lembar storyboard sub adegan.`; lembar susunan pesan bagian 4; `subId` bukan frame lembar ini
  `Sub adegan ini bukan frame lembar ini.`; sub sudah dihapus 404; berkas bukan PNG 400
  `Lembar ini belum bisa dipotong. Berkas ini JPEG, bukan PNG.` (dari `server/png.mjs`), tanpa ada yang berubah.
- **Kotak frame** (`sheetFrameBoxes`): dihitung dengan `sheetCells` dan rasio frame panel induk, sama persis dengan
  potong (bagian 4), tanpa menulis berkas. `frame` mulai 1, urut lembar; `box` dalam piksel lembar. Disimpan di memori
  per berkas dan rasio (`frameBoxCache`), jadi hanya dihitung ulang sesudah aplikasi dibuka lagi atau rasio panel
  berubah.
- **Pilih** (`pickSheetFrame`):
  1. Potongan lembar ini yang sudah ada di sub itu dipakai lagi (`cropped: false`). Bila belum ada, hanya frame sub itu
     yang dipotong (`cropSheetImage(…, { only: subId })`), dengan rekaman potongan bagian 4 (`cropped: true`).
  2. Potongan itu menjadi gambar aktif sub, **apa pun gambar aktifnya sebelumnya**, termasuk hasil Tandai, gambar yang
     dibuat di sub itu, dan lembar milik sub itu. Alasannya: Ay memilih sel ini sendiri untuk sub ini, berbeda dengan
     potong otomatis (bagian 11.2) yang menebak. Gambar lamanya tetap di deretan versi sub dan bisa diaktifkan lagi.
  3. `cropOf.sheetAt` potongan itu diisi waktu pilih, supaya "Perbarui lembar dari gambar sub" (`newestCrop`, bagian
     11.1) memakai pilihan ini dan tidak memindahkannya ke potongan varian lain. Pola yang sama dengan `usedAt` di
     "Pakai lembar ini".
  4. Sub lain, lembar induk (gambar aktif induk), dan `variantOf.usedAt` tidak berubah. Pilihan per sub bukan "Pakai
     lembar ini", jadi tanda "Sedang dipakai" di ubin varian tetap menunjuk varian yang terakhir dipakai utuh.
  5. Log satu baris `<scene> / <induk>: frame <n> varian <i> dipakai sebagai gambar aktif <sub>`.
- **Lembar induk tidak diubah diam-diam.** Sesudah pilihan yang membuat gambar sub tidak sama lagi dengan lembar aktif
  induk, layar menampilkan satu kalimat dan tombol "Perbarui lembar dari gambar sub" (bagian 10, `composeSubSheet` yang
  sama dengan tombol di kolom panel). Lembar induk baru disusun hanya bila Ay menekannya.

Kenapa thumbnail dipotong di klien: tiap sel menampilkan lembar varian utuh yang digeser dan diperbesar di dalam wadah
berasio kotak frame (`frameCropStyle` di `public/js/versi.js`). Dengan 4 sub x 4 varian, memotong di server untuk
thumbnail membuat 16 berkas potongan dan 16 versi di deretan versi sub, padahal yang dipakai hanya 4. Dengan crop CSS,
berkas potongan hanya dibuat untuk sel yang dipilih, dan browser cukup mengunduh satu berkas per varian. Kotak tetap
dihitung server karena pencari gutter butuh piksel PNG. Bedanya dengan potongan asli: thumbnail tanpa bar sinema.

Layar (`FramePicker` di `public/js/varian-view.js`):

- Tampil di tiap kelompok varian yang punya paling sedikit 2 varian selesai, sebagai bagian buka tutup "Pilih frame per
  sub" (`<details>`). Kotak frame baru diminta saat bagian itu dibuka, karena server membaca tiap lembar PNG untuk
  menghitungnya (sekitar 1 detik per lembar 2048 px, sinkron, catatan `writePanelImage`).
- Satu baris per sub di lembar (urut frame), dengan nomor pohon, judul, dan keterangan: `Dipakai: varian <i>`, atau bila
  gambar aktifnya bukan dari kelompok ini `Sekarang memakai hasil Tandai`, `… potongan lembar lain`, `… lembar milik sub
  ini`, `… gambar buatan sub ini`, `Belum punya gambar aktif` (`frameRows`). Sub yang sudah dihapus tidak ikut; tanpa
  baris sama sekali tampil kalimat kosong.
- Satu tombol per varian di tiap baris (`aria-pressed`, label `Varian <i>, frame <n>[, sedang dipakai]`). Sel yang
  dipakai: garis pilihan seperti deretan versi **dan** teks "Dipakai", jadi tidak hanya lewat warna. Sel membungkus ke
  baris berikutnya (paling sempit 7rem), tidak menggulir ke samping di HP. Tinggi summary dan sel paling sedikit 44px.
- Keadaan: "Memuat frame…" selagi kotak diminta; varian yang galat (mis. bukan PNG) menampilkan "Tidak bisa dipotong"
  di selnya, selnya mati, dan satu baris `Varian <i> belum bisa dipilih: <pesan>`; "Memasang…" di sel yang sedang
  dipilih, dan semua sel mati sampai jawaban datang.
- Kalimat lembar induk (`sheetOutdatedNote`), tampil bila ada sub yang memakai frame varian selain lembar aktif induk,
  atau lembar aktif induk adalah lembar susunan yang belum memuat gambar aktif sub:
  `Gambar aktif sub sekarang diambil dari varian <daftar>. Lembar induk <masih varian i | masih lembar susunan yang lama | tidak ikut berubah>. Tekan "Perbarui lembar dari gambar sub" bila lembarnya perlu disusun dari pilihan ini.`

Bukti: `test/varian-pilih-frame.test.mjs` (kotak frame tanpa berkas baru; pilih dari varian yang belum dipotong hanya
memotong frame sub itu dan piksel potongannya sama dengan frame lembar; pilih ulang tidak memotong ulang; sub hasil
Tandai diganti dan hasil Tandai tetap ada; "Perbarui lembar dari gambar sub" memakai pilihan campuran dengan `moved: 0`;
galat bukan PNG, sub di luar lembar, gambar tidak ada, bukan lembar sub). Dilihat di Chrome headless lewat
playwright-core dengan data buatan, lebar 1366 dan 360 px: tanpa overflow mendatar, pilihan lewat Enter dan klik,
fokus keyboard terlihat. Belum terverifikasi: data asli Ay, lembar 2048 px sungguhan (lama hitung kotak), dan tampilan
keadaan memuat dan galat di browser (logikanya diuji di server).
