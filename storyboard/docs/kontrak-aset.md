# Kontrak aset proyek: skema v4, rute, prompt, dan draf Claude

- Paket A1 sampai A4 dari `docs/rencana-ui-referensi-4/RENCANA-ASET.md` (repo utama). Ditulis Tia, 2026-11-25, cabang
  `jalur/aset`. Bagian 1 sampai 5 adalah lapis A. B1 (asset node di canvas), B2 (generate dengan acuan), dan G1 (model
  per panel, dari `RENCANA-VIDEO.md`) ditambahkan di bagian 7 sampai 9; ringkasannya di "Perubahan".
- Dasar keputusan: Ay no. 19 di `KEPUTUSAN-G0.md` (KA1 sampai KA4 bawaan: aset per proyek; NiteMovie tidak pernah
  menghapus node canvas; Scene node ditunda; Claude mengusulkan aset sebagai draf).
- Mockup `mockup/2026-11-25-aset/mockup-v1.html` (sha256 `1274f18d…2271`) **SETUJU** (keputusan Ay no. 20, usulan
  Uci 1 sampai 6 dipakai). Label dan perilaku di bawah yang berasal dari mockup ditandai "usulan Uci".
- Pola yang dipakai ulang: galat dan job dari `kontrak-claude.md` bagian 3 dan 5, penjaga Host/Origin/Content-Type di
  `index.mjs`, "hapus" = pindah ke `trash/`.

## Perubahan

### 2026-11-27, lembar storyboard per scene (Tia)

1. **Panel punya `storyboardSheet`** (opsional, bagian 10.1). `PATCH panels/<pid>` menerima `{ storyboardSheet: true | false }`.
2. **Rencana generate bertambah `storyboard`** untuk panel yang dicentang (bagian 10.2); panel lain tidak berubah.
3. **Job dan gambar panel bertambah `storyboard`** (bagian 10.3). Lembar tidak mengganti gambar aktif yang sudah ada.

### 2026-11-25, B1 + B2 + G1 (Tia, `jalur/aset`)

Untuk sesi UI A5/A6 di `aset-ui`. Yang lama tetap berlaku kecuali disebut di sini.

1. **Mockup**: Mockup Aset v1 SETUJU (keputusan Ay no. 20, sha256 `1274f18d…2271`). Label "usulan Uci" di bawah kini
   label yang disetujui.
2. **Baru: status pemasangan Topview per aset** (bagian 7). `asset.topview[canvasId]` kini terisi; bentuk dan cara UI
   menurunkan lima status mockup (belum terpasang, memasang, menunggu Topview, terpasang, gagal) di 7.2.
3. **Rute baru**: `POST assets/<aid>/topview` (Pasang ke canvas) dan `POST assets/<aid>/topview/refresh`
   (segarkan status, baca saja). Bagian 7.1.
4. **PATCH aset berubah perilaku**: bila `name` atau `description` ada di badan dan aset terpasang di canvas proyek,
   kartu di Topview ikut diperbarui. Gagal tidak membatalkan simpanan lokal (balasan tetap 200, `error` di pemetaan).
5. **Panel punya `model`** (G1, bagian 9): `PATCH panels/<pid>` menerima `{ model: "<id model>" | null | "" }`.
6. **`GET models` bertambah `tasks`** per model (bagian 9.1). Field lama (`model`, `displayName`, `preferred`,
   `required`, `defaults`, `enums`) tetap, sama dengan task `text_to_image`.
7. **`POST generate/preview` dan `POST generate` menerima `withoutReferences: [panelId…]`** ("kirim tanpa acuan"), dan
   tiap item preview bertambah field (bagian 8.2).
8. **Rekaman gambar panel** bertambah `taskType`, `assetIds`, `referenceNodeIds` (bagian 8.4).
9. Bagian 6 "Belum di paket ini" diperbarui.

## 1. Skema proyek versi 4

Lanjutan versi 3 (`kontrak-claude.md` bagian 6). Tidak ada field yang dihapus.

| Lokasi | Field | Bawaan migrasi | Isi |
|---|---|---|---|
| proyek | `assets` | `[]` | daftar aset, urutan dibuat |
| panel | `assetIds` | `[]` | id aset terpilih, urutan pilihan; maks 8 |
| aset | `id` | | `as_` + 12 hex |
| aset | `kind` | | `style`, `character`, `prop`, `environment`, `custom` |
| aset | `name` | | 1 sampai 80 setelah trim. Tidak dikirim ke Topview |
| aset | `description` | `''` | maks 600. Dikirim ke Topview di prompt akhir (bagian 4) |
| aset | `prompt` | `''` | maks 3500. Untuk gambar aset dibuat khusus (B1); belum ada rute generate |
| aset | `images` | `[]` | maks 12, lihat bawah |
| aset | `activeImageId` | `null` | gambar utama; gambar pertama otomatis jadi utama |
| aset | `job` | `null` | dipakai B1 (gambar Tier C); selalu `null` di lapis A |
| aset | `draft` | `null` | draf deskripsi dari Claude (bagian 5.2) |
| aset | `topview` | `{}` | dipakai B1, per canvas. Tidak pernah berisi `uploadUrl` |
| aset | `createdAt`, `updatedAt` | | ISO |

Gambar aset:

```json
{ "id": "ai_0123456789ab", "file": "ai_0123456789ab.png", "mime": "image/png", "bytes": 1234,
  "source": "upload" | "panel", "from": { "panelId": "pn_…", "imageId": "img_…" } | null,
  "originalName": "m1-acuan.png" | null, "createdAt": "…" }
```

