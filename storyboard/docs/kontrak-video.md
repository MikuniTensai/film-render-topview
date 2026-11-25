# Kontrak klip video (skema v5)

- Pemilik: Tia, jalur `jalur/video`, 2026-11-25. Dasar: `docs/rencana-ui-referensi-4/RENCANA-VIDEO.md` (V1 sampai V7) di repo
  utama, keputusan Ay no. 21 dan 22 (`KEPUTUSAN-G0.md`), mockup `mockup/2026-11-25-model-video/mockup-v1.html` (SETUJU,
  sha256 `897c4de6…1241`).
- Semua nama model, `taskType` yang tersedia, role input, rentang durasi, enum resolusi dan rasio, serta bawaan dibaca
  dari `get_topview_canvas_generation_capabilities`. Kode server dan UI tidak menyimpan daftar tetap.

## 1. Skema versi 5

Lanjutan versi 4 (`kontrak-aset.md` bagian 1). Tidak ada field lama yang dihapus. `upgradeProject()` menaikkan versi 1
sampai 4 langsung ke 5; salinan `project.v<lama>.json` dibuat sekali sebelum upgrade pertama dan tidak pernah ditimpa.

| Lokasi | Field | Bawaan migrasi | Isi |
|---|---|---|---|
| `settings` | `songDurationSec` | `null` | panjang lagu dalam detik, bilangan bulat 1 sampai 3600, diketik Ay (KV3) |
| `settings` | `videoModel` | `null` | model video bawaan proyek; `null` = `preferred` Topview per mode |
| panel | `model` | `null` | model gambar panel (G1); `null` = ikut `settings.model` (KV1) |
| scene | `clips` | `[]` | klip video berurutan, paling banyak 20 per scene |

Klip:

| Field | Isi |
|---|---|
| `id` | `vc_` + 12 hex |
| `title` | judul tampilan, maks 120 (mockup layar 4, "Judul klip") |
| `mode` | `image_to_video`, `text_to_video`, `video_edit` (ejaan `taskType` Topview) |
| `purpose` | `produksi` atau `uji-lipsync` |
| `model` | `null` = `settings.videoModel`, lalu `preferred` Topview |
| `prompt` | prompt gerak, maks 3500 |
| `startFrame`, `endFrame` | `null` atau `{ panelId, imageId }` dari panel di scene yang sama. Untuk `video_edit`, `startFrame` adalah gambar acuan |
| `references` | `{ role, canvasId, nodeId, title }`; dipakai `video_edit` (audio acuan dari canvas, KV4) |
| `params` | pilihan Ay per kunci yang diiklankan (`duration`, `resolution`, `aspectRatio`, `nativeAudio`, `draftMode`). Kunci yang tidak diisi memakai bawaan Topview |
| `videos` | `{ id, file, mime, bytes, durationSec, canvasId, nodeId, taskId, model, modelName, taskType, params, prompt, capabilityVersion, createdAt }` |
| `activeVideoId` | hasil yang dipakai di ringkasan |
| `job` | bentuk sama dengan `panel.job`, ditambah `capabilityVersion` |

- Berkas di `data/projects/<id>/videos/`, nama buatan server `vid_<12 hex>.<mp4|mov|webm>`. Jenis dibaca dari byte awal
  (kotak `ftyp` untuk MP4/MOV, EBML untuk WebM), bukan dari header atau nama berkas.
- URL unduhan bertanda tangan dan token tidak pernah disimpan.
- Hapus klip memindahkan berkas videonya ke `trash/`. Node di canvas Topview tidak pernah dihapus.
- Klip dengan `job` aktif tidak bisa diubah (kecuali `activeVideoId`) atau dihapus; scene dan proyek yang punya klip
  aktif juga tidak bisa dihapus.
- Server mulai: job klip `queued` dibuang, `submitting` ditandai gagal (nasib pesanan tidak diketahui, tidak dikirim
  ulang), `running` dan `downloading` dipantau lagi.

## 2. Event

`clip`: `{ projectId, sceneId, id, job, videos, activeVideoId }`, hanya bagian klip yang berubah. Tambah, urutkan, dan
hapus klip mengirim event `project` utuh seperti panel.

## 3. Rute (`/api/projects/<id>`)

| Rute | Isi | Jawaban |
|---|---|---|
| `GET /video-models[?refresh=1]` | capabilities video canvas proyek (cache 5 menit) | `{ capabilityVersion, models: [{ model, displayName, preferred: {taskType: bool}, tasks: {taskType: { required, defaults, enums, roles, limits, constraints }} }] }` |
| `GET /audio-nodes` | node audio di canvas proyek | `{ canvasId, nodes: [{ nodeId, type, title, shortCode, durationMs }] }` |
| `POST /scenes/<sceneId>/clips` | `{ mode?, purpose? }` | `{ project, clipId }` |
| `PATCH /clips/<clipId>` | isian klip | `{ clip }` |
| `DELETE /clips/<clipId>` | | `{ project }` |
| `POST /clips/<clipId>/move` | `{ direction }` | `{ project }` |
| `POST /clips/<clipId>/cancel` | hanya job `queued` | `{ ok }` |
| `POST /clips/<clipId>/resume` | hanya job gagal di `poll`/`download` yang punya nodeId dan taskId; tanpa kredit baru | `{ ok }` |
| `POST /video/preview` | `{ clipIds }` (1 sampai 10) | lihat bagian 5 |
| `POST /video/generate` | `{ clipIds, previewId }` | `{ queued }` atau 409 `preview-stale` |

Berkas video: `GET /videos/<id proyek>/<berkas>`, mendukung `Range` (206) supaya pemutar bisa melompat.

