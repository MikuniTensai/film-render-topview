# Kontrak Cek Kemiripan Wajah

Ditulis Tia, 29 Nov 2026, atas permintaan Ay lewat Nisa: gambar panel yang selesai digenerate diukur kemiripan wajahnya
dengan detail wajah Karakter (`faceImages`, `kontrak-mention-wajah.md` bagian 1), dan persennya tampil per Karakter di
gambar itu.

Putusan Ay yang mengikat:

1. Hanya gambar. Klip video tidak diukur.
2. Berlaku untuk hasil Codex dan hasil model gambar Topview.
3. Jalan sendiri begitu gambar tersimpan, tanpa tombol. Hasilnya muncul di gambar itu.
4. Yang ditampilkan: persen kemiripan per Karakter.

Cek ini tidak pernah menahan, menolak, atau membatalkan gambar. Gagal ukur tidak menggagalkan job generate.

Skema proyek tidak naik versi (tetap 9). Isian baru opsional; gambar tanpa isian itu tetap sah.

## 1. Ringkasan alur

```
gambar tersimpan (addPanelImage, potongan lembar, hasil Tandai)
  -> event `panel` (sudah ada)
  -> server/face-similarity.mjs: gambar yang belum punya `similarity` dan punya Karakter terukur masuk antrean
  -> event `similarity` { projectId, imageIds }            layar: "Mengukur kemiripan wajah…"
  -> worker thread (server/face-worker.mjs) menjalankan server/face-engine.mjs
  -> server/face-score.mjs: wajah terukur, pasangan wajah dan Karakter, label, persen
  -> store.setImageSimilarity -> event `panel` membawa `image.similarity`
  -> event `similarity` dengan daftar yang tersisa
```

Antrean satu untuk semua proyek dan dikerjakan satu per satu. Server tetap menjawab selama worker bekerja.

## 2. Model, runtime, dan lisensi

| Bagian | Yang dipakai | Lisensi |
| --- | --- | --- |
| Deteksi wajah | YuNet, `face_detection_yunet_2026may.onnx` (OpenCV Zoo) | MIT |
| Sidik wajah | SFace, `face_recognition_sface_2021dec.onnx` (OpenCV Zoo) | Apache 2.0 |
| Runtime | `onnxruntime-web` 1.31.1 (wasm, satu thread, di worker thread Node) | MIT |
| Baca JPEG | `jpeg-js` 0.4.4 | BSD-3-Clause |
| Baca PNG | `server/png.mjs` (sudah ada) | milik repo |

- Bobot InsightFace atau ArcFace tidak boleh masuk aplikasi: lisensinya non-komersial.
- Semua hitungan di PC ini. Gambar dan detail wajah tidak dikirim ke layanan mana pun.
- YuNet `2026may` berbobot sama persis dengan `2023mar` yang dipakai uji Python; bedanya hanya ukuran masukan dibuat
  bebas, karena ONNX Runtime menolak ukuran selain 640 x 640 pada berkas `2023mar`.
- Bobot (39 MB) tidak ikut git. `server/face-models.mjs` mencatat nama berkas, alamat resmi, dan sha256 (dari pointer
  git-lfs repo `opencv/opencv_zoo`). `npm run model:wajah` mengunduhnya ke `storyboard/models/` dan menolak berkas yang
  sha256-nya tidak cocok. `scripts/siapkan-tauri.mjs` memanggil skrip yang sama lalu menyalin `models/` ke paket, jadi
  NiteMovie terpasang tidak butuh jaringan untuk cek ini.
- Mesin ukur mencocokkan sha256 lagi tiap kali memuat model. Berkas yang tidak ada atau bukan berkas resmi menjadi
  gagal ukur dengan sebabnya (bagian 6), bukan galat server.
- Letak model: `storyboard/models/`, atau `STORYBOARD_FACE_MODELS_DIR`.
- `siapkan-tauri.mjs` hanya menyisakan tiga berkas `onnxruntime-web/dist` yang dimuat server (`ort.node.min.mjs`,
  `ort-wasm-simd-threaded.mjs`, `ort-wasm-simd-threaded.wasm`); varian browser lain (145 MB) tidak ikut paket.

