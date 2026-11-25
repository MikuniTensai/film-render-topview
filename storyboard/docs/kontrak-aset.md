# Kontrak aset proyek: skema v4, rute, prompt, dan draf Claude

- Paket A1 sampai A4 dari `docs/rencana-ui-referensi-4/RENCANA-ASET.md` (repo utama). Ditulis Tia, 2026-11-25, cabang
  `jalur/aset`. Lapis A saja: tidak ada panggilan Topview baru. B1 (asset node di canvas) dan B2 (generate dengan acuan)
  belum dikerjakan dan akan menambah bagian ke berkas ini.
- Dasar keputusan: Ay no. 19 di `KEPUTUSAN-G0.md` (KA1 sampai KA4 bawaan: aset per proyek; NiteMovie tidak pernah
  menghapus node canvas; Scene node ditunda; Claude mengusulkan aset sebagai draf).
- Mockup `mockup/2026-11-25-aset/mockup-v1.html` (sha256 `1274f18d…2271`) **belum diputus Ay**. Label dan perilaku di
  bawah yang berasal dari mockup ditandai "usulan Uci". UI (A5, A6) tidak dimulai sebelum G-M2.
- Pola yang dipakai ulang: galat dan job dari `kontrak-claude.md` bagian 3 dan 5, penjaga Host/Origin/Content-Type di
  `index.mjs`, "hapus" = pindah ke `trash/`.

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

Label kategori untuk UI (usulan Uci, belum diputus): `character` Karakter, `prop` Prop, `environment` Lokasi, `style`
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
- Token `<<@shortCode>>` dan acuan gambar menyusul di B2.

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
- Job `kind: "asset-description"`, membawa `assetId`. Schema: `{ description: string 1..600 }`.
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

- B1 dan B2: asset node, unggah ke Topview, `shortCode`, `image_edit` dengan `reference_image`, `assetIds` dan
  `taskType` di rekaman gambar panel. Menunggu A0 (Ay login).
- A5 dan A6 (UI): menunggu putusan mockup (G-M2).
- Model untuk panel beraset (usulan Uci no. 5) dan memotong gambar saat Jadikan aset (no. 6): keputusan UI/B2.
