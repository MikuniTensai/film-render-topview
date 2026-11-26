# Kontrak musik proyek MV: skema v7, lirik, versi lagu

- Pemilik: Tia, jalur `jalur/musik`, 2026-11-25. Dasar: `docs/rencana-ui-referensi-4/RENCANA-MUSIK.md` (Revisi 1, bagian R,
  3, 5, 6, 7) di repo utama, keputusan Ay no. 30 dan 32 (`KEPUTUSAN-G0.md`), hasil cek gratis di `docs/s0-musik.md`.
- Sisi server. UI (paket MU9) mengikuti mockup Musik v2 yang disetujui Ay (keputusan no. 33, sha256 `125bd21b…`). Teks
  pesan di bawah adalah pesan galat server, bukan teks UI final.
- Lanjutan `kontrak-mention-wajah.md` (skema v6). Yang tidak disebut di sini tetap berlaku.
- Alur MV (keputusan no. 32): lirik ditulis dan dikunci, musik dibuat dari lirik terkunci atau diunggah, waktu bagian
  ditandai di lagu aktif, scene memilih rentang dan centang lip sync per karakter, lalu MV dirakit. Sejak keputusan
  no. 35 langkah tandai waktu bagian dilewati untuk bagian dari scene: rentang scene menjadi waktunya.

## Status paket

| Paket | Isi | Status di kontrak ini |
|---|---|---|
| MU1 | skema v7, migrasi | berlaku (bagian 1) |
| MU2 | klien musik Topview | konfigurasi model (bagian 3); perkiraan, unggah suara acuan, submit, pantau, unduh di `server/music-topview.mjs` (4.8) |
| MU4 | generate lagu: pratinjau, konfirmasi `planSha`, satu job per proyek, catat biaya | berlaku (4.8), jalur `jalur/musik-gen`, 26 Nov. Penanda penyanyi per baris dan "semua" (celah C4 sampai C6 audit Vinka) di 4.4 |
| MU3 | lirik, kunci, kompilasi, draf musik, audio acuan | berlaku (bagian 4 sampai 6) |
| MU5 | unggah lagu, versi, lagu aktif, berkas dengan `Range` | berlaku (bagian 7) |
| MU11 | suara acuan Karakter: deskripsi, izin, rekaman | berlaku (bagian 8) |
| MU6 | waktu bagian, rentang scene (potongan MU7 butir 1), lirik dan penyanyi turunan, centang lip sync | berlaku (bagian 9); waktu bagian dari scene memakai rentang scene (Ay no. 35) |
| MU7, MU8, MU12 | masalah rentang dan potongan, ekspor, klip lip sync | belum ada. Field skemanya sudah ada (bagian 1); rute di bagian 11 masih usulan |
| Lirik Claude dan perkiraan waktu | tulis ulang lirik dengan Claude (4.6), skema v9 dan perkiraan waktu per bagian (bagian 12). Permintaan Ay 26 Nov: "generate lyrik ulang dan rekomendasi detiknya sampai menitnya" | berlaku, jalur `jalur/musik-2` |
| Style, Tema, Tag dengan Claude | draf ketiga isian dari Claude, ditinjau sebelum dipakai (4.9). Permintaan Ay 26 Nov | belum di-commit, jalur `jalur/perbaikan-aset`; belum dicoba dengan Claude asli |
| Lirik utuh | langkah Lirik dua sisi: satu kotak teks seluruh lirik dan isian per bagian, sinkron dua arah (4.7). Keputusan Ay no. 45 | berlaku di klien, jalur `jalur/lirik-utuh`; server dan skema tidak berubah |

## Keputusan MQ6 sampai MQ10

MQ6 sampai MQ10 di RENCANA-MUSIK bagian 10 diputus Ay no. 33 (25 Nov, "terima saran semua"): usulan Sulastri dipakai.

| No | Putusan (usulan Sulastri, diputus Ay no. 33) | Akibat di kontrak |
|---|---|---|
| MQ6 | penanda penyanyi ikut di lirik terkirim, bisa dimatikan | `music.draft.singerMarkers` bawaan `true` (bagian 5). RENCANA bagian 6 menulis bawaan `false`; brief Nisa 25 Nov meminta bawaan nyala |
| MQ7 | tanpa audio acuan dulu | `music.draft.reference` bawaan `null`; audio acuan belum dikirim (bagian 6) |
| MQ8 | rekaman suara member belum boleh diunggah tanpa centang izin | `asset.voice.consent` wajib sebelum unggah rekaman (bagian 8) |
| MQ9 | satu klip lip sync per karakter, centang bawaan mati | `scene.lipSync` bawaan `{}` |
| MQ10 | dua uji lip sync kecil (S2 Seedance, S4 avatar) | belum ada kode |

## Keputusan no. 35

Diputus Ay no. 35 (25 Nov, "terima saran semua"):

| Butir | Putusan | Akibat di kontrak |
|---|---|---|
| Waktu bagian | tidak ditandai terpisah. Bagian lirik dari scene (`fromSceneId`) memakai rentang scene itu di versi lagu sebagai waktunya | bagian 9. Lirik dan penyanyi turunan scene jalan tanpa langkah tandai waktu bagian; tidak ada layar Waktu |
| Penanda penyanyi | tetap bentuk server: per bagian, deskripsi suara tanpa nama karakter | bagian 4.4, tanpa perubahan kode |

## 1. Skema proyek versi 7

Proyek versi 1 sampai 6 naik ke 7 saat dimuat. Salinan `project.v<lama>.json` dibuat sekali sebelum naik dan tidak
ditimpa. Tidak ada field lama yang dihapus atau diubah; `scene.lyrics` tetap apa adanya. Berkas audio di
`data/projects/<id>/music/`.

| Lokasi | Field baru | Bawaan migrasi | Isi |
|---|---|---|---|
| proyek | `music` | objek di bawah | |
| `music` | `lyrics` | `{ sections: [], lockedAt: null, sha: null }` | sumber kebenaran lirik (bagian 4) |
| `music` | `draft` | `{ model: null, styles: '', instrumental: false, enhancePrompt: false, singerMarkers: true, reference: null }` | isian generate musik (bagian 5) |
| `music` | `references` | `[]` | audio acuan unggahan: `{ id: 'mr_…', file, mime, bytes, durationSec, originalName, clipStart: null, clipEnd: null, topview: {}, createdAt }` |
| `music` | `tracks` | `[]` | versi lagu (bagian 7) |
| `music` | `activeTrackId` | `null` | |
| `music` | `job` | `null` | job generate lagu, bentuk di 4.8 |
| scene | `lipSync` | `{}` | `{ <assetId>: true }`, hanya aset Karakter. Rutenya MU6 |
| aset | `voice` | `null` | `{ description, audio: { id, file, mime, bytes, durationSec, originalName, createdAt } \| null, consent: { confirmedAt, text } \| null }`. Hanya dipakai aset Karakter. Rutenya MU11 |
| klip | `lipSync` | `null` | `{ assetId \| 'semua', trackId, sceneId, startMs, endMs, engine: 'seedance' \| 'avatar' }`. Diisi MU12 |
| klip | `references[].origin` | tidak diisi | `{ kind: 'scene-cut' \| 'singer-cut', trackId, sceneId, assetId }` (`assetId` `null` untuk `scene-cut`). Diisi MU7. RENCANA bagian 6 menulis `origin` sebagai teks dengan `trackId` di sampingnya; objek dipilih supaya `origin.trackId` di bagian 7 berarti satu hal |