## 3. Mesin ukur (`server/face-engine.mjs`)

Langkah pra dan pasca model adalah salinan langkah OpenCV yang dipakai uji Python 29 Nov 2026 (`FaceDetectorYN`,
`FaceRecognizerSF`), supaya skornya sama dengan uji itu.

1. Baca gambar: PNG 8-bit RGB atau RGBA tanpa interlace, atau JPEG. Alfa dibuang. WebP dan PNG jenis lain gagal ukur
   dengan alasannya.
2. Deteksi di beberapa skala (sisi panjang 320, 640, 1280, ditambah 2560 untuk gambar yang sisi panjangnya lebih dari
   1600 px): skala bilinear seperti `cv2.resize`, tepi nol sampai kelipatan 32, saluran BGR 0 sampai 255.
3. Keluaran YuNet diurai per langkah 8, 16, 32: skor akar `cls x obj`, ambang 0,7, lalu NMS 0,3 seperti
   `cv::dnn::NMSBoxes`.
4. Hasil semua skala digabung: wajah yang sama (tumpang tindih 0,4 ke atas) diambil yang skor deteksinya tertinggi.
5. Tiap wajah diluruskan dari lima titiknya ke pola 112 x 112 SFace (kuadrat terkecil, tanpa cermin), lalu SFace
   memberi sidik 128 angka yang dinormalkan. Kemiripan dua wajah adalah cosine kedua sidik.
6. Lembar storyboard: kotak frame dihitung `sheetCells` (`server/sheet-crop.mjs`, aturan yang sama dengan potong
   lembar) dan tiap wajah dicatat di frame yang memuat titik tengahnya.

Hasil mesin: `{ faces: [{ box, det, side, facing, frame, scores: { <id Karakter>: cosine } }], references, ms }`.

## 4. Acuan per Karakter

- Acuan diambil dari tiap `faceImages` Karakter itu. Skor satu wajah terhadap satu Karakter adalah yang tertinggi di
  antara acuannya.
- Berkas melebar (lebar paling sedikit 1,5 kali tinggi) dianggap lembar tiga sudut (3-in-1) dan dibagi tiga sama lebar
  seperti di uji. Di tiap bagian diambil wajah terbesar; yang dipakai hanya wajah yang menghadap kamera, dan bila ada
  lebih dari satu, yang terbesar. Berkas lain, atau lembar yang pembagiannya tidak menemukan wajah, dibaca utuh.
- Profil kiri dan kanan lembar tidak dipakai sebagai acuan. Alasan dari data uji (`hasil.json`, 9 gambar kontrol dan
  76 gambar panel):
  - Untuk wajah terukur yang menghadap kamera, skor ke Karakter yang benar sama persis dengan atau tanpa acuan profil
    (kontrol: 18 wajah, minimum 0,42, median 0,65 di kedua cara).
  - Acuan profil dua orang yang berbeda saling mirip sampai 0,51 (Yusuf kiri dengan Siswandi kanan) dan 0,46, di atas
    ambang "mirip". Artinya sidik profil lebih banyak membawa arah hadap daripada identitas.
  - Dengan acuan profil, skor wajah profil di panel naik median 0,11, dan dari data itu tidak bisa dibedakan apakah
    kenaikannya karena orangnya sama atau hanya karena sama-sama menyamping.
- Karakter tanpa `faceImages` tidak diukur. Karakter yang detail wajahnya tidak terbaca (berkas hilang, format tidak
  didukung, tidak ada wajah menghadap kamera) menjadi "tidak terukur" dengan sebab `acuan`.
- Sidik acuan disimpan di memori worker per berkas. Nama berkas aset unik per unggahan, jadi tidak pernah basi.

## 5. Aturan nilai (`server/face-score.mjs`)

Semua angka di bagian ini ada di satu berkas itu. Mengubah salah satunya berarti menaikkan `SCORE_VERSION`.

### 5.1 Karakter yang diukur

`similarityTargets(project, panel, image)`:

