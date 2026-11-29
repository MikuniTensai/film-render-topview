# Kontrak busana per karakter: skema v8, token sub-setelan, rute, prompt desain ulang

- Dasar: keputusan Ay no. 36 dan 37 di `docs/rencana-ui-referensi-4/KEPUTUSAN-G0.md` (repo utama) dan
  `RENCANA-BUSANA.md` (Sulastri, 25 Nov). BQ1 sampai BQ6 memakai usulan Sulastri. Ditulis Tia, 2026-11-25, cabang
  `jalur/busana` (dari `jalur/tauri` 8171de8).
- Sisi server saja. Mockup Busana (M6, Uci) belum SETUJU; teks di bawah adalah pesan server, bukan label UI.
- Lanjutan `kontrak-aset.md` (v4), `kontrak-mention-wajah.md` (v6), `kontrak-musik.md` (v7). Yang tidak disebut di sini
  tetap berlaku.

## Perubahan untuk UI (ringkas)

1. Skema proyek naik ke **versi 8**: `asset.outfits`, `asset.mainOutfitId`, `outfitIds` di gambar panel (bagian 1).
2. Token sebutan baru `@{as_<id>/os_<id>}` untuk setelan khusus; `@{as_<id>}` tetap berarti setelan utama saat generate
   (bagian 2). `public/js/mention.js` sudah membaca dan menulis keduanya.
3. Rute setelan di bawah `/api/projects/<id>/assets/<aid>/outfits` (bagian 3). Semua perubahan setelan dikirim lewat
   event `asset` yang sudah ada.
4. Preview generate: `references[]` membawa `outfitId`, `outfitName`, `outfitSource`; status acuan baru `outfit-*`
   (bagian 4).
5. Desain ulang busana lewat Codex: preview, kirim dengan `confirm` dan `planSha`, batal (bagian 6). Lewat Topview
   belum ada (BS6).

## Perubahan dari rencana

| No | Rencana | Kontrak ini | Alasan |
|---|---|---|---|
| 1 | Bentuk campuran `@{as_x}` dan `@{as_x/os_y}` di satu prompt tidak disebut | Boleh. Setelan yang ditulis jelas menang; sebutan tanpa setelan hanya menyebut orangnya (nama atau token acuan yang sama) | Satu karakter tetap satu setelan per panel (rencana 3b). Menolak bentuk ini memaksa Ay menulis setelan di tiap sebutan |
| 2 | `PATCH /` aset menerima `mainOutfitId` | `mainOutfitId` harus dikirim sendiri; dicampur isian lain 400 | Balasannya berbeda (`followingPanels`), dan tidak ada perubahan setengah jadi bila salah satu isian ditolak |
| 3 | Gambar setelan dari panel memakai pola `copyPanelImage` | Hanya PNG atau JPEG; gambar panel WebP ditolak 415 | Gambar setelan dipasang ke kartu Topview, dan Topview tidak menerima WebP. Tanpa aturan ini perlu status `outfit-webp` tambahan |
| 4 | Status `outfit-not-mounted`, `outfit-pending`, `outfit-no-primary` | Ditambah `outfit-no-image`: token menunjuk setelan yang semua versinya sudah dihapus. Menahan Topview **dan** Codex | Jatuh diam-diam ke setelan utama atau gambar utama mengganti busana tanpa sepengetahuan Ay |
| 5 | `references[]` bertambah `outfitStatus` | Tidak ada `outfitStatus`; acuan yang belum siap masuk `referenceIssues` dengan `code` status, seperti aset | Bentuk yang sudah dipakai dialog Generate |
| 6 | Maks 8 versi per setelan | Job desain ulang yang aktif ikut dihitung satu tempat | Hasil Codex yang sudah jadi tidak pernah dibuang karena versi penuh |
| 7 | Desain ulang Codex atau Topview | Putaran ini hanya Codex. `model` selain `codex` dijawab 400 | BS6 belum dimulai (akun belum berlangganan) |
| 8 | Acuan busana dari aset Gaya, Prop, atau Lainnya | Gambar aset `style`, `prop`, atau `custom`, PNG atau JPEG, maks 2 | Sama dengan rencana; Lokasi tidak termasuk karena bukan busana |
| 9 | Token ke setelan tanpa gambar: 400 saat `PATCH panels` | 400 hanya untuk token yang **baru** disebut. Token yang sudah ada lalu semua versinya dihapus tidak menahan simpan; generate menahannya (`outfit-no-image`) | Tanpa ini, menghapus versi setelan membuat setiap ketikan di panel itu gagal disimpan |
| 10 | Panjang token 33 karakter | 34 karakter | Salah hitung di rencana: `@{` + 15 + `/` + 15 + `}` |