- `clip.purpose` nilai `lipsync` baru diterima rute klip di MU12. Sampai itu tetap `produksi` dan `uji-lipsync`.
- `settings.songDurationSec` tidak dihapus: dipakai bila belum ada lagu aktif.
- URL bertanda tangan, `uploadUrl`, dan token tidak pernah disimpan.

## 2. Event

`music`: `{ projectId, changed, music }`, dengan `changed` salah satu dari `lyrics`, `draft`, `references`, `tracks`,
`job`. Dipancarkan saat kunci atau buka kunci lirik, audio acuan atau versi lagu berubah, saat aset yang dipakai lirik
dihapus, dan tiap kali status job generate lagu berganti (4.8; tidak tiap kali status dicek). Simpan teks yang diketik (`PUT music/lyrics`, `PATCH music/draft`) tidak memancarkan event, sama dengan isian
scene, supaya teks yang sedang diketik tidak tertimpa. `changed: "draft"` dipancarkan hanya bila server sendiri mengubah
draf: audio acuan Karakter dilepas karena izin dicabut atau rekamannya dihapus (bagian 8).

## 3. Model musik (`GET /api/projects/<id>/music-models[?refresh=1]`)

Dibaca dari `topview_get_generation_config` (`type: music`, `taskType: ai_music`, `includeRawConfig: true`), cache 5
menit. Tidak ada nama model, batas, atau daftar field yang ditulis tetap di server.

```json
{ "models": [ {
  "submitModel": "Minimax Music 2.6", "displayName": "Minimax Music 2.6",
  "requiredSubmitFields": ["taskType", "model"], "options": {},
  "limits": { "lyrics": 3500, "styles": 2000,
              "audio": { "extensions": ["mp3", "wav"], "minDurationSec": 6, "maxDurationSec": 500, "maxBytes": 10485760, "maxCount": 1 } },
  "styleTags": ["Dancehall", "…"]
} ] }
```

- `submitModel` dikirim persis ke Topview; nilainya nama tampilan, bukan kode (`s0-musik.md` bagian 4).
- `limits.lyrics`, `limits.styles`, dan `limits.audio` bernilai `null` bila Topview tidak mengirimnya. `options` berisi
  `submitParameterOptions` bila ada.
- `limits.styles` dibaca dari `maxPromptLength`: needs-verification apakah itu batas isian `styles`.
- Topview belum terhubung: 401 `NOT_CONNECTED`.

## 4. Lirik lagu

### 4.1 Bentuk

```json
{ "sections": [ {
    "id": "ls_0a1b2c3d4e5f", "label": "Verse 1",
    "singers": ["as_…"], "voiceAssetId": null, "fromSceneId": "sc_…",
    "lines": [ { "id": "ll_…", "text": "Pagi datang, ikat sepatu", "singers": null } ]
  } ],
  "lockedAt": null, "sha": "…" }
```

| Field | Aturan |
|---|---|
| `sections` | paling banyak 60 |
| `label` | 1 sampai 60 karakter, tanpa `[`, `]`, atau baris baru (menjadi penanda `[label]` di lirik terkirim) |
| `singers` bagian | daftar id aset Karakter proyek ini tanpa duplikat, atau `["semua"]` saja, atau `[]` (belum ditentukan) |
| `voiceAssetId` | `null` atau id aset Karakter: suara acuan bagian ini, dipakai penanda penyanyi (4.4) |
| `fromSceneId` | scene asal bila bagian dibuat dari lirik scene; id scene yang tidak ada disimpan sebagai `null` |
| `lines` | paling banyak 80 per bagian; boleh kosong (bagian instrumental) |
| `lines[].text` | 1 sampai 300 karakter, satu baris |
| `lines[].singers` | `null` = ikut bagian; atau daftar seperti `singers` bagian, tidak boleh kosong |
| `id` | buatan server. Id yang dikirim dipertahankan hanya bila sudah ada di lirik tersimpan; selain itu diganti id baru |
| `sha` | sha256 dari label bagian dan teks baris berurutan; `null` bila lirik kosong. Penyanyi tidak ikut dihitung, jadi mengganti penyanyi tidak membuat versi lagu "dari lirik versi lama" |

Aset yang kategorinya diganti dari Karakter tetap tersimpan sebagai penyanyi, tapi dilewati saat kompilasi dan ditolak
di simpan berikutnya sampai dilepas.

### 4.2 Rute (`/api/projects/<id>`)

| Rute | Isi | Jawaban |
|---|---|---|
| `GET /music` | | `{ music, songDurationSec }`; `songDurationSec` = durasi lagu aktif, atau `settings.songDurationSec` bila belum ada lagu aktif |
| `POST /music/lyrics-from-scenes` | "Ambil dari lirik scene" | `{ sections }`, draf tanpa id. **Tidak menyimpan** |
| `PUT /music/lyrics` | `{ sections }`, menggantikan seluruh lirik | `{ lyrics }` |
| `POST /music/lyrics/lock` | | `{ lyrics, staleTrackIds }` |
| `POST /music/lyrics/unlock` | | `{ lyrics, staleTrackIds }` |
| `GET /music/lyrics/compiled[?model=<submitModel>]` | teks yang akan dikirim | lihat 4.4 |

- Draf dari scene: satu bagian per scene yang liriknya berisi, urut scene; `label` dari judul scene; baris dari lirik
  scene dipecah per baris (baris kosong dibuang, spasi tepi dibuang); `singers: []`; `fromSceneId` diisi. `scene.lyrics`
  tidak diubah. Draf baru tersimpan bila UI mengirimnya lewat `PUT /music/lyrics`.
- `PUT /music/lyrics` saat terkunci: **409** `lyrics-locked`. Isian tidak sah: 400 dengan pesan yang menyebut bagian dan
  baris.

### 4.3 Kunci

- Kunci menyimpan `lockedAt` (waktu) dan `sha`. Lirik kosong tidak bisa dikunci (400). Mengunci lirik yang sudah
  terkunci atau membuka yang tidak terkunci: 400.
- Saat terkunci, teks dan penyanyi tidak bisa diubah lewat `PUT`. Pengecualian: aset yang dihapus dilepas dari lirik
  (4.5) dan lirik tetap terkunci.
- Buka kunci mengosongkan `lockedAt`; `sha` selalu sidik lirik sekarang. Versi lagu tidak dihapus.
- `staleTrackIds`: id versi lagu yang `lyricsSha`-nya terisi dan berbeda dari `lyrics.sha` ("dari lirik versi lama").
  Sesudah buka kunci daftar ini baru bertambah ketika lirik diubah dan disimpan.
- Generate lagu dengan lirik tidak terkunci ditolak (4.8): butir `problems` pratinjau, dan `POST /music/generate` 400.

### 4.4 Kompilasi lirik terkirim

Jawaban: `{ model, modelName, modelSource, text, chars, limit, singerMarkers, problems, notes }`.

