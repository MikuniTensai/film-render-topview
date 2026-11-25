# S0: musik dan lip sync di Topview, cek gratis (baca saja)

- Pelaksana: Tia, 2026-11-25, jalur `jalur/musik`. Sumber tugas: `docs/rencana-ui-referensi-4/RENCANA-MUSIK.md` bagian 4 (S0)
  dan Definition of Done S0.
- Cara: tool MCP plugin `topview-browser` 1.0.6 di sesi Claude Code. Hanya tool baca dan perkiraan. Tidak ada submit,
  generate, unggah, klon suara, atau tulis ke canvas. `data/auth.json` tidak dibaca.
- Akun: akun plugin (saldo 10 kredit, satu canvas). **Akun plugin, bukan akun Ay di NiteMovie.** Semua yang bergantung
  akun di bawah ini (saldo, jatah gratis, `freeCount`, `payable`) hanya berlaku untuk akun plugin.
- Fixture dari jawaban asli: `test/fixtures/topview/music-config.json`, `music-estimates.json`,
  `canvas-audio-capabilities.json`. Yang dibuang: `uid` akun, id canvas (diganti `canvas_uji`), blok `rawConfig` (isinya
  sama dengan `models[].raw`), dan `defaultSelectionPolicy`. Tidak ada token atau URL bertanda tangan di jawaban itu.

## 1. Jawaban atas pertanyaan S0

| Pertanyaan | Jawaban | Status |
|---|---|---|
| Cara mendapat `fileId` audio untuk `referenceAudio.fileId` (musik) dan `audioFileId` (avatar) | Alur `ta_upload_*`: `ta_upload_credential({ format })` memberi URL PUT sekali pakai dan `fileId`; berkas di-PUT; `ta_upload_check_file({ fileId })` memastikan unggahan selesai. Rincian dan bukti di bagian 2 | Ketemu di skema tool dan dokumen plugin. **Belum dibuktikan dengan panggilan** (memanggilnya membuat catatan unggah, dilarang di putaran ini) |
| Batas panjang `lyrics` dan `styles` | Topview Music: `maxLyricsLength` 5000, `maxPromptLength` 1000. Minimax Music 2.6: 3500 dan 2000 | Terbukti (konfigurasi). Apakah `maxPromptLength` adalah batas isian `styles`: needs-verification (nama field berbeda) |
| Arti "lyrics or prompt" per model | Konfigurasi tidak punya field yang membedakannya | needs-verification (S1) |
| Isi `parametersSchema` canvas untuk musik | Kosong: `{ additionalProperties: false, type: "object", properties: {} }` untuk kedua model. Hanya `prompt` dan input acuan (`reference_audio`, `reference_image`, `reference_video`, masing-masing 0 sampai 8) | Terbukti |
| Apakah `duration` mengubah perkiraan Topview Music | Tidak. 1 kredit dengan atau tanpa `duration: 180` | Terbukti |
| Apakah lirik panjang atau acuan mengubah perkiraan | Skema `topview_estimate_task_credits` tidak punya field lirik atau audio acuan. `characterCount: 3400` dan `duration: 300` tidak mengubah angka Minimax (tetap 2) | Terbukti untuk perkiraan; potongan nyata belum (S1) |
| Jatah gratis MCP | `topview_get_mcp_free_quota` menjawab daftar kosong | Akun plugin, bukan akun Ay |
| Jatah gratis avatar | Perkiraan `avatar_video` mode `avatar4` dan `avatar4Fast` menjawab `freeCount: 1` dan `estimatedPayableCredits: 0` di semua durasi yang dicoba; `avatar2` tanpa jatah | Akun plugin, bukan akun Ay. Apakah berlaku tanpa langganan: belum diketahui |

## 2. Jalur `fileId` audio

Yang terbaca (tanpa memanggil tool unggah):

1. Skema `ta_upload_credential`: "Create a private upload record for the authenticated Topview user and return a
   short-lived presigned PUT URL plus its fileId." Argumen: `format` (wajib, teks bebas, contoh di skema hanya "png、jpg、
   mp4"), `needAccelerateUrl`, `storage` (bawaan s3).
2. Skema `ta_upload_check_file`: "Check whether a private Topview fileId has completed uploading without modifying the
   file." Argumen: `fileId`.