- Gambar biasa dan potongan lembar: Karakter di `panel.assetIds` yang punya detail wajah.
- Lembar storyboard (`image.storyboard`): per frame, Karakter panel frame itu sekarang (`storyboard.panelIds`), sama
  dengan asal aset lembar di `sheetPanel`. Frame yang panelnya sudah dihapus tidak punya Karakter.
- Tidak ada Karakter terukur: gambar itu tidak diukur sama sekali, tidak mendapat isian `similarity`, dan bagian
  kemiripan tidak tampil.

### 5.2 Wajah yang terukur

| Syarat | Batas | Sebab bila tidak terpenuhi |
| --- | --- | --- |
| Skor deteksi | paling sedikit 0,80 | `deteksi-lemah` |
| Sisi terpendek kotak wajah | paling sedikit 40 px | `wajah-kecil` |
| Arah hadap | di bawah 0,5 | `menyamping` |

Arah hadap dihitung dari letak hidung di antara dua mata: 0 menghadap kamera, 0,5 ke atas berarti hidung di luar garis
mata. Batas `menyamping` adalah tambahan atas rancangan awal (yang hanya menyebut wajah kecil dan deteksi lemah),
karena acuannya wajah depan dan pada uji skor wajah profil tidak memisahkan Karakter yang benar dari yang salah
(kontrol: benar 0,25, salah sampai 0,31).

Wajah yang tidak terukur tidak pernah menjadi 0%: Karakternya ditulis "tidak terukur" dengan sebabnya.

### 5.3 Pasangan wajah dan Karakter

Di satu daerah (seluruh gambar, atau satu frame lembar) tiap wajah terukur dipakai untuk paling banyak satu Karakter:
pasangan berskor tertinggi dipasangkan dulu. Tanpa aturan ini satu wajah bisa dihitung "mirip" untuk dua Karakter
sekaligus. Karakter yang tidak kebagian wajah menjadi "tidak terukur": bila di daerah itu ada wajah tidak terukur
(wajah itu mungkin miliknya), sebabnya sebab wajah tidak terukur yang paling jelas terdeteksi; bila semua wajah di situ
terukur dan sudah dipasangkan, sebabnya `tanpa-pasangan`; bila tidak ada wajah sama sekali, `tanpa-wajah`.

Sebab "tidak terukur" yang mungkin: `acuan`, `tanpa-wajah`, `deteksi-lemah`, `wajah-kecil`, `menyamping`,
`wajah-lain`, `tanpa-pasangan`, dan di ringkasan lembar `beragam` (5.6).

### 5.3a Wajah orang lain

Pasangan wajah dan Karakter berskor di bawah `OTHER_BELOW` (0,15) tidak dibuat: wajah sejauh itu dianggap wajah orang
lain (foto di layar, figuran), bukan Karakter yang meleset. Karakter yang karena itu tidak kebagian wajah ditulis
"tidak terukur": sebab wajah tidak terukur di daerah itu bila ada (wajah itu mungkin miliknya), selain itu `wajah-lain`
bila masih ada wajah terukur yang tidak terpasang, selain itu `tanpa-pasangan` atau `tanpa-wajah` seperti 5.3.
Berlaku sama untuk gambar tunggal dan tiap frame lembar. Tidak ada skor dan persen yang disimpan untuk `wajah-lain`.

Asal angka (29 Nov 2026, mesin ukur produksi pada dua salinan proyek, 100 gambar, 156 pasangan menurut aturan versi
1; 56 pasangan di bawah 0,36 dilihat satu per satu):

| Kelompok | Jumlah | Skor ke Karakter pasangannya |
| --- | --- | --- |
| Foto perempuan berkacamata di monitor (aset prop "Dokumen Foto") | 28 | -0,10 sampai 0,10 |
| Sosok buram di latar | 1 | -0,24 |
| Karakter dari sudut bawah, wajah terpotong tepi frame | 1 | 0,07 |
| Wajah Karakter yang tergambar (bergeser atau miring), di bawah 0,36 | 26 | 0,21 sampai 0,36 |