## 1. Skema proyek versi 8

| Lokasi | Field | Bawaan migrasi | Isi |
|---|---|---|---|
| `assets[]` | `outfits` | `[]` | Setelan, urutan dibuat. Hanya dipakai aset `character`; kategori lain tidak bisa membuatnya |
| `assets[]` | `mainOutfitId` | `null` | Setelan utama; selalu setelan yang `activeImageId`-nya terisi |
| `outfits[]` | `id` | | `os_` + 12 hex |
| `outfits[]` | `name` | | 1 sampai 60 karakter setelah trim, unik per karakter tanpa beda huruf besar |
| `outfits[]` | `description` | `''` | Maks 600 |
| `outfits[]` | `images` | `[]` | Versi, maks 8. `{ id: "ai_…", file, mime, bytes, source, from, model, inputs, originalName, createdAt }`. `source`: `codex`, `upload`, `panel` (`topview` di BS6). `inputs`: id gambar acuan desain ulang, urut kirim |
| `outfits[]` | `activeImageId` | `null` | Versi yang dikirim sebagai acuan |
| `outfits[]` | `job` | `null` | Job desain ulang, bentuk `panel.job` (`queued`, `running`, `failed`) dengan `engine: "codex"` |
| `outfits[]` | `topview` | `{}` | Per canvas, bentuk `asset.topview[canvasId]` tanpa `faceNodes` (bagian 5) |
| `outfits[]` | `createdAt`, `updatedAt` | | ISO |
| gambar panel | `outfitIds` | tidak diisi untuk gambar lama | `{ <id aset Karakter>: <id setelan> \| null }`, setelan yang dipakai saat generate |

- Berkas gambar setelan di folder `assets/` proyek dengan awalan `ai_`, jadi `/asset-images/<proyek>/<berkas>` melayaninya.
- Batas: 6 setelan per Karakter, 8 versi per setelan, unggah PNG/JPEG maks 20 MB (aturan unggah aset).

### 1.1 Migrasi v7 ke v8

- `asset.outfits ??= []`, `asset.mainOutfitId ??= null` untuk semua aset. Isi lain tidak disentuh.
- Salinan `project.v7.json` dibuat sekali sebelum upgrade pertama (`COPYFILE_EXCL`); salinan lama (`project.v5.json`,
  `project.v6.json`) tidak disentuh. Proyek v8 yang dimuat ulang tidak ditulis lagi.
- Satu arah: build v7 tidak mengenali token `@{as_…/os_…}` (tampil sebagai teks mentah). Kembali ke v7 berarti memulihkan
  `project.v7.json`.

## 2. Token sebutan

- `@{as_<12 hex>}`: karakter dengan setelan utama **saat generate** (BQ1).
- `@{as_<12 hex>/os_<12 hex>}`: karakter dengan setelan itu. Panjang 34 karakter (rencana menulis 33, salah hitung),
  dihitung di batas prompt 3500.
- Regex server (`server/plan.mjs`) dan klien (`public/js/mention.js`) sama:
  `/@\{(as_[0-9a-f]{12})(?:\/(os_[0-9a-f]{12}))?\}/g`. `parseMentions` tetap mengembalikan id aset saja.