```
[Intro: semua bernyanyi bersama]
B! P! A! (hey!)

[Verse 1: suara perempuan hangat, alto]
Pagi datang, ikat sepatu
[sopran terang, napas panjang]
Angka kemarin bukan penjara
[suara perempuan hangat, alto]
Hari ini kita mulai lagi
```

- Penanda bagian `[label]` selalu ada, bagian dipisah satu baris kosong. Disusun `compileLyricsDetail` di
  `server/lyrics.mjs`; teks yang sama dipakai layar (rute ini) dan kiriman generate (4.8).
- Bila `draft.singerMarkers` nyala (MQ6, diputus Ay no. 33; tanpa nama, diputus Ay no. 35). Diperluas 26 Nov untuk celah
  C4, C5, C6 audit Vinka (permintaan Ay: "porsi siapa menyanyi pas"):
  - Penanda bagian `[label: <isi>]`. Isi: `semua bernyanyi bersama` bila penyanyi bagian `"semua"` (C5), lalu deskripsi
    suara: dari `voice.description` aset `voiceAssetId` bagian itu; bila `voiceAssetId` kosong, dari tiap penyanyi bagian
    yang punya deskripsi. Bagian digabung `; `, deskripsi kembar sekali saja. Isi kosong: penanda tetap `[label]`.
  - Penanda baris (C4): baris yang penyanyinya (`lines[].singers`, atau penyanyi bagian bila `null`) berbeda dari baris
    sebelumnya (baris pertama: dari bagian) mendapat satu baris `[<isi>]` di atasnya, isinya disusun sama seperti penanda
    bagian dari penyanyi baris itu. Baris berurutan dengan penyanyi sama hanya diberi satu penanda. Kembali ke penyanyi
    bagian: penanda bagian diulang (isi yang sama, tanpa label). Isi kosong (penyanyi tanpa deskripsi): tanpa penanda.
  - Batas isi satu penanda (C6): `MARKER_MAX` = **120 karakter**. Alasan: memuat tiga sampai empat deskripsi pendek
    ("suara perempuan hangat, alto" = 28 karakter) dan tidak lebih panjang dari dua baris lirik, supaya penanda tidak
    terdengar seperti bait, dan bagian lima penyanyi tidak memakan sampai sekitar 1.500 karakter kuota lirik. Bagian isi
    ditambahkan utuh selama muat; yang tidak muat tidak dikirim. Satu deskripsi yang sendirian lebih dari 120 dipotong di
    spasi terakhir sebelum 120. Penanda yang dipersingkat disebut di `notes`. Penanda ikut dihitung di `chars` dan batas
    lirik model.
- Nama karakter tidak pernah ditulis penyusun (bisa ikut dinyanyikan). Deskripsi suara yang memuat nama Karakter proyek
  (kata utuh, tanpa beda huruf besar) menjadi butir `problems` yang menyebut penandanya, jadi menahan kirim.
- `notes` (tidak menahan kirim): penanda yang dipersingkat; penyanyi yang belum punya deskripsi suara (tidak muncul di
  penanda).
- Penyanyi per baris tetap dipakai juga oleh scene turunan dan lip sync (MU6, MU12).
- `model`: `?model=`, lalu `draft.model`, lalu model pertama dari konfigurasi; `modelSource` menyebut asalnya (`query`,
  `draft`, atau `first`). Model yang tidak ada di konfigurasi: 400. Topview belum terhubung: `model`, `modelName`, dan
  `limit` bernilai `null`, teks tetap dikembalikan.
- `chars` = `text.length` (unit UTF-16). `limit` = `limits.lyrics` model itu, atau `null`.
- `problems` (tiap butir menahan kirim): lirik kosong; lirik belum dikunci; `chars` di atas `limit`; batas model tidak
  terbaca (Topview belum terhubung atau model tanpa `maxLyricsLength`). Teks tidak pernah dipotong.

### 4.6 Tulis lirik dengan Claude

| Rute (`/api/projects/<id>`) | Isi | Jawaban |
|---|---|---|
| `POST /claude/music-lyrics` | `{ instruction }` (boleh kosong, maks 1000) | `{ job }`, `kind: "music-lyrics"`; pantau lewat `GET /api/claude/jobs/<id>` seperti job Claude lain (`kontrak-claude.md`) |

- Pola `claude -p` yang sama dengan isian aset dan busana: satu job pada satu waktu (409 `busy`), batas waktu
  `CLAUDE_TIMEOUT_MS`, galat `not-installed`, `not-logged-in`, `usage-limit`, `timeout`, `invalid-output`, batal lewat
  `POST /api/claude/jobs/<id>/cancel`. Tidak memotong kredit Topview.
- Lirik terkunci: **409** `lyrics-locked` sebelum Claude dipanggil. Proyek tidak ada: 404.
- Bahan: nama proyek, jenis video, cerita dan lirik/naskah brief, style lagu (`draft.styles`), Karakter (id, nama,
  deskripsi, deskripsi suara), tiap scene (id, judul, konsep, lirik scene), lirik lagu sekarang (tiap bagian dengan id,
  `sceneId` bila scene-nya masih ada atau `""`, dan penyanyi per baris), dan arahan. Bagian yang diulang (Chorus,
  Chorus 2, Final Chorus, Pre-Chorus 2) tetap terpisah dengan pengulangan yang konsisten, dan pembagian vokal dipertahankan
  kecuali arahan meminta lain.
- Struktur draf (keputusan Ay no. 46, 26 Nov, menggantikan aturan lama "satu bagian untuk satu scene" untuk lirik yang
  sudah ada):
  - Lirik sekarang tidak kosong: tulis lirik adalah revisi. Setiap bagian sekarang wajib muncul tepat sekali di draf,
    ditulis ulang menurut arahan, urutan dan label tetap kecuali arahan meminta lain, berapa pun jumlah scene. Isi baris
    boleh berubah mengikuti arahan (termasuk tema dan makna lagu). Bagian yang scene-nya masih ada tetap memakai
    `sceneId` itu, yang lain `""`. Scene yang belum punya bagian boleh mendapat bagian baru (`sectionId ""`).
  - Lirik sekarang kosong: satu bagian per scene, urut seperti daftar scene (aturan lama).
  - Sebab perubahan: proyek Ay tinggal 2 scene dengan 12 bagian lirik; aturan lama membuat Claude menulis 2 bagian dan
    10 bagian lain hilang dari draf.
- Schema keluaran: `sections[]` (1 sampai 60) `{ label, sectionId, sceneId, singers, lines[] }`, `lines[]` (maks 80)
  `{ text (1 sampai 300), singers }`. `sectionId` (penunjuk bagian asal) dibatasi enum id bagian lirik sekarang atau
  `""`; `sceneId` dibatasi enum id scene proyek atau `""`; `singers` dibatasi enum id Karakter proyek dan `"semua"`.
  Jawaban di luar schema: job gagal `invalid-output`.
- Hasil hanya di `job.result.sections`, dalam bentuk badan `PUT /music/lyrics`. **Tidak ada yang tersimpan** sampai layar
  mengirimnya lewat `PUT /music/lyrics` (tombol "Ganti dengan tulisan Claude"), yang tetap menolak lirik terkunci (409) dan
  memvalidasi ulang semua aturan 4.1.
