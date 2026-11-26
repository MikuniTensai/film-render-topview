# Kontrak Rapikan canvas (KN0)

- Sumber: `docs/rencana-ui-referensi-4/RENCANA-KANVAS.md` (repo utama), keputusan 19, 35, 38, 44, 47 di `KEPUTUSAN-G0.md`.
- Fakta server hidup: `~/.agents/evidence/2026-11-26-nisa-kn1-topview-kanvas.md` (KN1, canvas uji akun plugin). Skema
  argumen tool: `test/fixtures/topview/kanvas-tool-schemas.json` (inputSchema tools/list plugin 1.0.6).
- Dikunci Tia 26 Nov 2026 untuk KN2, KN3, KN4. UI (KN5) dibangun dari bagian 3 dan 4 kontrak ini.
- Cara A (keputusan 47): node buatan NiteMovie disusun ulang per scene, yang tidak dipakai dipindah ke area arsip.
  Tidak ada node yang dihapus, tidak ada generate, jadi tanpa kredit.

## 1. Keputusan teknis KK1 sampai KK7 (bentuk akhir)

| No | Bentuk akhir | Berkas |
|---|---|---|
| KK1 | Buku node per canvas: `<data>/canvas-ledger/<canvasId>.json`, bukan field `project.json`. Tanpa skema v10 | `server/canvas-ledger.mjs` |
| KK2 | Dicatat di `topview.mjs` di lima tempat node dibuat: `createAssetNode`, `createMediaNode`, `submitImage`, `submitVideo`, `createTextNode` (label). Isian awal dari `project.json` dan `project.v*.json` semua proyek, ditulis saat Rapikan pertama dijalankan (pratinjau tidak menulis) | `server/topview.mjs`, `server/canvas-ledger.mjs` |
| KK3 | Pindah dengan `transform_topview_canvas_nodes`, 50 node per panggilan, hanya `nodeId`, `x`, `y`. Cadangan `move_topview_canvas_node` tidak dibuat (lihat bagian 9) | `topview.moveNodes` |
| KK4 | Kisi sama dengan `findFreeSlot`: kolom 512, baris 630, jarak minimum 24 | `server/canvas-layout.mjs` |
| KK5 | Penanda scene: satu label teks per scene ("01 Intro") dan satu label "Arsip NiteMovie". Tanpa kelompok, tanpa Scene node | `topview.createTextNode`, `updateTextNode` |
| KK6 | `planSha` = sha256 dari himpunan tindakan: isi baris tiap scene (nodeId atau `upload:<imageId>`), node area aset, node arsip, unggahan, kartu yang diperbarui, label yang dibuat atau diubah. Koordinat tidak ikut | `planSha()` |
| KK7 | Unggah gambar aktif panel di `canvas-tidy.mjs` (prepare, PUT, media node, `store.setPanelImageNode`). Kartu tertinggal lewat `mountAsset` / `mountOutfit` apa adanya | `server/canvas-tidy.mjs` |

## 2. Tool Topview yang dipakai (nama dan argumen persis)

| Fungsi | Tool | Argumen | Jenis |
|---|---|---|---|
| `getCanvasState` | `get_topview_canvas_state` | `{ canvasId }` (tanpa `fields`: state lengkap) | baca |
| `getNodeFlags` | `get_topview_canvas_node_details` | `{ canvasId, nodeIds }`, 1..50 per panggilan; `data.hidden`, `data.locked` | baca |
| `moveNodes` | `transform_topview_canvas_nodes` | `{ canvasId, transforms: [{ nodeId, x, y }] }`, 1..50 | tulis |
| `createTextNode` | `create_topview_canvas_text_node` | `{ canvasId, title, content, x, y }`; server memberi 360 x 180 | tulis |
| `updateTextNode` | `update_topview_canvas_node` | `{ canvasId, nodeId, patch: { title, content } }` | tulis |
| (lama) `uploadImage`, `createMediaNode` | `prepare_topview_canvas_media_upload`, PUT, `create_topview_canvas_media_node` | seperti kontrak-aset bagian 7 | tulis |
| (lama) `mountAsset`, `mountOutfit` | kartu aset, `set_topview_canvas_node_parent`, `update_topview_canvas_asset_node` | seperti kontrak-aset dan kontrak-busana | tulis |