- `panel.assetIds` tetap id aset; setelan dibaca dari token.

### 2.1 Aturan `PATCH panels/<pid>` (400 bila dilanggar)

| Keadaan | Pesan |
|---|---|
| Setelan tidak ada di aset itu (termasuk setelan milik aset lain) | `Prompt menyebut setelan yang tidak ada di aset <nama>.` |
| Setelan yang baru disebut belum punya gambar (perubahan 9) | `Setelan "<setelan>" milik <nama> belum punya gambar. Buat atau unggah gambarnya dulu.` |
| Satu karakter disebut dengan dua setelan berbeda | `<nama> disebut dengan dua setelan di panel ini. Pilih satu.` |

Dua kali dengan setelan sama, `@Afris` dua kali, atau campuran `@Afris` dan `@Afris · <setelan>` boleh.

### 2.2 Hapus setelan dan hapus aset

- Hapus setelan yang disebut panel tanpa `?confirm=1`: 409 `outfit-in-use` dengan `panels: [{ sceneId, panelId, sceneTitle,
  panelTitle }]`. Dengan konfirmasi: token `@{as_x/os_y}` menjadi `@{as_x}` (ikut utama), balasan dan event `asset`
  membawa `rewrittenPrompts: [{ panelId, prompt }]`.
- Hapus aset Karakter: semua token aset itu, dengan atau tanpa setelan, menjadi nama aset (perluasan aturan v6).

## 3. Rute

Semua di bawah `/api/projects/<id>/assets/<aid>/`, kena penjaga Host dan Origin, galat `{ error, code? }`. Aset bukan
Karakter: 400 `Setelan hanya untuk aset Karakter.`

| Rute | Badan | Balasan |
|---|---|---|
| `POST outfits` | `{ name, description? }` | `{ asset }` |
| `PATCH outfits/<oid>` | subset `{ name, description, activeImageId }` | `{ asset }` |
| `DELETE outfits/<oid>[?confirm=1]` | | `{ ok: true, rewrittenPrompts }`; 409 `outfit-in-use` (2.2) |
| `PATCH /` | `{ mainOutfitId: "<oid>" \| null }`, sendiri | `{ asset, followingPanels }` |
| `POST outfits/<oid>/images?name=` | berkas mentah PNG/JPEG | `{ asset }`; 413, 415 seperti unggah aset |
| `POST outfits/<oid>/images/from-panel` | `{ panelId, imageId }` | `{ asset }`; gambar disalin |
| `DELETE outfits/<oid>/images/<imageId>` | | `{ asset }` |
| `POST outfits/<oid>/topview` | | `{ asset }` (bagian 5) |
| `POST topview` (perluasan) | | juga memasang setelan bergambar |
| `POST outfits/<oid>/redesign/preview` | `{ model, styleImages?, baseImageId?, instruction? }` | `{ plan }` (bagian 6) |
| `POST outfits/<oid>/redesign` | badan preview + `{ confirm: true, planSha }` | `{ job }` |
| `POST outfits/<oid>/redesign/cancel` | | `{ asset }` |

Aturan:
- Nama 1 sampai 60 setelah trim, unik per karakter tanpa beda huruf besar (400). Deskripsi maks 600. Lebih dari 6
  setelan: 400. Isian tak dikenal: 400.
- Versi pertama yang masuk otomatis jadi `activeImageId`. Setelan pertama yang bergambar otomatis jadi utama bila
  `mainOutfitId` masih `null`.
- `mainOutfitId` ke setelan tanpa gambar: 400. `followingPanels` = panel yang memilih aset itu dan tidak menyebutnya
  dengan setelan khusus (yang akan memakai setelan utama baru di generate berikutnya).
- Hapus versi aktif setelan utama: 400 `Versi ini dipakai setelan utama <nama>. Pilih versi lain dulu, atau ganti
  setelan utama.` Versi lain: berkas ke `trash/`; bila versi aktif yang dihapus, aktif pindah ke versi terakhir.