Di antara 0,10 dan 0,21 tidak ada satu pasangan pun; 0,15 titik tengah celah itu. Batas yang lebih rendah lebih
aman: yang dihindari adalah Karakter yang benar-benar meleset tersembunyi sebagai "tidak terukur".

Batasnya:

- Bukti "wajah bukan Karakter" hampir seluruhnya satu orang (foto yang sama di 28 frame) dalam satu proyek.
- Orang lain bisa berskor lebih tinggi: antar tiga Karakter di gambar kontrol, wajah depan orang yang salah berskor
  0,03 sampai 0,34 (median 0,20), dan foto di monitor itu berskor sampai 0,24 terhadap Vinka. Figuran seperti itu
  tetap dipasangkan dan bisa ditulis "Tidak mirip". Aturan ini hanya menyaring wajah yang jauh.
- Karakter yang tergambar sangat berbeda (di bawah 0,15) ikut ditulis `wajah-lain`. Di data uji ada satu: sudut
  bawah dengan wajah terpotong (0,07).
- Yang sudah dicoba dan tidak dipakai: memeriksa apakah panel frame memuat aset bukan Karakter. Di 11 dari 11
  lembar "Berkas rahasia" foto itu juga muncul di frame 3, yang panelnya tidak memuat aset "Dokumen Foto".

### 5.4 Label

| Skor cosine | Label (`status`) |
| --- | --- |
| 0,45 ke atas | `mirip` |
| 0,36 sampai di bawah 0,45 | `ragu` |
| di bawah 0,36 | `tidak-mirip` |

Ambang dari uji 29 Nov 2026. Belum dikalibrasi dengan penilaian mata Ay.

### 5.5 Persen

`PERCENT_ANCHORS`, lurus di antara dua titik, rata di luar ujungnya, dibulatkan ke bilangan bulat:

| Skor cosine | Persen | Asal titik |
| --- | --- | --- |
| 0,10 ke bawah | 5 | ujung bawah |
| 0,36 | 50 | ambang ragu |
| 0,45 | 70 | ambang mirip |
| 0,62 | 90 | median kontrol positif |
| 0,75 ke atas | 99 | ujung atas |

Persen ini cara menulis skor supaya mudah dibaca, bukan peluang dan bukan hasil kalibrasi. Tidak pernah 0 atau 100.
Mengkalibrasi ulang cukup mengganti titik di `PERCENT_ANCHORS` dan menaikkan `SCORE_VERSION`.

### 5.6 Lembar storyboard

Tiap frame yang punya Karakter terukur dinilai sendiri (`frames`). Ringkasan lembar (`characters`) per Karakter, di
antara frame yang mengharapkannya:

- `expected`: jumlah frame yang mengharapkan Karakter itu. `measured`: berapa di antaranya yang terukur.
- Terukur di paling sedikit satu frame: `status`, `score`, `percent`, dan `frame` milik frame terukur terlemah, dan
  `best: { score, percent, frame }` milik frame terukur terbaik (sama dengan yang terlemah bila hanya satu frame
  terukur). Label kepala ringkasan adalah label frame terlemah itu: satu frame terukur yang meleset sudah berarti
  lembarnya perlu dilihat, dan nilai terbaik tetap tampil di sebelahnya.
- Frame tidak terukur (termasuk `wajah-lain`) tidak pernah menurunkan label; ia hanya mengurangi `measured`.
- Tidak terukur di semua frame: `status: 'tidak-terukur'`, `measured: 0`, tanpa `frame`, dengan `reason` yang sama
  di semua frame itu, atau `beragam` bila sebabnya berbeda (rinciannya di `frames`).

Sampai versi 1 ringkasan hanya berisi frame terlemah. Bersama wajah orang lain yang dihitung "tidak mirip", semua
varian satu lembar bisa tampil "5%" walau Karakternya berskor 0,82 di frame lain.

## 6. Rekaman di gambar

`image.similarity`, dibaca saat dipakai (pola `faceLock`):