- Perapian di server: bagian draf dipasangkan ke bagian tersimpan lewat `sectionId` (untuk seluruh draf lebih dulu),
  lalu `sceneId`, lalu label yang sama; tiap bagian tersimpan dipasangkan paling banyak sekali, `sectionId` yang sudah
  tidak ada di lirik tersimpan diabaikan. Pasangan memberi `id` dan `voiceAssetId` bagian itu (waktu bagian, rentang, dan
  bar tetap menempel; penyanyi dan teks mengikuti draf); label tanpa kurung siku dan spasi ganda; baris baru di teks jadi spasi;
  `"semua"` yang digabung id lain menjadi `["semua"]` saja; id ganda dibuang; `singers` baris `[]` menjadi `null` (ikut
  bagian).
- Layar: perbandingan per bagian ("sekarang" dan "tulisan Claude", dipasangkan lewat `id`, jadi bagian tanpa scene ikut
  berpasangan), daftar bagian sekarang yang tidak ada di draf (kosong bila semua bagian ada), lalu
  "Buang draf" atau "Ganti dengan tulisan Claude". Seluruh draf dipakai sekaligus; pilih per bagian (catatan mockup 2p)
  belum ada.

### 4.7 Lirik utuh (keputusan no. 45)

Langkah Lirik punya dua sisi yang selalu sama: kotak "Lirik utuh" (satu teks) dan isian per bagian dengan penyanyi. Hanya
klien (`public/js/musik.js`: `plainLyrics`, `sectionsFromText`, `sectionExtras`, `lostNotice`); simpan tetap lewat
`PUT /music/lyrics`. Tanpa rute, field, atau versi skema baru.

Format teks, sama dengan lirik terkirim tanpa penanda penyanyi (4.4):

```
[Intro]
B! P! A! (hey!)

[Verse 1]
Pagi datang, ikat sepatu
```

- Judul bagian: satu baris yang seluruhnya berupa satu kurung siku. Kurung siku di tengah kalimat (`Angkat [tangan] ke
  atas`) tetap baris lirik. Batasnya: baris lirik yang seluruhnya `[...]` terbaca sebagai judul.
- Baris kosong dan spasi di tepi baris dibuang; baris kosong tidak memisahkan bagian. Baris sebelum judul pertama masuk
  ke bagian bernama `Bagian 1`. Penyanyi tidak tertulis di teks.
- Dari teks ke bagian, yang tidak tertulis (`id`, `singers`, `voiceAssetId`, `fromSceneId`) diambil dari lirik sekarang:
  1. Bagian berjudul sama; bila judulnya kembar, yang barisnya paling banyak sama, seri menurut urutan.
  2. Bagian yang judulnya diganti: bagian lama yang belum terpakai dan paling banyak barisnya sama, asal paling sedikit
     separuh baris (dari yang lebih panjang di antara keduanya) sama. Bagian tanpa baris yang diganti namanya dianggap baru.
  3. Bagian lain baru: tanpa id, `singers: []`.
  4. Baris di bagian yang cocok: teks yang sama dulu, lalu baris sisanya berurutan (baris yang disunting memakai id dan
     penyanyi baris lama). Baris lain baru: tanpa id, `singers: null`. Baris yang pindah ke bagian baru tidak membawa
     penyanyinya.
- Bar ubahan (`timing.bars`) dan rentang scene ikut `id` bagian dan `fromSceneId`, jadi bertahan selama bagiannya cocok.
- Ditahan: bila teks membuang bagian yang punya penyanyi (bagian atau baris), `voiceAssetId`, `fromSceneId`, atau bar
  ubahan, layar menampilkan hasilnya sebagai pratinjau, menyebut bagian dan apa yang ikut terhapus, dan **tidak mengirim
  `PUT`** sampai Ay memilih "Simpan tanpa bagian itu" atau "Urungkan". Selama ditahan teks tetap dicocokkan ke lirik
  sebelum ditahan (judul yang rusak sebentar lalu diperbaiki kembali persis), sisi per bagian dan "Ganti dengan tulisan
  Claude" tidak bisa dipakai, dan "Kunci lirik" mati. Pratinjau hanya ada di layar: meninggalkan langkah Lirik
  membuangnya. Bagian tanpa hal-hal itu dihapus dari teks tanpa ditahan.
- `lyricsProblem` juga menahan kiriman untuk batas 4.1 yang hanya bisa terlampaui dari teks: judul di atas 60 karakter,
  lebih dari 80 baris per bagian, lebih dari 60 bagian.
- Lirik terkunci: kotak teks baca saja (bisa diseleksi dan disalin). Lirik kosong: kotak teks tetap ada, sisi per bagian
  menawarkan "Ambil dari lirik scene".

### 4.5 Aset dihapus

`DELETE assets/<aid>` melepas aset itu dari `singers` bagian dan baris (`singers` baris yang jadi kosong menjadi `null`),
dari `voiceAssetId`, dari `draft.reference` (jenis `karakter`), dan dari `scene.lipSync`. Bila lirik berubah: event
`music` (`changed: "lyrics"`) dan satu catatan log yang menyebut bagian yang berubah. Lirik terkunci tetap terkunci.

### 4.8 Generate lagu (MU4)

Permintaan Ay 26 Nov lewat Nisa ("oke kerjakan sampai selesai"). Modul `server/music-topview.mjs`; pola pratinjau +
`confirm` + `planSha` dari Tandai dan desain ulang busana, catat biaya keputusan no. 25 (`logCharge`), peringatan kredit
biasa (`CreditNotice`). Tombol generate selalu ditekan Ay sendiri.

| Rute (`/api/projects/<id>`) | Badan | Jawaban |
|---|---|---|
| `POST /music/preview` | kosong, dibaca dari draf dan lirik tersimpan | rencana, lihat di bawah. Tidak memesan, mengunggah, atau menulis apa pun |
| `POST /music/generate` | `{ confirm: true, planSha }` | `{ job }` segera; unggah, submit, pantau, unduh berjalan di latar |
| `POST /music/resume` | | `{ ok: true }`. "Cek lagi": job gagal di tahap `poll` atau `download` yang punya `taskId`, tanpa pesanan baru |

Rencana: `{ model, modelName, fields, chars, lyricsLimit, stylesLimit, reference, voiceOptions, voiceMissing, estimate,
costEstimate, balance, problems, notes, planSha }`.

- `fields` = isi `req` `topview_generate_music` persis, tanpa `referenceAudio`: `model` (= `draft.model`, wajib dipilih
  Ay; tidak ada model bawaan untuk pesanan berbayar), `lyrics` (teks 4.4; tidak dikirim bila `instrumental`), `styles`
  (bila tidak kosong; susunannya di bagian 5), `instrumental` dan `enhancePrompt` (hanya bila `true`). `boardId` tidak dikirim
  (Board bawaan).
- `reference`: `{ assetId, name, file, mime, bytes, durationSec }` atau `null`. `voiceOptions`: Karakter dengan rekaman
  berizin `{ assetId, name, durationSec, problems }` (masalah terhadap batas model terpilih). `voiceMissing`: nama Karakter
  tanpa rekaman berizin.