- `source: 'generate'` dicadangkan untuk B1.
- `originalName` hanya teks tampilan ("Diunggah: m1-acuan.png" di mockup): bagian setelah `/` atau `\` terakhir, tanpa
  karakter kontrol, maks 120. Path berkas selalu `ai_<12 hex>.<png|jpg|webp>` buatan server.
- Berkas di `data/projects/<id>/assets/`. Gambar panel yang dijadikan aset **disalin**, jadi menghapus gambar panelnya
  tidak menyentuh aset (klaim mockup "Bila gambar ini nanti dihapus dari Galeri, asetnya tetap ada": terbukti di tes).
- Migrasi: `upgradeProject()` menaikkan versi 1, 2, dan 3 langsung ke 4. Salinan `project.v<lama>.json` dibuat sekali
  sebelum upgrade pertama dan tidak pernah ditimpa. Proyek versi 4 yang dimuat ulang tidak ditulis lagi.

Label kategori untuk UI (usulan Uci, disetujui lewat keputusan no. 20): `character` Karakter, `prop` Prop, `environment` Lokasi, `style`
Gaya, `custom` Lainnya. Server hanya menerima nilai `kind` di atas. "Produk" ada di mockup tapi tidak di server: rencana
dan KA bawaan tidak memasukkan aset Product. Bila Ay memilih Produk, `ASSET_KINDS` di `store.mjs` ditambah satu nilai.

## 2. Rute

Semua di bawah `/api/projects/<id>/`, kena penjaga Host dan Origin. Galat: `{ error, code? }` seperti biasa; 400 tanpa
`code`, 404 untuk proyek, aset, panel, atau gambar yang tidak ada di proyek ini (aset proyek lain = 404).

| Rute | Badan | Balasan |
|---|---|---|
| `GET assets` | | `{ assets }` (juga ada di `GET /api/projects/<id>`) |
| `POST assets` | `{ kind, name, description?, prompt?, fromImage? }` | `{ asset }` |
| `PATCH assets/<aid>` | subset `{ kind, name, description, prompt, activeImageId }` | `{ asset }` |
| `DELETE assets/<aid>` | query `?confirm=1` bila dipakai panel | `{ ok: true }` |
| `POST assets/<aid>/images` | **berkas mentah**, query `?name=<nama berkas asli>` | `{ asset }` |
| `POST assets/<aid>/images/from-panel` | `{ panelId, imageId }` | `{ asset }` |
| `DELETE assets/<aid>/images/<imageId>` | | `{ asset }` |
| `POST assets/<aid>/draft/apply` | bagian 5.2 | `{ asset }` |
| `PATCH panels/<pid>` (perluasan) | `{ assetIds: [...] }` | `{ ok: true }` |
| `POST claude/assets` | `{ instruction? }` | `{ job }` (bagian 5.1) |
| `POST claude/asset-description` | `{ assetId, instruction?, replaceDraft? }` | `{ job }` (bagian 5.2) |

Gambar aset dilayani di `GET /asset-images/<id proyek>/<file>`; `file` harus cocok `ai_<12 hex>.(png|jpg|webp)` dan
satu segmen saja, selain itu 400. Header `X-Content-Type-Options: nosniff` dan cache `immutable` sama dengan `/images/`.

### 2.1 Buat dan ubah

- `kind` di luar lima nilai, `name` kosong atau lebih dari 80, `description` lebih dari 600, `prompt` lebih dari 3500,
  isian tidak dikenal: 400. Maks 100 aset per proyek.
- "Jadikan aset" dari Galeri atau panel: `POST assets` dengan `fromImage: { panelId, imageId }` membuat aset dan menyalin
  gambar dalam satu panggilan. Gambar atau panel tidak ada: 404, aset tidak dibuat. Prefill deskripsi dari prompt panel
  (mockup "Salin prompt panel ke deskripsi") dikerjakan klien: server tidak menyalin prompt.
- `kind` boleh diubah lewat PATCH.

### 2.2 Unggah

- Satu-satunya rute API yang menerima badan bukan JSON. Content-Type wajib `image/*` atau `application/octet-stream`
  (keduanya bukan tipe "simple request", jadi halaman lintas origin tetap kena preflight); lainnya 415 sebelum badan
  dibaca. Rute lain tetap 415 untuk badan non-JSON.
- Jenis berkas dibaca dari byte awal: PNG (`89 50 4E 47 0D 0A 1A 0A`) dan JPEG (`FF D8 FF`) saja, batas unggah Topview.
  WebP, SVG, GIF, dan lainnya 415 walau Content-Type atau nama berkasnya `.png`. Badan kosong 400.
- Ukuran maks **20 MB** (`UPLOAD_MAX_BYTES`): berkas dibaca ke memori, dan 20 MB cukup untuk PNG 4K. Di bawah batas
  Topview 50 MB, jadi tiap unggahan yang lolos juga lolos di B1. Lebih: 413 (dicek dari `Content-Length`, lalu saat membaca).
- Alur UI "Tambah aset" dengan unggah: `POST assets` lalu `POST assets/<aid>/images`. Bila unggah gagal, aset tetap ada
  tanpa gambar; dialog bisa mengulang unggah ke aset yang sama.
- Contoh klien: `fetch(url + '?name=' + encodeURIComponent(file.name), { method: 'POST', body: file })` (browser mengisi
  Content-Type dari `file.type`; berkas tanpa tipe dikirim dengan `application/octet-stream`).

### 2.3 Hapus

- Aset yang dipakai panel, tanpa `?confirm=1`: `409 { code: "asset-in-use", panels: [ { sceneId, panelId, sceneTitle,
  panelTitle } ] }`. Dengan konfirmasi: id dilepas dari `assetIds` semua panel itu, lalu aset dihapus.
- Gambar aset pindah ke `trash/` proyek, tidak dimusnahkan.
- Kartu aset di canvas Topview tidak pernah dihapus (KA2, usulan Uci no. 4). UI menyebutnya di dialog hapus; berlaku
  sesudah B1 memasang kartu.
- Aset dengan `job` yang belum gagal: 400 (berlaku sesudah B1).

### 2.4 Pilihan per panel

`PATCH panels/<pid>` dengan `assetIds`: daftar string unik, maks 8, semua id ada di `project.assets`; selain itu 400 dan
tidak ada isian panel yang berubah. Angka 8 ditetapkan aplikasi supaya prompt akhir tetap mungkin di bawah 4000 (delapan
deskripsi penuh saja sudah 4816 karakter); boleh dinaikkan bila Ay butuh. Batas acuan gambar Topview dibaca terpisah di B2.

## 3. Event SSE

| Event | `data` | Kapan |
|---|---|---|
| `asset` | `{ projectId, id, asset }` | aset dibuat, diubah, gambar ditambah atau dihapus, draf disimpan atau diterapkan |
| `asset` | `{ projectId, id, asset: null, detachedPanelIds: [...] }` | aset dihapus; klien membuang id itu dari `assetIds` panel yang disebut |

Event `project` (seluruh proyek) tidak dikirim untuk perubahan aset, supaya teks yang sedang diketik tidak tertimpa. PATCH
`assetIds` panel tidak mengirim event (sama dengan PATCH prompt panel yang sudah ada).

## 4. Prompt akhir (lapis A)

```
<prompt panel>

<deskripsi aset non-Style, urut assetIds, satu paragraf per aset>

<gaya: styleOverride scene, atau stylePrompt proyek bila kosong>

<deskripsi aset Style, urut assetIds>
```

- Paragraf dipisah satu baris kosong; teks di-trim; aset dengan deskripsi kosong dilewati. Panel tanpa aset menghasilkan
  prompt yang sama persis dengan sebelum versi 4 (tes `composePrompt`).
- Aset Style ditambahkan sesudah gaya visual default, tidak menggantikannya (usulan Uci no. 3).
- Nama aset tidak masuk prompt.
- `POST generate/preview` menambah dua field per item: `assets: [ { id, kind, name } ]` (urut `assetIds`) dan
  `assetChars` (jumlah karakter yang disumbang deskripsi aset, termasuk pemisah). `prompt` adalah prompt akhir di atas.
- Prompt akhir lebih dari 4000: masuk `problems` di preview dan `POST generate` menjawab 400 dengan pesan "Prompt akhir N
  karakter, batas Topview 4000. Deskripsi aset menyumbang M karakter. …". Tidak ada submit.
- Token `<<@shortCode>>` dan acuan gambar: bagian 8.
- Paragraf kunci wajah paling akhir untuk panel dengan Karakter acuan, setelan `faceLock` bawaan menyala:
  `kontrak-kunci-wajah.md` (29 Nov 2026).

## 5. Claude untuk aset (A4)

Memakai runner, mutex satu job, kode galat, dan format log yang sama dengan `kontrak-claude.md`. Claude hanya menulis
teks: tidak membuat aset, tidak membuat gambar, tidak memasang ke canvas, tidak memulai generate, dan tidak ada panggilan
MCP selama job (diuji). Job lain berjalan: `409 busy`.

Bahan di blok `<bahan>`: nama proyek, jenis video, brief (cerita, lirik atau naskah), gaya default, tiap scene (judul,
konsep, lirik, catatan, gaya khusus, dan prompt tiap panel), daftar aset yang sudah ada (`[kind] nama: deskripsi`), dan
arahan tambahan. Gambar tidak dikirim. Teks pengguna (termasuk nama aset) hanya di dalam blok.

### 5.1 `POST claude/assets` (usulkan aset dari konsep)

- `instruction` maks 1000, selain itu 400.
- Schema keluaran:

```json
{ "type": "object", "additionalProperties": false, "required": ["assets"],
  "properties": { "assets": { "type": "array", "minItems": 1, "maxItems": 20, "items": {
    "type": "object", "additionalProperties": false, "required": ["kind", "name", "description"],
    "properties": {
      "kind": { "type": "string", "enum": ["style", "character", "prop", "environment", "custom"] },
      "name": { "type": "string", "minLength": 1, "maxLength": 80 },
      "description": { "type": "string", "maxLength": 600 } } } } } }
```

- Job `kind: "assets"`, `projectId` terisi. Selesai: `job.result = { assets: [...] }`. Usulan **hanya di job** (memori,
  20 job terakhir, sama dengan survei); tidak ada yang disimpan di proyek. UI menampilkan daftar untuk ditinjau, lalu
  membuat aset yang dipilih Ay lewat `POST assets`.
- Kategori di luar lima nilai atau panjang lewat batas: `invalid-output` (runner kini memeriksa `enum`).
- Prompt meminta: nama dari kode atau sebutan di bahan (tanpa mengarang nama orang), deskripsi bahasa Inggris berisi ciri
  yang terlihat, tidak mengulang aset yang sudah ada, kata lirik tetap kata biasa (Hero, Key, Box belum dikonfirmasi).

### 5.2 `POST claude/asset-description` (tulis deskripsi satu aset)

- `assetId` wajib (tidak ada: 404); `instruction` maks 1000; `replaceDraft` boolean.
- Aset yang punya draf belum ditinjau dan `replaceDraft` bukan `true`: `409 { code: "draft-exists", assetIds }`.
- Job `kind: "asset-description"`, membawa `assetId` dan `imageCount`. Schema: `{ description: string 1..600 }`.
- Gambar yang dilihat Claude: gambar utama aktif, ditambah `faceImages` untuk Karakter (maks 4), hanya yang berkasnya ada.
  Ada gambar: Claude hanya boleh memakai Read ke folder aset proyek (kontrak-claude bagian 1) dan diminta tidak menebak
  ciri yang tidak terlihat. Tanpa gambar: tanpa tool, `imageCount: 0`, Claude menulis dari bahan proyek.
- Menerapkan draf dengan `fields: ["description"]` memperbarui kartu Topview seperti `PATCH` deskripsi.
- Selesai: `asset.draft = { id: "df_…", jobId, createdAt, instruction, fields: { description } }`, lewat event `asset`.
  Aset dihapus selagi job berjalan: job `failed` dengan `code: "failed"`.
- `POST assets/<aid>/draft/apply`:

```json
{ "draftId": "df_…", "fields": ["description"], "confirm": { "description": "<sha256 hex teks deskripsi sekarang>" } }
```

  `fields: []` membuang draf. Deskripsi yang berisi hanya diganti bila `confirm.description` sama dengan sha256 teks di
  server; selain itu `409 draft-conflict` dengan `conflicts: [ { assetId, field, reason: "filled" | "changed" } ]`.
  `draftId` bukan draf sekarang: `409 draft-stale` dengan `assetIds`. Sama dengan kontrak-claude 4.6.

## 6. Belum di paket ini

- Gambar aset "dibuat khusus" (B1 butir 6 pertama: submit berbayar dengan `parentId` ke kartu, Tier C). Field
  `asset.prompt` dan `asset.job` sudah ada, rute generate-nya belum. Aset tetap bisa mendapat gambar utama lewat
  unggah atau dari panel.
- Semua perilaku Topview di bagian 7 sampai 9 baru terbukti terhadap MCP tiruan. Uji asli pertama oleh Ay dari
  tombol aplikasi; sampai itu: BELUM TERVERIFIKASI.
- Memotong gambar saat Jadikan aset (usulan Uci no. 6): keputusan UI.

## 7. Pemasangan aset ke canvas Topview (B1)

Dasar: dokumen plugin topview-browser 1.0.6 (`canvas-mcp-api.md`, `recipes/asset-product.md`,
`reference-resolution.md`) dan skema tool yang dimuat di sesi ini. Tulis ke canvas **hanya** dari dua rute di 7.1 dan
dari PATCH aset (7.3). Tidak ada tulis di latar belakang. NiteMovie tidak pernah memanggil tool hapus node (KA2; diuji).

### 7.1 Rute

| Rute | Balasan | Isi |
|---|---|---|
| `POST assets/<aid>/topview` | `{ asset }` | Pasang ke canvas proyek (`settings.canvasId`). Gratis menurut deskripsi tool, belum dicek ke saldo asli |
| `POST assets/<aid>/topview/refresh` | `{ asset }` | Baca ulang `shortCode`/`consistencyStatus` lewat `get_topview_canvas_node_details`. Baca saja |

Galat: canvas belum dipilih 400; Topview belum terhubung 401 `NOT_CONNECTED`; aset sedang dipasang (klik ganda)
`409 { code: "busy" }`; galat Topview 502 dengan pesan dari Topview. Pesan galat unggah tidak pernah memuat alamat unggah.

Langkah `POST …/topview`:
1. Belum ada kartu di canvas ini: `get_topview_canvas_state`, cari slot di baris aset (y = -630, satu baris di atas
   scene pertama; ruang cadangan 480×480 untuk mencari slot), lalu `create_topview_canvas_asset_node` dengan
   `assetKind` (style→style, character→character, prop→**object**, environment→environment, custom→custom), `title` =
   nama, `description` = deskripsi (tidak dikirim bila kosong), `mentionName` = nama dengan spasi jadi `_` dan tanda
   baca dibuang (contoh "Kunci krom" → `Kunci_krom`). Tanpa `height`. Lebar dan tinggi kartu dibaca dari jawaban.
   Pemetaan disimpan **segera** sesudah kartu dibuat, jadi kegagalan langkah berikutnya tidak membuat kartu kedua.
2. Kartu sudah ada dan `textStale`: `update_topview_canvas_asset_node` dengan judul, deskripsi, mentionName.
3. Gambar utama perlu dikirim (aset bukan Style, gambar utama PNG/JPEG, dan `primaryImageId` ≠ `activeImageId`):
   `prepare_topview_canvas_media_upload` → PUT ke `uploadUrl` dengan `requiredHeaders` → `create_topview_canvas_media_node`
   (`url` = `objectKey`) → `set_topview_canvas_node_parent` ke kartu di `{ x: 12, y: 80 }` (slot 16:9 kartu) →
   `update_topview_canvas_asset_node` dengan `primaryReferenceIds: [media]`, `coverReferenceId: media`. Urutan "lekatkan
   dulu, lalu primaryReferenceIds" diambil dari deskripsi tool `update_topview_canvas_asset_node` ("Attach media
   children first with set_topview_canvas_node_parent"). Ini menjawab needs-verification di RENCANA-ASET B1 butir 6;
   tetap belum diuji ke server asli.
   - PUT gagal: tidak ada media node; coba lagi meminta `prepare` baru (alamat lama tidak disimpan).
   - Media node sudah dibuat tapi langkah sesudahnya gagal: `pendingMedia` menyimpan node itu dan coba lagi memakainya
     tanpa mengunggah ulang.
   - `uploadUrl` tidak pernah masuk `project.json`, `log.jsonl`, atau pesan galat (diuji).
   - Gambar lama di kartu: tidak dihapus dan tidak dipindah oleh NiteMovie. Apakah Topview mengeluarkannya saat media
     baru dilekatkan belum diketahui (dokumen hanya menyebut eject untuk jalur generate Tier C).
4. Status proyeksi dibaca sekali bila belum `projected`.

Gambar WebP, aset Style, dan aset tanpa gambar: kartu tetap dibuat (teks), tidak ada unggah.

### 7.2 Bentuk pemetaan dan status untuk UI

```json
"topview": { "<canvasId>": {
  "nodeId": "node_…" , "shortCode": "chr_1" | null, "mentionToken": "…" | null,
  "consistencyStatus": "projected" | "pending_projection" | "committed" | null,
  "x": 0, "y": -630, "width": 320 | null, "height": 460 | null,
  "primaryImageId": "ai_…" | null, "mediaNodeId": "node_…" | null,
  "pendingMedia": { "imageId": "ai_…", "nodeId": "node_…" } | null,
  "textStale": false, "error": "pesan" | null, "syncedAt": "ISO" } }
```

Bila langkah 1 gagal sebelum kartu ada, pemetaan hanya berisi `{ error, syncedAt }` (tanpa `nodeId`).

Status mockup diturunkan klien dari pemetaan canvas proyek sekarang:

| Status mockup | Syarat |
|---|---|
| Belum terpasang | tidak ada pemetaan, atau tanpa `nodeId` dan tanpa `error` |
| Memasang | permintaan `POST …/topview` sedang berjalan (status klien, tidak disimpan) |
| Gagal | `error` berisi (tampilkan teksnya; tombol coba lagi = `POST …/topview` lagi) |
| Menunggu Topview | `nodeId` ada dan `consistencyStatus` bukan `projected` atau `shortCode` kosong |
| Terpasang | selain itu. Tambahan: `primaryImageId` ≠ `activeImageId` pada aset visual PNG/JPEG = "gambar utama belum dikirim ke kartu" |

Event: tiap perubahan pemetaan dikirim lewat event `asset` yang sudah ada (bagian 3).

### 7.3 Ubah, ganti canvas, hapus

- PATCH `name`/`description`: kartu di canvas proyek diperbarui (`title`, `description`, `mentionName`). Kartu di canvas
  lain, atau saat Topview belum terhubung atau gagal: `textStale: true`, diperbarui saat Pasang ke canvas berikutnya.
- PATCH `kind` saja tidak menyentuh Topview. `assetKind` kartu tidak bisa diubah lewat tool update; kartu lama tetap
  dengan jenis lamanya. UI sebaiknya menyebut hal ini bila aset terpasang diganti kategorinya.
- Ganti canvas di Pengaturan: pemasangan berikutnya membuat pemetaan baru untuk canvas itu; pemetaan lama tetap.
- Hapus aset: pemetaan ikut hilang bersama aset; kartu dan media di canvas **tetap ada**. UI menyebutnya di dialog hapus.
- Kartu yang dihapus Ay langsung di topview.ai tidak terdeteksi (sinkron balik di luar cakupan); submit yang memakainya
  akan ditolak Topview dengan pesannya.

### 7.4 Status acuan per aset (dipakai generate)

`referenceStatus(asset, canvasId)` di `plan.mjs`:

| Kode | Arti | Akibat |
|---|---|---|
| `style` | aset Gaya | teks saja (resep plugin: style brief hanya teks) |
| `no-image` | tidak punya gambar utama | teks saja |
| `webp` | gambar utama WebP | teks saja; WebP tidak bisa diunggah ke Topview |
| `not-mounted` | belum ada kartu di canvas ini | generate ditahan |
| `pending` | kartu belum `projected` atau `shortCode` kosong | generate ditahan; preview dan generate membaca ulang status dulu |
| `no-primary` | gambar utama sekarang belum dikirim ke kartu | generate ditahan |
| `ready` | dikirim sebagai `reference_image` | |

## 8. Generate panel dengan acuan (B2)

### 8.1 Aturan

- Panel tanpa aset visual (atau hanya aset teks saja): `text_to_image`, argumen submit **sama persis** dengan sebelum B2
  (tanpa `inputs`; diuji dengan daftar kunci).
- Panel dengan acuan `ready`: `taskType: "image_edit"`, satu input per aset, urut `assetIds`:
  `{ role: "reference_image", source: { kind: "canvas_node", nodeId: <kartu>, selection?: "primary" }, mention: { shortCode } }`.
  `selection: "primary"` hanya untuk Character dan Environment (resep `asset-product.md`); Prop dan Custom tanpa
  `selection`. Nilai ini dari dokumen, belum dicek ke skema hidup (needs-verification).
- Role dan batas jumlah dibaca dari capabilities `image_edit` model itu (`inputRoles`). Lebih dari `max`: masalah yang
  menghentikan submit, tidak bisa dilewati dengan "kirim tanpa acuan".
- Model tanpa `image_edit`, atau ada aset berstatus `not-mounted`/`pending`/`no-primary`: masalah yang **bisa** dilewati
  Ay dengan "kirim tanpa acuan" (`withoutReferences`), lalu panel dikirim sebagai `text_to_image` dengan deskripsi
  aset sebagai teks. Model tidak pernah diganti diam-diam.

### 8.2 Prompt akhir dengan acuan

Paragraf aset yang dikirim sebagai acuan diawali kalimat peran dan token (aturan `reference-resolution.md`: tiap acuan
punya kalimat peran; tiap `<<@shortCode>>` punya input yang cocok):

| Kategori | Paragraf |
|---|---|
| character | `Identity reference <<@chr_1>>: <deskripsi>` |
| environment | `Environment reference <<@env_2>>: <deskripsi>` |
| prop | `Object reference <<@obj_3>>: <deskripsi>` |
| custom | `Reference <<@cus_4>>: <deskripsi>` |

Deskripsi kosong: paragraf menjadi `Identity reference <<@chr_1>>.` (tetap ada). Urutan dan aturan lain sama dengan
bagian 4; aset Style tidak pernah mendapat token. Kalimat peran dan token ikut dihitung di `assetChars` dan batas 4000.

### 8.3 Preview dan generate

Badan: `{ panelIds, withoutReferences?: [panelId…] }`. `withoutReferences` harus bagian dari `panelIds`, selain itu 400.

Field baru per item preview (di samping `prompt`, `assets`, `assetChars`, `model`, `modelName`, `parameters`, `notes`,
`problems`, `estimate` yang sudah ada):

| Field | Isi |
|---|---|
| `taskType` | `text_to_image` atau `image_edit` (null bila model tidak ada) |
| `modelSource` | `panel` (model panel) atau `project` (ikut Pengaturan) |
| `references` | `[ { assetId, name, kind, nodeId, shortCode } ]`, acuan yang akan dikirim |
| `inputs` | argumen `inputs` persis yang akan dikirim |
| `textOnlyAssets` | `[ { assetId, name, kind, code, reason } ]`, `code` = `style`/`no-image`/`webp`, `reason` kalimat siap tampil |
| `referenceIssues` | `[ { assetId, name, kind, code, message } ]`, `code` = `not-mounted`/`pending`/`no-primary` |
| `canSendWithoutReferences` | `true` bila panel ingin acuan dan Ay boleh memilih "kirim tanpa acuan" |
| `withoutReferences` | `true` bila item ini direncanakan tanpa acuan atas pilihan Ay |

- Perkiraan kredit dipanggil dengan `taskType` dan, untuk `image_edit`, `inputImageCount` = jumlah acuan.
- Dialog: masalah `referenceIssues` dengan `code: "not-mounted"` atau `"no-primary"` bisa diberi tombol "Pasang ke
  canvas" yang memanggil `POST assets/<aid>/topview`, lalu preview diulang. Itu satu-satunya jalur pemasangan dari
  dialog generate; preview dan generate sendiri tidak menulis ke canvas.
- `capabilityVersion` kedaluwarsa saat submit: capabilities dibaca ulang; bila model, task, batas acuan, atau parameter
  yang dikonfirmasi tidak lagi sah, job gagal di tahap `submit` dengan pesan "Pilihan model di Topview berubah sejak
  dialog konfirmasi…", tanpa submit kedua.

### 8.4 Rekaman gambar panel

Gambar hasil generate kini menyimpan `taskType`, `assetIds` (pilihan aset panel saat dikirim) dan `referenceNodeIds`
(nodeId kartu yang dikirim sebagai acuan; `[]` untuk `text_to_image`), di samping `model` yang sudah ada. Gambar lama
tidak diisi.

## 9. Model gambar per panel (G1)

### 9.1 `GET models`

```json
{ "capabilityVersion": "sha256:…", "models": [ {
  "model": "seedream-5.5", "displayName": "Seedream 5.5", "preferred": false,
  "required": [...], "defaults": {...}, "enums": {...},
  "tasks": {
    "text_to_image": { "required": [...], "defaults": {...}, "enums": {...}, "roles": [] },
    "image_edit": { "required": [...], "defaults": {...}, "enums": {...},
                    "roles": [ { "role": "reference_image", "min": 1, "max": 16 } ] } } } ] }
```

- Capabilities diminta sekali untuk `taskTypes: ["text_to_image", "image_edit"]`. Entri dengan `generationKind`
  (storyboard) tidak ikut. Model yang hanya punya `image_edit` tetap muncul; `required/defaults/enums` di akar lalu
  diambil dari `image_edit`.
- Pemilih model panel di UI: daftar ini, plus pilihan "Ikut proyek" (= `null`). Tidak ada nama model tetap di UI.

### 9.2 Pilihan per panel

- `panel.model`: id model atau `null`. Field ini opsional di skema v4 (panel lama tidak memilikinya = ikut proyek);
  migrasinya resmi di v5 (RENCANA-VIDEO V1). `PATCH panels/<pid>` dengan `model` string maks 160; `""` atau `null` =
  ikut proyek. Tidak diperiksa ke Topview saat PATCH.
- Model panel yang tidak ada di capabilities: masalah "Model "<id>" tidak ada di daftar Topview. Pilih model lain di
  panel ini." Tidak diganti ke model lain.
- Parameter (KV1): rasio, resolusi, kualitas tetap dari Pengaturan proyek dan rasio panel. Nilai yang tidak ada di enum
  model panel diganti `defaults` model itu dan disebut di `notes` (contoh "Rasio 21:9 tidak tersedia di Imagen 4,
  dipakai 1:1."). Rasio tanpa default yang cocok tetap masalah seperti sebelumnya. Parameter yang tidak diiklankan
  model tidak dikirim (contoh: Imagen 4 tanpa `resolution`).
- Kombinasi taskType: tanpa aset visual → `text_to_image` model panel; dengan acuan siap → `image_edit` model panel bila
  ada role `reference_image`, selain itu aturan 8.1 (tawarkan kirim tanpa acuan).

## 10. Lembar storyboard per scene

Permintaan Ay 27 Nov 2026 (lewat Nisa). Ditulis Tia, 2026-11-27. Skema proyek tidak naik versi: semua yang baru field
opsional, data lama tanpa field berarti tidak dicentang dan bukan lembar storyboard.

### 10.1 Centang per panel

- `panel.storyboardSheet: true` bila centang "Buat lembar storyboard scene ini" (di bawah pemilih Model gambar) aktif.
  Tidak ada field = tidak dicentang. `PATCH panels/<pid>` dengan `{ storyboardSheet: true | false }`: `true` menyimpan
  field, `false` menghapusnya; nilai selain boolean 400.
- Bawaan tidak dicentang: generate panel tetap 1 gambar dari panel itu, rencana tidak membawa field `storyboard`.

### 10.2 Rencana (`POST generate/preview` dan `POST generate`)

Bila centang aktif, `planPanel` (Topview) dan `planCodexPanel` (Codex, bagian 10.6) memakai panel semu dari scene
(`sheetOf`, yang memanggil `sheetFrames`, `sheetGrid`, `sheetPanel` di `server/plan.mjs`), lalu aturan yang sudah ada
berlaku apa adanya: status acuan (bagian 7.4 dan 8.1), batas acuan dan bagi
rata detail wajah (`kontrak-mention-wajah.md` 6.3), setelan (`kontrak-busana.md` bagian 4), perkiraan kredit, dan kirim
tanpa acuan.

- Frame: panel scene urut, tiap panel satu frame dari Judul panel dan Prompt visualnya. Panel dengan Prompt visual
  kosong dilewati. Paling banyak `SHEET_FRAMES_MAX` = 9 frame; panel sesudahnya tidak ikut. Kurang dari 2 frame:
  `problems` ("Lembar storyboard butuh paling sedikit 2 panel berisi Prompt visual…") dan `POST generate` 400.
- Grid (Topview): 2 → 2 x 1, 3 → 3 x 1, 4 → 2 x 2, 5 dan 6 → 3 x 2, 7 sampai 9 → 3 x 3 (paling banyak 3 kolom). Sejak
  28 Nov 2026 lembar Codex memilih grid dan kanvasnya bersama (bagian 10.9), jadi tabel ini hanya untuk Topview dan
  untuk lembar susunan (`kontrak-sub-adegan.md` bagian 10).
- Prompt panel semu: satu kalimat permintaan grid bernomor (N frame, kolom x baris, kiri ke kanan lalu atas ke bawah,
  nomor kecil di pojok kiri atas tiap frame, tanpa teks lain), lalu satu baris per frame
  `Frame <n> (<judul>): <Prompt visual>`. Sejak 28 Nov 2026 kalimat kepala menyebut bentuk frame dari rasionya
  (bagian 10.9). Sejak 27 Nov 2026 kalimat kepala ditutup aturan identitas tanpa nama aset
  ("Every referenced character keeps exactly the face of their reference images in every frame … Do not add extra people
  who look like a referenced character; a person without a reference image must look clearly different …"), berlaku
  untuk Topview dan Codex. Sebutan `@` di Prompt visual tetap token, jadi `composePrompt` memakai
  `<<@shortCode>>` untuk sebutan pertama tiap acuan dan nama aset untuk sebutan berikutnya. Deskripsi aset dan gaya
  visual (gaya scene atau proyek) ditulis sekali sesudahnya.
- Aset: gabungan `assetIds` panel-panel frame, urut kemunculan, tanpa duplikat. Setelan tiap Karakter: token setelan
  pertama di lembar, lain dari itu setelan utama.
- Rasio: rasio model (enum `aspectRatio` task yang dipakai) yang paling dekat, dalam skala log, dengan
  `kolom x rasio frame : baris`. Rasio frame = rasio panel ini atau rasio proyek. Contoh: 3 x 2 frame 16:9 di Seedream
  5.5 = 21:9, di GPT Image 2 = 16:9. Bila enum tidak punya rasio yang bisa dibandingkan, aturan rasio biasa dipakai.
- Prompt akhir lebih dari 4000 karakter: `problems` "Prompt lembar storyboard <n> karakter, batas Topview 4000…".
- Acuan lebih dari batas model: pesan diawali "Lembar storyboard ini punya <n> acuan gambar … dari panel-panel scene".
- Item rencana bertambah `storyboard: { panelIds, frames, columns, rows, skipped }`; `skipped` berisi
  `{ panelId, title, reason: "empty" | "over" }` dan disebut juga di `notes`.
- Panel bermodel Codex dengan centang aktif tidak lagi ditahan (sebelum 27 Nov sore ada `problems` "Lembar storyboard
  baru bisa dibuat dengan model Topview…"; dihapus karena akun Topview Ay belum berlangganan, jadi Codex satu-satunya
  jalur generate). Aturannya di bagian 10.6.
- Panel generate tidak memakai `planSha` (berbeda dari Tandai, musik, dan Rapikan canvas): rencana dihitung ulang saat
  `POST generate`, dan perkiraan kredit hanya disimpan bila rencananya sama dengan yang tampil di dialog (perilaku lama).

### 10.3 Job dan rekaman gambar

- `panel.job` bertambah `storyboard: { panelIds, frames, columns, rows }` (tanpa `skipped`). Submit, refresh, dan
  download sama dengan generate panel biasa.
- Gambar hasilnya masuk `panel.images` dengan field yang sama ditambah `storyboard: { panelIds, frames, columns, rows }`.
  Gambar tidak dipotong. `assetIds` dan `outfitIds` dari panel semu.
- Gambar aktif: lembar hanya acuan, jadi `panel.activeImageId` yang sudah ada tidak diganti (frame klip tetap). Panel
  yang belum punya gambar aktif mendapat lembar itu sebagai gambar aktif supaya langsung terlihat. Log menyebut
  "lembar storyboard <n> frame tersimpan … Gambar aktif panel tidak berubah."
- Sesudah tersimpan, lembar dipasang juga di panel frame lain (bagian 10.8).

### 10.4 Layar

- Centang di isian panel dengan keterangan jumlah frame (hitungan klien, aturan sama dengan server) dan panel yang
  dilewati. Tombol Generate panel berbunyi "Generate lembar storyboard" dan tetap aktif walau Prompt visual panel ini
  kosong, karena frame diambil dari panel lain.
- Dialog Generate: judul "Generate lembar storyboard" (satu panel), baris "Lembar storyboard dari N panel, satu gambar
  grid C kolom x R baris" ("N sub adegan" untuk lembar dari sub, dengan kalimat potong dan gambar aktifnya,
  `kontrak-sub-adegan.md` bagian 11), dan daftar judul panel urut frame.
- Dialog Generate, teks acuan (laporan Ay 27 Nov 2026, berlaku untuk semua panel, bukan hanya lembar):
  - Ringkasan dari `referenceSummary` (`public/js/aset.js`): "<n> gambar acuan dari <m> aset ikut dikirim: …" bila
    detail wajah ikut, "<m> gambar acuan ikut dikirim: …" bila tidak.
  - Baris batas: "Batas image_gen Codex." untuk panel Codex, "Batas <model> di Topview." untuk model Topview.
  - Detail wajah yang tidak muat (gambar utama masih muat) adalah catatan, bukan galat: judul "Detail wajah dibagi
    otomatis, batas <model> <max> gambar acuan.", satu baris jumlah detail wajah yang tidak dikirim dan aturan
    giliran, lalu "Generate tetap jalan, tidak ada yang perlu diubah." Rencana Codex tidak lagi menulis catatan
    "<n> detail wajah tidak ikut dikirim ke Codex…" di `notes`, supaya tidak dobel; dialog menghitungnya dari
    `droppedFaces`. Gambar utama yang tidak muat tetap galat ("Acuan melebihi batas…", Generate ditolak).
  - Tidak ada panel siap: `blockedText` menulis "Belum bisa dikirim: <penyebab>" bila hanya ada satu `problems`, dan
    menunjuk baris bertanda "Dilewati" bila lebih dari satu. `notes` tidak pernah disebut sebagai penyebab.
- Centang di isian panel sama untuk model Topview dan Codex.
- "Prompt akhir" di isian panel bercentang berjudul "Prompt akhir lembar storyboard" dan berisi prompt lembar yang
  dikirim, dengan hitungan dan pesan batas lembar (29 Nov 2026, `kontrak-sub-adegan.md` bagian 7).
- Penanda: label "Lembar" di deretan versi, " · lembar storyboard N frame" di keterangan gambar Scene dan kartu Galeri,
  baris "Jenis" di pulau gambar Galeri, dan catatan di panel bila lembar terbaru bukan gambar aktif.

### 10.5 Bukti dan yang belum

- Tes: `test/lembar-storyboard.test.mjs` (fungsi murni, teks acuan dialog, alur HTTP dengan MCP Topview tiruan, salinan
  lembar ke panel frame, dan lembar Codex dengan `test/fake-codex.mjs`), `test/identitas-acuan.test.mjs` (daftar acuan
  klien untuk bentuk data Ay).
- Belum terverifikasi: generate asli di Topview maupun Codex (apakah model benar-benar menggambar grid bernomor yang
  rapi dan menghormati jumlah frame, dan ukuran yang dipilih image_gen untuk rasio 3:2 atau 2:3), dan pencocokan biaya
  Topview asli. Dilakukan Ay dari tombol di aplikasi.

### 10.6 Lembar dengan model Codex

Ditambahkan Tia, 2026-11-27, dari laporan Ay (dialog menolak lembar di panel Codex).

- Prompt: `composePrompt` atas panel semu yang sama dengan Topview, jadi baris grid dan baris `Frame <n>` identik;
  sebutan pertama tiap acuan menjadi `<<@imageN>>` (nomor lampiran) seperti panel Codex biasa.
- Instruksi ke Codex memakai kepala `sheet`: "Create exactly one image with the image_gen tool: one storyboard sheet
  of a music video, a grid of numbered frames exactly as the image prompt describes."
- Acuan: lampiran dari gabungan aset panel-panel frame dengan aturan Codex yang ada: paling banyak
  `CODEX_REFERENCE_MAX` = 5 gambar, gambar utama atau setelan tidak pernah dibuang, detail wajah dibagi bergilir urut
  sebutan di prompt lembar (`shareFaces`). Lebih dari 5 aset bergambar: `problems` "Lembar storyboard ini punya <n>
  aset bergambar … dari panel-panel scene, Codex (image_gen) menerima paling banyak 5 gambar acuan…".
- Grid dan rasio: sejak 28 Nov 2026 dipilih bersama oleh `sheetLayout` dari `CODEX_CANVASES` (ukuran tetap image_gen
  1024x1024, 1536x1024, 1024x1536), bagian 10.9. Sebelumnya grid dari tabel 10.2 dan rasio dari
  `sheetRatio(CODEX_SHEET_RATIOS, rasio frame, grid)`.
- Aturan frame (minimal 2, maksimal 9, panel kosong dilewati) dan `notes` panel yang dilewati sama dengan Topview.
  Prompt visual panel ini sendiri boleh kosong. Batas 4000 karakter Topview tidak berlaku untuk Codex.
- Job Codex bertambah `storyboard` (tanpa `skipped`); hasil disimpan seperti 10.3, dengan `cost.quota: "codex"`. Log:
  "lembar storyboard Codex <n> frame tersimpan …".

### 10.7 Daftar acuan bernama di prompt Codex

Ditambahkan Tia, 2026-11-27, dari laporan Ay: wajah Vinka dan Yusuf di lembar Codex pertama bergeser dari acuannya.

Penyebab yang terbukti dari prompt tersimpan (`img_34085c8f5ef3`, direkonstruksi ulang dari salinan data dan sama persis):
nama hanya terikat ke gambar di daftar lampiran instruksi Codex, bukan di prompt gambar. Di prompt gambar, sebutan
pertama berupa token (`<<@image1>> dan <<@image4>> duduk …`) dan semua sebutan berikutnya, termasuk frame 2 sampai 4,
berupa nama polos (`Vinka di sisi kiri …`); kalimat aset juga bernama polos (`Identity and wardrobe reference Vinka.`).
Detail wajah hanya disebut jumlahnya. Selain itu, detail wajah Yusuf tidak ikut karena batas 5 lampiran image_gen: slot
ke-5 dipakai ITEM CADEB (dipilih di panel 1, tidak disebut di teks frame), jadi wajah Yusuf hanya dari gambar setelan.

Perubahan (panel Codex biasa dan lembar Codex; Topview tidak berubah karena token Topview menunjuk kartu aset yang
berjudul nama aset, dan token harus satu per acuan):
- Teks lampiran: `<<@image1>> is <nama>: main character reference[, wardrobe "<setelan>"].`, untuk aset lain
  `main environment reference`, `main object reference`, `main reference image`. Detail wajah:
  `<<@image2>> is a face close-up of <nama>, the same person as <<@image1>>.` (sebelumnya `<<@image1>>: main character
  reference "<nama>"` dan `Face close-up of "<nama>".`, serta `main reference reference` untuk aset Lainnya).
- Prompt gambar (`composedPrompt`, yang juga disimpan di `image.prompt`) diawali daftar yang sama:
  `Reference images, in attachment order:` lalu `<n>. <teks lampiran>`, lalu `Wherever this prompt names a referenced
  person or object, draw exactly the one in its reference images. A face close-up decides that person's face.` Panel
  tanpa lampiran tidak mendapat daftar.
- Penutup daftar lampiran instruksi (panel dan lembar) ditambah: `Each line above names who or what the attachment shows,
  and a plain name in the prompt means that same person. Pass the image prompt below to image_gen in full, including the
  reference list at its top.`
- Pratinjau prompt di panel (`public/js/aset.js` `codexMentions` mengembalikan `key`, `finalPrompt` menerimanya) sama
  dengan server.
- Tolok ukur 1 busana (`test/fixtures/busana-v7-plan.json`) diperbarui sengaja hanya di bagian Codex `inputs[].text`,
  `composedPrompt`, `prompt`; bagian Topview dan isian Codex lain sama persis dengan sebelumnya (dicek per kunci).
- Tidak diubah: aturan bagi rata detail wajah (`shareFaces`, gambar utama tidak pernah dibuang). Untuk kasus Ay, melepas
  ITEM CADEB dari panel 1 (atau tidak memilihnya) memberi slot ke-5 untuk detail wajah Yusuf.
- Belum terbukti: apakah Codex benar-benar meneruskan daftar itu ke image_gen dan apakah wajah jadi lebih setia. Butuh
  generate asli oleh Ay.

### 10.8 Lembar tampil di semua panel frame-nya

Permintaan Ay 27 Nov 2026 ("semua adegan harusnya sama gambarnya"), tafsiran Nisa: lembar yang jadi juga tampil di panel
lain yang menjadi frame-nya.

- Sesudah lembar tersimpan (Topview `download` dan Codex `runJob`), `copySheetToFrames` memanggil
  `store.copySheetImage`: tiap panel di `image.storyboard.panelIds` selain panel asal mendapat **salinan berkas** dengan
  id dan nama berkas sendiri (`img_<baru>.png`), rekaman sama dengan lembar asli ditambah
  `copyOf: { panelId, imageId }`, dan `canvasId`, `nodeId`, `taskId` null.
- Kenapa salinan, bukan berkas bersama: hapus versi memindah `image.file` ke `trash/` (Urungkan di klien hanya menunda
  permintaan hapus). Berkas bersama akan hilang dari panel lain saat satu panel menghapusnya, dan nama di trash akan
  bertabrakan. Node canvas tidak ikut karena Rapikan canvas dan frame klip memetakan satu node ke satu gambar.
- Gambar aktif mengikuti aturan 10.3: salinan jadi aktif hanya bila panel itu belum punya gambar aktif. Job panel lain
  tidak disentuh. Panel yang sudah dihapus atau sudah punya salinan lembar itu dilewati. Gagal menyalin hanya dicatat di
  log (`warn`); lembar asli tetap tersimpan dan job tidak gagal.
- Biaya: `projectCost` (`public/js/biaya.js`) tidak menghitung rekaman ber-`copyOf`, jadi salinan bukan pesanan baru.
- Lembar yang dibuat sebelum aturan ini (misalnya `img_34085c8f5ef3` milik Ay) tidak dimigrasi otomatis.
  `POST panels/<pid>/images/<imageId>/sheet-copies` → `{ panelIds }` (panel yang baru mendapat salinan; `[]` bila
  semua sudah punya). Bukan lembar asli (gambar biasa atau salinan): 400. Di Galeri, pulau gambar lembar asli yang belum
  terpasang di semua panel frame-nya menampilkan tombol "Pasang lembar di panel frame lain". Baris "Jenis" menyebut
  "salinan dari panel lain" untuk salinan.
- Sejak 27 Nov 2026 malam (`docs/kontrak-sub-adegan.md`): panel yang punya sub adegan membuat lembar dari sub-subnya
  (`storyboard.subs: true`), dan lembar itu **dipotong** per frame ke sub, bukan disalin utuh; `sheet-copies` menolaknya
  (400). Panel tanpa sub memakai panel sejajarnya, yang untuk data tanpa sub sama dengan aturan di atas, dan tetap
  disalin utuh.
- Sejak 28 Nov 2026 (`docs/kontrak-sub-adegan.md` bagian 10): lembar induk juga bisa disusun dari gambar sub tanpa
  generate (`composedOf`). Lembar itu menjadi gambar aktif panel induk (berbeda dari 10.3), tidak dihitung `projectCost`,
  dan tidak disalin maupun dipotong: `sheet-copies` dan `crops` menolaknya (400).
- Tes: `test/lembar-storyboard.test.mjs` (salinan Topview, idempoten, 400, biaya, hapus salinan dan hapus asli dengan
  trash; salinan Codex lewat shim di Windows).

### 10.9 Tata letak lembar Codex dan bentuk frame di prompt

Ditambahkan Tia, 2026-11-28, dari putusan Ay (lewat Nisa): frame lembar harus landscape. Temuan di data Ay: lembar 6
frame 16:9 disusun 3 x 2 di kanvas 1536 x 1024, selnya 512 x 512, dan potongannya keluar persegi (502 x 500).

- `sheetLayout(jumlah frame, rasio frame, kanvas)` di `server/plan.mjs` memilih grid dan kanvas bersama. Calon: 1 sampai
  3 kolom (tidak lebih dari jumlah frame), baris secukupnya (tanpa baris kosong), di tiap kanvas.
  1. Calon yang cocok: rasio selnya berbeda paling banyak 1,2 kali dari rasio frame (`SHEET_FIT_MAX`), artinya frame
     mengisi paling sedikit 83% sel. Angka 1,2: sel terdekat yang bisa dibuat tiga kanvas image_gen untuk frame 16:9
     adalah 2:1 (1,125 kali) dan 3:2 (1,185 kali), sedangkan sel 4:3 (1,33 kali) dan 2,25:1 (1,27 kali) sudah membuat
     model harus menyisakan seperempat sel.
  2. Dari yang cocok dipilih yang frame-nya paling besar: persegi panjang berasio frame terbesar yang muat di sel.
  3. Bila tidak ada yang cocok, dipilih dari calon yang rasionya terdekat.
  4. Seri: sel kosong paling sedikit, rasio terdekat, lalu kolom terbanyak (seperti tabel lama).
- Hasil untuk tiga kanvas Codex (sel dalam piksel; "lama" = tabel 10.2 dengan `sheetRatio`):

  | Frame | 16:9 | lama 16:9 | 9:16 | 1:1 |
  | --- | --- | --- | --- | --- |
  | 2 | 1 x 2 di 1024 x 1024, sel 1024 x 512 | 2 x 1 di 1536 x 1024, sel 768 x 1024 | 2 x 1 di 1024 x 1024, sel 512 x 1024 | 2 x 1 di 1536 x 1024, sel 768 x 1024 |
  | 3 | 1 x 3 di 1024 x 1536, sel 1024 x 512 | 3 x 1 di 1536 x 1024, sel 512 x 1024 | 3 x 1 di 1536 x 1024, sel 512 x 1024 | 2 x 2 di 1024 x 1024, sel 512 x 512 |
  | 4 | 2 x 2 di 1536 x 1024, sel 768 x 512 | sama | 2 x 2 di 1024 x 1536, sel 512 x 768 | 2 x 2 di 1024 x 1024, sel 512 x 512 |
  | 5, 6 | 2 x 3 di 1024 x 1024, sel 512 x 341 | 3 x 2 di 1536 x 1024, sel 512 x 512 | 3 x 2 di 1024 x 1024, sel 341 x 512 | 3 x 2 di 1536 x 1024, sel 512 x 512 |
  | 7, 8, 9 | 3 x 3 di 1536 x 1024, sel 512 x 341 | sama | 3 x 3 di 1024 x 1536, sel 341 x 512 | 3 x 3 di 1024 x 1024, sel 341 x 341 |

  Tulisan "K x B" berarti K kolom x B baris. Untuk 9:16 dan 1:1 hasilnya sama dengan tabel lama, kecuali 3 frame 1:1
  (dulu 3 x 1 bersel 512 x 1024). 2 frame 1:1 tidak punya susunan yang cocok; yang dipakai rasio terdekat.
- Hanya jalur Codex. Topview tetap tabel 10.2 dan `sheetRatio`, karena tidak bisa diuji dengan akun Ay. Lembar susunan
  tetap `sheetGrid`, karena selnya dibuat berasio frame.
- `sheetOf(scene, panel, { frameRatio, canvases })`: dengan `canvases` (Codex) grid dari `sheetLayout` dan hasilnya
  membawa `ratio` kanvas; tanpa `canvases` grid dari tabel. `storyboard.columns` dan `rows` di rencana, job, dan gambar
  mengikuti grid terpilih, jadi pemotong (`kontrak-sub-adegan.md` bagian 4) memakai grid yang benar.
- Prompt lembar (`sheetPanel`, dua jalur) menyebut bentuk frame dari rasio frame. Kalimat lama "Every frame is a
  separate shot of the same scene, separated by thin even white gutters, with its frame number small in the top-left
  corner of the frame." diganti:
  "Every frame is a separate shot of the same scene and one landscape 16:9 picture; all frames are the same size. White
  gutters separate the frames: where a grid cell is not 16:9, the frame keeps its 16:9 shape and the rest of the cell
  stays white. Each frame has its frame number small in its top-left corner."
  Kata bentuknya landscape, portrait, atau square sesuai rasio. Rasio yang tidak terbaca ("auto") tidak disebut:
  "Every frame is a separate shot of the same scene; all frames are the same size and shape, separated by white
  gutters." Alasan mengganti "thin even": gutter tipis dan rata menyuruh frame mengisi sel, padahal sel 3:2 atau 2:1
  lebih tinggi atau lebih lebar daripada frame 16:9.
- Pemotong: gutter antarframe dibuang utuh setebal apa pun; tepi putih di sisi luar lembar dibuang paling banyak 15%
  bentang (aturan lama). Frame 16:9 yang mengisi lebar sel 512 x 341 menyisakan sekitar 27 px di atas dan bawah, masih di
  dalam batas itu. Hitungan untuk sel 512 x 341: frame yang berjarak sampai 28 px dari sisi sel terpotong tepat; pada
  jarak 32 px potongan baris paling luar membawa 1 baris putih, pada 40 px 6 baris. Potongan lembar Codex Ay yang
  ukurannya dilaporkan Nisa (504 x 331 dari sel 512 x 341) berjarak sekitar 5 px.
- Tes: `test/lembar-tata-letak.test.mjs` (tabel 16:9, 9:16, 1:1; aturan pilih; teks prompt; potong 2 x 3 berisi 5 dan 6
  frame, 1 x 2, 1 x 3, 2 x 2, 3 x 3 berisi 7 dan 9 frame; batas 15%), `test/lembar-susun.test.mjs` (rencana Codex lewat
  pratinjau), `test/lembar-storyboard.test.mjs` (lembar Codex 3 frame menjadi 1 x 3 di 2:3, lewat Codex tiruan).
- Belum terbukti: apakah image_gen benar-benar menggambar frame 16:9 di sel 3:2 atau 2:1 dan menyisakan putih. Tidak ada
  generate asli; terbukti setelah Ay generate sendiri.
- Terjawab 29 Nov 2026 dari data Ay: tidak. Lembar 6 frame keluar 1254 x 1254 dengan frame sekitar 627 x 418 (3:2),
  jadi diteruskan di 10.10.

### 10.10 Pola tata letak lembar Codex dan potongan berasio frame

Ditambahkan Tia, 2026-11-29, dari laporan Ay (lewat Nisa): lembar Codex 6 frame (2 x 3 di kanvas 1:1) keluar
1254 x 1254, frame di dalamnya sekitar 627 x 418 (3:2) karena Codex mengisi sel penuh walau prompt meminta 16:9. Sesudah
dipotong dan diberi bar 2.39:1, yang hilang 18,6% atas dan bawah, bukan 12,8%.

- **Pola tata letak** (`layoutGuide`, `server/sheet-compose.mjs`): PNG seukuran kanvas lembar (`CODEX_CANVASES`,
  1024 x 1024, 1536 x 1024, atau 1024 x 1536), latar putih, gutter 16 px di antara sel dan di tepi, dan di tengah tiap
  sel satu kotak berasio frame (persegi panjang terbesar yang muat), isi abu terang 228 dengan garis 2 px abu 150. Sel
  sisa di baris terakhir tetap putih. Tanpa nomor: menggambar angka butuh pengolah huruf yang tidak ada di repo, dan
  prompt lembar sudah meminta nomor di pojok kiri atas tiap frame. Contoh 6 frame 2 x 3 di 1024 x 1024: sel 488 x 320,
  kotak 488 x 275, kotak 1 di (16, 39).
- Pola dibuat saat `codex exec` dijalankan, di folder masukan sementara yang sama dengan potongan Tandai
  (`pola-tata-letak.png`), lalu dibuang bersama folder itu. Tidak disimpan di proyek. Rencana dan job hanya membawa
  `{ layout: { width, height, columns, rows, frames, frameRatio }, text }`.
- **Lampiran dan batas 5.** `CODEX_REFERENCE_MAX` = 5 tetap (uji nyata 25 Nov 2026 di komentar `codex-image.mjs` dan
  `docs/kontrak-busana.md` bagian 4; instruksi Codex menulis "at most 5"). Batas itu belum pernah diuji dengan 6 gambar,
  jadi pola tidak dikirim sebagai lampiran ke-6. Aturannya (putusan Ay 29 Nov 2026: wajah lebih penting daripada pola):
  1. Gambar utama, gambar setelan, dan detail wajah dibagi seperti panel biasa (`shareFaces` dengan batas 5). Pola
     tidak pernah menggeser detail wajah.
  2. Pola dilampirkan **terakhir** hanya bila sesudah itu lampiran aset masih kurang dari 5.
  3. Bila 5 lampiran sudah terpakai acuan aset, pola tidak ikut. Catatan di dialog: "Pola grid 16:9 tidak ikut karena 5
     lampiran terpakai untuk acuan aset; potongan tetap diambil 16:9 dari tengah sel."
  4. Bila pola ikut, catatan: "Pola grid 16:9 ikut sebagai lampiran N dari 5, di tempat yang tidak terpakai acuan aset."
  Versi pertama 10.10 (pagi 29 Nov) menyisihkan satu tempat untuk pola dari jatah detail wajah; aturan itu dibatalkan.
  Ringkasan acuan di dialog Generate menghitung gambar aset tanpa pola (`assetInputCount`, laporan Vinka B4); kotak
  "Gambar acuan N dari 5" tetap menghitung semua lampiran termasuk pola.
- Baris pola di daftar acuan (`guideText`, salinan klien `codexGuideText` di `public/js/aset.js`):
  `<<@imageN>> is the layout guide for this sheet, not a picture to draw: each grey box marks where one frame goes, numbered left to right and top to bottom. Draw every frame exactly inside its box, at the box's shape and size, and keep everything outside the boxes plain white. Do not copy the guide's grey fill or outlines.`
  Baris ini ikut di daftar acuan awal prompt gambar dan di daftar lampiran instruksi Codex. Lembar Codex tanpa aset kini
  juga punya daftar acuan (berisi pola saja). Prompt akhir di panel (`panelFinalPrompt`) menghitung hal yang sama.
- **Topview tidak memakai pola.** Lembar Topview memilih rasio gambar dari daftar rasio model yang paling dekat dengan
  grid (`sheetRatio`), jadi selnya sudah mendekati 16:9. Pola untuk Topview harus diunggah dulu sebagai media node di
  canvas Ay (langkah jaringan dan node tambahan) dan memakai satu tempat `reference_image` dari batas model; jalur itu
  tidak bisa diuji tanpa akun Ay. Yang berlaku untuk Topview hanya potongan berasio frame di bawah.
- **Potongan berasio frame** (`kontrak-sub-adegan.md` bagian 4 langkah 5): kotak tiap frame hasil pencarian gutter
  dipersempit ke rasio frame panel induk, di tengah isinya. Tidak memakai posisi kotak pola apa adanya, karena ukuran
  hasil image_gen tidak sama dengan kanvas yang diminta (1254 x 1254, bukan 1024 x 1024) dan model bisa menggeser frame;
  pencarian gutter sudah menemukan posisi yang sama bila model patuh, dan tetap jalan bila tidak. Hasil:
  - Model patuh (frame 16:9 di kotak, sisanya putih): potongan tepat di frame.
  - Model mengisi sel 3:2 penuh: potongan 16:9 selebar sel, dipotong rata atas bawah (sel tiruan 609 x 402 menjadi
    609 x 343). Isi atas dan bawah frame itu hilang, tetapi bentuknya tidak lagi 3:2 dan bar sinema memakai 12,8%.
  - Rasio frame tidak terbaca: kotak apa adanya seperti sebelumnya.
- Tes: `test/lembar-pola.test.mjs` (pola 2 sampai 9 frame: ukuran, posisi, warna; potong lembar yang mengisi sel penuh,
  yang patuh, dan yang menyisakan putih di satu sisi; rencana Codex dengan detail wajah dan dengan 5 aset; kesamaan
  klien dan server; satu generate lembar Codex lewat `runCodexImage` tiruan yang memeriksa pola terlampir dan potongan
  16:9 di keenam sub).
- Belum terbukti: apakah Codex atau image_gen benar-benar menggambar frame di dalam kotak pola. Tidak ada generate asli;
  terbukti setelah Ay mencoba sendiri.

## 11. Tinggi dan berat badan Karakter (28 Nov 2026)

Permintaan Ay: proporsi tubuh karakter konsisten antar shot.

### 11.1 Data

| Isian aset | Nilai | Tanpa isian |
| --- | --- | --- |
| `heightCm` | bilangan bulat 50 sampai 250, atau `null` | tidak dipakai |
| `weightKg` | bilangan bulat 20 sampai 250, atau `null` | tidak dipakai |

- Hanya untuk aset `character`. Skema proyek tetap versi 9: aset lama tanpa kedua isian tetap sah dan tidak ditulis
  ulang saat dimuat.
- `POST assets` dan `PATCH assets/<aid>` menerima keduanya. Ditolak 400:
  `Tinggi badan harus bilangan bulat 50 sampai 250 cm, atau kosong.`,
  `Berat badan harus bilangan bulat 20 sampai 250 kg, atau kosong.`, dan untuk aset selain Karakter
  `Tinggi dan berat badan hanya untuk aset Karakter.` Mengosongkan (`null`) selalu boleh.

### 11.2 Prompt

- Tiap Karakter yang punya isian mendapat satu frasa di akhir paragraf asetnya, dengan nama (bukan token acuan, supaya
  token Topview tetap satu per acuan): `Vinka: about 158 cm tall, about 50 kg.` Hanya tinggi: `Yusuf: about 170 cm tall.`
  Hanya berat: `Yusuf: about 68 kg.` Angkanya apa adanya, tanpa menebak bentuk tubuh.
- Karakter tanpa deskripsi tetapi punya isian tetap mendapat paragraf berisi frasanya.
- Bila panel atau lembar memuat **dua Karakter atau lebih yang punya tinggi**, ditambah satu paragraf sesudah paragraf
  aset, karena model gambar lebih patuh pada perbandingan daripada angka mutlak:
  `Height order when they stand together: Siswandi is the tallest (178 cm), then Yusuf (170 cm), then Vinka (158 cm).`
  Yang sama tinggi disebut sama tinggi: `… then Yusuf and Bima at the same height (170 cm) …`,
  `Siswandi and Dodi are the tallest, at the same height (178 cm), …`, dan bila semuanya sama
  `Height when they stand together: Yusuf and Bima are the same height (170 cm).`
- Berlaku di semua tempat teks aset masuk prompt, lewat `assetTexts` (`server/plan.mjs`): panel dan lembar storyboard,
  Topview dan Codex. Lembar setelan (desain ulang busana, `outfitPrompt`) menaruh frasanya di baris `Person:`.
- Frasa dan kalimat urutan ikut dihitung di `assetChars`, jadi pesan batas prompt Topview ("Deskripsi aset menyumbang
  <n> karakter") sudah memuatnya.
- Tidak menyentuh kalimat bentuk frame dan kalimat bar sinema: keduanya berbicara tentang frame, frasa ini tentang orang.
- Salinan di klien: `bodyText`, `heightOrderText` (`public/js/versi.js`), dipakai `finalPrompt` (`public/js/aset.js`).

### 11.3 Layar

Tab Aset, detail aset Karakter, di bawah Deskripsi: dua isian angka berdampingan, "Tinggi badan (cm)" dan "Berat badan
(kg)", dengan keterangan "Boleh kosong. 50 sampai 250." dan "Boleh kosong. 20 sampai 250.", lalu satu kalimat: "Angka ini
ikut dikirim di prompt tiap panel yang memakai karakter ini, supaya proporsi tubuhnya konsisten antar shot. Bila dua
karakter atau lebih di satu panel punya tinggi badan, urutan tingginya ikut disebut." Disimpan dengan simpan tertunda
yang sama dengan isian aset lain. Angka yang belum sah (masih diketik, di luar batas, atau berkoma) tidak dikirim, dan
keterangannya berganti menjadi "Isi bilangan bulat 50 sampai 250, atau kosongkan. Belum disimpan." Isian hanya sah bila
ditulis dengan digit saja (`bodyValue` di `public/js/versi.js`); spasi di tepi diabaikan dan nol di depan boleh (`060`
berarti 60). Tulisan lain yang dimengerti `Number()`, seperti `1e2`, `60.`, `+60`, atau `0x64`, dianggap belum sah.
Server tidak berubah: rute aset hanya menerima JSON number bulat, jadi teks apa pun di isian itu sudah ditolak di sana.

### 11.4 Bukti dan yang belum

- Tes: `test/tinggi-berat.test.mjs` (validasi rute, satu Karakter, dua dan tiga Karakter, sama tinggi, tanpa isian,
  lembar beberapa Karakter, lembar setelan, proyek lama, pratinjau lewat Topview tiruan, salinan klien).
- Belum terbukti: apakah model gambar benar-benar mengikuti angka dan urutan tinggi. Tidak ada generate asli.