- Hapus setelan: semua berkas versinya ke `trash/`. Bila setelan utama: utama pindah ke setelan bergambar pertama yang
  tersisa, atau `null`. Kartu di canvas Topview tidak dihapus (KA2).
- Setelan dengan job desain ulang aktif tidak bisa dihapus (400). Aset dengan job setelan aktif juga tidak.

Event: `asset` (bentuk yang ada, `asset` membawa `outfits` dan `mainOutfitId`). Event `project` tidak dikirim.

## 4. Generate panel

Per Karakter di `panel.assetIds`, setelan yang dipakai = setelan dari token (bila ada), lain dari itu `mainOutfitId`,
lain dari itu tidak ada (`outfitSource`: `token`, `main`, `null`).

- Ada setelan: gambar aktif setelan **menggantikan** gambar utama aset sebagai acuan (BQ3). Detail wajah tetap ikut dan
  dipangkas `shareFaces` seperti sekarang. Tidak ada setelan: perilaku v7, rencana sama persis (dibuktikan
  `test/busana-snapshot.test.mjs` terhadap snapshot yang dibuat kode v7).
- Codex: lampiran `--image` = gambar setelan; teks lampiran `<<@image1>> is Afris: main character reference, wardrobe
  "Glam hitam".` (sebelum 27 Nov 2026: `<<@image1>>: main character reference "Afris", wardrobe "Glam hitam".`; lihat
  kontrak-aset.md 10.7). Tidak butuh canvas.
- Topview: acuan = kartu setelan di canvas (`outfit.topview[canvasId]`), detail wajah = media node aset
  (`asset.topview[canvasId].faceNodes`).
- Status acuan (Topview), menahan generate dengan pesan `Setelan "<setelan>" milik <nama> …`:
  `outfit-not-mounted`, `outfit-pending`, `outfit-no-primary`, plus `no-faces` aset. Codex tidak terkena.
- `outfit-no-image` (perubahan 4) menahan keduanya.
- Pesan batas jumlah acuan menyebut setelan: `Panel ini punya 6 aset bergambar (5 di antaranya setelan), …`.
- `items[].references[]` (dan `referenceIssues[]`, `textOnlyAssets[]`) bertambah `outfitId`, `outfitName`,
  `outfitSource` **hanya untuk Karakter bersetelan**; Karakter tanpa setelan tidak membawa ketiganya, supaya rencana v7
  tidak berubah (tolok ukur 1). UI membaca "tidak ada `outfitId`" sebagai tanpa setelan.

### 4.1 Prompt akhir

Paragraf acuan karakter bersetelan:

```
Identity and wardrobe reference <<@kode>>: <deskripsi aset> Wardrobe "<nama setelan>": <deskripsi setelan>[ Face close-up …]
```

Tanpa deskripsi aset: `Identity and wardrobe reference <<@kode>>. Wardrobe …`. Tanpa deskripsi setelan:
`Wardrobe "<nama>".` Bila karakter bersetelan tidak dikirim sebagai acuan (kirim tanpa acuan), kalimat `Wardrobe …`
tetap ikut setelah deskripsi aset, supaya busana tetap terbawa lewat teks. Lewat batas 4000 (Topview): pesan menyebut
sumbangan deskripsi aset dan deskripsi setelan terpisah.

### 4.2 Rekaman gambar

Gambar panel baru (Topview dan Codex) menyimpan `outfitIds`. Mengganti `mainOutfitId` sesudahnya tidak mengubah rekaman
lama.

## 5. Setelan di canvas Topview

- Satu setelan = satu kartu Karakter, judul `"<nama aset> · <nama setelan>"`, `mentionName` dari gabungan keduanya,
  deskripsi = deskripsi aset dan deskripsi setelan. Gambar aktif setelan di slot kartu (alur `sendPrimary` aset).
- Pasang ulang ke canvas yang sama tidak membuat kartu baru. Ganti versi aktif lalu pasang ulang mengirim gambar baru ke
  kartu yang sama.