- `costEstimate` dari `topview_estimate_task_credits` (`taskType: ai_music`, `model`, `count: 1`), bentuk `readEstimate`.
  `estimate` = `costEstimate.credits`. `balance` = `topview_get_credit`.
- `problems` (tiap butir menahan kirim): butir 4.4 (lirik kosong, belum dikunci, nama di penanda), model belum dipilih
  atau hilang dari daftar, lirik atau style melewati batas model, batas lirik tidak terbaca, instrumental tanpa style, audio
  acuan unggahan dipilih, suara acuan tidak lagi berizin, rekaman tidak cocok batas model (`audioFit`), 50 versi lagu,
  job masih berjalan, perkiraan biaya tidak terbaca (tidak pernah dihitung nol), saldo di bawah perkiraan.
- `planSha` = sha256 dari `fields`, `[assetId, file, bytes]` suara acuan, dan angka perkiraan. Topview belum terhubung:
  401 `NOT_CONNECTED`.

Kirim:

- `confirm` bukan `true`, kunci lain, atau rencana punya `problems`: 400 (pesan masalah pertama).
- `planSha` beda dengan rencana sekarang: **409** `plan-changed` dengan `{ plan }` terbaru. Tidak ada kredit terpakai.
- Satu job per proyek: job yang belum `failed` membuat kirim ditolak **409** `music-busy` dengan `{ job }`, dicek sebelum
  dan sesudah pratinjau dihitung, jadi tekan ganda yang datang bersamaan hanya membuat satu pesanan.
- `topview_generate_music` tidak punya `commandId`, jadi dipanggil lewat `topview.callToolOnce`: tanpa coba ulang saat
  sambungan putus (galat `TRANSPORT_UNSURE`, pesan menyuruh cek Board dulu); penolakan login dicoba sekali sesudah token
  disegarkan karena belum diproses.

Job `music.job`: `{ status, stage, startedAt, model, modelName, fields, reference: { assetId, name, file } | null,
lyricsSha, planSha, costEstimate, taskId, error?, errorCode? }`.

| `status` | `stage` | Arti |
|---|---|---|
| `submitting` | `upload` | rekaman suara acuan sedang diunggah (`ta_upload_credential`, PUT, `ta_upload_check_file`) |
| `submitting` | `submit` | `topview_generate_music` sedang dipanggil |
| `running` | `null` | `topview_query_task` (`taskType: ai_music`, `needCloudFrontUrl: true`, `shortenUrls: false`) tiap `POLL_INTERVAL`, paling lama 15 menit, berhenti sesudah 5 galat berturut |
| `downloading` | | semua tautan audio diunduh ke `music/` |
| `failed` | `upload`, `submit`, `generate`, `poll`, `download` | `error` = pesan apa adanya. `upload` dan `submit` tidak bisa "Cek lagi"; `poll` dan `download` bisa |

- Galat Topview diteruskan apa adanya dan **tidak pernah dicoba ulang otomatis**, termasuk "Please subscribe to
  generate." (akun belum berlangganan; layar menjelaskan bahwa kredit tidak terpotong) dan penolakan kredit atau kuota.
- Sukses: tiap tautan audio (https) dialirkan seperti unggahan lagu (`saveAudioUpload`: maks 100 MB, byte awal MP3, WAV,
  M4A, `ffprobe`). Tautan yang ternyata bukan audio dilewati; tidak ada audio sama sekali: gagal `download`. Tiap keluaran
  menjadi versi lagu (bagian 7) `source: "topview"`, judul `Lagu <n>` atau `Lagu <n> (hasil i dari k)`, `request`,
  `lyricsSha` saat dipesan, `taskId`, `outputIndex`, `estimate`, `actualCredits` (dari log kredit bila terkonfirmasi,
  selain itu `null`). Versi pertama menjadi lagu aktif **hanya bila belum ada lagu aktif**. Job kembali `null`, satu baris
  log biaya (`logCharge`). Gagal di tengah unduhan: berkas pesanan itu dibuang, job `failed` `download`.
