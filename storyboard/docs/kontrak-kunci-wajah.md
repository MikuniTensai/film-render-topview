# Kontrak Kunci Struktur Wajah

Ditulis Tia, 29 Nov 2026, atas permintaan Ay: "di pengaturan kuat dengan aturan tidak merubah struktur wajah,
pertahankan termasuk 3in1 sisi kanan kirinya". "3in1" adalah detail wajah Karakter yang Ay unggah (`faceImages`, mis.
`Afris_Face_MultiAngle_3in1.jpg`): satu lembar berisi wajah depan, profil kiri, dan profil kanan
(`kontrak-mention-wajah.md` bagian 1).

Skema proyek tidak naik versi. Isian baru opsional; proyek tanpa isian itu tetap sah.

## 1. Setelan proyek

| Isian `settings` | Nilai | Tanpa isian |
| --- | --- | --- |
| `faceLock` | `true` atau `false` | dianggap `true` |

- Bawaan dibaca saat dipakai (`faceLockOn` di `server/plan.mjs`, salinan di `public/js/aset.js`), jadi proyek lama
  langsung ikut menyala tanpa migrasi dan tanpa ditulis ulang.
- `PATCH settings` menerima isian ini. Nilai lain ditolak 400: `Isian "faceLock" harus true atau false.`
- Layar Pengaturan, bagian "Kunci struktur wajah": centang (peran `switch`) "Jangan ubah wajah karakter dari acuannya"
  dengan keterangan di bawahnya. Komponen dan simpan tertundanya sama dengan centang bar sinema.

## 2. Kapan paragrafnya masuk

`faceLockText(project, panel, mentions)` mengembalikan paragraf di bagian 3, atau `''`.

- Masuk bila setelannya menyala **dan** paling sedikit satu Karakter di `panel.assetIds` dikirim sebagai gambar acuan
  (ada di `mentions`): Topview untuk acuan yang `ready`, Codex untuk Karakter yang punya gambar.
- Tidak masuk untuk panel tanpa Karakter, Karakter yang hanya terkirim sebagai teks (belum punya gambar, belum
  terpasang, atau "kirim tanpa acuan"), dan panel yang acuannya hanya Prop atau Lokasi.
- Berlaku sama untuk Topview dan Codex, panel tunggal dan lembar storyboard (panel semu `sheetOf`), karena keduanya
  lewat `composePrompt`.
- Detail wajah tidak menjadi syarat. Kalimat 3-in-1 ditulis "when given", jadi tetap benar untuk Karakter yang hanya
  punya gambar utama.
- Klip video memakai paragraf turunan `videoFaceLockText` (bagian kalimat yang sama, ditambah "in every frame of the
  video, including head turns and fast motion"); aturannya di `kontrak-video.md` butir 10. Paragraf gambar di bagian 3
  tidak berubah.

## 3. Paragraf

Satu paragraf bahasa Inggris, 446 karakter (448 dengan pemisah `\n\n`):

```
Face lock, overriding any camera, pose, light or alternate-take direction: every referenced character keeps the exact face structure of their reference images. Do not change skull or jaw shape, eyes, nose, lips, brows, ears, hairline, proportions, skin tone or age. The face matches the references from every angle; the left and right profiles of a 3-in-1 face sheet, when given, set the side view. Expressions may change, face structure may not.
```

- Tanpa nama dan tanpa token `<<@…>>`, supaya token Topview tetap satu per acuan.
- "Expressions may change": arahan varian "Blocking, pose, dan ekspresi baru" dan beberapa varian lain meminta ekspresi
  lain. Ekspresi bukan struktur wajah, jadi tidak dilarang.

## 4. Letak di prompt

Paragraf terakhir, sesudah gaya visual dan deskripsi aset Style:

```
[Codex: daftar acuan bernama]
<prompt panel atau prompt grid lembar>
<kalimat bar sinema, panel tunggal>
<paragraf aset>
<gaya visual>
<deskripsi aset Style>
<paragraf kunci wajah>
```

Alasan:

- Arahan varian (`variantPrompt` di `server/store.mjs`) ditaruh paling depan dan menyuruh model mengikuti arahannya bila
  bertentangan dengan catatan shot di bawahnya. Paragraf kunci wajah ada sesudah semua itu dan menyebut dirinya menang
  atas arahan kamera, pose, cahaya, dan alternate take, jadi ia yang terakhir dibaca model dan tidak tertimpa.
- `variantPrompt` hanya menambah awalan, dan `nextVariant` memotong awalan itu untuk membuat varian berikutnya. Paragraf
  di akhir tidak ikut terpotong, jadi varian 1 sampai 12 membawa paragraf yang sama persis tanpa mengubah `store.mjs`.
- Gaya visual proyek atau scene (mis. gaya ilustrasi) datang sebelum aturan ini, jadi aturan tetap berlaku atasnya.

## 5. Batas dan lampiran

- Topview: paragraf ikut dihitung di batas 4000 karakter per pesanan dan per varian. Prompt yang lewat batas tetap
  ditahan; pesannya ditambah `Aturan kunci wajah menyumbang 448 karakter; sakelarnya ada di Pengaturan.` (sesudah
  kalimat bar sinema bila ada). Pesan batas varian (`variantPromptProblem`) tidak berubah.
- Codex: paragraf hanya teks. Aturan lampiran (batas 5, gambar utama lebih dulu, detail wajah bergilir, pola lembar
  hanya di tempat kosong) tidak berubah, dan menyalakan atau mematikan setelan tidak mengubah `inputs` maupun
  `droppedFaces`.
- Kalimat lama tetap ada: "Keep the face, hair, body and outfit ... consistent" di instruksi Codex dan kalimat wajah di
  kepala lembar (`sheetPanel`). Paragraf ini menambah, tidak menggantikan.

## 6. Pratinjau

- "Lihat prompt akhir" di panel memakai `finalPrompt`/`panelFinalPrompt` (`public/js/aset.js`) yang menyisipkan
  paragraf yang sama di tempat yang sama. Hasilnya membawa `faceLock` (paragraf yang terkirim atau `''`) untuk pesan
  batas `promptLimitText`.
- Dialog Generate menampilkan prompt dari rencana server, jadi paragrafnya sama dengan yang dikirim.

## 7. Bukti dan yang belum

- `test/kunci-wajah.test.mjs`: kalimat server = klien; bawaan untuk proyek lama; menyala, mati, panel tanpa Karakter,
  Karakter tanpa acuan, acuan hanya Prop; Topview panel Chorus 5 member (10 input) dan Codex Intro 5 member; batas 4000
  dengan pesan sumbangan aturan, layar = server, `POST generate` 400 tanpa submit; lampiran Codex tidak berubah; lembar
  Topview dan Codex serta varian 1 sampai 12.
- `test/busana-snapshot.test.mjs` mematikan `faceLock` di proyeknya, seperti `cinemaBars`, supaya tolok ukur rencana v7
  tetap sama persis.
- Belum terbukti: seberapa patuh Seedream, GPT Image 2, atau image_gen pada paragraf ini. Itu hanya terlihat dari
  generate asli yang dilakukan Ay.