- Pasang setelan juga mengirim detail wajah aset yang belum ada di canvas (dipakai bersama aset).
- Ganti nama atau deskripsi setelan atau aset: kartu setelan ditandai `textStale`, teksnya diperbarui saat dipasang lagi.
- Tidak ada node yang dihapus di jalur mana pun. `uploadUrl` tidak pernah disimpan.

## 6. Desain ulang busana (Codex)

### 6.1 Acuan

Urut kirim, maks 5 (`CODEX_REFERENCE_MAX`):
1. gambar utama aset (wajib; tanpa itu rencana punya `problems`);
2. detail wajah pertama, bila ada;
3. `baseImageId`: versi setelan ini sebagai dasar perbaikan, bila dipilih;
4. `styleImages: [{ assetId, imageId }]`, maks 2, dari aset Gaya, Prop, atau Lainnya.

### 6.2 Bentuk `plan`

Sama dengan rencana panel Codex: `engine: "codex"`, `model`, `modelName`, `inputs` (`{ file, text }`), `references`,
`composedPrompt`, `prompt` (teks lengkap untuk Codex), `estimate: null`, `costEstimate: null`, `notes`, `problems`,
ditambah `outfitId`, `assetId`, `planSha`. Catatan tetap:
`Tanpa kredit Topview. Memakai jatah Codex di PC ini. Satu gambar sekitar 2 menit (uji 25 Nov: 114 sampai 142 detik).`

`planSha` = sha256 dari model, berkas acuan, dan `composedPrompt`. Kirim tanpa `confirm: true`: 400, tidak ada proses
Codex. `planSha` beda dengan rencana terbaru: 409 `plan-changed`, tidak ada proses Codex. Rencana dengan `problems`: 400.

### 6.3 Teks prompt (`composedPrompt`)

```
Sheet layout: one full-body character turnaround sheet of the same person, shown three times from head to shoes:
front view, three-quarter view, back view. Neutral standing pose, arms relaxed. Plain light seamless background.
No text, no labels, no logos, no watermark.

Person: <nama aset>. <deskripsi aset>
Wardrobe "<nama setelan>": <deskripsi setelan>
Additional instruction: <instruksi>

Project style rules. Follow every clothing, wardrobe, and modesty rule below. Ignore set, location, lighting, and
camera directions in them for this sheet:
<settings.stylePrompt>
```

Kalimat "Sheet layout" satu baris (di atas dipotong untuk dibaca). Baris yang isinya kosong dilewati. `instruction` maks
600 karakter. Teks untuk Codex (`prompt`) = kepala desain ulang, daftar lampiran, perintah simpan
(sama dengan panel), lalu `composedPrompt`. Kepalanya:

```
Create exactly one image with the image_gen tool: a full-body character turnaround sheet that fixes one wardrobe for a
music video character.
Aspect ratio: 16:9 (landscape). Use the image_gen size closest to this ratio.
```

Lampiran: `Identity reference for "<nama>": keep this person.`, `Face close-up of "<nama>": keep this face exactly.`,
`Current version of wardrobe "<setelan>": keep what works and apply the changes.`, `Wardrobe reference from
"<aset>": take the clothing style only, not the person.` Penutup lampiran: `Keep the face, hair and body of the person
from the identity and face references. Take clothing only from the wardrobe references.`

### 6.4 Antrean

- Satu antrean Codex untuk panel dan setelan, semua proyek, urut masuk; satu proses sekaligus. `CODEX_TIMEOUT_MS` sama,
  termasuk aturan gambar yang sudah jadi saat batas waktu habis (kontrak-tandai.md bagian 5).
- Satu job aktif per setelan. Batal: antre dibuang, berjalan dihentikan (proses Codex dimatikan), job `failed`
  dibersihkan; tanpa job 400.
- Aplikasi ditutup saat job berjalan: saat server mulai, job ditandai `failed` dengan `errorCode: "interrupted"`.
- Hasil: versi baru `source: "codex"`, `model: "codex"`, `inputs` = id gambar acuan. Aturan aktif dan utama otomatis
  (bagian 3) berlaku. Log satu baris dengan `ms` dan `threadId` seperti panel.

