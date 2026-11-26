# Kontrak Scene dari Lagu (SL0)

Satu scene per bagian lirik, urut lagu, dengan rentang menit:detik di Daftar scene. Rencana:
`docs/rencana-ui-referensi-4/RENCANA-SCENE-LAGU.md` di repo utama (keputusan Ay no. 48, SLQ1 sampai SLQ8 memakai usulan
bawaan). Kontrak ini menggantikan usulan nama dan bentuk di rencana bagian 4.4 dan 6.

- Tanpa skema v10. Tidak ada isian baru di `project.json`; yang dipakai: `music.lyrics.sections[].fromSceneId`,
  `scene.title`, `scene.lyrics`, urutan `project.scenes`, dan `music.tracks[].ranges`.
- Tidak ada panggilan Topview, Claude, atau Codex di fitur ini. Tidak ada node canvas yang ditulis.
- Pemilik: `server/scene-lagu.mjs` (rencana susunan, murni), `server/scene-lagu-routes.mjs` (rute, pratinjau, terapkan,
  urungkan), `public/js/scene-lagu.js` (waktu tampilan, murni), `public/js/scene-lagu-view.js` (layar).
- Tambahan di berkas bersama: `server/store.mjs` (`commitArrangement`, `setSceneRanges`), `server/index.mjs` (satu impor,
  satu baris penerusan), `public/js/store.js` (`undoDelete` diekspor), `public/js/komponen.js` (Daftar scene dan pemilih
  scene HP), `public/js/scene-view.js` (kepala scene), `public/js/dialogs.js` (satu jenis dialog).

## 1. Tautan bagian dan scene

1. Satu bagian bertaut ke paling banyak satu scene lewat `section.fromSceneId`; satu scene bertaut ke paling banyak satu
   bagian. Bila dua bagian menunjuk scene yang sama, yang pertama (urutan lirik) yang dipakai; bagian berikutnya dianggap
   belum punya scene.
2. `fromSceneId` yang menunjuk scene yang tidak ada lagi dianggap kosong.
3. Tautan ikut `id` bagian, jadi ganti label atau teks tidak memutusnya.
4. Susun scene menulis `fromSceneId` juga saat lirik terkunci. `fromSceneId` tidak ikut sidik `lyrics.sha`
   (`lyricsFingerprint`: label dan teks baris), jadi `lockedAt`, `sha`, dan status "usang" versi lagu tidak berubah.
   Penulisan ini tidak lewat `PUT /music/lyrics`, yang tetap menolak lirik terkunci.
5. Scene tanpa bagian boleh ada (sisipan visual buatan Ay). Di Daftar scene ia bertanda "tanpa bagian lirik".

## 2. Rencana susunan (`planArrangement`, murni)

Masukan: `scenes`, `sections`, `busy(scene)`. Keluaran: `rows` dalam urutan akhir, `changeCount`, dan `fingerprint`.

Urutan akhir: scene tanpa bagian yang ada di atas scene bertaut pertama tetap di atas; lalu per bagian lirik, scene-nya
(lama atau baru) diikuti scene tanpa bagian yang tadinya menempel tepat di bawahnya.

| `action` | Kapan | Yang berubah saat diterapkan |
|---|---|---|
| `create` | bagian tanpa scene | scene baru: judul = label, `lyrics` = baris bagian dipisah baris baru, konsep, catatan, dan gaya kosong, satu panel kosong `Panel 1`; `fromSceneId` bagian diisi |
| `update` | scene bertaut dengan judul kosong atau "Scene baru", atau lirik yang berbeda dari baris bagian | judul jadi label; lirik disamakan (bisa dimatikan per scene) |
| `move` | scene bertaut yang pindah posisi tanpa perubahan isi | urutan saja |
| `keep` | sudah sesuai | tidak ada |
| `busy` | scene yang perlu `update` tapi punya job gambar atau klip aktif | tidak diubah isinya; tetap ikut urutan |
| `orphan` | scene tanpa bagian | tidak ada. `offerDelete: true` bila benar-benar kosong (tanpa gambar, klip, job, draf, prompt panel, konsep, lirik, catatan, gaya) |

- Baris `update` bisa sekaligus pindah (`moved: true`). `changeCount` = jumlah `create`, `update`, dan `move`.
- Lirik dibandingkan setelah tiap baris dirapikan (spasi tepi dibuang, baris kosong dilewati).
- Lirik bagian lebih dari 4.000 karakter (batas `scene.lyrics`) tidak ditulis ke scene; barisnya membawa
  `lyricsTooLong: true`. Tidak pernah dipotong diam-diam.