## 4. Rencana klip (`server/clip-plan.mjs`)

1. Model: `clip.model`, lalu `settings.videoModel` bila mendukung mode itu (bila tidak, catatan lalu jatuh ke Topview),
   lalu entri `preferred` untuk mode itu, lalu entri pertama (catatan "pilihan cadangan"). Model klip yang hilang atau
   tidak mendukung mode menjadi masalah, tidak diganti.
2. Durasi: bilangan bulat dari `enums.duration` (nilai bukan positif seperti `-1` tidak ditawarkan). Di luar daftar atau
   pecahan menahan klip dengan pesan. Tanpa pilihan: `defaults.duration`.
3. `resolution` dan `aspectRatio` hanya dikirim bila ada enumnya; pilihan klip yang tidak ada di enum menahan klip.
   Rasio tanpa pilihan klip: bawaan Topview, lalu rasio proyek bila ada di enum. Pilihan untuk kunci yang tidak
   diiklankan model tidak dikirim dan disebut di catatan.
4. `nativeAudio` hanya bila diiklankan, selalu dikirim eksplisit: pilihan klip, atau `false` untuk produksi dan `true`
   untuk uji lip sync (KV2).
5. `draftMode` hanya bila Ay memilihnya dan model mengiklankannya; resolusi dipaksa ke nilai terendah enum.
6. `omniReferenceTaskType: 'auto'` hanya untuk `video_edit` dan hanya bila diiklankan.
7. Parameter wajib lain diisi dari `defaults`; tanpa bawaan menjadi masalah.
8. Input selalu `canvas_node` + `nodeId`. Frame panel harus dibuat di canvas proyek dan masih ada di canvas (dibaca lewat
   `get_topview_canvas_node_details` saat pratinjau). Jalan keluar bila tidak: generate ulang panel itu di canvas
   proyek. Jumlah per role dicek terhadap `min`/`max` capabilities. `video_edit` butuh gambar atau video acuan.
9. Audio acuan: jumlah durasi (`mediaRef.durationMs`) dibanding `inputLimits.maxAudioDurationSec`, atau
   `maxVideoDurationSec` bila hanya itu yang ada. Durasi atau batas yang tidak terbaca menjadi catatan, bukan masalah.
10. Prompt: kalimat peran per input yang punya shortCode (`Start frame <<@img_1>>.`), prompt gerak, gaya visual scene
    atau proyek. Durasi, resolusi, rasio, dan mode tidak ditulis ke prompt. Catatan adegan tidak ikut (tetap arahan untuk
    manusia, sama dengan panel). Prompt kosong atau di atas 4000 karakter menahan klip.

## 5. Pratinjau, konfirmasi, antrean (`server/video.mjs`)

- Pratinjau mengembalikan per klip: model, sumber model, `taskType`, parameter, input, detail input, prompt, catatan,
  masalah, `estimate` (angka atau `null`), `postpaid`; ditambah `total`, `balance`, `readyCount`, `capabilityVersion`,
  dan `previewId`.
- Perkiraan: `topview_estimate_task_credits` dengan `taskType` klip, kecuali `video_edit` yang memakai `omni_reference`
  (V0); `sound` `on`/`off` dari `nativeAudio`; `inputImageCount` dan `hasReferenceVideo` untuk `omni_reference`.
  Perkiraan yang tidak terbaca menjadi masalah klip dan tidak dijumlah (bukan nol).
- `previewId` berlaku 10 menit dan sekali pakai. Kirim menghitung ulang rencana; bila daftar klip berbeda, ada masalah,
  atau sidik rencana (versi capabilities, model, taskType, parameter, input, prompt) berbeda: 409 `preview-stale`.
- Antrean klip terpisah dari antrean gambar (job gambar dan klip tidak saling menyentuh). Paling banyak 2 klip dipantau
  bersamaan: batas bersamaan akun Topview belum diketahui dan tiap klip mahal.
- `commandId` baru per niat bayar (`cmd_vid_…`). `CAPABILITY_VERSION_EXPIRED`: capabilities dibaca ulang; bila rencana
  yang dikonfirmasi masih sah dikirim sekali lagi dengan `commandId` baru, bila tidak klip gagal dengan pesan "buka
  dialog lagi".
- Penolakan apa pun saat submit, termasuk "Please subscribe to generate.", disimpan apa adanya di job (tahap `submit`),
  tanpa coba ulang otomatis.

## 6. Pemantauan dan unduhan

- Refresh tiap `STORYBOARD_POLL_MS` (bawaan 4 detik) sampai `success` atau `fail`, batas 30 menit; 5 gagal baca
  berturut-turut menghentikan pemantauan (bisa "Cek lagi").
- Unduhan dialirkan ke `<id>.part`, dibatasi 500 MB, dicek byte awalnya, lalu di-rename. Gagal: berkas sementara dibuang,
  job gagal di tahap `download`, bisa dilanjutkan tanpa kredit.
- `durationSec` dari `mediaRef.durationMs` jawaban refresh bila ada, selain itu `null`.

## 7. Belum terverifikasi dengan Topview asli

- Bentuk asli jawaban submit, refresh, dan unduhan video; letak `mediaRef.durationMs` di jawaban refresh.
- Apakah `include: []` membawa `inputLimits`; nama kunci batas audio acuan.
- Bentuk node audio di `get_topview_canvas_state` (`types: ['audio']`) dan `get_topview_canvas_node_details`.
- Pemetaan perkiraan `video_edit` ke `omni_reference` saat submit pertama; sifat postpaid.
- Lip sync dengan audio acuan: hanya bisa dinilai setelah Ay berlangganan dan menjalankan satu klip uji (KV4).