Tidak pernah dipanggil fitur ini: `submit_topview_canvas_generation_task`, `delete_topview_canvas_nodes`,
`delete_topview_canvas`, `set_topview_canvas_nodes_state`, `normalize_topview_canvas_layout`. Tes
`kanvas-topview.test.mjs` KN3.5 memastikan `delete_topview_canvas` dan `set_topview_canvas_nodes_state` tidak ada di
`server/*.mjs`.

Kunci state (KN1): `id`, `type`, `label` (judul), `x`, `y`, `width`, `height`, `rotation`, `parentId`, `zIndex`,
`shortCode`, `mentionToken`, `assetKind`. Anak kartu berkoordinat relatif terhadap kartu dan ikut bergerak bersamanya.

## 3. Rute

Semua di bawah `/api/projects/<projectId>/canvas-tidy`. Galat berbentuk `{ error, code? }` seperti rute lain.

| Rute | Badan | Jawaban 200 |
|---|---|---|
| `GET /` | | `{ canvasId, running, journal, drift }` (bentuk `journal` di bagian 5). `drift` (KN6, tanpa panggilan Topview): `{ tidiedBefore, stale, reasons: [string] }`, alasan berupa "Urutan atau jumlah scene berubah.", "Judul scene berubah.", "Gambar aktif berganti di N panel.", "Gambar kartu tertinggal: …", "Posisi dikembalikan ke sebelum Rapikan."; `null` bila canvas belum dipilih |
| `POST /preview` | | `{ plan }` (bagian 4). Hanya tool baca; tidak menulis berkas apa pun |
| `POST /` | `{ confirm: true, planSha }` | `{ status: "done", result, journal }` |
| `POST /resume` | `{ confirm: true }` | sama dengan `POST /` (Lanjutkan) |
| `POST /restore` | `{ confirm: true }` | `{ restored, missing, kept: { uploads, labels, cards } }` (Kembalikan posisi) |

`POST /` berjalan sampai selesai lalu menjawab (perkiraan data Ay sekitar 31 sampai 75 permintaan). Selama jalan
server mengirim event SSE `canvas-tidy` di `/api/events`: `{ projectId, step, status }` dengan `step` salah satu
`kartu`, `unggah`, `baca`, `arsip`, `pindah`, `label`, `cocokkan`, `selesai`, dan `status` `running`, `done`, atau
`failed` (dengan `error`).

Galat:

| Keadaan | Status | `code` | Catatan |
|---|---|---|---|
| Canvas belum dipilih | 400 | | "Canvas tujuan belum dipilih. Pilih atau buat canvas di tab Pengaturan." |
| Topview belum tersambung atau sesi habis | 401 | `NOT_CONNECTED` | |
| `confirm` bukan `true`, `planSha` tidak ada atau bukan 64 hex | 400 | | tidak ada panggilan Topview |
| Rencana sekarang berbeda dari `planSha` | 409 | `plan-changed` | badan memuat `plan` baru untuk ditampilkan |
| Job panel, klip, aset, atau setelan aktif; Rapikan lain di proyek atau canvas yang sama | 409 | `busy` | pratinjau tetap jalan dan mengisi `plan.busy` |
| Lanjutkan tanpa jurnal `failed` | 400 | | |
| Kembalikan posisi tanpa posisi di jurnal | 400 | | |
| Panggilan Topview gagal di tengah | 502 (atau status galat Topview) | kode Topview | jurnal `failed` dengan `failedStep` |

Contoh:

```
POST /api/projects/pr_c7b0f35f2143/canvas-tidy/preview
200 { "plan": { "planSha": "3f1c…", "empty": false, "counts": { … }, … } }

POST /api/projects/pr_c7b0f35f2143/canvas-tidy  { "confirm": true, "planSha": "0000…" }
409 { "error": "Canvas atau proyek berubah sejak pratinjau. Periksa pratinjau baru.", "code": "plan-changed", "plan": { … } }
```

## 4. Bentuk `plan`

