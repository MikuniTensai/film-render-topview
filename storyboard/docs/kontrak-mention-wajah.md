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

Urutan bagian tidak berubah: prompt panel, paragraf aset, gaya visual, deskripsi aset Style.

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
