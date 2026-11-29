# Kontrak sebutan @aset dan detail wajah Character: skema v6, rute, prompt akhir

- Dasar: keputusan Ay no. 24 di `docs/rencana-ui-referensi-4/KEPUTUSAN-G0.md` (repo utama): di Prompt visual, ketik `@`
  untuk menyebut aset dan aset itu ikut dikirim sebagai acuan; aset Karakter punya gambar tambahan "detail wajah" yang
  ikut dikirim sebagai acuan. Ditulis Tia, 2026-11-25, cabang `jalur/mention-wajah` (dari `jalur/tauri`).
- Sisi server saja. Mockup UI dari Uci belum SETUJU; label di bawah hanya usulan teknis, bukan teks UI.
- Lanjutan `kontrak-aset.md` (skema v4, bagian 7 dan 8) dan `kontrak-video.md` (skema v5). Yang tidak disebut di sini
  tetap berlaku.

## Perubahan untuk UI (ringkas)

1. Skema proyek naik ke **versi 6**: `asset.faceImages` (bagian 1).
2. Sebutan aset di `panel.prompt` ditulis sebagai token `@{<id aset>}` (bagian 2). Server menyinkronkan
   `panel.assetIds` dari sebutan itu (bagian 3).
3. `PATCH panels/<pid>` kini membalas `{ ok: true, panel }` (sebelumnya `{ ok: true }`). `panel.assetIds` di balasan
   adalah hasil sinkron; pakai itu, jangan menghitung sendiri.
4. Rute baru detail wajah: unggah, urutkan, hapus (bagian 4).
5. "Pasang ke canvas" (`POST assets/<aid>/topview`) juga mengirim detail wajah Character (bagian 5).
6. Preview generate: `references[].faceNodeIds`, status acuan baru `no-faces`, batas acuan dihitung per gambar dan
   detail wajah yang tidak muat dibagi rata antar Karakter (bagian 6; 6.3 mengubah keputusan 26, menunggu konfirmasi Ay).
7. Event `asset` saat aset dihapus bertambah `rewrittenPrompts` (bagian 7).

## 1. Skema proyek versi 6

| Lokasi | Field | Bawaan migrasi | Isi |
|---|---|---|---|
| `assets[]` | `faceImages` | `[]` | Detail wajah, urutan = urutan kirim ke Topview. Item: `{ id, file, mime, bytes, originalName, createdAt }`. `id` berawalan `ai_` (sama dengan gambar aset), berkas di folder `assets/` proyek |
| `assets[].topview[canvasId]` | `faceNodes` | tidak ada (dibaca sebagai `{}`) | `{ <id detail wajah>: <nodeId media di canvas> }`, diisi saat Pasang ke canvas |

- Migrasi: proyek versi 1 sampai 5 naik ke 6 saat dimuat. Salinan `project.v<lama>.json` dibuat sekali, tidak ditimpa
  (pola yang sama dengan versi sebelumnya). Tidak ada field yang dihapus.
- Sebutan `@` tidak butuh migrasi: isinya teks biasa di `panel.prompt`.
- `faceImages` hanya dipakai untuk aset `kind: "character"`. Bila kategori aset diganti, datanya disimpan tapi tidak
  dikirim ke Topview dan tidak dihitung sebagai acuan. Mengembalikan kategori ke Karakter memakainya lagi.
- Batas `MAX_FACE_IMAGES = 4` per Karakter. Alasan: tiga Karakter lengkap (1 gambar utama + 4 detail wajah = 15)
  masih muat di batas 16 acuan `image_edit`.

## 2. Token sebutan

- Bentuk: `@{as_<12 hex>}`, contoh `@{as_0a1b2c3d4e5f}`. Regex server: `/@\{(as_[0-9a-f]{12})\}/g`
  (`MENTION_PATTERN` di `server/plan.mjs`).
- Token menyimpan id, jadi ganti nama aset tidak mengubah `panel.prompt`. UI menampilkan token sebagai chip dengan
  nama aset terkini dari `project.assets`.
- `@` biasa, `@Rina`, atau `@{...}` dengan bentuk lain dianggap teks biasa.
- Panjang token 18 karakter dan ikut dihitung di batas `panel.prompt` 3500 karakter.
- Token ke aset yang sudah tidak ada (seharusnya tidak terjadi, lihat bagian 7) dibuang saat menyusun prompt akhir.

## 3. Sinkron `assetIds` panel (`PATCH panels/<pid>`)

Badan tetap seperti sebelumnya (`title`, `prompt`, `aspectRatio`, `model`, `assetIds`, `activeImageId`). Aturan baru:

| Patch berisi | Hasil `assetIds` |
|---|---|
| `prompt` saja | `assetIds` lama, dikurangi aset yang sebutannya hilang dari prompt, ditambah aset yang baru disebut (di akhir, urut kemunculan). Aset yang dipilih tanpa sebutan tetap |
| `assetIds` saja | `assetIds` yang dikirim. **400** bila melepas aset yang masih disebut di prompt: `"Aset <nama> masih disebut di prompt. Hapus sebutannya dulu."` |
| `prompt` dan `assetIds` | `assetIds` yang dikirim, ditambah aset yang disebut di prompt baru yang belum ada di daftar |
| tidak keduanya | tidak berubah |

- Sebutan ke id yang bukan aset proyek ini: **400** `"Prompt menyebut aset yang tidak ada di proyek ini: <id>."`, tidak
  ada yang tersimpan.
- Hasil lebih dari 8 aset (`MAX_PANEL_ASSETS`): **400** `"Maksimal 8 aset per panel."`.
- Invariannya: semua aset yang disebut di prompt ada di `assetIds`. Sebutan dihapus dari prompt melepas aset itu,
  termasuk aset yang sebelumnya juga dipilih manual. Untuk mempertahankannya, kirim `assetIds` di patch yang sama.
- Saran UI: hapus chip aset yang masih disebut = hapus sebutannya dari prompt lalu kirim `prompt` (bukan `assetIds`).

## 4. Rute detail wajah

Semua di bawah `/api/projects/<id proyek>/assets/<id aset>/`. Galat memakai bentuk biasa `{ error }`.

### 4.1 `POST faces?name=<nama berkas>` (unggah)

- Badan: berkas mentah (bukan JSON), `Content-Type: image/*` atau `application/octet-stream`, sama dengan
  `POST images`. Jenis berkas dicek dari byte awal: hanya PNG dan JPEG (batas unggah Topview). Maks 20 MB.
- `name` hanya teks tampilan (`originalName`); path berkas buatan server.
- Balasan 200: `{ asset }` dengan `faceImages` baru di akhir.
- Galat: 400 aset bukan Karakter (`"Detail wajah hanya untuk aset Karakter."`), 400 sudah 4
  (`"Maksimal 4 detail wajah per karakter."`), 400 berkas kosong, 404 aset, 413 lebih dari 20 MB, 415 bukan PNG/JPEG.
- Gambar disajikan di `/asset-images/<id proyek>/<file>` seperti gambar aset.

### 4.2 `POST faces/order` (urutkan)

- Badan JSON: `{ "faceImageIds": ["ai_…", …] }`, harus berisi semua id detail wajah aset ini, masing-masing sekali.
- Balasan 200: `{ asset }`. Galat 400 bila tidak lengkap, ada duplikat, atau ada id asing.
- Urutan tidak menyentuh canvas; urutan baru dipakai di generate berikutnya.

### 4.3 `DELETE faces/<id detail wajah>` (hapus)

- Berkas dipindah ke `trash/` proyek (bukan dimusnahkan). Balasan 200: `{ asset }`. 404 bila id tidak ada.
- Media node-nya di canvas tidak dihapus (KA2); hanya tidak dikirim lagi sebagai acuan.

Semua perubahan memancarkan event `asset` biasa (`{ projectId, id, asset }`).

## 5. Pasang ke canvas (`POST assets/<aid>/topview`)

Urutan untuk Karakter dengan detail wajah, sesudah langkah lama (kartu, gambar utama, `primaryReferenceIds`):

1. `get_topview_canvas_state` sekali untuk mencari slot kosong.
2. Untuk tiap detail wajah yang belum ada di `faceNodes` canvas ini: `prepare_topview_canvas_media_upload`, PUT,
   `create_topview_canvas_media_node` (judul `"<nama aset>, detail wajah <n>"`) di baris aset (`y = -630`, kolom kosong
   pertama), lalu `faceNodes` disimpan segera.
3. Detail wajah **tidak** dilekatkan ke kartu aset dan tidak masuk `primaryReferenceIds` kartu. Alasannya di bagian 8.

- Pasang ulang hanya mengirim detail wajah yang belum terkirim. Detail wajah yang dihapus lokal tetap ada di canvas.
- Gagal di tengah: detail wajah yang sudah terkirim tetap tercatat; coba lagi melanjutkan sisanya.

## 6. Generate panel

### 6.1 Status acuan per aset

`referenceStatus` (`server/plan.mjs`) bertambah satu nilai, dicek sesudah `no-primary`:

| Kode | Arti | Akibat |
|---|---|---|
| `no-faces` | Karakter punya detail wajah yang belum dikirim ke canvas proyek | generate ditahan, sama seperti `no-primary`. Pesan di `referenceIssues[].message` dan `problems`: `Aset "<nama>" punya detail wajah yang belum dikirim ke canvas. Pasang ke canvas lagi, atau kirim tanpa acuan.` |

Karakter tanpa gambar utama tetap `no-image` (teks saja); detail wajahnya tidak dikirim.

### 6.2 Input acuan

Per aset yang siap, urut `panel.assetIds`:

```json
[
  { "role": "reference_image", "source": { "kind": "canvas_node", "nodeId": "<kartu>", "selection": "primary" }, "mention": { "shortCode": "chr_1" } },
  { "role": "reference_image", "source": { "kind": "canvas_node", "nodeId": "<media detail wajah 1>" } },
  { "role": "reference_image", "source": { "kind": "canvas_node", "nodeId": "<media detail wajah 2>" } }
]
```

- Detail wajah tanpa `mention` dan tanpa `selection`; urutannya mengikuti `faceImages`. Bila batas acuan tidak cukup,
  hanya detail wajah yang lolos bagi rata (6.3) yang dikirim, selalu dari urutan pertama.
- Preview: `items[].references[]` bertambah `faceNodeIds` (array, kosong untuk aset lain). `items[].inputs` berisi
  semua input di atas. Perkiraan kredit memakai `inputImageCount = inputs.length`.

### 6.3 Batas jumlah acuan

> Aturan bagi rata di bawah **mengubah keputusan 26** ("kelebihan acuan dibuang dari urutan terakhir"): usulan tim
> setelah audit 25 Nov 2026, **menunggu konfirmasi Ay**. Sebabnya: panel 5 Karakter dengan 4 detail wajah masing-masing
> di Seedream 5.5 (batas 10) mengirim 4 detail wajah untuk Karakter pertama, 1 untuk yang kedua, dan tidak ada untuk
> tiga sisanya, lalu wajah di hasil tidak mirip.

- Batas = batas efektif model: `tasks.image_edit.roles[reference_image].max` dari capabilities (sekarang 16),
  diturunkan `server/reference-limits.mjs` bila backend Topview menerima lebih sedikit (Seedream 5.5: 10, dan batas
  yang dipelajari dari galat "reference images cannot exceed N"). `GET models` dan `items[].referenceMax` di preview
  sudah memuat batas efektif.
- Yang dihitung: jumlah gambar yang dikirim (kartu + detail wajah), bukan jumlah aset.
- Lewat batas, detail wajah dipangkas dengan bagi rata (`shareFaces` di `server/plan.mjs`, salinan klien `sentFaces`
  di `public/js/aset.js`); generate tetap jalan:
  1. Gambar utama semua aset acuan selalu dikirim.
  2. Sisa tempat dibagi bergilir: putaran 1 memberi tiap Karakter detail wajah ke-1 (urut `faceImages`), putaran 2
     detail wajah ke-2, dan seterusnya sampai tempat habis. Aset tanpa detail wajah dilewati tanpa memakai giliran.
  3. Di putaran yang tidak cukup untuk semua, yang didahulukan: aset yang disebut `@` lebih dulu di prompt panel,
     lalu aset yang tidak disebut (dari "Pilih aset") urut `panel.assetIds`.
  4. Urutan input tidak berubah (6.2): berkelompok per aset urut `panel.assetIds`, gambar utama lalu detail wajah
     yang lolos.
- Contoh di batas 10: 5 Karakter x 4 detail wajah menjadi gambar utama + detail wajah ke-1 untuk tiap Karakter;
  3 Karakter x 4 detail wajah menjadi 3 gambar utama + 7 detail wajah (3, 2, 2; yang 3 adalah Karakter yang disebut
  pertama di prompt).
- Preview: `items[].droppedFaces` = jumlah detail wajah yang tidak ikut; `references[].faceNodeIds` dan `inputs`
  hanya memuat yang dikirim.
- UI (permintaan Ay 25 Nov 2026): bila semua gambar utama + semua detail wajah aset acuan melebihi batas, panel Scene
  dan dialog Generate menampilkan blok peringatan berjudul (`referenceNotice` di `public/js/aset.js`): nama model,
  jumlah gambar, batasnya, jumlah detail wajah yang tidak dikirim, dan saran. Pas di batas: tidak ada peringatan.
- Gambar utama saja sudah melebihi batas: `problems` berisi
  `Panel ini punya <n> acuan gambar tanpa detail wajah, <model> menerima paling banyak <max>. Kurangi aset yang di-@ atau dipilih di panel ini, atau kirim tanpa acuan.`
  dan `POST generate` menjawab 400 tanpa submit. Bila panel tidak punya detail wajah, " tanpa detail wajah" tidak
  ditulis.
- Pemeriksaan ulang sesudah `CAPABILITY_VERSION_EXPIRED` (`planStillValid`) juga memakai jumlah input ini.

### 6.4 Prompt akhir

Urutan bagian tidak berubah: prompt panel, paragraf aset, gaya visual, deskripsi aset Style. Sejak 29 Nov 2026 panel
dengan Karakter acuan ditambah paragraf kunci wajah paling akhir, termasuk aturan profil kiri dan kanan detail wajah
3-in-1 (`kontrak-kunci-wajah.md`); contoh di bawah memakai setelan itu dalam keadaan mati.