## 7. needs-verification

- Mutu lembar turnaround Codex dengan 2 sampai 5 acuan: belum pernah dicoba asli. Uji pertama oleh Ay dari tombol.
- Dua kartu Karakter dengan wajah sama di satu canvas Topview: belum dicoba asli.
- Detail wajah sebagai media node terpisah (bukan anak kartu): sama dengan `kontrak-mention-wajah.md` bagian 8.
- Format `--image` Codex untuk JPEG detail wajah: panel Intro Ay sudah lulus dengan PNG; JPEG belum terlihat di log.

## 8. Belum di paket ini

- BS6 desain ulang lewat Topview (konfirmasi kredit, log biaya `outfit-redesign`). Dialog menampilkan pilihan Topview
  dalam keadaan mati dengan tulisan "Belum tersedia", tanpa tombol.
- BS7 klip lip sync dan pemilih acuan klip dengan setelan.
- Galeri: baris Setelan per gambar (mockup 5ad, catatan rencana no. 13, opsional).

## 9. BS8: UI Busana (putaran 2, Tia, 2026-11-25)

Dasar: mockup `mockup/2026-11-25-busana/mockup-v1.html` (sha256 `3eb89108…376f7`) SETUJU dengan perubahan, keputusan
Ay no. 38 di `docs/rencana-ui-referensi-4/KEPUTUSAN-G0.md`.

### 9.1 Tulis dengan Claude untuk isian Busana (keputusan 38 butir 2)

| Rute | Badan | Balasan |
|---|---|---|
| `POST /api/projects/<id>/claude/outfit-text` | `{ assetId, outfitId?, field: "name" \| "description" \| "instruction", draft?: { name?, description?, instruction? } }` | `{ job }`, kind `outfit-text`, membawa `assetId`, `outfitId` (null = setelan yang sedang dibuat), `field` |

- Hasil hanya di `job.result.text` (di-trim). Tidak ada yang tersimpan di proyek; layar menaruh teks di isian sesudah Ay
  menekan "Pakai tulisan ini", lalu yang menyimpan tetap Simpan, Buat setelan, atau Generate 1 versi.
- Schema keluaran `{ text }` dengan `maxLength` per isian: nama 60, deskripsi 600, instruksi 600.
- `draft`: teks yang sedang tampil (belum tentu tersimpan). Isian yang dikirim menggantikan teks tersimpan setelan sasaran
  di bahan; yang tidak dikirim memakai teks tersimpan.
- Bahan: nama proyek, jenis video, gaya visual proyek dengan label aturan busananya wajib, cerita, nama dan deskripsi
  karakter, semua setelan karakter itu (sasaran ditandai), karakter lain beserta setelannya, judul dan konsep scene.
  Aturan berkerudung dan tertutup tidak ditulis mati; diambil dari gaya proyek.
- Galat 400 sebelum Claude dipanggil: `field` asing, `draft` bukan objek, isian draft asing atau terlalu panjang, aset
  bukan Karakter. 404: aset atau setelan tidak ada (setelan aset lain juga 404). 409 `busy` seperti rute Claude lain.
- Tes: `test/busana-claude.test.mjs` (Claude tiruan).

### 9.2 Aturan dua setelan di satu prompt (bawaan Nisa, belum dijawab Ay)

Satu karakter satu setelan per panel. Yang dibandingkan setelan yang dipakai: `@Afris` sama dengan `@Afris · Glam hitam`
bila Glam hitam setelan utama Afris, jadi boleh. Bila berbeda (misalnya `@Afris` dengan utama Glam hitam dan
`@Afris · Jas biru tua`), layar menampilkan galat dua setelan di bawah Prompt visual (mockup 5ac).