```
{
  status: 'done' | 'failed',
  measuredAt: '2026-11-29T15:30:06.568Z',
  model: 'yunet-2026may+sface-2021dec',   // FACE_MODEL_VERSION
  scoring: 2,                             // SCORE_VERSION
  // status 'done':
  ms: 498,                                // lama ukur di worker
  faces: 3,                               // jumlah kotak wajah terdeteksi, termasuk yang tidak terukur
  characters: [                           // gambar tunggal, dan isi `frames[].characters`
    { assetId, status: 'mirip' | 'ragu' | 'tidak-mirip', score: 0.6726, percent: 94 },
    { assetId, status: 'tidak-terukur', reason, detail? },
  ],
  // lembar storyboard: `characters` adalah ringkasan (5.6)
  characters: [
    { assetId, status, score: 0.4633, percent: 72, frame: 5, best: { score: 0.5287, percent: 79, frame: 3 }, measured: 2, expected: 5 },
    { assetId, status: 'tidak-terukur', reason, detail?, measured: 0, expected: 3 },
  ],
  frames?: [{ frame: 1, panelId, characters: [...] }],   // hanya lembar storyboard
  // status 'failed':
  error: 'Model wajah ... tidak ada di ...',
}
```

- `score` adalah cosine mentah dibulatkan 4 angka. `percent` dan `status` dihitung server saat ukur dan disimpan.
- `model` dan `scoring` membuat hasil lama dikenali bila model atau aturan nilai berganti: "ukur yang belum diukur"
  (bagian 7) mengukur ulang rekaman yang versinya bukan versi sekarang. Layar menampilkan rekaman apa adanya, jadi
  rekaman versi lama tetap tampil dengan nilai lamanya sampai diukur ulang.
- Riwayat `scoring`: 1 (29 Nov 2026) aturan awal; 2 (29 Nov 2026) wajah orang lain (5.3a) dan ringkasan lembar
  bentuk baru (5.6). Ringkasan lembar versi 1 hanya `{ ..., frame }` tanpa `best`, `measured`, `expected`.
- Menulis rekaman ini tidak mengubah `updatedAt` proyek.
- Potongan lembar tidak mewarisi rekaman lembarnya (`cropSheetImage` membuangnya) dan diukur sendiri. Salinan lembar
  utuh (`copyOf`) membawa rekaman lembar asalnya, karena gambarnya sama.
- Keadaan "sedang diukur" tidak disimpan di proyek. Bila aplikasi ditutup di tengah antrean, gambar yang belum
  terukur tetap tanpa rekaman dan diukur lain kali.

## 7. Rute dan event

| Rute (di bawah `/api/projects/<id>`) | Isi |
| --- | --- |
| `POST /panels/<pid>/images/<iid>/similarity` | Ukur atau ukur ulang satu gambar. Balasan `{ queued: 1 }`. 400 bila gambar itu tidak punya Karakter terukur, 404 bila gambarnya tidak ada |
| `POST /similarity` | Semua gambar proyek yang belum punya hasil yang berlaku: belum diukur, gagal diukur, atau versi model atau aturan nilainya lama. Balasan `{ queued }` |

Keduanya tanpa kredit dan tidak menghubungi Topview atau Codex.

- Event `similarity`: `{ projectId, imageIds }`, daftar gambar proyek itu yang sedang atau menunggu diukur. Dikirim
  tiap kali antrean berubah.
- Event `panel` (sudah ada) membawa `images` dengan `similarity`.
- Ukur otomatis: tiap event `panel`, gambar panel itu yang belum punya `similarity` masuk antrean. Karena itu gambar
  lama di panel yang sama ikut terukur saat panelnya berubah. Gambar yang gagal diukur tidak dicoba lagi sendiri.
- `STORYBOARD_FACE_CHECK=off` mematikan ukur otomatis (dipakai `npm test`); kedua rute tetap bisa dipakai.
- Worker dimatikan sesudah 60 detik menganggur dan dihidupkan lagi saat ada gambar berikutnya.

## 8. Layar

Bagian "Kemiripan wajah" (`public/js/kemiripan-view.js`, teks di `public/js/kemiripan.js`) tampil di tiga tempat untuk
gambar yang sama: di bawah gambar aktif tab Scene, di pulau gambar Galeri, dan di dialog Gambar.