- Sebutan di prompt panel:
  - aset yang dikirim sebagai acuan: sebutan **pertama** menjadi `<<@shortCode>>`, sebutan berikutnya menjadi nama aset;
  - aset yang belum jadi acuan (belum terpasang, teks saja, Style, atau "kirim tanpa acuan"): menjadi nama aset.
    Deskripsinya tetap masuk paragraf aset seperti sebelumnya.
- Paragraf aset acuan:
  - tidak disebut di prompt: `Identity reference <<@chr_1>>: <deskripsi>` (sama seperti sebelumnya);
  - sudah disebut di prompt: `Identity reference <nama>: <deskripsi>`, supaya tiap `<<@shortCode>>` muncul sekali dan
    jumlah token sama dengan input bermention.
  - Karakter dengan detail wajah: ditambah `Face close-up references for <nama>: <n> image(s).`, dengan `<n>` jumlah
    detail wajah yang benar-benar dikirim (6.3); kalimat ini tidak ditulis bila tidak ada yang dikirim.

Contoh, prompt panel `@{as_…} melompat, @{as_…} tersenyum.` untuk Rina dengan 2 detail wajah:

```
<<@chr_1>> melompat, Rina tersenyum.

Identity reference Rina: Woman in chrome jacket. Face close-up references for Rina: 2 images.

<gaya visual>
```

## 7. Hapus aset yang disebut

- `DELETE assets/<aid>`: panel yang menyebut aset itu dihitung "memakai" (409 `asset-in-use` tanpa `?confirm=1`, sama
  seperti sebelumnya).
- Dengan konfirmasi: tiap token `@{<aid>}` di prompt panel diganti nama aset, id dilepas dari `assetIds`, berkas gambar
  utama dan detail wajah dipindah ke `trash/`. Kartu dan media node di canvas tidak dihapus.
- Event `asset`: `{ projectId, id, asset: null, detachedPanelIds, rewrittenPrompts: [{ panelId, prompt }] }`. UI
  mengganti teks prompt panel itu dengan `prompt` dari event.

## 8. needs-verification: cara mengirim detail wajah ke Topview

Dokumen plugin Topview 1.0.6 (`operate-topview-canvas/references/canvas-mcp-api.md` §3.4,
`canvas-agent-workflows/references/reference-resolution.md`, `recipes/asset-product.md`) memberi dua jalan:

| Jalan | Isi dokumen | Status |
|---|---|---|
| **A (dipakai)**: detail wajah sebagai media node sendiri, dikirim `canvas_node` + `nodeId` media, role `reference_image` | Tabel Reference Resolution: "Generated keyframe / image node" dan "Local extract … prepare → PUT → media `canvas_node`" dengan role sesuai capability. Jumlah input jelas, batas 16 bisa dihitung tepat | Terdokumentasi. Belum dicoba dengan akun asli |
| B: detail wajah dilekatkan ke kartu, `primaryReferenceIds: [utama, wajah…]`, kirim kartu dengan `selection: "all_enabled"` atau `"reference_ids"` + `referenceIds` | `selection?: primary\|cover\|all_enabled\|reference_ids\|bound_voice` dan `referenceIds?: string[]` ada di skema §3.4, tapi arti "enabled", isi `referenceIds`, dan cara Topview menghitung gambar dari satu input kartu tidak dijelaskan. Kartu aset disebut punya satu slot gambar ("单内容槽语义", anak lama di-eject) | Tidak dipakai sampai terbukti |

Kenapa A: semua bagiannya ada di dokumen, tidak menyentuh slot gambar kartu, dan jumlah gambar = jumlah input sehingga
batas 16 dari capabilities bisa dicek sebelum submit. Kekurangannya: canvas berisi node gambar tambahan di baris aset,
dan Topview tidak tahu secara struktur bahwa detail wajah milik kartu itu (hanya lewat kalimat di prompt).

Penukaran ke B cukup di dua tempat: `referenceInputs` di `server/plan.mjs` (bentuk input) dan `sendFaces` di
`server/asset-topview.mjs` (lekatkan ke kartu + patch `primaryReferenceIds`). Skema `faceImages` dan `faceNodes`
dipakai kedua jalan, jadi tidak perlu migrasi.

Yang harus dibuktikan dengan akun asli sebelum B dipertimbangkan (butuh izin Ay, submit berbayar):
1. Apakah `set_topview_canvas_node_parent` untuk media kedua ke kartu yang sama mengeluarkan gambar utama.
2. Apakah submit dengan satu input kartu `selection: "all_enabled"` dihitung sebagai beberapa gambar acuan.
3. Untuk A: apakah submit asli menerima `reference_image` tanpa `mention` (skema menyatakan `mention` opsional; tiruan
   menerimanya).

## 9. Belum di paket ini

- UI (menunggu mockup Uci dan persetujuan Ay): penampil chip, daftar `@`, pengelola detail wajah.
- Detail wajah dari gambar panel ("Jadikan detail wajah"); sekarang hanya unggah berkas.
- Sebutan `@` di prompt klip video (`clip.prompt`) dan di Scene node Topview.
- Detail wajah untuk video (`video_edit` reference_image); klip video tetap memilih acuan node sendiri.