3. Dokumen plugin `skills/operate-topview-canvas/references/local-media-bridge.md` baris 22: "For non-Canvas Topview
   workflows, keep using the separate `ta_upload_*` flow. Canvas must not use `ta_upload_*` or `upload_file`."
   `topview_generate_music` dan `topview_avatar_video` adalah alur non-Canvas (hasil ke Board).
4. Tool lain yang meminta id berkas audio hasil unggah, jadi jalur unggah audio memang ada: `topview_clone_voice`
   (`originVoiceFileId`: "Uploaded mp3 or wav file id") dan `topview_generate_audio` (`referenceAudioFileId`). Keduanya
   tidak dipakai NiteMovie.
5. Jalur yang tidak bisa dipakai untuk audio: `topview_prepare_creation_upload` (hanya `png, jpg, jpeg, webp, mp4, mov`,
   memberi `storageKey`, bukan `fileId`) dan `topview_import_board_asset` (dari `storageKey` itu ke Board).
   `prepare_topview_canvas_media_upload` menerima MP3, WAV, M4A tapi memberi `objectKey` untuk node canvas, bukan `fileId`.
6. `get_tool_schema` tidak mengenal `ta_upload_*` (bukan tool data tertunda), jadi tidak ada skema yang lebih rinci.

Yang belum diketahui dan cara mengeceknya:

| Hal | Cara cek | Biaya |
|---|---|---|
| Apakah `format: "mp3"`, `"wav"`, `"m4a"` diterima `ta_upload_credential` | satu panggilan per format; jawaban galat atau `fileId` | belum diketahui, kemungkinan gratis; membuat catatan unggah di akun |
| Apakah `fileId` itu diterima `topview_generate_music.referenceAudio.fileId` | S1b (satu lagu dengan acuan) | perkiraan 2 kredit (Minimax) |
| Apakah `fileId` itu diterima `topview_avatar_video.audioFileId` | S4 | perkiraan 1 kredit, payable 0 di akun plugin |
| Batas ukuran dan masa berlaku `fileId` | tidak tertulis di skema; terlihat saat S1b | |

Putaran 2 (25 Nov): Ay mengizinkan satu panggilan `ta_upload_credential` (keputusan no. 33). Panggilan itu **belum
terjadi**: sesi Tia yang mendapat tugasnya tidak memuat tool MCP plugin Topview (pencarian tool untuk `ta_upload_credential`
kosong), dan login aplikasi (`data/auth.json`, akun Ay) tidak boleh dipakai untuk ini. Bentuk jawaban, nama field, dan masa
berlaku URL masih belum diketahui; tiruan di `test/fake-topview.mjs` tidak diubah. Perlu sesi yang memuat plugin Topview.

Akibat untuk kode putaran ini: audio acuan musik disimpan dan dicek terhadap batas model, tapi ditandai belum bisa dikirim
(`sendable: false` di `GET /music/reference-options`, lihat `kontrak-musik.md`). Mengirimnya menunggu izin Ay untuk satu
panggilan `ta_upload_credential` dan S1b.

## 3. Fakta lain yang terbaca

Konfigurasi musik (`topview_get_generation_config`, `type: music`, `taskType: ai_music`):

| Hal | Isi |
|---|---|
| `submitModel` | `"Topview Music"` dan `"Minimax Music 2.6"` (sama dengan `displayName`). Kode backend ada di `backendModelCode`: `topview-music`, `minimax-music-2.6` |
| `requiredSubmitFields` | `["taskType", "model"]` untuk keduanya; tidak ada `submitParameterOptions` |
| Batas | hanya ada di `models[].raw.parameters`, dan `raw` **hanya dikirim bila `includeRawConfig: true`**. Tanpa itu jawaban tidak memuat batas lirik, style, atau audio acuan |
| Audio acuan | `inputAudioLimits`: Topview Music `.mp3 .wav .flac .m4a .ogg .oga .webm .weba`, 20 sampai 120 detik; Minimax 2.6 `.mp3 .wav`, 6 sampai 500 detik; keduanya `maxAudios: 1`, `maxFileSize` 10485760 byte |
| `styleTags` | sepuluh tag yang sama untuk kedua model: Dancehall, Hip Hop, Rap, Reggaeton, Salsa, Samba, Soca, Tango, Tropical, World Music. Wajib dipilih dari daftar atau bebas: belum diketahui |
| `membership` | 0 untuk keduanya. Artinya (boleh tanpa langganan atau tidak): belum diketahui |
| `pricing.default` | 1 dan 2, sama dengan perkiraan |