- Judul hanya diganti bila kosong atau "Scene baru". Rencana 3.2 meminta judul ikut label baru bila judul sama dengan
  label lama, tapi label lama tidak tersimpan di mana pun dan menyimpannya butuh isian baru (skema v10). Judul yang Ay
  ketik tidak pernah ditimpa.
- `fingerprint`: sha256 dari id, judul, lirik, sibuk, dan kosong tiap scene berurutan, serta id, label, `fromSceneId`, dan
  baris tiap bagian. Perubahan di luar itu (ketik prompt panel, gambar selesai di scene yang tidak sibuk) tidak membuat
  pratinjau usang.

## 3. Rute (awalan `/api/projects/<id>`)

### 3.1 `POST /scene-arrangement/preview`

Badan kosong. Jawaban:

```json
{
  "previewId": "sa_<16 hex>",
  "changeCount": 10,
  "rows": [
    { "action": "keep", "sceneId": "sc_…", "sectionId": "ls_…", "label": "Intro", "title": "Intro",
      "fromIndex": 0, "toIndex": 0, "moved": false, "titleChange": null, "lyricsChange": null,
      "lyricsTooLong": false, "images": 18, "clips": 0, "offerDelete": false },
    { "action": "create", "sceneId": null, "sectionId": "ls_…", "label": "Pre-Chorus", "title": "Pre-Chorus",
      "fromIndex": null, "toIndex": 2, "lyricsChange": { "from": "", "to": "…" }, "…": "…" }
  ]
}
```

`titleChange` dan `lyricsChange` berbentuk `{ from, to }` atau `null`. Lirik kosong: 400 "Lirik masih kosong.".
Pratinjau disimpan di memori server 10 menit dan sekali pakai.

### 3.2 `POST /scene-arrangement`

Badan `{ previewId, keepLyrics?: [sceneId] }`. `keepLyrics`: scene yang liriknya tidak
disamakan (SLQ4). Server tidak pernah menghapus scene di rute ini; scene kosong yang dicentang Ay dihapus layar lewat
alur hapus yang ada (keputusan 29, Urungkan 10 detik), sesudah susunan diterapkan.

- Pratinjau tidak dikenal, kedaluwarsa, milik proyek lain, atau `fingerprint` sekarang berbeda: 409
  `arrange-stale`, tidak ada yang berubah.
- Berhasil: `{ project, undoId, created: [sceneId] }`. Event `project` dan `music` dipancarkan sekali masing-masing.

### 3.3 `POST /scene-arrangement/undo`

Badan `{ undoId }`. Hanya susunan terakhir per proyek yang bisa diurungkan; `undoId` lain: 409 `undo-stale`.

- Urutan kembali seperti sebelum diterapkan. Scene yang tidak ada di urutan lama (scene baru yang dipertahankan, scene
  yang Ay tambah sesudahnya) ditaruh di bawah, urutannya tetap.
- Judul dan lirik scene lama dikembalikan hanya bila masih sama dengan yang ditulis susunan; yang sudah Ay sunting
  sesudahnya dibiarkan dan disebut di `edited`.
- Scene baru yang masih kosong dilepas dan tautan bagiannya kembali seperti semula. Scene baru yang sudah berisi
  (gambar, klip, job, prompt, konsep, catatan, gaya, draf) tetap ada dan tetap bertaut, disebut di `kept`.
- Jawaban `{ project, released: [sceneId], kept: [{ sceneId, title }], edited: [{ sceneId, title }] }`.
- shortcut: catatan urungkan dan pratinjau hanya di memori server; mati atau mulai ulang server menghapusnya. Cukup untuk
  satu sesi kerja; ditingkatkan bila Ay butuh urungkan lintas mulai ulang.

### 3.4 `PUT /music/tracks/<trackId>/ranges` (SL2)

Badan: peta `{ <sceneId>: { startMs, endMs } | null }`, minimal satu isian. `null` menghapus rentang scene itu.

- Aturan per rentang sama dengan `PUT .../ranges/<sceneId>`: bilangan bulat, `0 <= startMs < endMs <= durasi lagu`.
- Scene yang tidak ada: 400. Rentang dalam satu kiriman yang tumpang tindih: 400 dengan judul kedua scene. Bersentuhan
  (`endMs` = `startMs` berikutnya) boleh.
- Semua tersimpan atau tidak sama sekali. Scene yang tidak disebut tidak berubah. Event `music` sekali.
- Jawaban `{ ranges }`: seluruh `track.ranges` versi itu sesudah disimpan.
- `sectionSpans` dan `GET /scenes/<sid>/derived` membaca `track.ranges` yang sama, tanpa perubahan di `lyrics.mjs`.

## 4. Waktu yang ditampilkan (klien, `public/js/scene-lagu.js`)