## 10. Sempurnakan Judul panel dan Prompt visual dengan Claude

Permintaan Ay 27 Nov: tombol Claude untuk Judul panel dan Prompt visual yang membaca isian Ay lalu menyempurnakannya,
dan menandai orang otomatis.

| Rute (`/api/projects/<id>`) | Isi | Jawaban |
|---|---|---|
| `POST /claude/panel-polish` | `{ panelId }` | `{ job }`, `kind: "panel-polish"`, `panelId`; pantau lewat `GET /api/claude/jobs/<id>` |

- Layar menyimpan ketikan yang tertunda dulu (`flushSaves`), jadi server membaca judul dan prompt yang tampil. Judul dan
  prompt keduanya kosong: 400. Panel tidak ada: 404. Galat Claude sama dengan fitur Claude lain. Tidak memotong kredit.
- Bahan: brief, gaya proyek dan gaya khusus scene (disebut sudah ditambahkan otomatis), isian scene, judul dan prompt panel
  lain di scene itu (sebutan sebagai nama), judul dan prompt panel sasaran (token apa adanya), dan daftar token yang boleh
  ditulis: semua Karakter proyek `@{as_…}`, setelan Karakter yang bergambar `@{as_…/os_…}`, dan aset lain yang sudah ada
  di `assetIds` panel.
- Schema: `{ title (1 sampai 120), prompt (1 sampai 3500) }`.
- Perapian di server (`panelPolishFromClaude`), supaya hasil pasti diterima `PATCH panels/<pid>` (bagian 3):
  token di judul jadi nama; token Ay disimpan apa adanya; id yang tidak ada di proyek dibuang; aset non-Karakter yang belum
  dipilih dan Karakter baru di atas batas 8 aset jadi nama biasa; setelan tanpa gambar jadi setelan utama; token baru untuk
  karakter yang sudah disebut mengikuti token pertamanya (setelan pilihan Ay menang). Semua itu disebut di `notes`.
  Token Ay yang hilang dari jawaban: `invalid-output`, karena memakainya akan melepas aset.
- Hasil hanya di `job.result`: `{ title, prompt, added, notes }`, `added` = id aset yang baru disebut. Tidak ada yang
  tersimpan sampai layar mengirim `title` dan `prompt` lewat `PATCH panels/<pid>` (tombol "Pakai tulisan Claude");
  isian Prompt visual lalu menampilkan sebutannya sebagai blok `@nama` seperti ketikan sendiri.

## 11. Tambah adegan dengan Claude

Permintaan Ay 27 Nov: lembar storyboard menahan generate karena scene baru punya 1 panel berisi Prompt visual, jadi Claude
juga bisa menyusun panel (adegan) tambahan untuk scene.

| Rute (`/api/projects/<id>`) | Isi | Jawaban |
|---|---|---|
| `POST /claude/scene-panels` | `{ sceneId, count }` | `{ job }`, `kind: "scene-panels"`, `sceneId`, `count`; pantau lewat `GET /api/claude/jobs/<id>` |
| `POST /scenes/<sid>/panels` | `{ items: [{ title, prompt }] }` | `{ project, panelIds }`, panel baru di akhir scene sesuai urutan `items` |

- `count` bilangan bulat 1 sampai 8 (`MAX_NEW_PANELS` di `store.mjs`), selain itu 400. Scene tidak ada: 404. Scene tanpa
  Konsep, Lirik, Catatan adegan, dan tanpa panel berisi Prompt visual: 400 sebelum Claude dipanggil. Aplikasi tidak punya
  batas jumlah panel per scene; batas 9 frame lembar storyboard hanya ditampilkan sebagai keterangan. Tidak memotong kredit.
- Bahan: brief, gaya proyek dan gaya khusus scene (disebut sudah ditambahkan otomatis, jangan diulang), isian scene, semua
  panel scene berurutan (judul dan prompt, sebutan sebagai nama), dan daftar token yang boleh ditulis: semua Karakter
  proyek, setelan Karakter yang bergambar, dan aset non-Karakter yang dipakai panel mana pun di scene itu.
- Schema: `{ panels: [{ title, prompt }] }` dengan `minItems` dan `maxItems` sama dengan `count`; `title` dan `prompt`
  sama dengan schema bagian 10.
- Perapian (`scenePanelsFromClaude`): tiap adegan dirapikan dengan `panelPolishFromClaude` untuk panel kosong (aturan
  bagian 10: id karangan dibuang, aset non-Karakter di luar scene jadi nama biasa, batas 8 aset per adegan, setelan tanpa
  gambar jadi setelan utama, token di judul jadi nama). Adegan yang prompt-nya kosong sesudah dirapikan dibuang dan disebut
  di `notes`; semua adegan bermasalah berarti `invalid-output`. Adegan di atas `count` dipotong.