Perkiraan (`topview_estimate_task_credits`, semua `billingMode: estimated`):

| Tugas | Setelan | `estimatedCredits` | `estimatedPayableCredits` | `freeCount` |
|---|---|---|---|---|
| `ai_music` | Topview Music | 1 | 1 | 0 |
| `ai_music` | Topview Music, `duration` 180 | 1 | 1 | 0 |
| `ai_music` | Minimax Music 2.6 | 2 | 2 | 0 |
| `ai_music` | Minimax Music 2.6, `duration` 300, `characterCount` 3400 | 2 | 2 | 0 |
| `ai_music` | `model: "minimax-music-2.6"` (kode backend) | 2 | 2 | 0 |
| `ai_music` | tanpa `model` | galat kode 4000 "Provide a model from generation config" | | |
| `avatar_video` | avatar4, 10 detik | 1 | 0 | 1 |
| `avatar_video` | avatar4, 30 detik | 3 | 0 | 1 |
| `avatar_video` | avatar4, 60 detik | 6 | 0 | 1 |
| `avatar_video` | avatar4, 10 detik, `offPeak` | 0,5 | 0 | 1 |
| `avatar_video` | avatar4Fast, 10 detik | 0,6 | 0 | 1 |
| `avatar_video` | avatar4Fast, 30 detik | 1,8 | 0 | 1 |
| `avatar_video` | avatar2, 10 detik | 4 | 4 | 0 |
| `avatar_video` | avatar2, 30 detik | 12 | 12 | 0 |

Dari angka itu: avatar4 0,1 kredit per detik, avatar4Fast 0,06, avatar2 0,4; `offPeak` separuh harga avatar4.

Canvas (`get_topview_canvas_generation_capabilities`, `include: ["schema"]`):

- `mediaType: "music"` menjawab "Internal error". Musik ada di `mediaType: "audio"` dengan `taskType: "music"`.
- Model canvas: `minimax-music-2.6` dan `topview-music` (`taskType: music`), `seed-audio-1.0` (`audio_design`),
  `qwen3-tts` (`voice_design`, wajib `description` maks 2048 dan `script` maks 1024).
- `capabilityVersion` saat dicek: `sha256:ce91c71c…d18b` (berbeda dari A0, jadi memang berumur pendek).

Skema tool (dibaca, tidak dipanggil):

- `topview_generate_video` (main-site): "Reference audio is not a video submit input; use topview_generate_music with
  referenceAudio for audio-guided music." Jadi lip sync Seedance dengan audio acuan hanya lewat canvas `video_edit`.
- `topview_query_task`: `taskType` menyebut `ai_music` dan `avatar_video`; `shortenUrls: false` untuk hasil yang disimpan.

## 4. Perbedaan dari RENCANA-MUSIK bagian 0

1. Nilai `submitModel` adalah nama tampilan (`"Topview Music"`), bukan kode (`topview-music`). Rute yang menerima
   `?model=<submitModel>` harus memakai nama itu (di-URL-encode). Perkiraan menerima keduanya; submit belum dicoba.
2. Batas lirik, style, dan audio acuan tidak ada di jawaban biasa. Klien harus meminta `includeRawConfig: true`, walau
   keterangan tool menyarankan `false` untuk agen.
3. Capabilities canvas untuk musik memakai `mediaType: "audio"`, bukan `"music"`.
4. Perkiraan avatar lebih lengkap dari rencana (60 detik, avatar4Fast, offPeak, avatar2 30 detik), lihat tabel.
5. Jalur `fileId` audio: rencana menulis "belum diketahui"; sekarang ada calon jalur yang terdokumentasi (bagian 2).

## 5. Masih tidak diketahui (tidak bisa dijawab gratis)

- Semua butir S1: durasi hasil, kepatuhan lirik, vokal Indonesia, jumlah keluaran, format berkas hasil, apakah penanda
  penyanyi dituruti atau ikut dinyanyikan.
- Apakah akun tanpa langganan ditolak untuk musik dan avatar.
- Cara Topview menghitung panjang lirik (karakter Unicode atau unit UTF-16). Aplikasi menghitung `String.length`.
- Bentuk jawaban `topview_generate_music` dan `topview_query_task` untuk `ai_music`.
- Arti audio acuan musik (warna suara atau gaya musik): S1b.
- Butir yang bergantung akun di atas untuk akun Ay: saldo, jatah gratis MCP, `freeCount` avatar.