- Sisi server tidak berubah (perubahan no. 1 di atas): campuran tanpa setelan dan dengan setelan tetap diterima `PATCH
  panels`, dan generate memakai setelan yang ditulis. Galat di layar hanya peringatan untuk kasus ini.
- Dua token setelan khusus yang berbeda (`@Afris · Glam hitam` dan `@Afris · Jas biru tua`) ditolak server (2.1), jadi
  layar menahan simpan prompt sampai hanya satu setelan yang disebut dan menuliskannya di galat.
- Fungsi: `outfitConflicts` di `public/js/mention.js`, diuji di `test/busana-ui.test.mjs`.

### 9.3 Logika klien disamakan dengan server

`public/js/aset.js` menyalin `panelOutfits`, `outfitStatus`, kalimat Wardrobe di `finalPrompt`, kartu setelan di
`panelMentions`, dan lampiran Codex (`codexMentions`, salinan `attachmentsFor` tanpa cek berkas). Tidak dipindah ke
server karena pratinjau generate server memanggil Topview (refresh proyeksi, perkiraan kredit, saldo) dan panel menghitung
ulang tiap ketikan. Penjaga: `test/busana-generate.test.mjs` membandingkan acuan, detail wajah, dan prompt akhir klien
dengan rencana server di setiap skenario tabel 5.2 (Codex dan Seedream 5.5); `test/busana-ui.test.mjs` untuk fungsi murni.

### 9.4 Selisih dari mockup v1 (untuk Uci)

| Mockup | Aplikasi | Alasan |
|---|---|---|
| Acuan busana jesika tercentang otomatis | Tidak ada yang tercentang | Keputusan 38 butir 1 |
| Isian teks tanpa Claude | Tiap isian (nama, deskripsi busana, instruksi) punya "Tulis … dengan Claude" | Keputusan 38 butir 2 |
| Pilihan Topview dengan pemilih model dan biaya | Pilihan Topview mati, tulisan "Belum tersedia di versi ini" | BS6 belum ada; tanpa tombol palsu |
| Kotak "Bentuk gambar" berisi gambar contoh dalam kurung siku | Hanya kalimat bentuk lembar | Tidak ada gambar contoh asli; produk tidak memakai placeholder gambar |
| "Antre di Codex, urutan 2" | "Antre di Codex" tanpa nomor | Server tidak mengirim posisi antrean; menambahnya di luar lingkup |
| Versi hanya Pakai dan Perbaiki | Ditambah "Hapus versi" dengan konfirmasi | Batas 8 versi butuh jalan keluar di layar; rute sudah ada |
| Galeri versi tertutup | Terbuka sendiri saat versi baru dari job jadi | Mockup layar 1 alur "versi baru" |

### 9.5 Tombol generate setelan (permintaan Ay, 2026-11-25)

Ay tidak mengenali "Desain ulang busana" sebagai tombol generate. Label diganti; rute dan dialognya tetap.

| Keadaan setelan | Tombol di baris setelan | Judul dialog | Tombol aksi dialog |
|---|---|---|---|
| Belum ada gambar | "Generate gambar setelan", kuning (`button-generate`) | "Generate gambar setelan: <karakter> · <setelan>" | "Generate 1 versi" |
| Sudah punya gambar | "Generate versi baru", sekunder, dialog dengan pilihan versi dasar | "Generate versi baru: <karakter> · <setelan>" | "Generate 1 versi" |
| Job antre atau berjalan | Tombol yang sama, nonaktif; status di kotak job seperti sebelumnya | | |

- Judul dialog mengikuti label tombol yang dibuka, supaya kata yang Ay tekan sama dengan yang tampil di dialog.
  "Perbaiki dari versi ini" dan "Coba lagi" membuka dialog yang sama dengan judul menurut keadaan setelan.
- Fungsi: `outfitGenerateButton` di `public/js/aset.js`, diuji di `test/busana-ui.test.mjs`.
- Pesan server untuk job yang terputus saat aplikasi ditutup kini menyuruh "Tekan Coba lagi." (tombol di kotak galat).