- Hasil hanya di `job.result`: `{ panels: [{ title, prompt, added, notes }], notes }`. Tidak ada panel yang dibuat sampai
  layar mengirim adegan yang masih dicentang lewat `POST /scenes/<sid>/panels` dengan `items`.
- `POST /scenes/<sid>/panels` dengan `items` (1 sampai 8): tiap item dicek dengan aturan `PATCH panels/<pid>` untuk panel
  kosong (bagian 3, termasuk token setelan), `prompt` wajib berisi, `title` kosong jadi judul bawaan menurut letaknya
  ("Panel N" atau "Sub N", kontrak-sub-adegan.md bagian 2). `assetIds` diisi dari
  sebutan di prompt; `model` null (ikut proyek) seperti tombol Tambah panel. Satu item salah: 400 dan tidak ada panel yang
  dibuat. Tanpa `items`, rute ini tetap membuat satu panel kosong seperti sebelumnya.
- UI: pulau "Adegan baru dari Claude" di bawah isian panel (dan di bawah keadaan scene tanpa panel), dengan pilihan jumlah
  1 sampai 8 (bawaan 3). Tombol "Tambah adegan dengan Claude" di sebelah Tambah panel dan di rel membawa fokus ke pulau itu.
  Draf tampil sebagai daftar bercentang; "Tambahkan N adegan" membuat yang dicentang lalu memilih panel baru pertama.
- Penahanan lembar storyboard kurang dari 2 panel berisi Prompt visual (`sheetFramesProblem`, kontrak-aset.md bagian 10)
  kini menyarankan "Tambah adegan dengan Claude" di scene itu.
- Orang bernama (laporan Ay 27 Nov 2026: adegan Claude menulis "Andi" untuk karakter Siswandi): prompt Tambah adegan
  dan Sempurnakan panel memuat aturan `NAMED_PEOPLE_RULE` (`server/claude-content.mjs`): orang bernama hanya karakter dari
  daftar "Aset yang boleh disebut", ditulis sebagai tokennya; jangan mengarang nama orang; nama panggilan yang jelas
  bagian dari nama karakter di daftar boleh jadi token karakter itu hanya bila isian scene atau panel menyebut nama
  panggilan itu untuk karakter tersebut; kalau ragu atau orangnya tidak ada di daftar, tulis peran dan cirinya tanpa
  nama. Berlaku juga untuk `title`. Hanya instruksi: server tidak memetakan nama. Tes: `test/identitas-acuan.test.mjs`.

## 12. Perintah ke Claude untuk semua adegan scene

Permintaan Ay 27 Nov: di sebelah kanan "Sempurnakan dengan Claude" ada tombol "Perintah ke Claude". Ay menulis perintah
bebas, Claude mengusulkan perubahan untuk semua panel (adegan) scene yang sedang dibuka: mengubah, menghapus, menambah,
atau menyusun ulang. Tidak memotong kredit.

| Rute (`/api/projects/<id>`) | Isi | Jawaban |
|---|---|---|
| `POST /claude/scene-command` | `{ sceneId, instruction, panelId? }` | `{ job }`, `kind: "scene-command"`, `sceneId`, `panelId` (atau null), `instruction`; pantau lewat `GET /api/claude/jobs/<id>` |
| `POST /scenes/<sid>/panel-plan` | `{ edits, adds, order }` | `{ project, panelIds }` (id panel baru sesuai urutan `adds`) |
| `DELETE /panels/<pid>` | | rute hapus panel yang sudah ada (gambar pindah ke trash) |

- `instruction` wajib berisi (setelah di-trim) dan paling banyak 1.000 karakter, selain itu 400 "Tulis perintah untuk
  Claude dulu." atau "Perintah maksimal 1000 karakter." sebelum Claude dipanggil. Scene tidak ada: 404. Satu job Claude
  pada satu waktu seperti fitur lain (409 `busy`).