| Keadaan | Yang tampil |
| --- | --- |
| Panel tanpa Karakter terukur dan gambar tanpa rekaman | tidak ada apa-apa |
| Belum diukur | "Belum diukur." dan tombol "Ukur kemiripan wajah" |
| Sedang atau menunggu diukur | Kotak `.run` (`role="status"`) berisi "Mengukur kemiripan wajah…" dan `progress-line`, pola yang sama dengan proses lain di aplikasi. Hasil sebelumnya, bila ada, tetap tampil di atasnya. Tombol mati |
| Selesai, gambar tunggal | Per Karakter: nama, label, "kira-kira N%", skor mentah ("skor 0,62"). Tombol "Ukur ulang" bergaya tenang (`button-quiet`) |
| Selesai, lembar | Ringkasan per Karakter (di bawah), lalu catatan perkiraan, lalu "Lihat per frame" (buka tutup) berisi baris gambar tunggal per frame |
| Tidak terukur | Label "Tidak terukur" tidak tebal dengan teks sekunder, lalu sebabnya, tanpa persen |
| Gagal | "Cek kemiripan wajah gagal. <sebab> Gambarnya tidak terpengaruh." (`role="status"`) dan tombol "Ukur ulang" bergaya biasa |

Ringkasan lembar per Karakter (`similarityRow`, teks persis):

| Keadaan | Baris nilai | Baris rincian |
| --- | --- | --- |
| Terukur di lebih dari satu frame | "Mirip, terlemah kira-kira 72%, terbaik kira-kira 79%" | "skor 0,46 di frame 5 dan 0,53 di frame 3. Terukur di 2 dari 5 frame." |
| Terukur di satu frame | "Mirip, kira-kira 99%" | "skor 0,82 di frame 6. Terukur di 1 dari 5 frame." |
| Tidak terukur di semua frame, sebab sama | "Tidak terukur" | "wajahnya lebih kecil dari 40 piksel. Tidak terukur di 4 dari 4 frame." |
| Tidak terukur di semua frame, sebab berbeda | "Tidak terukur" | "sebabnya berbeda per frame. Tidak terukur di 2 dari 2 frame." |
| Rekaman versi 1 yang belum diukur ulang | "Mirip, kira-kira 72%" | "skor 0,46, terendah di frame 5" |

Label di baris nilai adalah label frame terukur terlemah (5.6). Sebab `wajah-lain` ditulis "wajah yang ada jauh
berbeda dari detail wajahnya, kemungkinan wajah orang lain".

- Label selalu teks ("Mirip", "Ragu", "Tidak mirip", "Tidak terukur"), tidak bergantung pada warna dan tidak diberi
  warna status (putusan Uci, alasannya di `public/css/kemiripan.css`).
- Catatan bahwa persen itu perkiraan yang belum dikalibrasi dengan penilaian mata, dan bahwa gambarnya tidak dikirim
  ke mana pun, tampil langsung di bawah ringkasan (di atas "Lihat per frame"), hanya bila ada persen yang tampil.
- Rekaman gagal yang tersimpan memakai `role="status"`, bukan `role="alert"`: ia sudah ada saat gambar dibuka, jadi
  tidak boleh diumumkan pembaca layar sebagai galat baru tiap kali.
- Galeri, baris alat penampil: tombol "Ukur wajah yang belum diukur" memanggil `POST /similarity` dan menampilkan
  jumlah gambar yang masuk antrean.
- Daftar Karakter yang membuat bagian ini tampil (`similarityCharacterIds`) adalah salinan `similarityTargets`.

## 9. Bukti dan yang belum

Terbukti:

- `test/kemiripan-wajah.test.mjs`: titik persen dan sifatnya (tidak turun, tidak 0, tidak 100), ambang label, tiga
  aturan tidak terukur, tidak terukur tanpa skor dan tanpa persen, pasangan satu wajah satu Karakter, wajah orang
  lain tidak menjadi "tidak mirip" (termasuk tepat di batas 0,15), lembar per frame dan ringkasan (terlemah, terbaik,
  jumlah frame terukur, sebab beragam), Karakter yang diukur (panel, lembar, panel tanpa Karakter), daftar layar sama dengan
  server, teks baris hasil, langkah murni mesin (pembulatan, skala, saluran, urai YuNet, NMS, matriks pelurus, potongan
  wajah, baca PNG dan JPEG), model tidak ada atau sha256 salah. Satu tes memuat model asli dan dilewati dengan
  keterangan bila bobot belum diunduh.