```
{
  canvasId, planSha, empty,              // empty: tidak ada pindah, unggah, kartu, atau label yang perlu dibuat/diubah
  busy: string | null,                   // alasan Rapikan ditahan (hanya di pratinjau)
  fixed: ["Tidak ada yang dihapus.", "Tanpa kredit Topview."],
  counts: { scene, asset, inCardUsed, used, archive, archiveMoved, uploads, cardUpdates,
            labelsCreate, labelsUpdate, moves, unknown, otherProject, skipped },
  rows:   [{ sceneId, title: "01 Intro", y, items: [nodeId | "upload:<imageId>"] }],
  asset:  [nodeId],                      // kartu aset, kartu setelan, detail wajah yang dipindah ke area aset
  archive:[{ nodeId, title, reason }],   // dipindah ke area arsip
  inCard: [{ nodeId, used, reason }],    // anak kartu: tidak dipindah sendiri; used=false = gambar lama di dalam kartu
  uploads:[{ panelId, imageId, sceneId, title: "01 Intro / Koridor", mime, why: "active"|"frame", x, y }],
  cardUpdates: [{ type: "asset"|"outfit", assetId, outfitId?, title, reason, also: [string] }],
  labels: [{ key, title, nodeId|null, x, y, action: "create"|"update"|"none" }],
  moves:  [{ nodeId, from: {x,y}, to: {x,y} }],
  unknown:{ count, byType: { image: 2, … }, inside: [{ nodeId, type, title }] },
  otherProject: [nodeId],                // dicatat proyek lain di canvas yang sama; tidak disentuh
  assetRows: [{ assetId, title, kind, items: [{ shape: "kartu"|"wajah"|"gambar", fresh }] }],  // skema pratinjau (KN5)
  notMounted: [{ assetId, title, reason }],
  skipped: [{ nodeId?|imageId?|videoId?, title?, reason }],
  notes: [string]                        // mis. ukuran node tidak terbaca, dipakai bawaan
}
```

`archive` = `archiveMoved` + anak kartu yang tidak dipakai. `used` = `scene` + `asset` + `inCardUsed`. Judul node,
nama scene, dan nama aset adalah teks dari pengguna: UI wajib merendernya sebagai teks.

`result` sesudah jalan: `{ moved, archived, uploaded, cardsUpdated, labelsCreated, labelsUpdated, counts, leftover,
seconds }`. `leftover` null bila pratinjau sesudah jalan kosong; selain itu angka rencana yang tersisa.

## 5. Buku node dan jurnal

Buku node `<data>/canvas-ledger/<canvasId>.json` (":" dan "@" diganti "_"):

```
{ "version": 1, "canvasId": "…", "seededAt": "ISO" | null,
  "nodes": { "node_…": { "kind": "image"|"video"|"asset"|"label"|null, "title": "…"|null,
                         "key": "scene:<projectId>:<sceneId>" | "archive:<projectId>" | null,
                         "createdAt": "ISO"|null, "source": "created"|"seed" } } }
```

Hanya nodeId, jenis, judul, dan kunci label. `uploadUrl`, `objectKey`, dan token tidak pernah masuk (tes KN3.6).
Gagal menulis buku node dicatat di Log sebagai peringatan dan tidak menggagalkan pembuatan node.

Jurnal `<data>/canvas-tidy/<projectId>-<canvasId>.json`, ditulis sebelum panggilan tulis pertama:

```
{ version, projectId, canvasId, planSha, status: "running"|"failed"|"done"|"restored",
  startedAt, finishedAt, failedStep, error,
  plan: { planSha, counts },
  original: { nodeId: { x, y } },        // posisi sebelum dipindah pertama kali; tidak ditimpa saat Lanjutkan
  created:  { uploads: [{ imageId, nodeId, title }], labels: [{ key, nodeId, title }], cards: [{ type, assetId, outfitId, title }] },
  steps: [{ step, at, … }], result,
  snapshot: { scenes: [[sceneId, title]], active: { panelId: imageId } } }   // KN6, ditulis saat selesai
```

`GET /` dan `plan.journal` di pratinjau mengirim ringkasannya: `{ status, startedAt, finishedAt, failedStep, error,
result, created, canRestore }`. Jalan yang rencananya kosong tidak menimpa jurnal, supaya Kembalikan posisi tetap
merujuk Rapikan terakhir yang mengubah sesuatu.

## 6. Golongan node (bagian 2 rencana)

Milik proyek ini = nodeId yang dicatat `project.json` proyek ini untuk canvas proyek, ditambah node di buku node
yang tidak dicatat proyek lain dan bukan label proyek lain. Judul node tidak dipakai sebagai bukti.

