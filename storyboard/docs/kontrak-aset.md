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