- `test/kemiripan-wajah-api.test.mjs`: server sungguhan dengan Topview tiruan, Codex tiruan, dan mesin ukur tiruan.
  Gambar Topview tersimpan dan aktif sebelum hasil ukur datang, event `similarity` dan `panel`, hasil Codex, gagal
  ukur tidak menggagalkan generate dan bisa diulang, panel tanpa Karakter terukur tidak diukur (400 bila diminta),
  ukur yang belum diukur (gagal dan versi lama), lembar per frame dan potongan yang diukur sendiri, rekaman tersimpan
  di `project.json` versi 9.
- Kesetaraan dengan uji Python pada gambar yang sama (29 Nov 2026, salinan data di luar repo): 76 gambar panel dan 9
  gambar kontrol, 256 wajah. Semua wajah berpasangan, kotak dan skor deteksi sama, selisih skor cosine pada wajah
  terukur median 0,001 dan maksimum 0,005, label dengan acuan depan sama pada 449 dari 450 pasangan panel dan 57 dari
  57 pasangan kontrol (satu yang berbeda berskor 0,3595 lawan 0,3603, tepat di ambang 0,36).
- Folder paket hasil `siapkan-tauri.mjs` di Windows menjalankan mesin ukur dengan Node bawaan paket (v24.22.3).

- Aturan versi 2 pada wajah mentah 100 gambar yang sama (29 Nov 2026): dari 443 hasil per frame dan gambar tunggal, 32
  berubah, semuanya dari "tidak mirip" atau `tanpa-pasangan` menjadi "tidak terukur" (26 `wajah-lain`, 4
  `menyamping`, 2 `deteksi-lemah`); dari 123 ringkasan lembar, 27 berubah (11 "tidak mirip" menjadi "mirip", 6
  menjadi "ragu", 1 menjadi tidak terukur, 9 tidak terukur yang sebabnya kini `beragam`).

Belum terbukti:

- Batas wajah orang lain (0,15) berasal dari satu proyek dan praktis satu wajah bukan Karakter (5.3a). Belum diuji
  dengan figuran, kerumunan, atau poster berwajah lain.
- Ambang label dan titik persen belum dibandingkan dengan penilaian mata Ay. Angkanya berasal dari tiga Karakter satu
  proyek.
- Detail wajah JPEG dan gambar panel JPEG dari Topview: semua gambar di data uji adalah PNG. Yang diukur 29 Nov 2026
  hanya satu pasang (satu gambar panel dan satu lembar detail wajah disimpan ulang JPEG mutu 92): pembaca `jpeg-js`
  memberi piksel yang sama dengan OpenCV pada 45 sampai 47% nilai, selisih 1 pada 46 sampai 52%, dan selisih terbesar
  36 di tepi warna; skor delapan wajahnya bergeser paling banyak 0,026 dari versi PNG. Skor OpenCV atas JPEG yang sama
  belum dibandingkan.
- Detail wajah yang bukan lembar tiga sudut (satu wajah, atau susunan lain): jalurnya ada, belum diuji dengan berkas
  nyata.
- Lebih dari satu detail wajah per Karakter: skor memakai yang tertinggi, belum diuji dengan data nyata.
- Linux dan AppImage: mesin ukur belum dijalankan di sana. Runtime wasm tidak membawa biner per sistem, tetapi itu
  belum dibuktikan dengan menjalankannya.
- Installer NSIS dengan model di dalamnya belum dibuat; kenaikan ukurannya baru perkiraan dari kompresi LZMA folder
  paket.
- Wajah bukan manusia nyata (ilustrasi, kartun): YuNet dan SFace dilatih pada foto, perilakunya di gaya lain tidak
  diuji.