- Server mulai: job `running` atau `downloading` dipantau lagi; job `submitting` ditandai `failed` (tahap `upload`: "tidak
  ada kredit terpakai"; tahap `submit`: "cek Board Topview dulu").

Suara acuan (menggantikan `REFERENCE_SENDABLE = false`; batas API: satu `referenceAudio` per lagu, celah C3):

- Sumber satu-satunya `draft.reference` jenis `karakter`: Karakter dengan rekaman dan izin (bagian 8). Dipilih di draf
  atau di dialog Generate (radio "Tanpa suara acuan" dan Karakter berizin), paling banyak satu. Bawaan `null` = tanpa.
- Dicek terhadap `limits.audio` model terpilih (format, durasi, ukuran) di pratinjau.
- Diunggah **hanya saat submit**, sesudah konfirmasi; pratinjau tidak mengunggah. Sebelum unggah, izin dan berkas dicek
  lagi; berubah: gagal `upload` tanpa kredit. `referenceAudio` hanya `{ fileId }`: nama berkas asli tidak dikirim (bisa
  memuat nama orang), `clipStart` dan `clipEnd` tidak diisi.
- Audio acuan unggahan (`kind: "unggah"`) belum dikirim: butir `problems` di pratinjau.
- Rekaman tidak pernah dikirim ke `topview_clone_voice`.

### 4.9 Isi Style, Tema, dan Tag dengan Claude

Permintaan Ay 26 Nov: "buatkan generate by claude juga stye tema tag".

| Rute (`/api/projects/<id>`) | Isi | Jawaban |
|---|---|---|
| `POST /claude/music-style` | `{ instruction }` (boleh kosong, maks 1000) | `{ job }`, `kind: "music-style"`; pantau lewat `GET /api/claude/jobs/<id>` |

- Pola `claude -p` dan galat sama dengan 4.6 (`busy`, `not-installed`, `not-logged-in`, `usage-limit`, `timeout`,
  `invalid-output`, batal). Tidak memotong kredit dan tidak memesan apa pun di Topview.
- Lirik belum terkunci: **409** `lyrics-unlocked` sebelum Claude dipanggil (bahannya lirik terkunci, dan Draf lagu baru
  tampil sesudah lirik dikunci). Proyek tidak ada: 404.
- Batas: `limits.styles` model `draft.model` (atau model pertama, seperti 4.4) dari konfigurasi musik Topview yang
  ter-cache. Topview belum terhubung, model tidak ada, atau batas tidak terbaca: batas simpan 4000 dipakai dan alasannya
  menjadi butir pertama `notes`. Pratinjau generate (4.8) tetap mengecek ulang batas model.
- Bahan: nama proyek, jenis video, cerita dan konsep/naskah brief, Karakter (nama dan deskripsi suara), lirik terkunci per
  bagian dengan penyanyi per baris, Style/Tema/Tag sekarang, batas teks gabungan, dan arahan. Nama dikirim ke Claude
  seperti 4.6; prompt melarang nama karakter, nama orang, artis, grup, dan judul lagu di keluaran. Bahasa Inggris kecuali
  arahan meminta lain.
- Schema keluaran: `{ styles (1 sampai min(batas, 4000)), theme (maks 300), tags[] (maks 20, tiap tag 1 sampai 40) }`.
  Di luar schema: `invalid-output`.
- Perapian di server dengan aturan bagian 5: `styles` tanpa spasi tepi, `theme` spasi dipadatkan, tag lewat `cleanTags`
  (spasi dipadatkan, kosong dan kembar tanpa beda huruf besar dibuang). Ditolak sebagai `invalid-output` dengan `detail`
  yang menyebut sebabnya: Style kosong, tag berkoma, nama Karakter proyek (kata utuh, tanpa beda huruf besar) di isian mana
  pun, atau teks gabungan (`stylesToSend`) tetap di atas batas walau semua tag dibuang. Teks gabungan di atas batas
  dipangkas dengan membuang tag dari belakang; tag yang dibuang disebut di `notes`.
- Hasil hanya di `job.result`: `{ styles, theme, tags, chars, limit, modelName, notes }`. `chars` = panjang teks gabungan,
  `modelName` `null` bila `limit` adalah batas simpan. **Tidak ada yang tersimpan** sampai layar mengirim `styles`,
  `theme`, dan `tags` lewat `PATCH /music/draft` (tombol "Pakai tulisan Claude").
- Layar (Draf lagu, di bawah Tag): kotak arahan dan tombol "Isi Style, Tema, Tag dengan Claude"; saat berjalan tombol
  diganti status dan "Batalkan penulisan"; hasil tampil sebagai sebelum dan sesudah per isian, catatan, peringatan bila
  model yang dipilih sekarang menerima lebih sedikit dari `chars`, lalu "Buang draf" atau "Pakai tulisan Claude". Arahan
  tetap bisa diubah dan "Tulis ulang dengan Claude" membuat draf baru.

## 5. Draf musik (`PATCH /api/projects/<id>/music/draft`)

Badan: sebagian dari field di bawah. Jawaban `{ draft }`. Field tak dikenal: 400.

| Field | Aturan |
|---|---|
| `model` | `submitModel`, teks maks 160, atau `null` (= model pertama dari konfigurasi). Keberadaannya dicek saat kompilasi dan pratinjau, bukan saat simpan |
| `styles` | teks maks 4000 (batas simpan). Batas model (`limits.styles`) dicek di pratinjau MU4 terhadap teks style gabungan (di bawah), teks tidak dipotong |
| `theme` | teks maks 300, tema atau pesan lagu. Bawaan `""` |
| `tags` | daftar teks, tiap tag maks 40 tanpa koma, paling banyak 20. Spasi dipadatkan dan dibuang di tepi; tag kosong dan duplikat (tanpa beda huruf besar) dibuang. Bawaan `[]` |
| `instrumental`, `enhancePrompt`, `singerMarkers` | boolean |
| `reference` | `null`, `{ kind: "unggah", referenceId }`, atau `{ kind: "karakter", assetId }` (bagian 6) |

Topview hanya punya satu isian `styles`, jadi yang dikirim adalah teks gabungan (`stylesToSend` di
`server/music-topview.mjs`, salinannya `styleText` di `public/js/musik.js`): `styles` tanpa spasi tepi, lalu baris
`Theme: <theme>` (spasi dipadatkan) dan baris `Tags: <tag1>, <tag2>`, masing-masing hanya bila diisi, dipisah baris baru.
Draf baru dan draf tersimpan sebelum 26 Nov tidak punya `theme` dan `tags` sampai diisi; tanpa isian keduanya dibaca kosong, tanpa menaikkan versi skema.

Style bawaan kosong. Tombol "Pakai deskripsi dari brief" adalah aksi UI yang mengirim `styles`; server tidak mengisi
sendiri.

## 6. Audio acuan

Satu audio acuan per lagu (`maxAudios: 1` di konfigurasi).

| Rute | Isi | Jawaban |
|---|---|---|
| `POST /music/references?name=<nama berkas>` | berkas mentah, `Content-Type: audio/*` atau `application/octet-stream` | `{ reference }` |
| `DELETE /music/references/<rid>` | berkas ke `trash/`; bila sedang dipilih draf, `draft.reference` menjadi `null` | `{ ok: true, draft }` |
| `GET /music/reference-options` | calon acuan dan kecocokannya per model | lihat di bawah |

- Unggah: MP3, WAV, atau M4A; jenis dari byte awal, lalu `ffprobe` harus menemukan stream audio dan durasi. Maks 20 MB,
  paling banyak 10 berkas. Galat: 400 kosong, 413 terlalu besar, 415 bukan audio atau `ffprobe` gagal, 503 `ffprobe`
  tidak terpasang.
- `reference` jenis `unggah`: `referenceId` harus ada di `music.references`. Jenis `karakter`: aset Karakter yang punya
  rekaman suara dan izin (`voice.audio` dan `voice.consent`, MU11); selain itu 400.
- `GET /music/reference-options`:
  `{ sendable, note, items: [{ kind, id, name, mime, bytes, durationSec, selected, sendable, fits: [{ submitModel, displayName, problems }] }] }`.
  `items` = semua unggahan dan semua rekaman suara Karakter yang berizin. `problems` per model: format tidak diterima,
  lebih pendek atau lebih panjang dari batas durasi, atau lebih besar dari batas ukuran, semuanya dari `limits.audio`.
  Topview belum terhubung: `fits: []` dan `note` menyebutnya.
- Sejak MU4 (4.8): `sendable` tingkat atas `true`, `items[].sendable` `true` hanya untuk jenis `karakter` (diunggah saat
  Generate lagu ditekan) dan `false` untuk unggahan. `note` menyebut aturan itu. Sebelumnya `sendable` selalu `false`.
- Rekaman tidak pernah dikirim ke `topview_clone_voice`.

## 7. Versi lagu

| Field | Isi |
|---|---|
| `id` | `mt_` + 12 hex |
| `title` | maks 120. Unggahan: `?title=`, atau nama berkas tanpa ekstensi, atau `Lagu <n>` |
| `source` | `unggah` (MU5) atau `topview` (MU4) |
| `file`, `mime`, `bytes`, `durationSec` | berkas di `music/`; durasi dari `ffprobe`, dibulatkan ke milidetik |
| `request` | `null` untuk unggahan; MU4 mengisi `{ model, modelName, lyrics, styles, instrumental, enhancePrompt, reference }` (`lyrics` `null` untuk instrumental, `reference` `{ kind: "karakter", assetId }` atau `null`) |
| `lyricsSha` | `music.lyrics.sha` saat versi dibuat atau diunggah (bisa `null`) |
| `sectionTimes` | `{ <sectionId>: startMs }`, diisi MU6 |
| `taskId`, `outputIndex`, `estimate`, `actualCredits` | `null` untuk unggahan; diisi MU4 |
| `ranges`, `cuts`, `singerCuts` | `{}`; diisi MU7 |
| `createdAt` | |

| Rute | Isi | Jawaban |
|---|---|---|
| `POST /music/tracks?name=<nama berkas>&title=<judul>` | berkas mentah seperti audio acuan | `{ track }` |
| `PATCH /music/tracks/<tid>` | `{ title }` | `{ track }` |
| `POST /music/tracks/<tid>/activate` | | `{ activeTrackId }` |
| `DELETE /music/tracks/<tid>` | berkas ke `trash/` | `{ music }` |

- Unggah lagu: MP3, WAV, M4A, maks 100 MB (batas audio unggah canvas di dokumen plugin), paling banyak 50 versi. Berkas
  dialirkan ke `<id>.part`, dicek byte awal dan `ffprobe`, lalu di-rename; gagal berarti tidak ada berkas tersisa.
  Berkas yang punya stream video (selain gambar sampul) ditolak 415.
- Unggahan tidak otomatis aktif: Ay memilihnya lewat `activate`. Hasil generate (4.8) menjadi aktif hanya bila belum ada
  lagu aktif; versi berikutnya tidak menggantikan lagu aktif.
- Hapus: ditolak 400 bila ada klip dengan job aktif yang memakai potongan versi itu (`references[].origin.trackId` atau
  `lipSync.trackId`). Bila yang dihapus lagu aktif, `activeTrackId` menjadi `null` dan tidak diganti versi lain, karena
  rentang scene disimpan per versi. Node canvas tidak pernah dihapus.
- `DELETE` membalas `{ music }`, bukan `{ project }` seperti usulan RENCANA bagian 7: yang berubah hanya `music`.
- Durasi lagu aktif sampai ke klien lewat `songDurationSec` di `GET /music` (bagian 4.2). Ringkasan klip dihitung di
  klien (`public/js/video-summary.js`); sejak MU9 angkanya durasi lagu aktif dari `GET /music`, dan
  `settings.songDurationSec` hanya dipakai bila belum ada lagu aktif.

Berkas: `GET /music-files/<id proyek>/<berkas>` untuk `mt_…` dan `mr_…` di `music/`, serta `av_…` (rekaman suara
Karakter) di `assets/` (`.mp3`, `.wav`, `.m4a`), mendukung `Range` (206, dan 416 bila di luar ukuran) supaya pemutar
bisa melompat. Nama lain atau berkas yang tidak ada: 404.

## 8. Suara acuan Karakter (MU11)

Hanya aset `kind: "character"`; aset lain 400. `voice` bawaan `null` dan baru dibuat saat pertama kali diisi.

| Rute (`/api/projects/<id>`) | Isi | Jawaban |
|---|---|---|
| `GET /assets/<aid>/voice` | | `{ voice, consentText, fits, note }` |
| `PUT /assets/<aid>/voice` | sebagian dari `{ description, consent }` | `{ asset }` |
| `POST /assets/<aid>/voice/audio?name=<nama berkas>` | berkas mentah seperti audio acuan | `{ asset }` |
| `DELETE /assets/<aid>/voice/audio` | berkas ke `trash/` | `{ asset }` |

- `description`: teks maks 300, spasi tepi dibuang. Dipakai penanda penyanyi di lirik terkirim (4.4), jadi pendek.
- `consent`: boolean. `true` menyimpan `{ confirmedAt, text }` sekali; centang ulang tidak mengganti waktu. `text` adalah
  pernyataan dari server (`consentText`), bukan kiriman klien:
  "Saya pemilik suara di rekaman ini, atau pemiliknya sudah mengizinkan rekaman ini dipakai sebagai acuan suara di
  proyek ini." Kalimat usulan Tia ini dipakai apa adanya (diputus Ay no. 33).
- `false` mencabut izin: `consent` menjadi `null`, rekaman **tidak** dihapus, tidak muncul di `reference-options`, tidak
  bisa dipilih sebagai acuan, dan bila sedang dipilih di draf musik, `draft.reference` menjadi `null` (event `music`,
  `changed: "draft"`).
- Unggah rekaman: ditolak 400 tanpa izin, sebelum berkas dibaca. Jenis, ukuran (maks 20 MB), dan `ffprobe` sama dengan
  audio acuan (bagian 6). Berkas `av_<12 hex>.<ext>` di `assets/`. Rekaman baru menggantikan yang lama (yang lama ke
  `trash/`). Bila izin dicabut selagi berkas diunggah, berkas dibuang dan jawabannya 400.
- Hapus rekaman tidak mencabut izin. Hapus aset memindahkan rekamannya ke `trash/` bersama gambar aset.
- `fits`: kecocokan rekaman dengan batas audio acuan tiap model (`limits.audio` dari konfigurasi, sama dengan bagian 6),
  `[]` bila belum ada rekaman. `note` terisi bila Topview belum terhubung.
- Rekaman hanya dikirim ke Topview sebagai suara acuan generate lagu, diunggah saat Generate ditekan (4.8, tes
  `music-gen.test.mjs`); tidak pernah ke `topview_clone_voice` (tes `voice-api.test.mjs`). Event yang dipancarkan:
  `asset`, sama dengan perubahan aset lain.

## 9. Waktu bagian, rentang scene, scene turunan, lip sync (MU6)

| Rute (`/api/projects/<id>`) | Isi | Jawaban |
|---|---|---|
| `PUT /music/tracks/<tid>/section-times` | `{ <sectionId>: startMs \| null }`, menggantikan semua waktu versi itu | `{ sectionTimes, problems }` |
| `PUT /music/tracks/<tid>/ranges/<sceneId>` | `{ startMs, endMs }` | `{ range }` |
| `DELETE /music/tracks/<tid>/ranges/<sceneId>` | hapus rentang | `{ range: null }` |
| `GET /scenes/<sid>/derived[?track=<tid>]` | bawaan lagu aktif | `{ trackId, range, lines, singers, partialSections, problems }` |
| `PATCH /scenes/<sid>` | ditambah `lipSync` | `{ ok: true }` seperti sebelumnya |

- Rentang bagian dari scene (diputus Ay no. 35): bagian yang `fromSceneId`-nya punya rentang scene di versi lagu itu
  memakai rentang tersebut apa adanya. Waktu bagian tidak perlu ditandai untuk bagian ini, dan `sectionTimes`-nya
  diabaikan selama rentang scene ada.
- Bagian lain (tanpa `fromSceneId`, atau scene asalnya belum punya rentang): mulai dari waktu bagian, selesai = mulai
  bagian berikutnya (rentang scene atau waktu bagiannya), atau akhir lagu untuk bagian terakhir. Selesai yang tidak
  sesudah mulai dianggap tidak ada. Bagian tanpa waktu, dan bagian yang bagian berikutnya belum punya waktu, tidak punya
  rentang: disebut di `problems` dan liriknya tidak diturunkan. Tidak ada tebakan.
- Waktu bagian (`PUT section-times`) tetap ada hanya untuk bagian lain itu dan belum punya layar: bilangan bulat
  milidetik, `0 <= startMs < durasi lagu`, naik ketat menurut urutan bagian lirik; `null` atau tidak dikirim = tanpa
  waktu. Id bagian yang tidak ada di lirik: 400. Event `music` (`tracks`).
- Rentang scene (diambil dari MU7 butir 1 karena lirik turunan butuh rentang): bilangan bulat, `0 <= startMs < endMs <=
  durasi`, disimpan per versi di `tracks[].ranges`. Masalah antar scene (tumpang tindih, celah, terlalu pendek) belum
  dihitung; itu MU7 butir 2. Hapus memakai `DELETE` karena badan JSON harus objek. Event `music` (`tracks`).
- Lirik turunan: baris dari bagian yang beririsan dengan rentang scene. Bagian yang hanya sebagian di dalam rentang ada di
  `partialSections` (`{ sectionId, label, startMs, endMs }`). Waktu baris dibagi rata di dalam bagiannya, hanya untuk
  tampilan, dan selalu `estimated: true`; baris yang perkiraannya di luar rentang tidak ikut.
  `lines[]`: `{ sectionId, id, text, singers, startMs, endMs, estimated }`; `singers` baris = penyanyi baris atau bagian.
- `singers` scene = gabungan penyanyi baris turunan; `"semua"` diurai ke semua aset Karakter proyek; urutan mengikuti
  daftar aset; id yang bukan Karakter lagi dibuang.
- `problems`: belum ada lagu aktif; scene tanpa rentang di versi itu; bagian tanpa rentang waktu; versi lagu dibuat dari
  lirik versi lama; karakter dicentang lip sync yang tidak menyanyi di rentang (peringatan, tidak menahan simpan).
- `lipSync`: objek `{ <assetId>: true }` menggantikan centang scene itu; hanya aset Karakter proyek ini, nilai selain
  `true` ditolak 400 (karakter yang tidak dicentang tidak dikirim). Bawaan `{}` (MQ9, diputus Ay no. 33). Simpan tidak
  memancarkan event, sama dengan isian scene lain.
- Aset dihapus: centang lip sync dibuang; event `asset` hapus kini membawa `lipSyncSceneIds` (scene yang centangnya
  berubah). Penyanyi lirik dilepas seperti 4.5.
- Penyanyi dan centang tidak ditulis ke prompt panel gambar. Prompt klip lip sync diatur MU12.
- Belum: "samakan dengan bagian" (rentang menempel ke waktu bagian) dan isi cepat rentang dari `fromSceneId` (RENCANA
  R5 butir 3) adalah aksi UI di MU9 yang memakai rute di atas.

## 12. Skema versi 9 dan perkiraan waktu per bagian

Keputusan no. 37: paket musik berikutnya memakai v9. Proyek v8 naik ke 9 saat dimuat dengan salinan `project.v8.json`
(pola bagian 1). Satu field baru, tidak ada yang dihapus atau diubah:

| Lokasi | Field | Bawaan migrasi | Isi |
|---|---|---|---|
| `music` | `timing` | `{ tempo: null, bars: {} }` | `tempo`: BPM bilangan bulat 40 sampai 240 atau `null`; `bars`: `{ <sectionId>: 1..256 }`, hanya bagian yang barnya diubah Ay |

| Rute (`/api/projects/<id>`) | Isi | Jawaban |
|---|---|---|
| `PATCH /music/timing` | sebagian dari `{ tempo, bars }` | `{ timing }` |

- `bars` digabung per bagian; `null` mengembalikan bagian itu ke bawaan. Id bagian yang tidak ada di lirik dilewati (bagian
  bisa terhapus selagi angka menunggu tersimpan). Satu isian tidak sah: 400 dan tidak ada yang berubah. Kunci tak dikenal: 400.
- Tidak terhalang kunci lirik (bukan isi lirik, tidak ikut `sha`). Tidak memancarkan event (isian yang diketik).
- `PUT /music/lyrics` membuang `bars` bagian yang tidak ada lagi di lirik.

Perhitungan ada di klien (`public/js/musik.js`, `estimateTimes`), tetap dan bisa diuji, bukan tebakan Claude:

- Tempo: `timing.tempo`, lalu angka "<n> BPM" di `draft.styles`, lalu bawaan 124 (tempo Konsep Great To Grow).
- Birama 4/4: satu bar = 240 / BPM detik.
- Bar baris = `ceil(suku kata / 8)`, paling sedikit 1. Suku kata = kelompok huruf vokal per kata, paling sedikit 1 per kata
  (huruf yang dieja seperti "B! P! A!" terhitung). Alasan: satu suku kata per setengah ketukan, delapan per bar; chant dan
  hook pendek jadi 1 bar, baris verse 9 sampai 16 suku kata jadi 2 bar.
- Label berisi kata `intro`: tambah 4 bar musik pembuka. `outro` atau `ending`: tambah 4 bar penutup. `break`,
  `instrumental`, atau `interlude`: paling sedikit 16 bar (rangkaian gerak dance break diulang dua kali). Bagian tanpa
  baris dan tanpa tambahan: 8 bar. Hasil dibulatkan ke atas ke kelipatan 4 (frasa pop 4 bar).
- Bagian berurutan; bagian yang diulang dihitung masing-masing sampai bagian terakhir. Bar ubahan Ay menggantikan bawaan.
- Contoh: lirik Great To Grow 12 bagian 67 baris di 124 BPM = 108 bar, 3:29 (tes `musik-waktu.test.mjs`).
- Sesudah lagu ada, waktu bagian mengikuti rentang scene di lagu aktif (keputusan no. 35); layar menampilkan rentang itu di
  samping perkiraan. Mengisi rentang scene dari perkiraan **belum ada**: langkah Waktu (MU7/MU9) belum punya layar untuk
  melihat dan mengoreksi rentang, jadi isian otomatis akan tersimpan tanpa bisa diperiksa. Dikerjakan bersama layar itu,
  hanya untuk scene yang belum punya rentang.

## 10. Belum terverifikasi

- Semua yang butuh Topview asli: bentuk jawaban konfigurasi di akun Ay, arti `maxPromptLength`, cara Topview menghitung
  panjang lirik, apakah penanda `[label: deskripsi]` dituruti atau ikut dinyanyikan (S1).
- Jalur `fileId` audio (`ta_upload_*`): belum dipanggil dengan akun asli. Nama field jawabannya (`fileId`, `uploadUrl`
  dan padanannya) tebakan dari skema; yang tidak dikenali menjadi galat `upload`.
- Bentuk jawaban `topview_generate_music` (`taskId`) dan `topview_query_task` untuk `ai_music` (status, letak tautan
  audio) belum pernah terlihat; pembacanya longgar (`readMusicTask`) dan ditandai `shortcut`. Format berkas hasil
  (bila bukan MP3, WAV, atau M4A, unduhan ditolak) belum diketahui.
- Apakah `referenceAudio` dipakai sebagai warna suara atau gaya musik, dan apakah penanda baris `[deskripsi]` dituruti
  atau ikut dinyanyikan: belum diuji (usulan uji U1 dan U2 di audit Vinka 26 Nov).
- Tes memakai Topview tiruan dan berkas audio buatan sendiri; tidak ada generate musik asli.
- Tulis lirik dengan Claude hanya diuji dengan `claude` tiruan: mutu lirik dan kepatuhan Claude asli pada schema enum belum
  dilihat.
- Perkiraan waktu belum dibandingkan dengan lagu jadi (Suno atau Topview); aturan bar adalah perkiraan.

## 11. Rute paket berikutnya (usulan, belum ada)

Masalah rentang di jawaban `PUT .../ranges`
dan `POST /music/tracks/<tid>/cuts/<sceneId>[/topview]` (MU7); `GET /mv/summary`, `POST /mv/export`,
`POST /mv/export/<eid>/cancel` (MU8); `POST /scenes/<sid>/lipsync-clips` (MU12). Bentuknya mengikuti RENCANA-MUSIK bagian 7 sampai paketnya dikerjakan.