| Golongan | Isi |
|---|---|
| Baris scene | gambar aktif tiap panel (urut panel), gambar frame klip, video aktif klip |
| Area aset | kartu aset yang sudah dipasang, kartu setelan, detail wajah yang masih ada; gambar utama di dalam kartu ikut kartunya |
| Arsip | versi gambar panel lain, versi video lain, wajah yang sudah dihapus, gambar lama kartu yang keluar dari kartu, node di buku node yang pemiliknya sudah dihapus, label scene yang sudah dihapus |
| Unggahan | gambar aktif atau frame tanpa node di canvas proyek, PNG atau JPEG. WebP dan berkas yang hilang dilaporkan di `skipped`. Gambar yang nodenya di canvas lain tidak diunggah ulang (satu pasang `canvasId` + `nodeId` per gambar) |
| Kartu diperbarui | kartu aset atau setelan yang `primaryImageId` berbeda dari gambar aktif (gambar saja, bukan teks) |
| Tidak disentuh | node tidak dikenal, node proyek lain, acuan audio/video klip, node terkunci, anak kelompok bukan buatan NiteMovie, node yang dipakai job, anak kartu |

## 7. Tata letak (bagian 4 rencana)

- Baris scene ke-i: `y = i × 630`, item pertama `x = 0`, kolom 512. Node lebih lebar dari 488 memakan kolom tambahan
  (`ceil((lebar + 24) / 512)`).
- Label scene di `x = -392` (360 + 32 di kiri kolom 0), `y` baris. Bila tempatnya terhalang, digeser ke kiri.
- Area aset (mockup M8 keputusan 7, usulan Uci dipakai Nisa 26 Nov): satu baris per Karakter berisi kartu aset,
  kartu setelan, dan detail wajah, jarak 32, urut proyek dari atas, jadi Karakter terakhir paling dekat baris scene.
  Jenis lain (Lokasi, Prop, Gaya, Lainnya) satu baris per jenis di atas baris Karakter, membungkus tiap 8 node. Tepi
  bawah baris terbawah `y = -150`, antarbaris 150, tinggi baris = tinggi terbesar anggotanya dari state.
- Label "Aset" (mockup keputusan 9) di `x = -392`, sejajar tepi atas baris aset paling atas. Kunci buku node
  `assets:<projectId>`. Data Ay berbentuk rencana: 12 label scene + "Aset" + "Arsip NiteMovie" = 14.
- Arsip: label di `x = -392`, `y = (jumlah scene + 3) × 630`; kisi 8 kolom mulai dari `y` itu, urut scene, panel,
  versi, lalu waktu dibuat.
- Rintangan: semua node tingkat atas yang tidak dipindah. Dua kotak dianggap bersinggungan bila jaraknya kurang
  dari 24 (sama dengan `findFreeSlot`).
- Node tidak dikenal "di dalam area": kotaknya bersinggungan dengan pita baris scene atau area aset; lebar pita
  sampai node terjauh yang ditaruh, paling sedikit 8 kolom.
- Ukuran tidak pernah diubah. Ukuran kosong memakai bawaan server hidup (gambar dan video 480 x 270, kartu 480 x
  688, label 360 x 180, lainnya 480 x 480) dan dicatat di `notes`.

## 8. Urutan jalan dan pengaman

1. Cek: `confirm`, `planSha` berbentuk benar, canvas dipilih, Topview tersambung, tidak `busy`.
2. Baca state dan node details, hitung rencana, bandingkan `planSha` (409 bila beda). Rencana kosong: selesai tanpa
   panggilan tulis.
3. Simpan buku node (isian awal) dan jurnal berisi posisi awal; Log "Rapikan canvas mulai: …".
4. `kartu`: `mountAsset` atau `mountOutfit` per kartu tertinggal.
5. `unggah`: per gambar, lewati yang sudah bernode; simpan nodeId ke gambar segera sesudah media node dibuat.
6. `baca`: state dibaca ulang, rencana dihitung ulang, posisi awal yang baru dicatat.
7. `arsip`, lalu `pindah`: transform 50 per panggilan.
8. `label`: buat label yang belum ada (tercatat di buku node dengan kuncinya), ubah judul yang berbeda.
9. `cocokkan`: baca state; `leftover` null bila rencana kosong. Log "Rapikan canvas selesai dalam N detik: …".