Dihitung di klien dari `GET /music` dengan `estimateTimes` dari `public/js/musik.js` (murni, tanpa impor browser).
Server tidak menyimpan perkiraan apa pun (keputusan 41).

Urutan pilihan per scene:

1. `track.ranges[sceneId]` di lagu aktif: `kind: 'ditandai'`, tampil tanpa label.
2. Perkiraan bar bagian bertautnya, dikali `durasi lagu aktif / total perkiraan`, sehingga bagian terakhir berakhir di
   akhir lagu: `kind: 'perkiraan'`.
3. Belum ada lagu aktif: perkiraan bar apa adanya, `kind: 'perkiraan'`, `noTrack: true`.
4. Scene tanpa bagian dan tanpa rentang: tanpa waktu, ditulis "tanpa bagian lirik".

Format `m:ss - m:ss` (`formatSec`, dibulatkan ke detik). Daftar scene menulis "perkiraan" di belakang waktu perkiraan.
Rentang yang ditandai tidak pernah ditimpa perkiraan; ganti lagu aktif kembali ke perkiraan untuk lagu baru.

## 5. Layar (SL3)

- Daftar scene (860 px ke atas) dan pemilih scene (di bawahnya): tiap scene menampilkan waktunya. Bila ada bagian tanpa
  scene, lirik scene yang berbeda dari bagiannya, atau urutan yang berbeda dari lirik, muncul catatan dan tombol "Susun
  scene dari lirik". Tidak ada penyusunan diam-diam.
- Dialog pratinjau: satu baris per scene dalam urutan akhir dengan keterangan aksinya, lirik lama dan baru untuk lirik
  yang berubah (centang "Samakan lirik" per scene, bawaan nyala), dan centang hapus untuk scene kosong (bawaan mati).
  "Terapkan" mengirim `previewId`; 409 `arrange-stale` menghitung pratinjau ulang.
- Sesudah diterapkan: pesan dengan "Urungkan". Urungkan juga membatalkan hapus scene kosong yang belum terkirim.
- Kepala scene di tab Scene: label bagian, waktu, baris lirik bagian (baca saja), dan penyanyinya.

## 6. Belum termasuk

- Centang lip sync per karakter di langkah Waktu (MU9).
- Penjajaran otomatis (SL6, SL7).

## 7. Langkah 03 Waktu (SL4) dan peringatan klip (SLQ8)

Fungsi murni di `public/js/scene-lagu.js`, layar di `public/js/musik-view.js` (`WaktuStep`).

- Tanpa lagu aktif: "Menunggu lagu aktif" dan tautan ke langkah Lagu.
- Yang ditandai: bagian lirik yang bertaut ke scene yang ada (`timingUnits`, aturan bagian 1), urut lirik. Bagian tanpa
  scene disebut dengan tombol "Susun scene dari lirik".
- Model batas bersambung: Ay menandai awal tiap bagian; bagian berakhir di awal bagian berikutnya, bagian terakhir di
  akhir lagu. Jarak terkecil antarbatas 100 ms.
- Ketuk: tombol "Tandai awal <bagian>" atau tombol T di papan ketik (tidak saat mengetik di isian teks atau saat dialog
  terbuka) menandai bagian berikutnya yang belum ditandai di posisi putar. Ketukan yang tidak sesudah awal bagian
  sebelumnya ditolak dengan pesan. "Tandai di posisi putar" per bagian menandai ulang satu bagian; bagian sesudahnya
  yang jadi lebih awal dikosongkan.
- Geser: satu `input type=range` per bagian yang sudah ditandai (mouse, sentuh, tombol panah 0,1 detik), dijepit di
  antara batas tetangganya. "Putar <bagian>" memutar dari awal sampai akhir bagian itu lalu berhenti.
- Tanda belum terkirim sampai "Simpan waktu", yang mengirim satu `PUT .../ranges` (bagian 3.4) untuk semua bagian:
  rentang untuk yang lengkap, `null` untuk yang belum lengkap. Tanda yang belum disimpan bertahan selama aplikasi
  terbuka saat langkah ditinggalkan, per lagu dan per susunan scene; tidak bertahan bila halaman dimuat ulang.
- Perkiraan per bagian tampil sebagai pembanding dan tidak pernah mengubah yang ditandai.
- Kolom kiri langkah Waktu: "N dari M bagian tersimpan" di lagu aktif.
- SLQ8: dialog generate klip menulis "Waktu scene ini masih perkiraan (m:ss - m:ss). Klip tetap bisa dibuat; ..." untuk
  klip yang scene-nya belum punya rentang di lagu aktif. Bukan alasan klip dilewati.