- `panelId` (27 Nov, laporan Ay "perintah di sub malah membuat panel baru"): panel yang sedang dibuka saat perintah
  dikirim. Layar selalu mengirimnya; rute tanpa `panelId` tetap diterima (perilaku lama). Panel yang tidak ada di scene
  itu: 404. Penyebab yang terbukti: job lama tidak tahu panel yang dibuka, dan dua perintah Ay ("ini buat siswandi
  membuka pintu ...", "ini fokus siswandi saat buka pintu ...") dijawab Claude dengan `tambah`, termasuk satu sesudah
  panel utama 02 yang akan menjadi panel utama baru. Aturan larangan melepas sebutan juga mendorong Claude membuat panel
  pengganti. Dengan `panelId`:
  - Bahan menandai panel itu ("--- Panel 01.3, id …, sub adegan dari Panel 01, PANEL YANG SEDANG DIBUKA AY ---").
  - Prompt: perintah yang menyebut "ini", "adegan ini", "panel ini", "sub ini", atau tidak menyebut sasaran berlaku untuk
    panel itu (sub adegannya hanya bila diminta); utamakan `ubah`, `tambah` hanya bila perintah jelas meminta adegan baru
    dan tidak sebagai pengganti panel yang diminta diubah; tambah tanpa letak memakai panel itu sebagai acuan (jadi sub
    sejajar bila panel itu sub); "sub dari ini" memakai `place: "sub"`.
  - Keputusan Tia: `ubah` untuk panel yang dibuka boleh melepas sebutan bila perintah meminta orang itu keluar. Draf
    membawa catatan "Sebutan X dilepas dari panel ini. Asetnya ikut lepas dari panel saat perubahan ini diterapkan.",
    dan Ay tetap mencentang sendiri. Panel lain tetap memakai aturan lama (ubah yang melepas sebutan dibuang). Alasan:
    perintah Ay yang dilaporkan justru meminta orang keluar dari sub yang dibuka; tanpa pengecualian ini Claude hanya
    bisa menolak atau membuat panel baru.
- Bahan: brief (cerita), isian scene, semua panel scene berurutan (nomor, id, judul, prompt dengan token apa adanya, nama
  aset terpilih, sudah punya gambar atau belum dan berapa versi), daftar token yang boleh ditulis (aturan bagian 11:
  semua Karakter, setelan bergambar, aset non-Karakter yang dipakai scene), `NAMED_PEOPLE_RULE`, lalu perintah Ay di akhir
  blok bahan. Gaya proyek dan gaya khusus scene tidak dikirim, karena ditambahkan otomatis saat generate.
- Schema: `{ summary, operations: [{ type, panelId, title, prompt, reason }], order: [id] }`, `type` salah satu `ubah`,
  `hapus`, `tambah`, paling banyak 40 operasi. Isian yang tidak dipakai sebuah operasi berupa teks kosong. Pada `tambah`,
  `panelId` adalah panel acuan (kosong = di akhir scene). `place` (tidak wajib, supaya jawaban tanpa isian itu tetap sah):
  `""` = tepat sesudah panel acuan pada tingkat yang sama, `"sub"` = sub terakhir panel acuan. `order` kosong bila urutan
  tidak berubah.
- Perapian (`sceneCommandFromClaude`, dihitung terhadap scene sesudah Claude selesai menulis):
  - Operasi dengan id panel yang tidak ada di scene dibuang, jumlahnya disebut di `notes`. Operasi kedua untuk panel yang
    sama dibuang. Tambah lebih dari 8 (`MAX_NEW_PANELS`) dibuang. Tambah dengan panel acuan karangan ditaruh di akhir scene
    dengan catatan.
  - Teks ubah dan tambah dirapikan dengan `panelPolishFromClaude` (bagian 10) memakai aset scene: id aset karangan dibuang,
    aset non-Karakter di luar scene jadi nama biasa, paling banyak 8 aset per panel, setelan tanpa gambar jadi setelan
    utama, token di judul jadi nama.
  - Ubah: isian kosong berarti tidak diubah; isian yang sama dengan sekarang dianggap tidak berubah; ubah tanpa perubahan
    dibuang. Keputusan Tia: ubah yang menghapus sebutan Ay yang sudah ada di panel itu dibuang dengan catatan, juga bila
    perintahnya meminta orang itu keluar dari panel. Server tidak bisa memastikan perintah memang memintanya, dan melepas
    sebutan berarti melepas aset beserta acuan wajahnya, jadi Ay yang menghapus sebutan itu sendiri di Prompt visual.
    Prompt meminta Claude menyebut hal itu di `summary`. Sebutan hanya ikut hilang bila panelnya dihapus. Pengecualian
    sejak 27 Nov: ubah untuk panel `panelId` (panel yang dibuka) boleh melepas sebutan, dengan catatan (lihat `panelId`).
  - Hapus membawa `images` (jumlah gambar panel saat Claude selesai) dan `reason`.
  - `order`: id karangan atau ganda dibuang, panel yang tidak disebut menyusul dalam urutan sekarang (termasuk panel yang
    dihapus, supaya tetap cocok dengan data server sampai DELETE terkirim). Urutan yang sama dengan sekarang menjadi null.
- Hasil hanya di `job.result`: `{ summary, operations: [{ type: "ubah", panelId, title|null, prompt|null, reason, added,
  notes } | { type: "hapus", panelId, reason, images } | { type: "tambah", after|null, under|null, title, prompt, added,
  notes }], order|null, notes }`. `under` berisi panel acuan bila `place` "sub" (lalu `after` null). Jawaban yang lolos schema tidak pernah menggagalkan job; rencana boleh kosong (Claude tidak
  mengusulkan perubahan). JSON rusak dan batas pemakaian menjadi galat job seperti fitur lain.
- `POST /scenes/<sid>/panel-plan` (semua-atau-tidak-sama-sekali): `edits` [{ panelId, title?, prompt? }] dicek dengan aturan
  `PATCH panels/<pid>` (bagian 3, `assetIds` ikut sebutan), `adds` (0 sampai 8) [{ title, prompt, after, parentId? }]
  dengan aturan `items` bagian 11 (`parentId` = sub terakhir panel itu, wajib dengan `after` null; letak lain lihat
  kontrak-sub-adegan.md bagian 8, batas kedalaman dan 9 sub per induk berlaku), `order` null atau semua id panel scene
  sekarang. Semua dicek dulu, lalu disimpan sekaligus dalam satu
  tulis proyek. Satu isian salah: 400; panel yang hilang atau bertambah sejak Claude membaca scene (id edit, `after`, atau
  `order` tidak cocok): 409 `scene-changed`. Dalam dua kasus itu tidak ada yang berubah. Beberapa tambah dengan `after`
  yang sama tetap berurutan. Rencana tanpa edit, tanpa tambah, dan tanpa urutan: 400.
- Urutan terapkan di layar (`applySceneCommand` di `public/js/store.js`): ketikan tertunda dikirim dulu, lalu satu
  `POST panel-plan` untuk ubah, tambah, dan urutan yang dicentang. Bila ditolak, tidak ada yang berubah dan hapus tidak
  dijalankan. Bila diterima, hapus yang dicentang lewat `deletePanels`: panel langsung hilang dari layar dengan satu pesan
  dan satu Urungkan yang mengembalikan semuanya ke tempat masing-masing; `DELETE panels/<pid>` per panel baru terkirim
  setelah 10 detik (mekanisme hapus-urungkan yang sudah ada). Jadi hapus tidak atomik dengan langkah pertama: bila satu
  DELETE ditolak server (misalnya panelnya mulai membuat gambar), panel itu muncul lagi dengan pesan galat, sedangkan ubah,
  tambah, dan hapus lain tetap berlaku. Aplikasi ditutup sebelum 10 detik: panel yang menunggu dihapus tetap ada.
- UI: tombol "Perintah ke Claude" di kanan "Sempurnakan dengan Claude" membuka isian perintah (maks 1.000, penghitung
  karakter, fokus langsung ke isian, Escape menutup dan mengembalikan fokus ke tombol, Ctrl+Enter mengirim), dengan
  Batal dan Kirim ke Claude. Selama berjalan: kotak waktu berjalan dan "Batalkan perintah". Hasil: ringkasan Claude,
  perintah yang dikirim, lalu daftar operasi bercentang (bawaan dicentang). Ubah tampil beda per kata seperti bagian 10;
  hapus menyebut alasan dan jumlah gambar yang ikut pindah ke trash; tambah tampil dengan letak dan nomor pohon yang akan
  dipakainya ("Sub baru 01.4 di bawah Panel 01, sesudah 01.3", "Sub baru 01.3.1 di bawah Panel 01.3", "Panel utama baru
  03, sesudah Panel 02", "Panel utama baru di akhir scene"; nomor dihitung seolah semua tambah di tempat yang sama
  diterapkan); urutan tampil sebagai daftar bernomor. Label isian menyebut panel yang dibuka ("Perintah untuk Panel 01.3
  atau adegan lain di scene ini"), baris perintah di hasil menyebut "dari Panel 01.3 (adegan ini)", dan operasi untuk
  panel itu diberi ", adegan ini" di judulnya. Operasi yang tidak bisa diterapkan lagi (panelnya sudah tidak ada, atau hapus
  panel yang sedang membuat gambar) dikunci dengan alasan. Tombol "Terapkan N perubahan" dan "Buang". Galat memakai kotak
  galat Claude dengan Coba lagi (perintah yang sama) dan Tutup.
- Log (27 Nov): baris "Claude (scene-command)" kini membawa `sceneId` dan `panelId` (dulu `sceneId` null karena tidak
  dikirim ke runner). Sesudah job selesai ada satu baris audit "Perintah ke Claude: N operasi diusulkan" dengan
  `detail.command` { jobId, sceneId, panelId, instruction, summary, operations [{ type, panelId, after, under, title }],
  order (true/false), notes }. Keputusan Tia: teks perintah dan ringkasan disimpan karena job hanya di memori dan hilang
  saat aplikasi ditutup, sedangkan isinya tulisan Ay sendiri tanpa token login atau data rahasia; prompt lengkap dan
  prompt visual usulan tidak disimpan supaya log tetap kecil. Job gagal atau batal tidak punya baris audit; galatnya
  tetap tercatat di baris Claude.
- Tes: `test/perintah-scene-claude.test.mjs` (server, tiruan Claude), `test/perintah-ui.test.mjs` (modul klien,
  fetch dan jam tiruan; letak tambah dan tanda "adegan ini"), dan `test/sub-adegan.test.mjs` (perintah dari panel sub).