Gagal di langkah mana pun: jurnal `failed`, Log "Rapikan canvas gagal di langkah "<langkah>": <pesan>", galat
dikirim ke klien. Lanjutkan menghitung ulang dari state dan hanya mengerjakan sisanya; tes tolok ukur 6 menggagalkan
tiap panggilan tulis ke-k (k = 1 sampai jumlah panggilan tulis jalan bersih) dan memastikan keadaan akhir sama tanpa
gambar atau label ganda.

## 9. Perubahan dari rencana

| Rencana | Kontrak | Alasan |
|---|---|---|
| Label 320 x 240 di `x = -352` | 360 x 180 di `x = -392` | KN1: ukuran bawaan server hidup 360 x 180 |
| Area aset satu baris per jenis; 13 label | satu baris per Karakter, jenis lain per jenis di atasnya; label "Aset" (14 label) | mockup M8 keputusan 7 dan 9, pertanyaan Uci 1 dan 2 memakai usulan Uci (Nisa, 26 Nov). Putusan Ay atas mockup belum tercatat |
| Kunci ukuran `w`/`h` atau `width`/`height` | `width`, `height`; judul di `label` | KN1 |
| KK3: cadangan `move_topview_canvas_node` per node | tidak dibuat | KN1 membuktikan transform banyak node berlaku dalam satu panggilan. Galat transform dilaporkan dan diselesaikan dengan Lanjutkan |
| Tolok ukur 1: "bersinggungan setelah tiap kotak diperbesar 24" | jarak kurang dari 24 | Bila kedua kotak diperbesar 24, jarak minimum 48 dan kisi `findFreeSlot` (jarak 32) yang diminta KK4 selalu gagal. Ditafsirkan sama dengan `findFreeSlot`: satu kotak diperbesar 24 |
| Lebih lebar dari 480 memakan kolom tambahan | lebih lebar dari 488 | rumus kolom memakai jarak 24 seperti `findFreeSlot`; 481 sampai 488 masih muat di satu kolom |
| Rapikan ditahan saat pemasangan aset aktif | tidak dicek terpisah | penanda sibuk pemasangan ada di dalam `asset-topview.mjs` (milik KN6); `mountAsset`/`mountOutfit` sendiri menolak dengan 409 `busy` bila aset sedang dipasang, dan langkah `kartu` gagal lalu bisa dilanjutkan |
| Gambar yang nodenya hilang dari canvas | dilaporkan, tidak diunggah ulang | tolok ukur 5: nodeId tersimpan tidak berubah |
| Gambar bernode di canvas lain | dilaporkan, tidak diunggah | satu pasang `canvasId` + `nodeId` per gambar; mengunggah akan menimpa pemetaan canvas lain |
| KN4.3: hanya `primaryImageId`, `mediaNodeId` kartu yang berubah | juga `syncedAt`, `updatedAt`, dan `textStale` kartu yang ikut dipasang | efek `mountOutfit` apa adanya (KK7): ia juga memperbarui teks kartu yang tertinggal |
| Data Ay: 12 scene, 1 unggahan, 2 kartu | data Ay 26 Nov 13:05: 2 scene, 2 unggahan, 1 kartu (Kay) | proyek Ay berubah sejak rencana; fixture tes tetap berbentuk data saat rencana |

## 10. Needs-verification

- Isi canvas "Great To Grow" yang sebenarnya belum terbaca (KN1 bagian baca 403, akun plugin berbeda). Fitur diuji
  dengan Topview tiruan yang disusun dari `project.json`; node tidak dikenal, posisi nyata kartu, dan tinggi kartu
  bergambar baru diketahui saat Ay menekan pratinjau di aplikasi.
- Letak `locked` di node details: dibaca dari `data.locked` atau `locked` di akar (KN1 hanya membuktikan `data.hidden`).
- Transform yang gagal sebagian (KN1 hanya mencoba yang berhasil).
- Gambar lama dikeluarkan dari kartu saat gambar baru dilekatkan: belum dicoba di server hidup. Bila keluar, ia
  menjadi node tingkat atas milik NiteMovie dan masuk arsip pada Rapikan berikutnya.
- Perilaku `consistencyStatus` kartu sesudah dipindah: KN1 menyebut shortCode tetap; tidak dicek ulang di sini.
- Tampilan awal situs (apakah arsip terlihat saat canvas dibuka) dan uji asli tolok ukur 8: BELUM TERVERIFIKASI.
