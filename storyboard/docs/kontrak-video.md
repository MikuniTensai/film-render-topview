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
| `POST /scenes/<sceneId>/clips` | `{ mode?, purpose?, faceMode? }` (butir 14) | `{ project, clipId }` |
| `POST /scenes/<sceneId>/sub-clips` | `{ panelId, faceMode? }`, panel lembar storyboard (butir 15) | `{ project, clipIds, skipped }` |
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
   - Gambar yang dibuat di PC ini (`localImageKind` di `server/plan.mjs`: Codex, hasil tandai, lembar gabungan
     `taskType: 'compose'`, potongan lembar `cropOf`) tidak ditolak: pratinjau memakai sumber `codex_upload` dengan
     catatan "... diunggah ke canvas Topview saat klip dikirim (dibuat di PC ini, tanpa kredit)", dan kirim mengunggahnya
     sekali (`placeCodexFrames`), menyimpan `nodeId`/`canvasId` di gambar, lalu memakai `canvas_node`. Klip berikutnya
     tidak mengunggah ulang. Nama `codex_upload` dipertahankan untuk semua jenis itu (29 Nov 2026, laporan Ay).
   - Node canvas yang tidak terbaca (29 Nov 2026, laporan Ay: lembar gabungan yang baru diunggah ditolak "sudah tidak
     ada di canvas Topview. Generate ulang panel itu."). Aturan sekarang, untuk semua gambar panel yang punya berkas di
     PC ini (`image.file`), bukan hanya gambar lokal: node tersimpan tidak terbaca di detail node (dihapus, diarsipkan,
     atau belum terbaca), atau gambar dari canvas lain (canvas proyek diganti), menjadi `codex_upload` dengan catatan
     yang menyebut sebabnya dan "diunggah ulang saat klip dikirim (tanpa kredit)". Hanya gambar tanpa berkas lokal yang
     ditahan, dengan jalan keluar "Generate ulang panel itu, atau pilih gambar lain".
   - Kirim: rencana disusun dulu dengan node yang terbaca; sumber `codex_upload` dari rencana itu yang diunggah
     (`placeCodexFrames(project, clips, targets)`, satu gambar sekali walau dipakai beberapa klip). Node baru dibaca
     ulang paling banyak 3 kali (jeda `STORYBOARD_FRESH_NODE_MS`, bawaan 1 detik); yang tetap belum terbaca dipercaya
     dari jawaban `create_topview_canvas_media_node` (nodeId dan shortCode), karena aplikasi sendiri yang baru
     membuatnya, dan dicatat di log. Unggahan yang gagal di tengah: tidak ada klip yang dikirim, unggahan yang sudah
     berhasil tetap tersimpan, pesan menyebut keduanya.
   - Sidik rencana pratinjau dan kirim dibandingkan sebelum unggah (keduanya `codex_upload`), jadi perubahan sumber ke
     `canvas_node` sesudah unggah tidak membuat `preview-stale`.
   - Detail node dibaca paling banyak 50 nodeId per panggilan (batas tool), dipecah bila lebih.
   - Acuan manual klip yang node-nya hilang tetap ditahan (tidak ada berkas lokal), dengan jalan keluar "Pilih ulang
     acuan itu dari canvas proyek, atau lepaskan dari klip ini". Kartu aset, setelan, dan detail wajah (`video_edit`)
     dibaca juga; kartu atau detail yang node-nya hilang tidak dikirim dan disebut di catatan, klip tidak ditahan.
   - Lembar storyboard (`image.storyboard`) sebagai frame awal/akhir mendapat catatan: video mulai atau berakhir dari
     gambar grid, dengan saran judul sub pertama. Sebagai gambar acuan `video_edit` boleh, dengan catatan "lembar N frame".
     `addClip` memilih gambar aktif panel bukan lembar yang pertama belum dipakai klip scene itu (butir 14); ganti mode
     di editor memilih panel pertama yang bukan lembar. Lembar tidak pernah dipilih otomatis.
   - Frame lembar dan sub adegannya (keputusan Ay 29 Nov 2026, "ya dialog dari sub juga ikut"; `frameSheetsOf`,
     `frameSourcePanelsOf`): sub diurutkan sesuai frame di lembar (`storyboard.panelIds`, lalu `composedOf`, lalu urutan
     sub di scene). Prompt panel frame tetap prompt induk; sesudahnya satu baris urutan shot dari judul sub
     (`Storyboard grid frames, in order: 1. …; 2. ….`, porsi "urutan frame lembar"). Prompt sub penuh tidak ikut supaya
     ringkas dan muat 4000. Karakter, setelan, kartu wajah otomatis (`video_edit`, termasuk `refreshProjection`), kunci
     wajah, paragraf Audio, dan daftar token Sempurnakan klip memakai induk beserta sub. Karakter yang hanya disebut di
     sub mendapat tokennya di kalimat identitas, jadi tetap satu `<<@…>>` per kartu.
   - Frame yang sudah ditolak dengan alasannya sendiri tidak ditambah pesan "wajib diisi" untuk role yang sama (juga
     "Edit dengan acuan butuh ..." untuk gambar acuan yang ditolak).
9. Audio acuan: jumlah durasi (`mediaRef.durationMs`) dibanding `inputLimits.maxAudioDurationSec`, atau
   `maxVideoDurationSec` bila hanya itu yang ada. Durasi atau batas yang tidak terbaca menjadi catatan, bukan masalah.
10. Prompt (diubah 29 Nov 2026, permintaan Ay: "ketika dirender jadi tidak menghilangkan prompt awal dengan tag wajah";
    hasil Seedance yang menentukan, gambar frame hanya pendukung). Urutan, dipisah satu baris kosong:
    1. Kalimat peran per input frame atau acuan klip yang punya shortCode (`Start frame <<@img_1>>.`).
    2. Prompt panel asal frame: panel `startFrame`, lalu panel `endFrame` bila panelnya lain (`image_to_video`);
       `video_edit` hanya panel gambar acuan. `text_to_video` tidak membawa panel.
    3. Kalimat identitas Karakter panel frame dari `assetTexts` (sama dengan jalur gambar): deskripsi, setelan, jumlah
       detail wajah, tinggi dan berat. Aset non-Karakter tidak ikut; latarnya sudah ada di gambar frame.
    4. Prompt gerak.
    5. Gaya visual scene atau proyek.
    6. Paragraf kunci wajah (`videoFaceLockText` di `server/plan.mjs`, disusun dari kalimat yang sama dengan
       `FACE_LOCK_TEXT`): masuk bila `faceLockOn(settings)` dan panel frame punya Karakter. Bila kartu wajah ikut terkirim,
       wajah dikunci ke gambar acuan; bila tidak (`image_to_video`, atau kartu belum siap), wajah dikunci ke `start frame`
       atau `visual reference`. Kalimatnya menyebut berlaku di setiap frame video, juga saat kepala menoleh dan gerak cepat.

    Sebutan `@{as_…}` di prompt panel dan prompt gerak dirender dengan `renderMentions` dengan satu himpunan token untuk
    seluruh prompt: `<<@shortCode>>` untuk sebutan pertama Karakter yang kartunya ikut dikirim, nama aset untuk sisanya.
    Token mentah `@{…}` tidak pernah terkirim. Kartu wajah tidak mendapat kalimat `Visual reference`; kalimat perannya
    `Identity reference` dari `assetTexts`, jadi jumlah token `<<@…>>` tetap sama dengan jumlah input bermention.

    Acuan wajah otomatis hanya bila task mode klip menerima `reference_image` (contoh: `video_edit` Seedance 2.5):
    kartu Karakter panel frame yang `ready` (`sortAssets`, kartu setelan bila ada) dengan `selection: 'primary'`, lalu
    detail wajah sebagai node tanpa mention (`referenceInputs`). Status kartu dibaca ulang saat pratinjau
    (`refreshProjection`, hanya baca, tanpa kredit). Kartu yang belum siap menjadi catatan dialog, bukan masalah: wajahnya
    tetap dijaga lewat gambar frame dan teks.

    Urutan pengisian slot `reference_image` (`max` capabilities) bila ada kartu wajah yang ikut (putusan Ay 29 Nov 2026,
    "wajah otomatis didahulukan"; urutan ditetapkan Nisa karena frame menentukan komposisi shot):
    1. Kartu wajah Karakter otomatis; yang disebut @ lebih dulu di prompt panel frame menang.
    2. Gambar frame klip (`startFrame` sebagai `reference_image`).
    3. Detail wajah Karakter otomatis, dibagi bergilir (`shareFaces`).
    4. Acuan manual klip ber-role `reference_image`, urut pilihan Ay.

    Yang tidak muat tidak menahan klip; tiap item menjadi catatan pratinjau: `Acuan wajah <nama> tidak ikut: ...`,
    `<n> detail wajah tidak ikut karena slot ...`, atau `Gambar acuan "<judul>" tidak ikut karena slot <model> (paling
    banyak <max> gambar acuan) dipakai wajah karakter.` Input yang tidak ikut tidak punya kalimat peran dan token
    `<<@…>>` di prompt (kartu wajah yang tidak ikut ditulis dengan namanya). `reference_video` dan `reference_audio` tidak
    berubah. Tanpa kartu wajah yang ikut, frame dan acuan manual dikirim seperti biasa dan kelebihan `max` tetap menjadi
    masalah. `clipPolishPrompt` membaca status acuan per Karakter dari `inputDetails`, jadi ikut urutan ini.
    `image_to_video` Seedance hanya menerima `start_frame`/`end_frame`, jadi tag wajah lewat nama, kalimat identitas, dan
    frame awal, dengan catatan di dialog.

    Durasi, resolusi, rasio, dan mode tidak ditulis ke prompt. Catatan adegan tidak ikut (tetap arahan untuk manusia,
    sama dengan panel). Prompt gerak kosong menahan klip. Prompt di atas 4000 karakter menahan klip dengan porsi tiap
    bagian (kalimat peran input, prompt panel frame, deskripsi karakter, prompt gerak, gaya visual, kunci wajah, termasuk pemisah).
11. Sempurnakan Prompt gerak dengan Claude (29 Nov 2026, `kontrak-claude.md` bagian 4.8). Prompt gerak boleh berisi
    token `@{as_…}`; editor klip menampilkannya sebagai `@Nama`. Jatahnya sekarang jatah gabungan Prompt adegan dan
    Prompt gerak (`sceneRoom`, butir 13), dan draf Claude dicek ulang dengan `planClip` sebelum ditawarkan. Status acuan
    wajah yang dibaca Claude sama dengan `inputDetails` pratinjau.
12. Suara bawaan (29 Nov 2026, permintaan Ay "suara bawaan model karakter ketika dicentang memastikan juga bisa
    digunakan"). Centang "Suara bawaan model" menyimpan `clip.params.nativeAudio`; nilainya dikirim apa adanya bila model
    mengiklankan `nativeAudio` (butir 4), muncul di pratinjau ("suara bawaan nyala"), perkiraan (`sound: 'on'`), sidik
    rencana, dan request submit. Bila nyala, prompt mendapat paragraf `audioText` sesudah prompt gerak dan sebelum gaya:
    `Audio: native sound on.`, lalu `Dialogue, lips in sync with each speaker: Nama: "kutipan" ...` dari kutipan `"…"`/`“…”`
    di prompt panel frame dan, bila framenya lembar, prompt sub urut frame (penutur = Karakter pertama di kalimat
    kutipan itu, atau Karakter terakhir sebelumnya di prompt yang sama; kutipan yang sama hanya sekali), lalu
    `Scene lyrics or dialogue: ...` dari Lirik atau dialog scene (baris digabung dengan ` / `), lalu suasana suara. Tanpa
    kutipan dan lirik: `No spoken lines; ambient sound matches the scene.` Bila mati, tidak ada paragraf audio. Paragraf
    ini ikut batas 4000 dan disebut `audio` di porsi pesan kepanjangan. Sempurnakan klip memberi tahu Claude status suara:
    nyala berarti menulis siapa yang berbicara dengan token penuturnya, mati berarti tidak menulis ucapan.
    Gaya visual dan kunci wajah tidak memuat kata seperti "silent" atau "no sound" (dicek di kode dan data aplikasi).
13. Prompt adegan klip (`clip.scenePrompt`, string maks 3500, bawaan kosong; 29 Nov 2026, laporan Ay "sudah 4.019
    karakter ... tidak ada sisa untuk Prompt gerak"). Diisi lewat Sempurnakan klip (`kontrak-claude.md` 4.8) atau diketik
    di kotak "Prompt adegan klip". Bila terisi, prompt akhir menjadi: kalimat peran input, Prompt adegan (mention
    dirender seperti prompt panel: `<<@kode>>` untuk sebutan pertama kartu yang terkirim, nama untuk sisanya), kalimat
    identitas cadangan `Identity reference <<@kode>>: Nama.` hanya untuk kartu terkirim yang tidak disebut di Prompt
    adegan (jadi tetap tepat satu token per acuan), Prompt gerak, Audio, gaya, kunci wajah. Prompt panel frame, urutan
    frame lembar, dan deskripsi karakter tidak ikut. Karakter untuk kunci wajah dan acuan wajah otomatis tetap dari panel
    frame (dan sub lembar), bukan dari teks Prompt adegan. Porsi di pesan kepanjangan memakai label "prompt adegan klip"
    dan "kalimat identitas acuan". Rencana membawa `parts` (`[{ label, chars }]`). `updateClip` menerima `scenePrompt`
    (dikunci saat klip dibuat); sidik rencana berubah karena prompt akhirnya berubah; hapus aset menulis ulang token di
    `scenePrompt` jadi nama. Klip lama tanpa isian ini dianggap kosong.
14. Wajah aset sebagai acuan utama (29 Nov 2026, permintaan Ay sesudah render asli kurang mirip: "acuannya mengambil dari
    asset karakter bagian wajah ... yang ada di scene dan sub scene adalah pendukung").
    - Di mode yang menerima `reference_image` (`video_edit`), tiap Karakter panel frame (dan sub lembar) yang kartunya
      siap memakai gambar wajah aset pertama (`faceImages`, node wajah di canvas) sebagai acuan bermention, bila
      shortCode node wajah diketahui: dari detail node, atau `faceCodes` (nodeId -> shortCode) yang kini dicatat
      `asset-topview.mjs` saat wajah diunggah. Kartu aset/setelan turun menjadi acuan busana
      (`Wardrobe reference <<@kartu>>: outfit and body of Nama only; Nama's face comes from the face reference.`), detail
      wajah lain tanpa mention. Keputusan Nisa 29 Nov 2026 (supaya berlaku untuk aset Ay yang sudah ada):
      - shortCode wajah tidak diketahui (aset lama tanpa `faceCodes`, node tidak terbaca, atau wajah belum pernah
        diunggah): pratinjau memakai sumber `face_upload` (`{ assetId, faceId }`, tanpa mention) dengan catatan "Wajah
        aset X diunggah ke canvas saat klip dikirim (tanpa kredit), lalu dipakai sebagai acuan wajah." Saat dikirim,
        `placeFaceRefs` (`asset-topview.mjs`) mengunggah berkas wajah lokal, mencatat nodeId di `faceNodes` dan
        shortCode di `faceCodes`, lalu rencana disusun ulang dengan wajah bermention. Sekali per gambar wajah; kiriman
        berikutnya langsung `canvas_node`. Sidik pratinjau dan kirim dibandingkan sebelum unggah, jadi perubahan sumber
        ini tidak membuat `preview-stale`. Unggah gagal: 502 "Wajah aset X gagal diunggah ke canvas Topview: …. Belum
        ada klip yang dikirim dan tidak ada kredit terpakai." (unggahan yang sudah berhasil tetap tersimpan). Bila
        Topview tidak mengembalikan shortCode untuk node baru, nodeId tetap dicatat dengan `faceCodes[nodeId] = null`;
        kiriman itu dan berikutnya memakai node itu tanpa mention (catatan "Topview tidak memberi shortCode untuk wajah
        aset X, jadi wajahnya dikirim sebagai gambar acuan tanpa token dan teks merujuk namanya."), tanpa unggah ulang
        dan tanpa 409. Detail node tetap dibaca tiap pratinjau, jadi shortCode yang muncul belakangan langsung dipakai
        (BUG-W1 Vinka, 29 Nov 2026).
      - Kirim ganda dengan previewId yang sama: pratinjau diklaim sebelum menunggu apa pun; permintaan kedua ditolak
        409 `preview-stale` "Klip dari pratinjau ini sedang dikirim…" tanpa mengunggah frame atau wajah. Klaim dilepas
        bila kiriman gagal (BUG-W2).
      - Ganti mode ke `video_edit` membiarkan `endFrame` tersimpan (untuk kembali ke "Dari gambar panel"), tetapi tidak
        dipakai: mode acuan tidak punya role frame akhir. Pratinjau memberi catatan "Frame akhir klip ini tidak dipakai
        di mode Edit dengan acuan …" dan editor menulis keterangan yang sama di bawah Gambar acuan.
      - Tombol "Pakai acuan wajah aset" memindahkan fokus ke pilihan mode "Edit dengan acuan" sebelum peringatannya
        hilang (BUG-W3).
      - Wajah tidak bergantung pada kartu: kartu yang belum siap, belum terpasang, atau hilang di canvas hanya
        menghilangkan acuan busana, dengan catatan "Kartu aset X … ; busana X hanya dari teks, wajahnya tetap dari
        gambar wajah aset." Karakter tanpa gambar wajah tetap memakai kartu sebagai acuan utama (aturan lama), dan
        tanpa kartu siap tidak punya acuan wajah.
    - Slot: acuan utama semua karakter dulu, lalu frame klip, lalu kartu busana, lalu detail wajah lain, lalu acuan
      manual. Urutan kirim sama: acuan wajah di depan, frame scene sesudahnya. `inputDetails.face`: `face` (wajah aset
      utama, judul "Wajah aset Nama"), `card` ("Busana Nama", atau "Wajah Nama" bila kartu acuan utama), `detail`.
    - Bila wajah Karakter ikut terkirim, kalimat peran frame scene/lembar menjadi
      `Scene reference <<@frame>>: composition, action and setting only; the faces in it are not identity references.`
      Kunci wajah (`videoFaceLockText(..., assetFaces)`): "every character keeps the exact face structure of their own
      character face reference, not the faces drawn in the scene or storyboard frames, ...". Prompt panel, sub, dan
      Prompt adegan tetap arahan aksi; token Karakter di dalamnya menjadi token gambar wajah aset.
    - `image_to_video` berkarakter: catatan pratinjau menyebut "Wajah aset … TIDAK dikirim" dan jalan keluarnya bila
      model `video_edit` menerima gambar acuan; editor menampilkan peringatan dengan tombol "Pakai acuan wajah aset"
      (ganti mode ke `video_edit`, frame awal jadi gambar acuan), dan peringatan lembar grid bila frame awal adalah
      lembar. Klip baru (`store.addClip` di server, sejak 29 Nov 2026 sesudah laporan Ay bahwa klip di scene berkarakter
      tetap `image_to_video`): frame awal = panel bergambar bukan lembar yang pertama belum menjadi frame awal klip
      scene itu (kembali ke panel pertama bila semua sudah dipakai), dan mode dihitung dari panel yang sama:
      `video_edit` bila panel itu punya Karakter dan klien mengirim `faceMode: true` (`editTakesFaces`: model
      `video_edit` menerima gambar acuan; butuh daftar model video sudah terbaca), selain itu `image_to_video`. `mode`
      yang dikirim eksplisit tetap menang. Fungsi klien `defaultClipMode` dihapus: dulu ia hanya melihat panel
      pertama, sehingga klip kedua dan seterusnya selalu mulai dari panel pertama dan mengikuti modenya.
    - Ganti frame di editor (`pickStartFrame` di `video-view.js`, 29 Nov 2026, persetujuan Ay): klip `image_to_video`
      yang frame awalnya diganti ke panel berkarakter (sub lembar ikut dihitung bila framenya lembar) ikut pindah ke
      `video_edit` bila model `video_edit` menerima gambar acuan (`editTakesFaces`). Satu PATCH berisi `mode`,
      `startFrame`, dan `params` yang sudah dibersihkan untuk mode baru (sama dengan ganti mode manual); `endFrame` tetap
      tersimpan. Pesan global: "Mode klip pindah ke "Edit dengan acuan" karena frame yang dipilih punya Karakter, supaya
      wajah aset ikut dikirim. Frame ini jadi acuan aksi dan latar. Kalau tidak mau, pilih lagi "Dari gambar panel" di
      Mode klip." Satu arah: klip `video_edit` yang frame-nya pindah ke panel tanpa Karakter tetap `video_edit`, dan
      `text_to_video` tidak disentuh. Keputusan ini di klien, bukan di `updateClip`: `params` harus dibersihkan dengan
      daftar model yang hanya dimiliki klien saat PATCH, dan event `clip` tidak membawa `mode`. Frame awal dan gambar
      acuan memakai satu `FramePick` (nama radio `start-<clipId>`), supaya fokus keyboard tidak hilang saat mode pindah.
    - Kartu aset yang node-nya hilang tidak dikirim; node wajah yang tidak terbaca tetap dikirim (node media unggahan
      belum tentu muncul di detail node, butir 8).
    - Suara bawaan nyala: penutur di paragraf Audio membawa `voice.description` aset bila terisi
      (`Vinka (voice: warm alto): "…"`).
    - Sempurnakan klip memberi tahu Claude bahwa wajah mengikuti gambar wajah aset, frame hanya aksi/komposisi/latar,
      dan melarang ciri wajah yang tidak ada di deskripsi aset.
15. Klip per sub, lembar ditahan, durasi, dan tempo (29 Nov 2026, keluhan Ay: "Kenapa semua adegan jadi slow motion
    padahal tidak semua harus slow motion, bisa adegan cepat biasa ngobrol. Kenapa storyboardnya ikut di dalam video
    awal? Seharusnya dijalankan per scene." dan "tidak semua di-generate 30 detik, tergantung scene agar pas dan tidak
    melambat-lambatkan").
    - "Buat klip per sub" (`POST scenes/<sid>/sub-clips`, `store.addSubClips`): satu klip per sub lembar, urut frame
      lembar (`storyboard.panelIds`, atau anak panel bila kosong). Judul = judul sub; frame awal = gambar aktif sub;
      mode `video_edit` bila `faceMode` (klien: `editTakesFaces`, model `video_edit` menerima gambar acuan) dan sub punya
      Karakter, selain itu `image_to_video`; `tempo: 'normal'`, `params: {}`. Sub tanpa gambar dilewati ("Sub "X" belum
      punya gambar, jadi dilewati."), sub di atas `MAX_SCENE_CLIPS` dilewati dengan batasnya; keduanya di `skipped`.
      Panel tanpa sub: 400. Klip lama tidak dihapus; klien memberi tahu "Klip lama scene ini tetap ada; hapus yang tidak
      dipakai lagi, misalnya klip yang memakai lembar storyboard sebagai frame." Tombol ada di daftar klip scene, satu per
      panel yang gambar aktifnya lembar storyboard.
    - Lembar storyboard sebagai frame awal/akhir `image_to_video` menjadi masalah yang menahan klip: "… adalah lembar
      storyboard N frame, jadi video akan mulai dari gambar grid itu. Pakai "Buat klip per sub" …". Editor menampilkan
      "Lembar storyboard tidak bisa jadi frame awal." dengan tombol "Buat klip per sub". Sebagai gambar acuan
      `video_edit`: catatan bahwa grid-nya bisa muncul di video. Klip baru (`addClip`) tidak pernah memilih lembar
      sebagai frame (pemilihan frame dan mode klip baru: butir 14).
    - Durasi: rekomendasi per klip dari satu fungsi murni, `recommendDuration` di `public/js/durasi-klip.js`, dipakai
      editor, ringkasan durasi (`plannedSeconds`), dan `planClip` (server mengimpor berkas itu). Konstanta
      `DURATION_RULES`: aksi biasa 3 detik per beat, reaksi/insert/detail 2, gerak kamera besar atau reveal 4 (dari kata
      di prompt panel), dialog 2,5 kata per detik ditambah 0,5 detik jeda antar kutipan (hanya bila suara bawaan nyala),
      tempo lambat × 1,5, cadangan 5 detik. Beat: satu sub/panel = 1, lembar = jumlah sub; penanda "1) 2)", then, lalu,
      kemudian, setelah itu di Prompt adegan/gerak menambah beat bila lebih banyak dari beat frame. Durasi = maks(aksi,
      dialog) × faktor tempo, dibulatkan ke atas, lalu dijepit ke pilihan terkecil di enum model yang cukup (atau yang
      terbesar). Alasan ditulis, misalnya "6 beat dari lembar storyboard + dialog 12 kata".
    - Klip tanpa `params.duration` (klip lama, klip baru, klip sub) memakai rekomendasi itu, bukan bawaan Topview (30
      detik Seedance); bila rekomendasi tidak ada di enum, pilihan terkecil ≥ 5 detik (atau terbesar). Catatan pratinjau:
      "Klip ini belum memilih durasi; dipakai N detik (rekomendasi)." Durasi mengikuti rekomendasi terbaru sampai Ay
      memilih angka.
    - `planClip` mengembalikan `durationAdvice` `{ recommended, reason, chosen, warning }` (null bila model tidak punya
      enum durasi). `warning`: `lambat` bila pilihan > 1,5 × rekomendasi ("akan terasa lambat"), `terpotong` bila
      pilihan × 1,5 < rekomendasi ("aksi atau dialog bisa terpotong"); dicatat di `notes`, tidak menahan klip.
      Editor: "Rekomendasi: N detik (alasan)." dengan tombol "Pakai rekomendasi" bila durasi berbeda. Dialog konfirmasi:
      "Durasi X detik · rekomendasi Y detik (alasan)." per klip, dan "Pakai rekomendasi untuk semua klip" yang menyimpan
      durasi tiap klip lalu memuat ulang pratinjau.
    - `clip.tempo`: `normal` (bawaan, juga untuk klip lama tanpa field) atau `lambat`; PATCH lain ditolak 400 "Tempo
      klip harus normal atau lambat." Kalimat tempo selalu masuk prompt akhir sesudah Prompt gerak, jadi ikut sidik dan
      batas 4000: normal "Pacing: real-time speed, natural human motion and natural speaking pace; no slow motion.",
      lambat "Deliberate slow motion." Editor: pilihan Tempo (Normal / Lambat) di bawah Durasi.
    - Sempurnakan klip: durasi, rekomendasi, dan tempo masuk bahan; aturan satu beat dan larangan kata lambat ada di
      `kontrak-claude.md` 4.8.

## 5. Pratinjau, konfirmasi, antrean (`server/video.mjs`)

- Pratinjau mengembalikan per klip: model, sumber model, `taskType`, parameter, input, detail input, prompt, catatan,
  masalah, `estimate` (angka atau `null`), `postpaid`; ditambah `total`, `balance`, `readyCount`, `capabilityVersion`,
  dan `previewId`. Detail input acuan wajah membawa `assetId`, `face` (`card` atau `detail`), dan `title`
  (`Wajah Vinka`, `Detail wajah Vinka 1`); dialog menampilkannya sebagai "Acuan wajah otomatis: Wajah Vinka (+2 detail
  wajah)". Acuan wajah ikut dihitung di `inputImageCount` perkiraan `omni_reference`.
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
- Acuan wajah di `video_edit` (butir 10): apakah Seedance menerima kartu aset dengan `selection: 'primary'` dan node
  detail wajah sebagai `reference_image`, dan seberapa patuh hasilnya pada prompt panel dan paragraf kunci wajah. Batas
  gambar acuan video yang benar-benar diterima backend juga belum terbukti (jalur gambar pernah mendapati batas 10 di
  bawah angka capabilities untuk Seedream 5.5; `reference-limits.mjs` belum dipasang ke capabilities video).
- Sempurnakan klip (butir 11): belum dicoba dengan Claude asli maupun Topview asli; mutu arahan dan kepatuhan Seedance
  pada arahan wajah belum dinilai.
