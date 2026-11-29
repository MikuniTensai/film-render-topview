# Laporan e2e NiteMovie (storyboard), 28 November 2026

Penguji: Vinka. Diminta Ay lewat Nisa (`/nisa-e2e`). Framework: e2e 0.25.0, @e2e-dev/web 0.17.0, Chromium headless 159.0.8154.6.

Yang dinilai:

| Run | Folder aplikasi | Node server | Repo |
| --- | --- | --- | --- |
| Utama | snapshot paket build 2026-11-28 15:51 (`scratchpad\snapshot-nitemovie-1551`) | v24.22.3 bawaan paket (`node\node.exe`) | snapshot, bukan repo git |
| Kedua | repo `storyboard\` sesudah Tia selesai 16:48 | v26.13.1 (Node PC, repo tidak membawa `node\`) | branch `main`, sha `68c4181` ditambah perubahan belum di-commit |

Bukti lengkap (perintah, exit code, ekor output): `C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-28-vinka-e2e-nitemovie.md`.

## 1. Putusan

**ADA BUG**: suite deterministik lulus 18/18 (smoke) dan 21/21 (smoke + rilis tanpa agen) di snapshot dan di repo, tiga bug terbukti oleh repro test `bugbash` yang gagal dengan `ASSERTION_FAILED`; skenario berlangkah agen dan bug bash `e2e explore` **TERBLOKIR** karena jatah ChatGPT habis (`MODEL_PROVIDER_FAILED: The usage limit has been reached`, exit 3, 0 token), jadi charter dijalankan manual dengan skrip probe deterministik.

Pembaruan putaran 3 (repo sesudah perbaikan Tia, installer 19:21:29): B1 **diperbaiki dan terbukti di jalur browser** (repro lulus 4 dari 4 run, sekarang tes regresi smoke); B2 dan B3 masih gagal. Smoke 24/24, rilis tanpa agen 27/27 di repo. Rincian di bagian 14.

**Putusan terkini, putaran 8 (repo, pilih frame per sub dari varian lembar, 29 Nov 2026): ADA BUG (rendah), fitur utama LULUS.** 16 tes baru (14 smoke, 2 rilis) dan 1 repro. Smoke 101/101 dan rilis tanpa agen 111/111, dua kali berturut, 0 token. Delapan mutan di salinan scratchpad, delapan tertangkap. Bug B5: fokus keyboard jatuh ke `<body>` sesudah sel dipilih, repro `bugbash` gagal 3 dari 3. Rincian di bagian 20.

Putusan putaran 7b (repo, aturan pola baru dan perbaikan B4 oleh Tia putaran 9): LULUS, tanpa bug terbuka. B4 diperbaiki dan sekarang tes regresi smoke. Pola grid tidak lagi menggeser detail wajah. Smoke 87/87 dan rilis tanpa agen 95/95, dua kali berturut, 0 token; bug bash 0 tes. Ke kode sebelum putaran 9, 7 dari 9 tes yang disesuaikan gagal. Rincian di bagian 19.

Putusan putaran 7 (repo, varian berarahan dan pola grid lembar Codex, 29 Nov 2026): ADA BUG (rendah), fitur utama LULUS. 11 tes baru (10 smoke, 1 rilis) dan 2 tes lama disesuaikan. Smoke 84/84 dan rilis tanpa agen 92/92, dua kali berturut, 0 token. Ke kode sebelum patch Tia 10 dari 10 skenario baru gagal. Bug B4: dialog lembar Codex menghitung pola sebagai gambar aset ("2 gambar acuan dari 1 aset"), repro `bugbash` gagal 3 dari 3. Pesan tahan Topview hanya terverifikasi lewat tes node. Rincian di bagian 18.

**Putusan terkini, putaran 6 (repo, perbaikan Tia 29 Nov 2026 01:13): LULUS untuk kedua perbaikan, tanpa bug baru.** "Lihat prompt akhir" di panel tanpa aset dan isian tinggi-berat yang hanya menerima digit. 15 tes baru (13 smoke, 2 rilis). Di repo smoke 74/74 dan rilis tanpa agen 81/81, dua kali berturut, 0 token; bug bash 0 tes. Ke salinan sebelum perbaikan 14 dari 15 tes baru gagal; yang lulus adalah tes "060", yang perilakunya memang sama sebelum dan sesudah. Langkah agen tetap **BELUM TERVERIFIKASI**. Rincian di bagian 17.

Putusan putaran 5 (repo, installer 2026-11-28 22:29:42): LULUS untuk cakupan deterministik keempat fitur baru, tanpa bug baru. 36 tes smoke baru (hapus versi 8, varian lembar 10, bar sinema 10, tinggi-berat 8). Di repo smoke 61/61 dan rilis tanpa agen 66/66, tiga kali berturut, 0 flaky, 0 token; bug bash 0 tes. Ke snapshot 16:48 yang belum punya fitur ini 32 dari 36 tes baru gagal (4 sisanya tes "tidak tampil" yang wajar lulus), dan penjaga render basi varian gagal 3 dari 3 di mutan tanpa perbaikan Tia. Generate sungguhan, langkah agen (jatah ChatGPT masih habis, dicek 22:57), dan jendela NiteMovie tetap **BELUM TERVERIFIKASI**. Rincian di bagian 16.

Putusan putaran 4 (repo, installer 2026-11-28 19:41:56): LULUS untuk cakupan deterministik. Ketiga bug (B1, B2, B3) diperbaiki Tia dan terbukti oleh repronya sendiri (B2 dan B3 masing-masing 3 dari 3 run, B1 4 dari 4), ketiganya sekarang tes regresi, ditambah tes baru dialog hapus proyek di 360 px. Di repo smoke 25/25 dan rilis tanpa agen 30/30, dua kali berturut, 0 flaky, 0 token. Tidak ada lagi tes bertag `bugbash`. Yang masih **BELUM TERVERIFIKASI**: semua langkah agen dan explorer (jatah ChatGPT), jendela NiteMovie, serta generate sungguhan (bagian 12). Rincian di bagian 15.

## 2. Bug terkonfirmasi (paling parah dulu)

Ketiganya gagal sama di snapshot dan di repo, di server segar (`npm run bugbash`, exit 1, 3 gagal, 0 lulus). Sesudah perbaikan Tia, B1 lulus di repo (bagian 14), lalu B2 dan B3 lulus di putaran 4 (bagian 15).

| Bug | Status terkini (repo, 19:41:56) | Tes regresi |
| --- | --- | --- |
| B1 ketikan hilang saat muat ulang | DIPERBAIKI, jalur browser | `tests\smoke\ketikan-tersimpan-saat-muat-ulang.e2e.ts` |
| B2 menu proyek meluap di 360 px | DIPERBAIKI | `tests\rilis\menu-proyek-sempit.e2e.ts` (tes 1) |
| B2b dialog hapus proyek: tombol Tutup terdorong keluar (ditemukan Tia saat memperbaiki B2) | DIPERBAIKI | `tests\rilis\menu-proyek-sempit.e2e.ts` (tes 2) |
| B3 judul bawaan "Panel 4" untuk panel 02 | DIPERBAIKI (tambah panel, `items`, `panel-plan`) | `tests\smoke\judul-panel-bawaan.e2e.ts` |

### B1. Ketikan terakhir hilang bila halaman dimuat ulang dalam 0,5 detik (sedang, DIPERBAIKI di repo untuk jalur browser)

- Dampak: judul panel, Prompt visual, isian scene, atau Gaya visual yang baru diketik hilang tanpa peringatan bila halaman dimuat ulang (atau, menurut kode, jendela ditutup) sebelum jeda simpan 500 ms habis. Status di topbar tidak sempat memberi tanda.
- Langkah: buka panel, ketik judul baru, langsung muat ulang.
- Harapan: judul baru tetap ada. Kenyataan: judul kembali ke nilai lama.
- Repro semula: `storyboard\e2e\tests\bugbash\ketikan-hilang-saat-muat-ulang.e2e.ts`
  `ASSERTION_FAILED ... expected: value "Judul baru sebelum muat ulang" observed: value "Judul awal"`.
  Sejak putaran 3 dipindah (rename, isi tes sama, tag `bugbash` diganti `smoke`) menjadi tes regresi
  `storyboard\e2e\tests\smoke\ketikan-tersimpan-saat-muat-ulang.e2e.ts`.
- Kontrol: tes smoke `judul dan Prompt visual panel bertahan sesudah muat ulang` (menunggu sampai server menyimpan, lalu muat ulang) lulus, jadi penyebabnya jeda simpan, bukan simpan yang rusak.
- Penyebab (dibaca dari kode): `public/js/store.js` `SAVE_DELAY = 500` dan `queueSave`; tidak ada `pagehide`, `beforeunload`, atau `visibilitychange` di `public/js` (grep kosong), jadi patch yang tertunda tidak dikirim saat halaman ditinggalkan.
- Belum terverifikasi: perilaku saat jendela NiteMovie (Tauri) ditutup. Yang diuji hanya muat ulang di Chromium.
- Trace: `.e2e\vinka\bugbash\verify-akhir\results\` (snapshot) dan `.e2e\vinka\repo-bugbash\results\` (repo).

### B2. Menu proyek bisa digeser ke samping di layar sempit bila judul proyek berisi kata panjang (rendah, DIPERBAIKI di repo putaran 4)

- Dampak: di lebar 360 dan 390 px seluruh menu proyek melebar sampai 1113 px dan halaman bergeser ke samping. Hanya terjadi dengan judul berisi kata tanpa spasi yang panjang (uji: `Proyek` + `Panjang` x16, 118 karakter).
- Harapan: lebar halaman tidak melebihi layar. Kenyataan: `halaman 1113 px, layar 360 px`.
- Repro semula: `storyboard\e2e\tests\bugbash\menu-proyek-meluap-di-hp.e2e.ts` (`ASSERTION_FAILED: halaman 1113 px, layar 360 px`). Sejak putaran 4 dipindah menjadi `storyboard\e2e\tests\rilis\menu-proyek-sempit.e2e.ts`.
- Perbaikan Tia: `overflow-wrap: anywhere` di `.project-title` (`public/css/proyek.css:88`), bukan di `.project-list` seperti dugaan saya.
- Kontrol di server segar tanpa judul panjang: `{"page":360,"screen":360}`; sesudah satu proyek berjudul panjang dibuat: `{"page":1113,"screen":360}` (skrip `scratchpad\vinka-e2e\kontrol-menu.mjs`).
- Dugaan penyebab (belum diuji perbaikannya): `.project-list { display: grid; }` di `public/css/proyek.css:13` tanpa kolom `minmax(0, 1fr)`, sehingga lebar minimum kolom mengikuti kata terpanjang walau `.project-title` sudah `overflow-wrap: break-word`.
- Tangkapan layar: `.e2e\vinka\bugbash\manual\w360-menu.png`, `w390-menu.png`.

### B3. Panel utama baru sesudah sub adegan diberi judul yang tidak sesuai nomornya (rendah, DIPERBAIKI di repo putaran 4)

- Dampak: induk 01 dengan dua sub, lalu "Tambah panel": Daftar scene menampilkan nomor 02 tetapi judulnya "Panel 4". Membingungkan saat membaca dialog Generate, Galeri, dan lembar.
- Repro semula: `storyboard\e2e\tests\bugbash\judul-panel-baru-sesudah-sub.e2e.ts`
  `ASSERTION_FAILED ... expected: value "Panel 2" observed: value "Panel 4"`. Sejak putaran 4 dipindah menjadi
  `storyboard\e2e\tests\smoke\judul-panel-bawaan.e2e.ts`. Ay meminta perbaikannya, jadi harapan "judul = nomor panel" sekarang keputusan Ay.
- Penyebab (dibaca dari kode): `server/store.mjs:607` (`addPanel`) dan `:656` (`newPanelFromItem`) memakai `Panel ${scene.panels.length + 1}`, dan `scene.panels` berisi sub adegan.
- Catatan: harapan "judul = nomor panel" disimpulkan dari pola judul bawaan sebelum ada sub adegan. Kontrak `docs/kontrak-sub-adegan.md` bagian 2 hanya mengatur judul sub (`Sub <n>`). Bila Ay menganggap ini disengaja, tes ini dipindah keluar `tests/bugbash/`.

## 3. Risiko production yang tidak bisa dibuktikan di lokal

- Batas pemakaian Claude dan Codex yang macet sampai batas waktu (titik sakit d): tidak bisa diuji karena brief melarang tiruan Claude atau Codex yang bisa dieksekusi. **BELUM TERVERIFIKASI** di e2e. Repo punya tes unit dengan tiruan (`test/fake-claude.mjs`, `test/fake-codex.mjs`) yang tidak saya jalankan.
- Generate sungguhan (Topview dan Codex), potong lembar hasil generate, Tandai sampai hasil, dan aturan baru Tia "sub yang gambar aktifnya potongan dipindah ke potongan lembar terbaru" (`moved`): tidak tersentuh, karena seed tidak berisi lembar hasil generate dan generate tidak mungkin di lab ini.
- Pesan "Hubungkan Topview" saat server tidak terjangkau berbunyi `Tidak bisa memulai login Topview: fetch failed`. Di lab ini penyebabnya disengaja (MCP diarahkan ke `127.0.0.1:9`), tetapi Ay akan melihat kalimat mentah yang sama saat internet putus. Usul: terjemahkan menjadi pesan yang menyebut koneksi.
- Jendela NiteMovie (Tauri/WebKitGTK atau WebView2) tidak diuji; semua run memakai Chromium.

## 4. Temuan ditolak dan peringatan

Ditolak:

| Temuan | Alasan |
| --- | --- |
| Generate panel Topview gagal "Topview belum terhubung" | Lingkungan: Topview sengaja tidak terhubung. Pesannya jelas dan dijaga tes smoke. |
| Generate panel Codex dilewati "Codex CLI tidak ditemukan" | Lingkungan: Codex sengaja tidak ada. Pesannya jelas dan dijaga tes smoke. |
| Claude "tidak ditemukan di komputer ini" | Lingkungan: Claude Code sengaja tidak ada. Dijaga tes smoke. |
| Nomor Galeri `01.1.4` sedangkan Daftar scene `01.4` untuk panel yang sama | Disengaja: `public/js/strip.js` `stripSlots` (nomor scene lalu kode panel) dan `docs/kontrak-sub-adegan.md` bagian 7. Tetap usul dipertimbangkan Uci karena dua penomoran untuk satu panel. |
| Tombol "Panel 01.3" dan seterusnya melewati tepi layar 390 px | Disengaja: `.panel-switch { overflow-x: auto }` (`public/css/scene.css:44`), baris itu bisa digeser sendiri; `scrollWidth` halaman tetap 390. |
| Teks HTML di judul panel (`<b>x</b> <img ...>`) | Bukan bug: tampil sebagai teks, `0` elemen `<b>` terbentuk. |
| Sub ke-10 | Bukan bug: ditolak 400 dengan pesan "Satu panel paling banyak punya 9 sub adegan ...". |
| Prompt lebih dari 3500 karakter tidak tersimpan | Disengaja: `mention-view.js` menolak masukan di atas batas dan menampilkan penghitung merah. Peringatan: tempelan yang terlalu panjang tidak masuk sama sekali tanpa kalimat penjelasan. |

Peringatan dan usulan (bukan bug, tidak ada kontrak yang dilanggar):

- Titik sakit (a) Gaya visual: layar sudah menyebut penggantian secara umum (Pengaturan: "Scene yang punya gaya khusus memakai gaya itu sebagai pengganti"; isian scene: "Kosongkan untuk memakai gaya default di Pengaturan"), dan "Lihat prompt akhir" di panel bergaya khusus memakai gaya scene, bukan gaya proyek (dijaga tes smoke). Yang belum ada: Pengaturan tidak menyebut scene mana yang menggantikan gaya proyek. Dari kode: dialog "Tulis isi scene dengan Claude" mencentang "Gaya visual khusus scene ini" secara bawaan (`public/js/claude-view.js:30`, `DEFAULT_FIELDS = ['concept', 'note', 'styleOverride']`), jadi gaya khusus bisa terisi tanpa Ay sadari. Kemungkinan besar ini asal titik sakit (a). Usul untuk Uci dan Tia: daftar scene bergaya khusus di bawah Gaya visual default, dan centang bawaan tanpa gaya khusus.
- Titik sakit (b) menghapus lembar saja: bisa, lewat klik gambar, "Hapus", lalu "Hapus gambar" (dijaga tes smoke), tetapi tidak ada tombol hapus di deretan versi dan tidak ada Urungkan untuk hapus versi gambar, di snapshot maupun repo (`deleteImage` di `public/js/store.js` langsung DELETE). Brief menyebut "hapus versi lalu Urungkan"; fitur itu tidak ada, jadi tidak diuji.
- Titik sakit (c): sudah dijawab tombol "Perbarui lembar dari gambar sub" (dijaga 4 tes smoke). Lembar induk tidak memberi tanda bahwa gambar sub sudah berganti sejak lembar disusun.
- Pilihan panel kembali ke panel pertama sesudah muat ulang (probe: memilih "Panel bergambar", sesudah muat ulang terbuka "Pembuka empat shot"). Pilihan disimpan di memori saja.
- Aset bernama kembar (dua "Rani") tampil identik di daftar sebutan @ dan di "Aset di panel ini". Token tetap benar (`toStored` berbasis rentang), tetapi Ay tidak bisa membedakannya.

## 5. Hasil tes yang ada (Tahap 3)

| Run | Perintah (ringkas) | Exit | Lulus | Gagal | Flaky | Token |
| --- | --- | --- | --- | --- | --- | --- |
| Contoh bawaan init, snapshot | `e2e run tests/example.e2e.ts --target desktop` | 0 | 1 | 0 | 0 | 0 |
| Smoke resmi, snapshot | `e2e run --tag smoke --target desktop --reporter json --output .e2e/vinka/run` | 0 | 18 | 0 | 0 | 0 |
| Smoke ulang 2, 3, 4, snapshot | sama, output `run-ulang-<n>` | 0, 0, 0 | 18, 18, 18 | 0 | 0 | 0 |
| Rilis tanpa agen, snapshot | `npm run rilis:tanpa-agen` | 0 | 21 | 0 | 0 | 0 |
| Rilis dengan agen, snapshot | `e2e run --tag rilis --target hp` | 3 | 0 | 3 (`MODEL_PROVIDER_FAILED`) | 0 | 0 |
| Cek jatah kedua (16:54) | `e2e run tests/rilis/alur-hp.e2e.ts:54 --target desktop` | 3 | 0 | 1 (`MODEL_PROVIDER_FAILED`) | 0 | 0 |
| Bug bash repro, snapshot | `npm run bugbash` | 1 | 0 | 3 (`ASSERTION_FAILED`) | 0 | 0 |
| Smoke, repo | `npm run smoke` | 0 | 18 | 0 | 0 | 0 |
| Rilis tanpa agen, repo | `npm run rilis:tanpa-agen` | 0 | 21 | 0 | 0 | 0 |
| Bug bash repro, repo | `npm run bugbash` | 1 | 0 | 3 (`ASSERTION_FAILED`) | 0 | 0 |

Flaky: 0 dari 4 run smoke berturut di snapshot (72 dari 72 lulus).

### Selisih snapshot dan repo, per tes

Tidak ada selisih hasil. Ke-18 tes smoke, 3 tes rilis tanpa agen, dan 3 repro bug bash memberi status yang sama di keduanya. Alasannya per area:

- `lembar-sub.e2e.ts` (4 tes): pesan berhasil di repo bisa ditambah "Gambar aktif N sub adegan dipindah ke yang terbaru." (`pohon.js` `subSheetNotice`, field `moved`). Tes memakai pencocokan sebagian ("Lembar Panel 01 diperbarui dari gambar 2 sub adegan."), dan sub di seed memakai gambar biasa, bukan potongan lembar, jadi `moved` 0. Akibatnya jalur baru Tia (`moved` > 0) tidak teruji oleh suite ini.
- Keterangan centang lembar (`SheetToggle`) dan ringkasan lembar di dialog Generate berubah teks di repo; tidak ada tes yang menegaskan teks itu, jadi tidak ada selisih.
- Susunan lembar Codex baru: tidak tersentuh (generate tidak mungkin di lab).
- Perbedaan Node (v24.22.3 di snapshot, v26.13.1 di repo) tidak mengubah hasil.

## 6. Biaya

| Run | Token | Panggilan model | Durasi |
| --- | --- | --- | --- |
| Semua run deterministik (smoke, rilis tanpa agen, bug bash repro) | 0 | 0 | 5,0 sampai 6,9 detik per run (`durationMs`), 6,3 sampai 9,5 detik wall |
| Rilis dengan agen (3 tes, gagal di penyedia) | 0 (`run.usage.modelTokens = 0`) | 0 tercatat per langkah | 205,86 detik |
| Explore cek jatah (charter gaya, `--max-steps 1`) | 0 | 1 (gagal) | 68,16 detik |
| Cek jatah kedua (1 tes agen) | tidak dicatat terpisah, langkah gagal di penyedia | 1 langkah | 69,40 detik |

Jatah ChatGPT Ay tidak terpakai oleh run ini (semua panggilan ditolak penyedia). Penyebab habisnya jatah tidak diketahui dari sini.

## 7. Bug bash: charter dan cara menjalankannya

Charter (7, satu proyek seed per charter, `.e2e\vinka\bugbash\charters.txt`): `hp390`, `hp360`, `keyboard`, `muat-ulang`, `ekstrem`, `gaya`, `lembar`.

Status: `e2e explore` **TERBLOKIR** (exit 3). Sebagai ganti saya menjalankan charter dengan skrip Playwright deterministik `scratchpad\vinka-e2e\probe.mjs` ke server uji yang sama (21,5 detik), hasil di `.e2e\vinka\bugbash\manual\probe.json` dan tangkapan layarnya. Yang dicek: luapan horizontal dan target sentuh di 390 dan 360 px (menu, Scene, Galeri, Aset, Pengaturan, dialog Generate, proyek ekstrem), urutan Tab dan cincin fokus (70 langkah Tab), dialog gambar dibuka Enter dan ditutup Escape, muat ulang langsung sesudah mengetik, sub ke-10, prompt di atas batas, teks HTML. Temuan dari probe dan dari membaca kode diperlakukan sama: baru disebut bug sesudah repro test gagal dengan `ASSERTION_FAILED`.

Hasil keyboard: semua 70 perhentian Tab punya cincin fokus kecuali satu perhentian di `body` (fokus keluar dokumen), tidak ada perhentian ke elemen tak terlihat, dialog gambar terbuka dengan Enter dan tertutup dengan Escape.

Target sentuh di bawah 44 px yang tercatat probe: radio dan checkbox 18 x 18 px (pilihan survei, centang lembar), dan input 1 x 1 px tersembunyi di tab Aset (input berkas). Label pembungkusnya biasanya memperluas area klik; belum diukur, jadi BELUM TERVERIFIKASI.

Untuk menjalankan explorer saat jatah pulih (perintah lengkap di bagian 8): server dinyalakan sekali dengan `NITEMOVIE_E2E_BUGBASH=1`, id proyek di `charters.txt` diganti id dari `GET /api/projects` (id baru tiap seed), lalu tiap charter dijalankan dengan `--config e2e.bugbash.config.ts`, paling banyak 4 bersamaan.

## 8. Perintah yang dijalankan

Semua dari `storyboard\e2e\`, dengan `E2E_TELEMETRY_DISABLED=1` (skrip npm memasangnya lewat `scripts/e2e.mjs`).

```bash
# Tahap 2
npx e2e init --yes --gateway chatgpt
npm install
npx e2e models openai
npx e2e run tests/example.e2e.ts --target desktop

# Tahap 3, ke snapshot
export NITEMOVIE_APP_DIR="C:/Users/MOCHAM~1/AppData/Local/Temp/claude/3bc10d5ac4936db1/014c3158-a618-4111-ad6c-494a6f58f477/scratchpad/snapshot-nitemovie-1551"
npx e2e run --tag smoke --target desktop --reporter json --output .e2e/vinka/run > .e2e/vinka/run.json
npx e2e run --tag rilis --target hp --output .e2e/vinka/rilis-1
npm run rilis:tanpa-agen -- --reporter json --output .e2e/vinka/rilis-tanpa-agen
npm run bugbash -- --reporter json --output .e2e/vinka/bugbash/verify-akhir

# Bug bash (server bersama, satu proyek per charter)
NITEMOVIE_E2E_BUGBASH=1 <node aplikasi> scripts/launch.mjs        # di latar belakang
NITEMOVIE_E2E_REUSE=1 npx e2e explore "<charter gaya>" --config e2e.bugbash.config.ts --target desktop --agent skeptis --output .e2e/vinka/bugbash/probe-gaya --max-steps 1 --timeout 180000
node <scratchpad>/vinka-e2e/probe.mjs <storyboard>/e2e/.e2e/vinka/bugbash/manual

# Run kedua, ke repo (NITEMOVIE_APP_DIR tidak diisi)
npm run smoke -- --reporter json --output .e2e/vinka/repo-smoke
npm run rilis:tanpa-agen -- --reporter json --output .e2e/vinka/repo-rilis-tanpa-agen
npm run bugbash -- --reporter json --output .e2e/vinka/repo-bugbash
```

## 9. Skenario rutin

Lama jalan diukur di PC ini (16 inti), server menyala sendiri dengan data seed segar; wall termasuk start server sekitar 0,7 detik.

| Skenario | Yang dijaga | Kapan | Perintah | Lama terukur |
| --- | --- | --- | --- | --- |
| Smoke (74 tes sejak putaran 6, tanpa model; tambahan putaran 6 di bagian 17) | Menu proyek, buat proyek dari survei, nomor pohon 01/01.1/01.2/02, judul bawaan panel utama sesudah sub (regresi B3), isian bertahan sesudah muat ulang (juga ketikan yang langsung diikuti muat ulang, regresi B1), sebutan @ aset, gaya khusus scene di prompt akhir, pilih dan hapus versi, Perbarui lembar dari gambar sub (tampil, versi baru aktif, tanpa versi baru bila tidak berubah, tombol nonaktif), aturan potongan lembar terbaru (bagian 13), profil Claude Code, jalur gagal Codex/Claude/Topview. Sejak putaran 5 juga: tombol Hapus versi ini (dialog, Batal, hapus, mati saat sibuk dan saat Tandai, tidak tampil saat hasil Tandai menunggu, lembar ber-sub), varian lembar (pilihan 1 sampai 12, hitung ulang, penjaga render basi, tampilan kelompok, Pakai lembar ini, Hapus varian lain, batas rute), bar sinema (Pengaturan, bertahan sesudah muat ulang, kalimat prompt per rasio, piksel potongan, JPEG), tinggi-berat (simpan, batas, non-Karakter, rute, prompt) | Sesudah tiap perubahan kode | `npm run smoke` | 18 tes: 6,3 sampai 9,5 detik wall. 23 tes: 8,9 sampai 9,0 detik wall (snapshot 16:48). 24 tes: 9,2 detik wall (repo). 25 tes: 9,4 sampai 9,6 detik wall, 7852 sampai 8014 ms run (repo, 2 run). 61 tes: 14,3 sampai 17,1 detik wall, 12,65 sampai 15,48 detik run (repo, 3 run). 74 tes: 23 sampai 23,1 detik wall, 21,24 sampai 21,45 detik run (repo, 2 run) |
| Rilis tanpa agen (81 tes sejak putaran 6) | Smoke ditambah "Lihat prompt akhir" dibuka dengan keyboard (putaran 6), tidak ada luapan horizontal di 6 tab proyek pada 390 dan 360 px, menu proyek dan dialog hapus proyek dengan judul kata panjang di 360 px (regresi B2), pilih sub dari deretan tombol Panel di HP | Sebelum build installer | `npm run rilis:tanpa-agen` | 21 tes: 6,7 sampai 6,9 detik wall. 26 tes: 9,4 detik (snapshot 16:48). 27 tes: 9,8 detik (repo). 30 tes: 10,1 sampai 10,2 detik wall, 8427 sampai 8582 ms run (repo, 2 run). 66 tes: 14,8 sampai 17,0 detik wall, 13,08 sampai 15,37 detik run (repo, 3 run). 81 tes: 24 detik wall, 22,06 sampai 22,33 detik run (repo, 2 run) |
| Rilis lengkap (69 tes, 3 berlangkah agen ChatGPT) | Rilis tanpa agen ditambah alur pengguna baru di 390 px, Perbarui lembar dari layar HP, Galeri | Sebelum build installer, bila jatah ChatGPT ada | `npm run rilis` | BELUM TERUKUR: langkah agen ditolak penyedia (205,86 detik habis untuk menunggu penolakan) |
| Repro bug bash (0 tes sejak putaran 4) | Wadah repro bug baru dari bug bash berikutnya; repro gagal sampai bugnya diperbaiki, lalu tag `bugbash` dilepas dan tes jadi regresi. Dengan nol tes, skrip memakai `--pass-with-no-tests` dan keluar 0 ("no tests executed"); tanpa flag itu e2e keluar 2 `NO_TESTS` (galat konfigurasi) | Sesudah Tia memperbaiki bug hasil bug bash | `npm run bugbash` | 3 tes: 8,2 sampai 12,3 detik wall. 2 tes: 7,9 sampai 9,1 detik. 0 tes: 1,4 detik wall |
| Bug bash explorer (7 charter) | Layar 390 dan 360 px, keyboard saja, muat ulang, input ekstrem, gaya visual, lembar | Sesudah fitur besar | Lihat bagian 7 dan 8 | BELUM TERUKUR (terblokir jatah) |
| Ke paket build | Sama dengan smoke atau rilis, ke isi paket | Sebelum installer dibagikan | `NITEMOVIE_APP_DIR=<folder aplikasi-node> npm run smoke` | Tidak dijalankan (Nisa meminta run dari repo saja) |

Catatan pakai: jangan jalankan saat ada server lain di 4417 (run berhenti dengan `APP_ALREADY_RUNNING`, sengaja, supaya data lama tidak terpakai). Port 4317 milik NiteMovie tidak pernah dipakai; `launch.mjs` menolak bila port diisi 4317.

## 10. Isolasi server uji

Disetel `scripts/launch.mjs` per run, tanpa mengubah kode aplikasi: port 4417, `STORYBOARD_DATA_DIR`, `USERPROFILE`, `HOME`, dan `CODEX_HOME` ke folder baru `storyboard\e2e\.tmp\run-<waktu>-<pid>\`, home palsu berisi folder kosong `.claude`, `.claude-uji-a`, `.claude-uji-b`, `STORYBOARD_MCP_URL=http://127.0.0.1:9`, `STORYBOARD_CLAUDE_BIN` dan `STORYBOARD_CODEX_BIN` ke path yang tidak ada, `CLAUDE_CONFIG_DIR` dihapus. Bukti dari server: `GET /api/claude/profile` = `{"profiles":[".claude",".claude-uji-a",".claude-uji-b"],"selected":null,"inherited":".claude"}`, `GET /api/claude/status` = `not-installed`, `GET /api/topview/status` = `{"connected":false}`.

Bacaan home di kode (dibaca, bukan diuji satu per satu):

- `server/claude-profile.mjs`: `fs.readdirSync(os.homedir())` untuk daftar profil (nama folder saja), `path.join(os.homedir(), id)` sebagai `CLAUDE_CONFIG_DIR` proses anak, dan `process.env.CLAUDE_CONFIG_DIR` untuk profil warisan.
- `server/claude-runner.mjs`: `resolveBin` memakai `STORYBOARD_CLAUDE_BIN`, lalu PATH (berkas bernama `claude`), lalu `~/.local/bin/claude`. Variabel yang diisi tetapi salah tidak jatuh ke PATH, jadi `claude` tidak pernah dijalankan.
- `server/codex-runner.mjs`: pola yang sama untuk `codex` (`~/.local/bin/codex`), `CODEX_HOME` bawaan `~/.codex`; `codex login status` hanya dijalankan bila biner ditemukan.
- Di Windows `os.homedir()` membaca `USERPROFILE`; tanpa variabel itu Node jatuh ke profil Windows Ay, karena itu keduanya disetel.

Data uji sintetis seluruhnya (`scripts/seed.mjs`, lewat fungsi `store.mjs` aplikasi yang diuji, PNG 320 x 180 berwarna dengan garis putih bernomor). Data `%APPDATA%\NiteMovie` dan salinan proyek Ay tidak dibuka.

## 11. Berkas

Dibuat di `storyboard\e2e\`: `e2e.config.ts`, `e2e.bugbash.config.ts`, `package.json`, `package-lock.json`, `.gitignore`, `scripts\launch.mjs`, `scripts\seed.mjs`, `scripts\e2e.mjs`, `helpers\nitemovie.ts`, `tests\example.e2e.ts`, `tests\smoke\*.e2e.ts` (9 berkas sejak putaran 4: 6 awal, `lembar-potongan.e2e.ts`, regresi B1 `ketikan-tersimpan-saat-muat-ulang.e2e.ts`, regresi B3 `judul-panel-bawaan.e2e.ts`), `tests\rilis\layar-sempit.e2e.ts`, `tests\rilis\alur-hp.e2e.ts`, `tests\rilis\menu-proyek-sempit.e2e.ts` (regresi B2 dan dialog hapus proyek), folder `tests\bugbash\` (kosong sejak putaran 4), laporan ini. Putaran 5: dibuat `tests\smoke\hapus-versi.e2e.ts`, `tests\smoke\varian-lembar.e2e.ts`, `tests\smoke\bar-sinema.e2e.ts`, `tests\smoke\tinggi-berat.e2e.ts`; diubah `scripts\seed.mjs` (`seedRound5`, opsi `activate` di `addImage`) dan `helpers\nitemovie.ts` (`settings`, `asset`, `preview`, `attempt`, `imageFile`, `injectPanelJob`). Ditulis `e2e init`: `.agents\skills\e2e\`, `.claude\skills\e2e` (tautan ke `.agents`), `AGENTS.md`, `CLAUDE.md`, `.mcp.json`, `.cursor\mcp.json`, `.codex\config.toml`, semuanya di dalam `storyboard\e2e\` (dicek dengan `git status`, tidak ada yang di luar).

Ditulis di luar `storyboard\e2e\` (penyimpangan, perlu diketahui Ay):

- Chromium headless 159.0.8154.6 diunduh otomatis oleh e2e pada run pertama ke `C:\Users\Mochamad Yusuf\AppData\Local\ms-playwright\chromium_headless_shell-1255` (288 MB di disk). Tidak dihapus, karena menghapus butuh izin Owner. Run berikutnya memakai unduhan ini.
- Paket `e2e@0.25.0` di cache npx (`%LOCALAPPDATA%\npm-cache\_npx`) dari `npx --yes e2e` sebelum dependency terpasang.
- Kemungkinan e2e memperbarui token login ChatGPT di `~/.config/e2e/oauth.json`; berkas itu tidak saya buka.

Folder sementara: 18 folder run di `storyboard\e2e\.tmp\` (diabaikan git), tidak dihapus. Satu berkas baru di luar e2e muncul selama sesi, `storyboard\test\lembar-tata-letak.test.mjs`, bukan buatan saya (pekerjaan Tia).

## 12. Yang belum bisa diuji

- Semua langkah agen dan `e2e explore` (jatah ChatGPT habis, dicek terakhir 19:11, exit 3): 3 tes rilis berlangkah agen dan 7 charter explorer.
- Generate sungguhan, potong otomatis sesudah generate (`replaceCrops`, bagian 11.2), Tandai sampai hasil, batas pemakaian Claude/Codex. Aturan `moved` tombol susun sudah diuji sejak putaran 2 (bagian 13), kecuali sub yang aktif di hasil Tandai (`mark`): seed memakai gambar buatan sub sendiri sebagai wakil "bukan potongan".
- Jendela NiteMovie (Tauri) dan paket build `src-tauri\target\release\aplikasi-node\`.
- Perbaikan B1 di luar jalur browser: repro B1 hanya menguji muat ulang di Chromium. Penutupan jendela NiteMovie (penahanan tutup di `src-tauri/src/main.rs`), logoff, dan shutdown Windows tidak tercakup e2e. Batas yang tertulis di kode Tia juga belum diuji: patch yang melebihi batas isi keepalive browser dikirim tanpa keepalive dan bisa terputus bila halaman ditutup (`public/js/store.js`, komentar "shortcut" di dekat baris 220).
- Target sentuh sebenarnya (area klik label) untuk radio dan checkbox 18 px.
- e2e di target `hp` dan `hp360` hanya dipakai lewat `setViewport` di tes rilis dan oleh probe; suite smoke sengaja hanya untuk desktop 1366 x 768 (Daftar scene tampil mulai 860 px).
- Putaran 5 (fitur 22:29): generate varian sungguhan, varian yang sedang berjalan, bar pada hasil generate sungguhan dan hasil Tandai, keadaan sibuk dari job sungguhan, dan tata letak fitur baru di 390 dan 360 px. Rinciannya di bagian 16.8.

## 13. Putaran 2: skenario lembar dari potongan lembar (permintaan Ay lewat Nisa)

Objek: snapshot paket build 16:48 (`scratchpad\snapshot-nitemovie-1648`, Node v24.22.3 bawaan, isinya sama dengan `server\` dan `public\` repo saat itu, dicek dengan `diff -rq` kosong). Bukan repo git.

### 13.1 Seed potongan lembar (`scripts/seed.mjs`, `cropProject`)

Dibuat lewat fungsi store aplikasi yang diuji, bukan rekaman tulisan tangan:

1. Proyek, scene "Scene Potongan", induk "Induk potongan" (01) dan empat sub "Potongan satu" sampai "Potongan empat" (01.1 sampai 01.4) lewat `createProject`, `addScene`, `addPanel`, `updatePanel`.
2. Lembar lama dan lembar baru ditambahkan ke induk lewat `addPanelImage` dengan rekaman gambar hasil generate ditambah `storyboard: { panelIds, frames: 4, columns: 2, rows: 2, subs: true }` (bentuk `plan.mjs` `info` tanpa `skipped`), `createdAt` 2026-11-27T09:00Z dan 2026-11-28T09:00Z. Berkasnya PNG grid 2 x 2 sintetis 688 x 408 px dengan gutter dan tepi putih 16 px; tiap frame berwarna lain dengan garis putih sejumlah nomor frame, setinggi 60% frame supaya tidak terbaca sebagai gutter.
3. Kedua lembar dipotong dengan `store.cropSheetImage` tanpa `replaceCrops` (sama dengan potong manual di Galeri). Hasil yang dibaca dari server inspeksi: tiap sub punya dua potongan, `approx=false`, `box` tepat (`{"x":16,"y":16,"width":320,"height":180}` untuk frame 1), `sheetAt` sama dengan `createdAt` lembarnya. Karena potong manual tidak menggantikan potongan aktif, semua sub tetap aktif di potongan lama.
4. 01.2 dipilih ke potongan lembar baru (`updatePanel` `activeImageId`). 01.4 mendapat gambar buatan sendiri (`addPanelImage`, gambar aktif bukan potongan).
5. Proyek "Uji Lembar Terhapus" sama, ditambah keadaan proyek Ay: `cropOf.sheetAt` potongan lama dihapus (potongan sebelum 28 Nov tidak mencatatnya, kontrak bagian 11.1 butir 3) lalu disimpan lewat `updatePanel` tanpa isian, dan lembar lama dihapus dari induk lewat `store.deleteImage`. Satu-satunya rekaman yang diubah langsung adalah penghapusan `sheetAt` itu.

Tiga proyek: "Uji Lembar Potongan", "Uji Lembar Potongan Ulang", "Uji Lembar Terhapus". Hasil Tandai (`mark`) tidak di-seed: rekamannya lahir dari Codex atau Topview, dan aturan `newestCrop` hanya membedakan potongan dari bukan potongan, jadi gambar buatan sub mewakili kelompok "bukan potongan".

### 13.2 Tes baru (`tests/smoke/lembar-potongan.e2e.ts`, tag `smoke`)

| Tes | Proyek | Yang ditegaskan |
| --- | --- | --- |
| Sub di potongan lama pindah ke potongan lembar terbaru, pesan menyebut jumlahnya | Uji Lembar Potongan | Pesan "Lembar Panel 01 diperbarui dari gambar 4 sub adegan. Gambar aktif 2 sub adegan dipindah ke yang terbaru."; di layar 01.1 aktif di "Versi 2, potongan lembar induk"; API: 01.1, 01.2, 01.3 aktif di potongan lembar baru |
| Sub dengan gambar buatan sendiri tidak dipindah | Uji Lembar Potongan | Di layar 01.4 aktif di "Versi 3"; API: gambar aktif tetap gambar buatan sub |
| Lembar susunan jadi gambar aktif induk | Uji Lembar Potongan | Keterangan "lembar storyboard 4 frame, disusun dari gambar sub adegan"; API: gambar aktif induk ber-`composedOf`, hanya satu lembar susunan |
| Tekan lagi tidak membuat versi baru dan tidak memindah sub | Uji Lembar Potongan Ulang | Pesan kedua "… sudah memakai gambar sub adegan yang sekarang. Tidak ada versi baru." tanpa kata "dipindah"; induk tetap 3 versi |
| Potongan dari lembar yang sudah dihapus tetap pindah ke potongan terbaru | Uji Lembar Terhapus | Pesan menyebut 2 sub dipindah; API: 01.1 dan 01.3 aktif di potongan lembar baru, 01.4 tetap di gambar buatannya |

Tes kedua dan ketiga juga lulus bila dijalankan sendiri (`:48` dan `:64`, exit 0), jadi tidak bergantung urutan.

Kontrol pembeda: kelima tes dijalankan ke snapshot 15:51 (sebelum aturan Tia). Dua tes aturan baru gagal dengan `ASSERTION_FAILED` (`observed: text "Lembar Panel 01 diperbarui dari gambar 4 sub adegan. Tutup pesan"`), tiga tes perilaku lama lulus. Tes ini memang membedakan kode lama dan baru.

### 13.3 Angka run, snapshot 16:48

| Run | Exit | Lulus | Gagal | Flaky | Token | Wall | Run |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `e2e run tests/smoke/lembar-potongan.e2e.ts` | 0 | 5 | 0 | 0 | 0 | | 5,91 dtk |
| `npm run smoke` ke-1 | 0 | 23 | 0 | 0 | 0 | 8,9 dtk | 7246 ms |
| `npm run smoke` ke-2 | 0 | 23 | 0 | 0 | 0 | 9,0 dtk | 7361 ms |
| `npm run rilis:tanpa-agen` | 0 | 26 | 0 | 0 | 0 | 9,4 dtk | 7768 ms |
| `npm run bugbash` | 1 | 0 | 3 (`ASSERTION_FAILED`, B1 sampai B3) | 0 | 0 | 9,3 dtk | 7711 ms |
| Kontrol ke snapshot 15:51 (`lembar-potongan.e2e.ts`) | 1 | 3 | 2 (`ASSERTION_FAILED`) | 0 | 0 | | |
| Cek jatah ChatGPT 19:11 (`alur-hp.e2e.ts:54`) | 3 | 0 | 1 (`MODEL_PROVIDER_FAILED`) | 0 | 0 | | 71,80 dtk |

## 14. Putaran 3: repo sesudah perbaikan B1 oleh Tia

Objek: repo `storyboard\` (branch `main`, sha `68c4181` ditambah 87 baris perubahan belum di-commit di `storyboard/`, termasuk perbaikan Tia di `public/js/api.js`, `public/js/store.js`, `public/js/main.js`, dan `src-tauri/src/main.rs`), installer 2026-11-28 19:21:29, `NITEMOVIE_APP_DIR` kosong, Node v26.13.1. `app.log`: `[e2e] aplikasi: C:\Users\Mochamad Yusuf\.buzz\REPOS\film-render-topview\storyboard`. Penanda perbaikan di repo (grep): `fetch(path, { method, headers, body: payload, signal, keepalive })` di `public/js/api.js:25`, `sendSave(key, keepalive)` di `public/js/store.js`.

| Run | Exit | Lulus | Gagal | Flaky | Token | Wall | Run |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `npm run bugbash` (3 repro, sebelum B1 dipindah) | 1 | 1 (B1) | 2 (B2, B3, `ASSERTION_FAILED`) | 0 | 0 | 12,3 dtk | 10602 ms |
| Repro B1 sendiri, ulang 1, 2, 3 | 0, 0, 0 | 1, 1, 1 | 0 | 0 | 0 | | 2,38, 2,39, 2,42 dtk |
| `npm run smoke` (24 tes, termasuk regresi B1) | 0 | 24 | 0 | 0 | 0 | 9,2 dtk | 7587 ms |
| `npm run rilis:tanpa-agen` (27 tes) | 0 | 27 | 0 | 0 | 0 | 9,8 dtk | 8170 ms |
| `npm run bugbash` (2 repro) | 1 | 0 | 2 (B2 `halaman 1113 px, layar 360 px`, B3 `observed: value "Panel 4"`) | 0 | 0 | 9,1 dtk | 7508 ms |

Status B1: **LULUS di jalur browser** (4 dari 4 run di repo). Tes yang sama gagal di snapshot 16:48 sebelum perbaikan (bagian 13.3), jadi kelulusan ini datang dari perubahan Tia, bukan dari tes yang longgar. Repro B1 dipindah (rename, bukan hapus) dari `tests\bugbash\ketikan-hilang-saat-muat-ulang.e2e.ts` ke `tests\smoke\ketikan-tersimpan-saat-muat-ulang.e2e.ts`; isi tes sama, tag `bugbash` diganti `smoke`, komentar kepala diperbarui. B2 dan B3 tetap bertag `bugbash`.

Folder run sementara sekarang 44 di `storyboard\e2e\.tmp\`, tidak dihapus (bagian 11 menyebut 18 saat putaran 1).

## 15. Putaran 4: repo sesudah perbaikan B2 dan B3 oleh Tia

Objek: repo `storyboard\` (branch `main`, sha `68c4181` ditambah 89 baris perubahan belum di-commit di `storyboard/`), installer 2026-11-28 19:41:56, `NITEMOVIE_APP_DIR` kosong, Node v26.13.1, `app.log` `[e2e] aplikasi: C:\Users\Mochamad Yusuf\.buzz\REPOS\film-render-topview\storyboard`. Penanda perbaikan (grep): `overflow-wrap: anywhere` di `public/css/proyek.css:88` dan `public/css/dialog.css:39`; ``return panel.parentId ? `Sub ${n}` : `Panel ${n}`;`` di `server/store.mjs:608`.

### 15.1 Bukti perbaikan

| Run | Exit | Lulus | Gagal | Flaky | Token | Wall | Run |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `npm run bugbash` (B2, B3) | 0 | 2 | 0 | 0 | 0 | 7,9 dtk | 4244 ms |
| Repro B2 sendiri, ulang 1 dan 2 | 0, 0 | 1, 1 | 0 | 0 | 0 | | 2,20, 2,22 dtk |
| Repro B3 sendiri, ulang 1 dan 2 | 0, 0 | 1, 1 | 0 | 0 | 0 | | 2,38, 2,39 dtk |
| Kontrol ke snapshot 16:48 (sebelum perbaikan): regresi B2, dialog hapus, regresi B3 | 1 | 0 | 3 (`ASSERTION_FAILED`: `halaman 1113 px, layar 360 px`; `observed: value "Panel 4"`; dialog `expect.toBeInViewport failed`, `observed: outside the viewport`) | 0 | 0 | | |

Klaim Tia bahwa aturan judul juga berlaku untuk "Tambah adegan dengan Claude" dan `panel-plan` saya cek lewat API di server inspeksi repo (port 4418, tanpa seed, tanpa Claude): induk dengan dua sub, lalu `POST scenes/<sid>/panels` `{ items: [{ title: "", ... }] }` menghasilkan "Panel 2", `items` dengan `parentId` menghasilkan "Sub 3", dan `POST scenes/<sid>/panel-plan` `{ adds: [{ title: "", after: null }] }` menghasilkan "Panel 3". Urutan judul di scene: `Panel 1`, `Sub 1`, `Sub 2`, `Sub 3`, `Panel 2`, `Panel 3`. Server inspeksi dihentikan (pid 16940, dicocokkan dengan nama folder run di lognya).

### 15.2 Pemindahan ke tes regresi

- B2: `tests\bugbash\menu-proyek-meluap-di-hp.e2e.ts` dipindah ke `tests\rilis\menu-proyek-sempit.e2e.ts`, tag `rilis`. Alasan: ini pemeriksaan tata letak layar sempit, satu kelompok dengan `layar-sempit.e2e.ts`; NiteMovie dipakai di jendela desktop, jadi cukup dicek sebelum build installer, tidak sesudah tiap perubahan.
- Tes baru di berkas yang sama: "dialog hapus proyek berjudul panjang menampilkan tombol Tutup di dalam dialog pada 360 px" (tombol Tutup terlihat, seluruhnya di dalam viewport, dan tepi kiri dan kanannya di dalam kotak dialog). Gagal di snapshot 16:48 (`outside the viewport`), lulus di repo.
- B3: `tests\bugbash\judul-panel-baru-sesudah-sub.e2e.ts` dipindah ke `tests\smoke\judul-panel-bawaan.e2e.ts`, tag `smoke`. Alasan: tambah panel adalah alur inti tab Scene yang dipakai Ay tiap hari, dan tesnya sekitar 2 detik.
- Isi kedua repro sama; yang berubah hanya tag dan komentar kepala. Tidak ada berkas yang dihapus. Folder `tests\bugbash\` sekarang kosong.

### 15.3 Angka run sesudah pemindahan (repo)

| Run | Exit | Lulus | Gagal | Flaky | Token | Wall | Run |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `npm run smoke` ke-1 (25 tes) | 0 | 25 | 0 | 0 | 0 | 9,6 dtk | 8014 ms |
| `npm run rilis:tanpa-agen` ke-1 (30 tes) | 0 | 30 | 0 | 0 | 0 | 10,2 dtk | 8582 ms |
| `npm run smoke` ke-2 | 0 | 25 | 0 | 0 | 0 | 9,4 dtk | 7852 ms |
| `npm run rilis:tanpa-agen` ke-2 | 0 | 30 | 0 | 0 | 0 | 10,1 dtk | 8427 ms |
| `npm run bugbash`, 0 tes, skrip lama | 2 | | | | | 1,5 dtk | 282 ms |
| `npm run bugbash`, 0 tes, skrip dengan `--pass-with-no-tests` | 0 | | | | | 1,4 dtk | 8 ms |

Perilaku `bugbash` dengan nol tes: tanpa flag, e2e berhenti dengan `ERROR configuration error NO_TESTS (collection)`, "33 tests were collected but none is runnable: 33 carry none of the tags bugbash (no test declares it); pass --pass-with-no-tests to allow this", exit 2. Exit 2 di skill berarti masalah config atau kredensial, jadi menyesatkan. Skrip npm `bugbash` sekarang memakai `--pass-with-no-tests`: keluar 0 dengan "Tests no tests executed". Akibatnya: repro baru yang lupa diberi tag `bugbash` juga lolos diam-diam, jadi cek jumlah "Tests" di keluarannya.

Folder run sementara sekarang 62 di `storyboard\e2e\.tmp\`, tidak dihapus.

## 16. Putaran 5: hapus versi, varian lembar, bar sinema, tinggi-berat (installer 22:29:42)

Objek: repo `storyboard\` (branch `main`, sha `68c4181` ditambah perubahan belum di-commit; `git status --short storyboard` 99 baris sebelum dan sesudah, tidak ada yang di luar `storyboard/`), `NITEMOVIE_APP_DIR` kosong, Node v26.13.1. Bukti lengkap: `C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-28-vinka-e2e-fitur-baru.md` dan foldernya.

### 16.1 Seed baru (`scripts/seed.mjs`, `seedRound5`)

Lewat fungsi store aplikasi, seperti sebelumnya:

| Proyek | Isi |
| --- | --- |
| Uji Hapus Versi | Panel hapus dan Panel sibuk (tiga versi, versi 2 aktif lewat `updatePanel`), Panel batal (versi 3 aktif), Panel tandai menunggu (versi 2 ber-`mark.decision: null`, `addPanelImage` tanpa `activate`, bentuk rekaman dari `server/mark-result.mjs`) |
| Uji Hapus Lembar Sub | Induk dialog dan Induk hapus, masing-masing bercentang lembar dengan empat sub, satu lembar 2 x 2 dipotong lewat `cropSheetImage` (potongan ber-bar 23/23 px) |
| Uji Varian Tampil, Uji Varian Pakai, Uji Varian Hapus | Induk bercentang lembar dengan empat sub (sub keempat punya gambar sendiri). Kelompok 3 varian dibuat seperti antrean `generate.mjs`: `startVariants`, tiap varian `addPanelImage` tanpa `activate` lalu `nextVariant`; varian 2 dicatat gagal (`nextVariant(..., "Konten ditolak oleh model")`) |
| Uji Bar Varian | Sama, 2 varian, keduanya selesai |
| Uji Bar JPEG | JPEG 320 x 180 (penyandi `@napi-rs/image` dari node_modules e2e) disimpan lewat `writePanelImage`, yang mengembalikan `cinemaBars.skipped` |

Paket lama tanpa `startVariants`, `nextVariant`, atau `writePanelImage`: rekaman varian dan JPEG ditulis dengan bentuk yang sama, supaya server pembanding tetap menyala dan tes gagal di layar, bukan di seed. Proyek tanpa gambar (dialog varian, setelan bar, prompt, aset) dibuat lewat API di tiap tes.

### 16.2 Tes baru (36, semua tag `smoke`)

| Fitur | Berkas | Tes |
| --- | --- | --- |
| Hapus versi | `tests\smoke\hapus-versi.e2e.ts` (8) | dialog menyebut "Gambar panel ini (versi 2) ..." untuk versi yang tampil; Batal tidak menghapus; Hapus gambar membuang versi tampil, versi terakhir yang tersisa aktif, berkasnya 404 di rute gambar; tombol mati selama panel membuat gambar; tombol mati selama Tandai berjalan; tombol tidak tampil selagi hasil Tandai menunggu keputusan; dialog lembar ber-sub "... Potongannya di sub adegan tidak ikut terhapus. Panel ini jadi tanpa gambar."; hapus lembar ber-sub menyisakan potongan di keempat sub dan gambar aktif sub tidak berubah |
| Varian lembar | `tests\smoke\varian-lembar.e2e.ts` (10) | pilihan 1 sampai 12, bawaan 1; 12 lalu 3 menghitung ulang kalimat perkiraan, "Dibuat 3 varian." dari rencana server, dan "Generate 3 varian"; 12 varian Codex "21,6 sampai 27 menit" dan 12 kali jatah; lembar dari panel sejajar tanpa pilihan; penjaga render basi (16.3); kelompok berdampingan (ubin sejajar), status Selesai/Gagal dan galatnya, ringkasan "3 varian: 2 selesai, 1 gagal.", Hapus varian lain mati dengan petunjuk; Pakai lembar ini: induk aktif di varian itu, 3 sub memakai potongannya, sub bergambar sendiri tidak diganti; Hapus varian lain: dialog, varian 1 hilang dari layar dan rekaman, berkasnya 404; rute menolak 0, 13, 2.5, "3", -1 (rencana) dan 13 (generate) dengan 400; rute menolak varian untuk lembar tanpa sub |
| Bar sinema | `tests\smoke\bar-sinema.e2e.ts` (10) | proyek tanpa isian: tercentang 2.39:1, keterangan 12,8%, tidak ada isian `cinema*` tertulis; rasio 2:1 bertahan sesudah muat ulang; centang mati bertahan, pilihan rasio mati; kalimat "Compose for a <rasio> cinema crop: the top and bottom <persen>% ..." untuk 2.39:1 (12.8), 2:1 (5.6), 1.85:1 (2) di "Lihat prompt akhir" dan di rencana server, plus `cinema` di rencana; lembar dari sub memuat "Compose every frame for a 2.39:1 cinema crop: the top and bottom 12.8% of each frame ..."; centang mati tanpa kalimat bar; Pakai lembar ini: potongan sub `cinemaBars {2.39:1, 23, 23}`, PNG yang disajikan server 320 x 180 dengan tepat 23 baris hitam pekat di atas dan 23 di bawah (baris pita tidak hitam), berkas asli tanpa baris hitam, keterangan "· bar sinema 2.39:1"; JPEG: keterangan "Bar sinema 2.39:1 belum menempel di berkas ini. Berkas JPG tidak bisa diolah di server (hanya PNG). Gambarnya disimpan apa adanya.", tanpa `unboxedFile`, berkas yang disajikan masih JPEG (FF D8 FF) |
| Tinggi-berat | `tests\smoke\tinggi-berat.e2e.ts` (8) | 178 dan 80 tersimpan dan bertahan sesudah muat ulang; 251 dan 49 (tinggi), 19 dan 251 (berat) tidak disimpan, `aria-invalid`, keterangan "Isi bilangan bulat ... Belum disimpan."; isian tidak tampil di prop; rute menolak 49, 251, 170.5, "170" (tinggi), 19, 251 (berat), dan tinggi di prop, menerima 50/20, 250/250, null; prompt memuat "Siswandi: about 178 cm tall, about 80 kg.", "Yusuf: about 170 cm tall.", dan "Height order when they stand together: Siswandi is the tallest (178 cm), then Yusuf (170 cm)." di layar dan di rencana server |

Generate sungguhan tidak ditekan di tes mana pun. Rencana dibaca lewat `generate/preview` untuk panel Codex: server menghitung rencananya tanpa Topview dan, karena Codex sengaja tidak ada, tanpa menjalankan Codex (item membawa masalah "Codex CLI tidak ditemukan").

### 16.3 Keadaan yang dibuat di browser, bukan di seed

- **Panel sibuk** (dua tes hapus versi): jawaban `GET /api/projects/<id>` di browser diberi `panel.job` (`injectPanelJob` di helper). Alasan, dibaca dari kode dan tidak saya uji sendiri: job antre dibuang saat server mulai (`recoverInterruptedJobs`), job Codex ditandai gagal (`resumeRunningJobs`, `failInterruptedCodex`), dan job Topview yang berjalan langsung gagal saat dipantau karena Topview tidak terhubung (`poll`, `NOT_CONNECTED`). Jadi yang diuji hanya aturan layar atas `panel.job`.
- **Rencana Topview** (penjaga render basi): jawaban `generate/preview` server (panel Codex) diubah di browser menjadi rencana Topview tiruan 0,2 kredit per gambar dan saldo 10, karena total kredit dan tombol yang aktif hanya ada di jalur Topview. `MutationObserver` mencatat label tombol Generate, aktif atau tidak, dan total di tiap perubahan dialog; tes gagal bila ada keadaan tombol aktif dengan total dari jumlah lain. Tombol Generate tidak ditekan.

### 16.4 Angka run (repo)

| Run | Exit | Lulus | Gagal | Flaky | Token | Run | Wall |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `npm run smoke` ke-1 (json) | 0 | 61 | 0 | 0 | 0 | 15190 ms | 16,9 dtk |
| `npm run rilis:tanpa-agen` ke-1 (json) | 0 | 66 | 0 | 0 | 0 | 15373 ms | 17,0 dtk |
| `npm run bugbash` ke-1 | 0 | 0 dipilih | 0 | 0 | 0 | 4 ms | 1,5 dtk |
| `npm run smoke` ke-2 (json) | 0 | 61 | 0 | 0 | 0 | 15484 ms | 17,1 dtk |
| `npm run rilis:tanpa-agen` ke-2 (json) | 0 | 66 | 0 | 0 | 0 | 15145 ms | 16,8 dtk |
| `npm run smoke` ke-3 (teks) | 0 | 61 | 0 | | | 12,65 dtk | 14,3 dtk |
| `npm run rilis:tanpa-agen` ke-3 (teks) | 0 | 66 | 0 | | | 13,08 dtk | 14,8 dtk |
| `npm run bugbash` ke-3 (teks) | 0 | no tests executed | | | | 16 ms | 1,5 dtk |
| Penjaga render basi `varian-lembar.e2e.ts:87`, 3 kali | 0, 0, 0 | 1, 1, 1 | 0 | 0 | 0 | 2981, 2964, 2961 ms | |
| Cek jatah ChatGPT `alur-hp.e2e.ts:54` (22:57) | 3 | 0 | 1 `MODEL_PROVIDER_FAILED` "The usage limit has been reached" | | 0 | 74623 ms | |

Port 4317 dan 4417 tanpa pendengar sebelum dan sesudah tiap run.

### 16.5 Bukti bahwa tes baru menangkap fitur

- **Snapshot 16:48** (tanpa keempat fitur; `snapshot-nitemovie-1648`, Node v24.22.3 bawaan, seed 16 proyek dan 50 gambar lewat cadangan paket lama): keempat berkas baru, exit 1, **32 gagal, 4 lulus** dari 36. Yang lulus adalah tes "tidak ada" yang wajar lulus tanpa fitur: centang mati tanpa kalimat bar, Hapus tidak tampil selagi hasil Tandai menunggu, isian badan tidak tampil di prop, lembar tanpa sub tanpa pilihan varian. Dua dari 32 gagal di arrange (`ERROR`: `POST assets -> 400 Isian aset tidak dikenal: heightCm, weightKg.` dan `POST .../use -> 404 Alamat API tidak dikenal.`), sisanya `ASSERTION_FAILED` atau `LOCATOR_NOT_FOUND`. Folder 19:41 tidak dipakai karena sudah berisi build 22:29.
- **Mutan render basi**: salinan `server/`, `public/`, `package.json` di `scratchpad\vinka-p5\mutan-render-basi\`, satu baris `setPlan(null);` di `onChange` pilihan varian dibuang. `varian-lembar.e2e.ts:87` gagal 3 dari 3: `ASSERTION_FAILED: ... expected [{"label":"Generate 12 varian","enabled":true,"total":"0,2 kredit"}] to equal []`, yaitu tepat render basi yang ditemukan Tia. `varian-lembar.e2e.ts:47` (jalur Codex) lulus di mutan, jadi tes itu menjaga hitung ulang rencana, bukan render basi.

### 16.6 Tes yang saya tolak sebagai salah (diperbaiki, bukan bug aplikasi)

| Tes | Gejala | Sebab |
| --- | --- | --- |
| `bar-sinema.e2e.ts` prompt panel, 3 rasio | `LOCATOR_NOT_FOUND ... getByText("Lihat prompt akhir")` | Panel tanpa aset memang tidak menampilkan prompt akhir (`public/js/aset-view.js` PanelAssets). Arrange diganti: panel menyebut satu aset Karakter |
| `tinggi-berat.e2e.ts:66` | `expected [400,"Tinggi badan harus bilangan bulat 50 sampai 250 cm, atau kosong."] to equal [400,"Tinggi dan berat badan hanya untuk aset Karakter."]` | Prop saya beri 40 cm, yang sudah di luar batas, dan batas dicek lebih dulu. Diganti 170 |
| Tiga run mutan pertama | `APP_UNREACHABLE`, exit 3 | Salinan mutan belum berisi `package.json` (dibaca `server/topview.mjs:230`). Salah siapan saya, tidak dihitung |

### 16.7 Bug dan catatan

Tidak ada bug terkonfirmasi di putaran ini; tidak ada repro `bugbash` baru.

Catatan (bukan bug, untuk Uci dan Tia):

- "Lihat prompt akhir" di tab Scene hanya ada untuk panel yang punya aset. Panel tanpa aset tetap mendapat kalimat bar sinema di prompt yang dikirim (dicek lewat rencana server), tetapi Ay tidak bisa melihatnya di panel. Terlihat di run `p5-bar-1` (layar saat gagal tanpa "Lihat prompt akhir"). Dibaca dari kode, tidak diuji: di dialog Generate "Lihat prompt yang dikirim" juga disembunyikan bila item punya masalah, misalnya Codex tidak terpasang (`public/js/dialogs.js`, cabang `item.problems.length`).
- `bodyValue` (`public/js/versi.js`), diuji langsung di Node, tidak di browser: `"1e2"` disimpan 100, `"60."` disimpan 60, `"+80"` disimpan 80. Nilai tersimpan tetap bilangan bulat sah, tetapi kotak menampilkan teks ketikan sampai dimuat ulang. Kontrak menyebut angka "berkoma" tidak dikirim; `"60."` bisa dibaca begitu. Dampak rendah.

### 16.8 Yang belum bisa diuji

Dijalankan, tetapi terbatas:

- Langkah agen dan `e2e explore`: jatah ChatGPT masih habis (22:57:25 sampai 22:58:41, `MODEL_PROVIDER_FAILED`). Tiga tes rilis berlangkah agen tetap BELUM TERVERIFIKASI.
- Panel sibuk dan rencana Topview hanya dibuat di browser (16.3); keadaan job sungguhan tidak dibuat.
- Semua run di Chromium headless 1366 x 768. Jendela NiteMovie (WebView2) tidak diuji; tata letak fitur baru di 390 dan 360 px tidak masuk suite ini (Tia memeriksanya dengan skripnya sendiri, `ui-cek`, tidak saya ulang).
- Bar pada potongan hanya diuji untuk 2.39:1 lewat "Pakai lembar ini"; rasio 2:1 dan 1.85:1 hanya diuji di kalimat prompt dan keterangan Pengaturan.

Disimpulkan dari kode, tidak dijalankan:

- Generate varian sungguhan (Topview atau Codex), urutan satu per satu, batal di tengah kelompok, ubin Berjalan dan Menunggu, dan penolakan "Kelompok varian ini masih dibuat" saat Hapus varian lain.
- Bar pada hasil generate panel tunggal dan hasil Tandai (`writePanelImage`, `mark-result.mjs`), serta "Jadikan aset" memakai `unboxedFile`.
- Pesan "Saldo tidak cukup. Kurangi jumlah varian ..." (saldo tiruan 10 cukup).
- Frasa tinggi-berat di lembar storyboard dan lembar setelan busana.

Folder run sementara sekarang 29 di `storyboard\e2e\.tmp\` (8 saat putaran ini mulai; jumlah 62 di bagian 15 sudah berkurang oleh pihak lain sebelum saya mulai), tidak dihapus. Folder sementara buatan saya di luar repo: `scratchpad\vinka-p5\` (skrip ringkas, salinan mutan dengan junction `node_modules` ke repo, data server inspeksi port 4418 yang sudah dihentikan), tidak dihapus.

## 17. Putaran 6: prompt akhir di panel tanpa aset, isian tinggi-berat hanya digit (29 Nov 2026)

Objek: repo `storyboard\` (branch `main`, sha `68c4181` ditambah perubahan belum di-commit; `git status --short .` 99 baris sebelum dan sesudah), sesudah perbaikan Tia untuk dua catatan di 16.7 (`C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-29-tia-prompt-akhir-tinggi.md`). `NITEMOVIE_APP_DIR` kosong, Node v26.13.1, port 4417, `E2E_TELEMETRY_DISABLED=1`. Bukti lengkap (perintah, exit code, ekor output, sebab gagal verbatim): `C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-29-vinka-e2e-prompt-akhir-tinggi.md`.

### 17.1 Putusan

**LULUS** untuk kedua perbaikan pada cakupan deterministik. Tidak ada bug baru, tidak ada repro `bugbash` baru. Kedua catatan 16.7 selesai dan kini dijaga tes. Langkah agen dan explorer: BELUM TERVERIFIKASI (tidak dijalankan, jatah ChatGPT tidak dicek ulang).

### 17.2 Tes baru (15) dan perubahan

| Berkas | Tag | Tes | Yang ditegaskan |
| --- | --- | --- | --- |
| `tests\smoke\prompt-akhir-tanpa-aset.e2e.ts` (baru) | smoke | 4 | Proyek tanpa aset dan panel tanpa aset, Topview dan Codex: isi `<pre>` persis prompt panel, kalimat bar 2.39:1, gaya visual (dipisah baris kosong); deskripsi aset yang tidak dipilih tidak ikut; hitungan tanpa tanda galat; Codex sama dengan `composedPrompt` rencana server |
| | | 2 | Bar dimatikan di Pengaturan lalu kembali ke Scene tanpa muat ulang: kalimat bar hilang, hitungan ikut |
| | | 2 | Panel Topview tanpa aset lewat 4000 (4374 dengan bar, 4102 tanpa): pesan "Prompt akhir N karakter, batas Topview 4000. Pendekkan prompt panel atau gaya visual." ditambah kalimat bar bila nyala, tanpa kata "aset", hitungan bertanda galat |
| | | 1 | Panel Codex tanpa aset 4374 karakter: tanpa pesan, hitungan tanpa tanda galat, rencana server tanpa masalah batas Topview |
| `tests\rilis\prompt-akhir-keyboard.e2e.ts` (baru) | rilis | 2 | Dari "Buka tab Aset" atau "Pilih aset", Tab sampai ke summary, cincin fokus `:focus-visible` `solid 2px`, Enter membuka isi |
| `tests\smoke\tinggi-berat.e2e.ts` | smoke | 3 | Tinggi "1e2", berat "60.", tinggi "+60" (diisi sekaligus): nilai lama di server tetap, `aria-invalid`, keterangan "Isi bilangan bulat ... Belum disimpan." berwarna `--color-danger-text`, beda dari keterangan sah |
| | | 1 | Berat "060" tersimpan 60, tampil "60" sesudah muat ulang |

Pilihan smoke dan rilis: isi prompt, bar mati, pesan batas, Codex tanpa batas, dan isian badan masuk smoke karena menyangkut apa yang dikirim ke model dan alur tiap hari (13 tes, sekitar 5,6 dtk untuk berkas prompt). Tes keyboard masuk rilis: perilaku bawaan `<details>` dan urutan Tab jarang berubah, cukup sebelum build installer.

`tests\smoke\bar-sinema.e2e.ts`: hanya komentar (baris 17-22) yang diganti. Arrange panel beraset di tes kalimat per rasio tetap, karena tes itu sekarang satu-satunya penjaga keadaan ketiga `PanelAssets` (panel beraset), yang juga dirombak Tia. Keadaan tanpa aset dijaga berkas baru. Seed, helper, dan config tidak diubah.

### 17.3 Angka run (repo)

| Run | Exit | Lulus | Gagal | Token | Run | Wall |
| --- | --- | --- | --- | --- | --- | --- |
| `npm run smoke` ke-1 | 0 | 74 | 0 | 0 | 21,24 dtk | 23 dtk |
| `npm run rilis:tanpa-agen` ke-1 | 0 | 81 | 0 | 0 | 22,06 dtk | 24 dtk |
| `npm run bugbash` | 0 | no tests executed | | 0 | 5 ms | 2 dtk |
| `npm run smoke` ke-2 | 0 | 74 | 0 | 0 | 21,45 dtk | 23,11 dtk |
| `npm run rilis:tanpa-agen` ke-2 | 0 | 81 | 0 | 0 | 22,33 dtk | 24,03 dtk |

Baris output asli: `Tests  74 passed (74)`, `Tests  81 passed (81)`, `Tests  no tests executed`. Port 4317 dan 4417 tanpa pendengar sebelum dan sesudah. Smoke naik dari 12,65-15,48 dtk ke sekitar 21,3 dtk: `tinggi-berat.e2e.ts (12 tests) 12.62s` berjalan berurutan di satu worker. Bila perlu, empat tes baru bisa dipisah ke berkas sendiri.

Perintah (dari `storyboard\e2e\`, Git Bash):

```bash
export E2E_TELEMETRY_DISABLED=1
# ke repo
unset NITEMOVIE_APP_DIR
npm run smoke -- --output .e2e/vinka/p6-repo-smoke
npm run rilis:tanpa-agen -- --output .e2e/vinka/p6-repo-rilis-tanpa-agen
npm run bugbash -- --output .e2e/vinka/p6-repo-bugbash
# ke salinan sebelum perbaikan
export NITEMOVIE_APP_DIR="C:/Users/MOCHAM~1/AppData/Local/Temp/claude/3bc10d5ac4936db1/014c3158-a618-4111-ad6c-494a6f58f477/scratchpad/vinka-p6/sebelum-perbaikan"
node scripts/e2e.mjs run tests/smoke/prompt-akhir-tanpa-aset.e2e.ts tests/rilis/prompt-akhir-keyboard.e2e.ts tests/smoke/tinggi-berat.e2e.ts:62 tests/smoke/tinggi-berat.e2e.ts:95 --target desktop --action-timeout 5000 --output .e2e/vinka/p6-sebelum-perbaikan
npm run rilis:tanpa-agen -- --output .e2e/vinka/p6-sebelum-perbaikan-rilis
```

Biaya: 0 token dan 0 panggilan model di semua run (`report.json` `modelTokens: 0`). Waktu mesin semua run putaran ini sekitar 6,5 menit wall, 3,5 menit di antaranya run kontrol ke salinan lama (tes gagal menunggu batas aksi 30 dtk). Jatah ChatGPT tidak dipakai dan tidak dicek.

### 17.4 Bukti bahwa tes baru menangkap perbaikan

Salinan `server\`, `public\`, `package.json` di `scratchpad\vinka-p6\sebelum-perbaikan\` (junction `node_modules` ke repo), patch Tia dibalik hanya di salinan dengan `git -c core.autocrlf=false apply -R -p2 --include='public/*'`. Tiga berkas hasilnya identik byte demi byte dengan salinan asli Tia (`scratchpad\asli\public\js\`), `server\` sama dengan repo.

| Run ke salinan | Exit | Hasil |
| --- | --- | --- |
| 15 tes baru | 1 | 14 gagal, 1 lulus |
| 3 tes isian bukan digit, cek server di depan | 1 | 3 gagal: `heightCm di server: expected 100 to be 170` ("1e2"), `weightKg di server: expected 60 to be 70` ("60."), `heightCm di server: expected 60 to be 170` ("+60") |
| `npm run rilis:tanpa-agen` (kontrol) | 1 | 14 gagal, 67 lulus dari 81, 206,51 dtk |

Sebab gagal: 6 tes isi dan bar `LOCATOR_NOT_FOUND ... getByText("Lihat prompt akhir")` (region dan kalimat keadaan tanpa aset ada, summary tidak); 2 tes keyboard `toBeFocused ... no node`; 2 tes batas `toHaveText` pesan tanpa node; Codex tanpa batas: hitungan tanpa node. Yang lulus wajar: "060" juga tersimpan 60 di kode lama (`Number("060")`), jadi tes itu penjaga nol di depan, bukan penangkap perbaikan. Di kontrol, 67 lulus = 66 tes lama + "060": tidak ada tes lama yang bergantung pada perbaikan.

### 17.5 Tes yang saya tolak sebagai salah

| Tes | Gejala | Sebab |
| --- | --- | --- |
| Batas Topview, bar nyala dan mati (run percobaan pertama) | `POST /projects -> 400: Pengaturan tidak dikenal: cinemaBars.` | Rute buat proyek tidak menerima `cinemaBars`. Arrange diganti: setelan lewat `PATCH settings`, sama dengan `panelProject` di bar-sinema |
| `tinggi-berat.e2e.ts:59` | `NO_TESTS`, exit 2 | Nomor baris salah (tes mulai di 62) |

Cek warna merah diperketat sesudah run pertama lulus: warna keterangan juga harus beda dari keterangan isian yang sah, supaya tidak lulus bila variabel warna gagal terbaca.

### 17.6 Catatan dan yang belum

- Dari kode, tidak dijalankan: mengetik "60." satu per satu menyimpan 60 pada ketikan "60", lalu kotak menunjukkan "60." dengan "Belum disimpan" padahal 60 sudah tersimpan. Sama dengan "158.5" sebelum perbaikan, bukan regresi, dampak rendah.
- Panel Topview dibandingkan dengan susunan kontrak, bukan rencana server: Topview sengaja tidak terhubung di lab. Kesamaan klien dan server untuk Topview hanya dari tes node Tia dengan Topview tiruan.
- "0x64", "60.0", ".6e2" tidak bisa diketik (`maxlength="3"`); hanya tes node.
- Belum: pesan batas di proyek tanpa aset, tata letak 390 dan 360 px, jendela NiteMovie, paket `aplikasi-node`, installer, langkah agen.

Folder sementara (tidak dihapus): `scratchpad\vinka-p6\sebelum-perbaikan\` (lepas junction `node_modules` dulu bila dihapus), 10 folder run baru di `storyboard\e2e\.tmp\` (35 menjadi 45), `storyboard\e2e\.e2e\vinka\p6-*` (11 folder hasil, 8 log). `storyboard\data\projects` tetap 1 proyek ("Great To Grow") sebelum dan sesudah.

## 18. Putaran 7: varian berarahan variasi dan pola grid lembar Codex (29 Nov 2026)

Objek: repo `storyboard\` (branch `main`, sha `68c4181` ditambah perubahan belum di-commit; `git status --short .` 101 baris sebelum dan sesudah), sesudah dua perubahan Tia (`C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-29-tia-varian-beragam.md`). Node v26.13.1, port 4417, `E2E_TELEMETRY_DISABLED=1`. Bukti lengkap (perintah, exit code, ekor tiap log, sebab gagal verbatim): `C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-29-vinka-e2e-varian-grid.md`.

### 18.1 Putusan

**ADA BUG (rendah); varian berarahan, label arahan, pola grid, dan potongan berasio frame LULUS di cakupan deterministik.** Bug B4 (18.4) adalah regresi dari patch ini dan tidak menahan generate. Pesan tahan Topview untuk varian yang lewat batas: lulus di tes node Tia (MCP Topview tiruan), di e2e BELUM TERVERIFIKASI karena Topview sengaja tidak terhubung di lab. Langkah agen dan explorer: BELUM TERVERIFIKASI (tidak dijalankan).

### 18.2 Dua tes yang gagal: disesuaikan, bukan regresi

`tests\smoke\varian-lembar.e2e.ts:47` dan `:62` mencari kalimat "... job Codex dengan prompt yang sama, ...". Patch Tia di `public/js/versi.js` `variantEstimateText` menghapus " dengan prompt yang sama" dari kalimat Codex dan Topview, bersamaan dengan `variantPrompt` di `server/store.mjs` yang memberi varian 2 dan seterusnya arahan sendiri. Kalimat lama memang tidak benar lagi, jadi perubahan disengaja. `codexEstimate` di tes diganti ke kalimat baru; isi tes lain tetap.

### 18.3 Tes baru (11) dan perubahan

| Berkas | Tag | Tes | Yang ditegaskan |
| --- | --- | --- | --- |
| `tests\smoke\varian-lembar.e2e.ts` | smoke | 1 | Dialog 3 varian: teks `variation-summary` persis, daftar bernomor mulai 2 berisi 2 label pertama; 12 varian: 11 label urut; kembali ke 1: ringkasan dan daftar hilang |
| | | 1 | Rencana Topview tiruan (rute browser) 3 varian: "Lihat prompt yang dikirim" berganti "Lihat prompt varian 1" dengan keterangan prompt varian lain, kalimat Topview tanpa "dengan prompt yang sama" |
| | | 1 | Ubin kelompok seed `Uji Varian Tampil`: varian 1 "Prompt apa adanya", varian 2 (gagal) "Kamera dari sisi berlawanan", varian 3 "Ukuran shot dan lensa ditukar" |
| | | 1 | Seed `Uji Varian Arahan` (startVariants dan nextVariant aplikasi, gambar menyimpan prompt job): prompt varian 1 = prompt dasar, varian 2 dan 3 = arahan yang ditulis ulang di tes + baris kosong + prompt dasar; `directed: true` di semua varian; ubin berlabel |
| `tests\smoke\lembar-pola.e2e.ts` (baru) | smoke | 2 | Lembar Codex tanpa aset dan dengan 4 gambar utama: catatan "Pola tata letak lembar (kotak frame 16:9) ikut sebagai lampiran 1 (atau 5) dari 5 ..."; lampiran terakhir rencana server = baris pola |
| | | 1 | Karakter dengan 4 detail wajah: baris aset "Gambar utama dan 3 detail wajah", gambar kecil detail wajah 1 sampai 3 tampil dan 4 tidak, "1 detail wajah tidak dikirim."; server: `faceNodeIds` = 3 detail wajah pertama urut, `droppedFaces` 1 |
| | | 1 | 5 gambar utama (4 prop + Karakter berdetail wajah): catatan "Pola tata letak lembar tidak ikut: 5 lampiran Codex sudah terpakai gambar utama aset. Frame tetap dipotong ke 16:9.", tanpa baris pola di lampiran |
| | | 1 | "Lihat prompt akhir" induk lembar Codex sama persis dengan `composedPrompt` server, termasuk baris pola nomor 3 (salinan klien `codexGuideText`) |
| | | 1 | Seed `Uji Potong Rasio` (sel 300 x 200, proyek 16:9): rute potong menghasilkan 4 potongan 300 x 169 |
| `tests\rilis\varian-lama.e2e.ts` (baru) | rilis | 1 | Kelompok seed `Uji Varian Lama` (rekaman tanpa `directed`): tanpa label arahan |
| `tests\bugbash\pola-dihitung-gambar-aset.e2e.ts` (baru) | bugbash | 1 | Repro B4 |

Seed (`scripts\seed.mjs`): `sheetPicture` menerima ukuran sel (bawaan tetap 320 x 180), `seedRound7` membuat tiga proyek baru, `VARIANT_BASE_PROMPT` diekspor. Seed lama tidak berubah. Catatan: kelompok seed putaran 5 dibuat lewat `startVariants` aplikasi, jadi di kode baru otomatis berarahan; tes ubin memanfaatkan itu.

Pilihan smoke dan rilis: label arahan, prompt per varian, pola grid, dan potongan masuk smoke karena menyangkut apa yang dikirim ke model dan bentuk gambar yang dipakai sub (sekitar 1 detik tambahan di smoke). Kelompok lama tanpa label masuk rilis: penjaga data sebelum update, jarang berubah, dan sama di kode lama dan baru.

Pesan tahan Topview tidak dijadikan e2e: logikanya `variantPromptProblem` di server, dan di lab preview Topview melempar `NotConnectedError` sebelum sampai ke sana. Rencana tiruan di browser hanya akan menguji tampilan teks buatan tes, yang juga lulus di kode lama. Sebagai gantinya tes node Tia dijalankan terisolasi (18.5).

### 18.4 Bug B4: pola lembar dihitung sebagai gambar aset (rendah, regresi)

- Dampak: dialog Generate lembar Codex menulis "2 gambar acuan dari 1 aset ikut dikirim: Rani Hitung." padahal dari aset itu hanya gambar utamanya yang dikirim; lampiran kedua adalah pola. Ay bisa mengira detail wajah ikut. Dengan 4 detail wajah tertulis 5 gambar dari 1 aset, padahal 4. Generate tidak terhalang.
- Langkah: proyek 16:9, induk lembar Codex dengan 4 sub, satu Karakter bergambar tanpa detail wajah dipilih di sub pertama, buka "Generate lembar storyboard".
- Harapan: "1 gambar acuan ikut dikirim: Rani Hitung." Kenyataan (layar repo): `text="2 gambar acuan dari 1 aset ikut dikirim: Rani Hitung."`
- Repro: `storyboard\e2e\tests\bugbash\pola-dihitung-gambar-aset.e2e.ts`. Repo: gagal 3 dari 3 run, `getByText("2 gambar acuan dari 1 aset ikut dikirim") expected: count 0 observed: count 1`. Kode lama: gagal di prasyarat `expected 1 to be 2` (rencana tanpa pola), jadi kalimat salah itu muncul karena patch ini.
- Sebab (dibaca dari kode, belum diuji perbaikannya): `public/js/aset-view.js` `GenerateAssets` memanggil `referenceSummary(item.references || [], inputCount)` dengan `inputCount = (item.inputs || []).length`, dan `inputs` lembar Codex sekarang memuat lampiran `layout`. Angka "Gambar acuan N dari 5" di kotak batas ikut menghitung pola; itu benar sebagai jatah lampiran Codex, hanya kalimat "dari N aset" yang salah.
- Untuk Tia lewat Nisa. Saya tidak mengubah kode aplikasi.

### 18.5 Angka run

| Run | Exit | Hasil |
| --- | --- | --- |
| Berkas berubah ke repo (`p7-repo-coba-1`) | 0 | 21 passed (21) |
| Berkas berubah ke kode lama (`p7-sebelum`) | 1 | 12 failed, 9 passed (21) |
| `npm run smoke` ke-1 dan ke-2 | 0, 0 | `Tests  84 passed (84)`, 22,50 dan 22,53 dtk |
| `npm run rilis:tanpa-agen` ke-1 dan ke-2 | 0, 0 | `Tests  92 passed (92)`, 24,07 dan 23,89 dtk |
| `npm run bugbash` sebelum repro B4 | 0 | `Tests  no tests executed` |
| `npm run bugbash` dengan repro B4, 3 kali | 1, 1, 1 | `Tests  1 failed \| 0 passed (1)` |
| Tes node `test/varian-arahan.test.mjs test/lembar-pola.test.mjs` (data, CODEX_HOME, bin Claude dan Codex ke scratchpad) | 0 | tests 11, pass 11, fail 0; "4317" tidak muncul di output |

Ke kode lama, 12 gagal = 10 skenario baru (semua) + 2 tes yang disesuaikan (kalimat lama masih ada di kode lama). 9 lulus = 8 tes varian lama + penjaga kelompok lama, yang memang sama sebelum dan sesudah. Contoh sebab: potongan `expected [{"width":300,"height":200},...] to equal [{"width":300,"height":169},...]`; prompt varian `{"1":"Lembar sintetis ...","2":"Lembar sintetis ...","3":"Lembar sintetis ..."}` (sama semua); ubin `getByText("Prompt apa adanya") observed: no node`.

Pesan tahan Topview dari tes node (verbatim): "Dengan arahan variasi, prompt varian 3 lewat batas Topview 4000 karakter (terpanjang 4019, prompt lembar 3599). Kurangi jumlah varian menjadi paling banyak 2, atau pendekkan Prompt visual sub adegan sebanyak 19 karakter."

Biaya: `modelTokens: 0` di kelima run suite. Port 4317 dan 4417 tanpa pendengar sebelum dan sesudah.

Perintah (dari `storyboard\e2e\`, Git Bash):

```bash
export E2E_TELEMETRY_DISABLED=1
unset NITEMOVIE_APP_DIR
npm run smoke -- --output .e2e/vinka/p7-repo-smoke
npm run rilis:tanpa-agen -- --output .e2e/vinka/p7-repo-rilis-tanpa-agen
npm run bugbash -- --output .e2e/vinka/p7-repo-bugbash
export NITEMOVIE_APP_DIR="C:/Users/MOCHAM~1/AppData/Local/Temp/claude/3bc10d5ac4936db1/014c3158-a618-4111-ad6c-494a6f58f477/scratchpad/vinka-p7-sebelum"
node scripts/e2e.mjs run tests/smoke/varian-lembar.e2e.ts tests/smoke/lembar-pola.e2e.ts tests/rilis/varian-lama.e2e.ts --target desktop --action-timeout 5000 --output .e2e/vinka/p7-sebelum
```

### 18.6 Yang belum

- Pesan tahan Topview di dialog sungguhan (butuh Topview tersambung). Hanya tes node.
- Generate asli: apakah arahan benar-benar mengubah kamera dan pose tanpa menggeser wajah, dan apakah image_gen menggambar di dalam kotak pola.
- Gambar PNG pola itu sendiri hanya diuji tes node Tia (ukuran kotak), tidak dilihat mata.
- Codex yang terpasang: rincian "Lihat prompt varian 1" untuk rencana Codex tidak bisa tampil di lab (rencana Codex selalu bermasalah "Codex CLI tidak ditemukan"); diuji lewat rencana Topview tiruan.
- Tata letak 390 dan 360 px untuk daftar arahan dan label ubin, jendela NiteMovie, paket `aplikasi-node`, installer, langkah agen.
- Dialog tidak menyebut detail wajah mana yang tidak ikut dengan nama; yang terlihat hanya jumlah dan gambar kecil yang ikut. Bukan bug, catatan untuk Uci bila Ay perlu.

Folder sementara (tidak dihapus): `scratchpad\vinka-p7-sebelum\` (berisi junction `node_modules` ke repo; lepas dulu dengan `cmd /c rmdir "<...>\vinka-p7-sebelum\node_modules"` tanpa `/s` sebelum folder dihapus), `scratchpad\vinka-p7-node\` (folder data tes node dan `hasil.txt`), `storyboard\e2e\.e2e\vinka\p7-*` (11 folder hasil, 11 log), folder run di `storyboard\e2e\.tmp\` (12 sekarang; jumlah sebelum putaran ini tidak saya catat). `storyboard\data\projects` tetap 1 proyek.

## 19. Putaran 7b: aturan pola baru dan perbaikan B4 (Tia putaran 9, 29 Nov 2026)

Objek: repo yang sama (branch `main`, sha `68c4181` ditambah perubahan belum di-commit; `git status --short .` 101 baris), sesudah putaran 9 Tia (`2026-11-29-tia-varian-beragam.md` bagian P9). Putusan Ay: wajah lebih penting dari pola. Bukti: bagian "Putaran 7b" di `C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-29-vinka-e2e-varian-grid.md`.

### 19.1 Putusan

**LULUS, tanpa bug terbuka.** B4 diperbaiki: repro lulus di repo, gagal di kode sebelum putaran 9, dan sekarang menjadi tes regresi smoke. Aturan pola baru terbukti di dialog, rencana server, dan salinan klien. Pesan tahan Topview, generate asli, dan langkah agen statusnya sama seperti di 18.6.

### 19.2 Empat kegagalan yang dilaporkan Tia: disengaja

Dari selisih kode putaran 9 (`server/codex-image.mjs`, `public/js/aset.js`, `public/js/aset-view.js`):
- `attachmentsFor` kehilangan parameter `reserve`, jadi detail wajah dibagi dengan batas 5 penuh.
- Pola ikut hanya bila `attachments.length < 5`.
- Kedua kalimat catatan diganti.
- `assetInputCount` hanya dipakai untuk kalimat ringkasan acuan.

Keempat tes di `lembar-pola.e2e.ts` gagal karena mencari kalimat lama, dan kasus 4 detail wajah juga karena aturannya berubah. Tidak ada tanda regresi.

### 19.3 Perubahan tes

| Berkas | Perubahan |
| --- | --- |
| `tests\smoke\lembar-pola.e2e.ts` | Dua kalimat baru. "Karakter dengan 4 detail wajah" ditulis ulang: catatan "tidak ikut", baris "Gambar utama dan 4 detail wajah", empat gambar kecil, tanpa "detail wajah tidak dikirim", ringkasan "5 gambar acuan dari 1 aset", server `faceNodeIds` = keempatnya, `droppedFaces` 0, tanpa lampiran pola |
| | Baru: "Karakter dengan 3 detail wajah": pola mengisi tempat kelima yang benar-benar kosong, ketiga detail wajah dikirim, ringkasan "4 gambar acuan dari 1 aset" (bukan 5) |
| | Tes "Lihat prompt akhir" dijadikan dua kasus: 1 detail wajah (baris pola nomor 3) dan 4 detail wajah (tanpa baris pola, lampiran 5 = detail wajah), keduanya sama persis dengan `composedPrompt` server |
| `tests\smoke\ringkasan-acuan-tanpa-pola.e2e.ts` | Repro B4 dipindah (rename) dari `tests\bugbash\pola-dihitung-gambar-aset.e2e.ts`, tag `bugbash` diganti `smoke`, komentar kepala diganti; isi tes sama. `tests\bugbash\` kosong lagi |

Smoke bertambah 3 (84 menjadi 87): kasus 3 detail wajah, kasus prompt 4 detail wajah, dan tes regresi B4.

### 19.4 Bukti ke kode sebelum putaran 9

Salinan: `scratchpad\vinka-p7b-sebelum-p9`, yaitu kode sebelum putaran 8 ditambah `perbaikan.patch`. Hasil `diff -rq` terhadap repo: hanya tiga berkas putaran 9 yang berbeda. Kode sebelum putaran 8 + patch kumulatif identik dengan repo. `node_modules` = junction ke repo.

| Run | Exit | Hasil |
| --- | --- | --- |
| 9 tes (lembar-pola + regresi B4) ke repo | 0 | 9 passed (9) |
| 9 tes yang sama ke kode sebelum putaran 9 | 1 | 7 failed, 2 passed (9) |

Yang lulus wajar: prompt 1 detail wajah (pola nomor 3 di kedua aturan) dan potongan 3:2 ke 16:9 (tidak berubah di putaran 9).

Enam kegagalan berhenti di kalimat dialog, karena kalimat itu diperiksa paling dulu. Perubahan perilaku tertangkap di dua tempat:
- Prompt 4 detail wajah: di kode lama `composedPrompt` masih memuat baris pola.
- Regresi B4: `getByText("2 gambar acuan dari 1 aset ikut dikirim") observed: count 1`.

Kasus 3 detail wajah memang berperilaku sama di kedua aturan (utama + 3 wajah + pola). Ia gagal di kode lama hanya karena kalimatnya, dan dipertahankan sebagai penjaga "pola mengisi tempat kosong".

### 19.5 Angka run (repo)

| Run | Exit | Baris output |
| --- | --- | --- |
| `npm run smoke` ke-1 dan ke-2 | 0, 0 | `Tests  87 passed (87)` (23,24 dtk ke-1) |
| `npm run rilis:tanpa-agen` ke-1 dan ke-2 | 0, 0 | `Tests  95 passed (95)` (24,04 dtk ke-1) |
| `npm run bugbash` | 0 | `Tests  no tests executed` |

Biaya: `modelTokens: 0` di kelima run. Port 4417 tanpa pendengar sebelum dan sesudah. Port 4317 dipakai NiteMovie terpasang milik Ay (PID 14772, `%LOCALAPPDATA%\NiteMovie\aplikasi-node\node\node.exe`, mulai 03:20:44): sudah ada sebelum run pertama dan tidak disentuh. Server uji menolak 4317 (`launch.mjs`), dan semua run memakai 4417.

Folder sementara (tidak dihapus): `scratchpad\vinka-p7b-sebelum-p9\` (berisi junction `node_modules` ke repo; lepas dulu dengan `cmd /c rmdir` tanpa `/s` sebelum folder dihapus), `scratchpad\vinka-p7b-cek-kumulatif\` (tanpa junction), `storyboard\e2e\.e2e\vinka\p7b-*` (7 folder hasil, 7 log). `storyboard\data\projects` tetap 1 proyek.

## 20. Putaran 8: Pilih frame per sub dari varian lembar (Tia, 29 Nov 2026)

Objek: repo `storyboard`, branch `main`, sha `68c4181` ditambah perubahan belum di-commit (`git status --short .` 102 baris). Fitur: kontrak-sub-adegan.md 13.3 (butir baru) dan 13.6, laporan Tia `2026-11-29-tia-pilih-frame-varian.md`. Bukti lengkap: `C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-29-vinka-e2e-pilih-frame.md`.

### 20.1 Putusan

**ADA BUG (rendah), fitur utama LULUS.** Semua skenario fungsional dari brief lulus di browser: pilihan campuran, pilih ulang tanpa potongan ganda (juga tiga permintaan bersamaan), sub hasil Tandai, "Perbarui lembar dari gambar sub", "Pakai lembar ini", memuat, galat, 1 varian selesai, varian gagal, varian JPEG, sub yang dihapus, keyboard, dan 360 px. Smoke 101/101 dan rilis tanpa agen 111/111, dua kali berturut, 0 token. Delapan mutan di salinan scratchpad, delapan tertangkap. Bug B5: sesudah sel dipilih dengan Enter, fokus jatuh ke `<body>`; repro `bugbash` gagal 3 dari 3.

### 20.2 Bug

| Id | Keparahan | Ringkasan | Repro |
| --- | --- | --- | --- |
| B5 | Rendah | Sesudah sel "Pilih frame per sub" dipilih dengan Enter, `document.activeElement` = `BODY`. Tab berikutnya masih ke sel sesudahnya, tetapi cincin fokus hilang dan pembaca layar kehilangan posisi. Dampak: pengguna keyboard tidak melihat di mana dia berada sesudah memilih. Dugaan sebab: semua sel `disabled` selama `busy` (`FrameCell`) | `tests\bugbash\pilih-frame-fokus.e2e.ts` |

Langkah B5: proyek seed "Uji Pilih Frame Keyboard", buka "Pilih frame per sub", fokus ke sel "Varian 1, frame 2" di baris Sub 01.2, tekan Enter. Diharapkan fokus tetap di sel "Varian 1, frame 2, sedang dipakai"; yang terjadi fokus di `BODY`.

### 20.3 Tes baru

| Berkas | Isi |
| --- | --- |
| `scripts\seed.mjs` | `seedRound8`: 10 proyek "Uji Pilih Frame …" (4 sub, kelompok 4 varian berarahan lewat `startVariants`/`nextVariant`, belum dipotong, 01.4 bergambar sendiri). Varian khusus: hasil Tandai `decision: used` di 01.2, 1 varian selesai + 1 gagal, varian 2 gagal + varian 3 berkas JPEG. Ekspor `PICK_SUBS` dan `pickFrameColor` |
| `tests\smoke\pilih-frame.e2e.ts` | 14 tes smoke. Gambar aktif dicek sampai piksel (warna frame per varian), thumbnail CSS dicek per sel lewat kanvas, memuat dan galat lewat `browser.route` |
| `tests\rilis\pilih-frame-keyboard.e2e.ts` | 2 tes rilis: keyboard saja dengan cincin fokus `solid 2px`; 360 px tanpa luber, 16 sel, semua target minimal 44 px |
| `tests\bugbash\pilih-frame-fokus.e2e.ts` | Repro B5 |

Smoke bertambah 14 (87 menjadi 101), rilis tanpa agen bertambah 16 (95 menjadi 111).

### 20.4 Angka run (repo)

| Run | Exit | Baris output |
| --- | --- | --- |
| `npm run smoke` baseline (sebelum tes baru) | 0 | `Tests  87 passed (87)` |
| `npm run smoke` ke-1 dan ke-2 | 0, 0 | `Tests  101 passed (101)` (19,63 dtk ke-1) |
| `npm run rilis:tanpa-agen` ke-1 dan ke-2 | 0, 0 | `Tests  111 passed (111)` (21,65 dtk ke-1) |
| `npm run bugbash` ke-1, ke-2, ke-3 | 1, 1, 1 | `Tests  1 failed \| 0 passed (1)` (B5) |

### 20.5 Mutan (salinan `scratchpad\mutan-pilih-frame`, repo tidak diubah)

Kontrol tanpa ubahan: 16/16 lulus. M1 (pilih tidak mengganti hasil Tandai atau gambar buatan sub): 2 gagal. M2 (tanpa `sheetAt` waktu pilih): 1 gagal, yaitu tes Perbarui lembar. M3 (`only` diabaikan): 1 gagal. M4 (tanpa cek ulang `hasCrop` sesudah menulis): 1 gagal, 3 potongan, bukan 1. M5 (sel tidak mati saat memuat atau galat): 3 gagal. M6 (crop CSS salah sumbu): 1 gagal. M7 (summary tanpa `min-height`): 1 gagal. M8 (grid sel tidak membungkus): 1 gagal, `page: 500`. Sesudah dikembalikan, hash keempat berkas salinan sama dengan repo.

### 20.6 Belum terverifikasi

Target `hp` dan `hp360` sebagai target sendiri (360 px diuji lewat `setViewport`). Langkah agen dan `e2e explore`. Lembar 2048 px, data asli Ay, generate asli, jendela NiteMovie. Balapan "Pakai lembar ini" dengan pilih sel yang berjalan bersamaan. Pembaca layar sungguhan dan kontras.

Folder sementara (tidak dihapus): `scratchpad\mutan-pilih-frame\` (berisi junction `node_modules` ke repo; lepas dulu dengan `cmd /c rmdir` tanpa `/s` sebelum folder dihapus), `scratchpad\jalan-mutan.ps1`, `scratchpad\mutan-M*.txt`, `scratchpad\run-*.txt`, folder run di `storyboard\e2e\.tmp\`. Tidak ada berkas yang dihapus.

## 21. Putaran 9: panah varian di dialog Gambar dan kunci struktur wajah (Tia, 29 Nov 2026)

Objek: repo `storyboard`, branch `main`, sha `68c4181` ditambah perubahan belum di-commit (`git status --short .` 107 baris). Fitur: kontrak-sub-adegan.md 13.4 (dialog Gambar untuk varian lembar) dan `docs/kontrak-kunci-wajah.md`. Laporan Tia: `2026-11-29-tia-varian-panah.md`, `2026-11-29-tia-kunci-wajah.md`. Bukti lengkap: `C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-29-vinka-e2e-panah-kunci-wajah.md`.

### 21.1 Putusan

- **Panah varian: LULUS dengan 2 bug rendah.** Maju-mundur, varian gagal dilewati, berhenti di ujung, tombol nonaktif, fokus tidak ke BODY (juga sesudah Escape), panah diabaikan di isian dan dengan modifier, gambar biasa tanpa navigasi, Hapus dan Jadikan gambar aktif untuk varian yang tampil, dua kelompok terpisah, 360 px dengan target 44 px, regresi bingkai Scene. Galeri memang tidak membuka dialog Gambar (sudah begitu sebelum fitur ini).
- **Kunci struktur wajah: LULUS.** Sakelar keyboard dan fokus, tersimpan, paragraf di "Lihat prompt akhir" = `composedPrompt` server saat menyala dan hilang saat mati, panel tanpa Karakter beracuan tanpa paragraf, varian berarahan membawa paragraf utuh di akhir, proyek tanpa isian ikut menyala, `faceLock: "ya"` ditolak 400. Pesan batas 4000 dengan "448 karakter" hanya teruji di salinan klien dengan Topview tiruan di browser.

### 21.2 Bug

| Id | Keparahan | Ringkasan | Repro |
| --- | --- | --- | --- |
| B6 | Rendah | Sesudah "Jadikan gambar aktif" (Enter) di dialog varian, tombol hilang dan fokus jatuh ke `BODY`. Sudah ada di HEAD (temuan Tia) | `tests\bugbash\panah-varian-bugbash.e2e.ts` B6 |
| B7 | Rendah | Dua panah kanan dalam satu frame hanya maju satu varian; dengan jeda >= 30 ms keduanya terbaca. Dugaan: pendengar di document memegang `nav` lama sampai `useEffect` dipasang ulang | `tests\bugbash\panah-varian-bugbash.e2e.ts` B7 |

B5 lama (`pilih-frame-fokus`) sekarang lulus.

### 21.3 Tes baru

| Berkas | Isi |
| --- | --- |
| `scripts\seed.mjs` | `seedRound9`: "Uji Panah Varian", "... Hapus", "... Aktif", "Uji Panah Fokus Aktif" (induk lembar: lembar biasa aktif, kelompok lama B 2 varian, kelompok A berarahan 4 varian dengan varian 2 gagal; panel biasa 2 versi) dan "Uji Kunci Wajah Varian" (3 varian dari prompt dasar + `FACE_LOCK_TEXT` aplikasi) |
| `tests\smoke\panah-varian.e2e.ts` | 11 tes smoke. Tiap panah didahului `settle` karena B7 |
| `tests\smoke\kunci-wajah.e2e.ts` | 10 tes smoke, paragraf ditulis ulang di tes (tidak diimpor) |
| `tests\rilis\panah-kunci-sempit.e2e.ts` | 2 tes rilis 360 px |
| `tests\bugbash\panah-varian-bugbash.e2e.ts` | Repro B6 dan B7 |

### 21.4 Angka run (repo)

| Run | Exit | Baris output |
| --- | --- | --- |
| `npm run smoke` baseline | 0 | `Tests  101 passed (101)` |
| `npm run smoke` | 0 | `Tests  122 passed (122)` (25,34 dtk) |
| `npm run rilis:tanpa-agen` | 0 | `Tests  134 passed (134)` (28,28 dtk) |
| `npm run bugbash` | 1 | `Tests  2 failed \| 1 passed (3)` (B6, B7 gagal; B5 lulus) |

Log: `.e2e\vinka\2911-panah\`.

### 21.5 Mutan (salinan `scratchpad\vinka-panah\mutan`, repo tidak diubah)

Kontrol 23/23 lulus. Tertangkap 11 dari 11: M01 berputar di ujung (3 gagal), M02 kunci dialog kembali ke `imageId` (1), M03 tanpa penjaga modifier (1), M04 tanpa penjaga isian (1), M05 lintas kelompok dan tanpa melewati gagal (3), M06 tombol varian 36 px (1), M07 tanpa pemindah fokus (1), M08 `faceLock` bawaan mati (6), M09 pesan batas tanpa kalimat kunci wajah (1), M10 paragraf untuk Prop (1), M11 paragraf sebelum gaya visual (3). Junction `node_modules` di semua salinan sudah dilepas (`cmd /c rmdir` tanpa `/s`).

### 21.6 Belum terverifikasi

Target `hp`/`hp360` sendiri, langkah agen, jalur Topview server sungguhan, generate asli dan kepatuhan model, tinggi target di desktop dengan mouse, Meta+panah, kelompok yang masih berjalan saat dialog terbuka, jendela NiteMovie, pembaca layar, kontras.

Folder sementara (tidak dihapus): `.e2e\vinka\2911-panah\`, `scratchpad\vinka-panah\` (alat probe, `jalan-mutan.sh`, 12 salinan tanpa junction, log mutan), folder run di `storyboard\e2e\.tmp\`. Tidak ada berkas yang dihapus.

## 22. Putaran 10: sisa job dan giliran Codex di antrean, dialog, dan kelompok varian (Tia, 29 Nov 2026)

Objek: repo `storyboard`, branch `main`, sha `ff2de6d` + perubahan belum di-commit. Fitur: kontrak-antrean.md bagian 5, kontrak-sub-adegan.md 13.2 dan 13.4. Laporan Tia: `2026-11-29-tia-antrean-varian-codex.md`. Bukti lengkap: `C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-29-vinka-e2e-antrean-codex.md`.

### 22.1 Putusan

**LULUS dengan 2 temuan rendah.** Server uji tidak bisa menahan job Codex, jadi state antre disuntik ke jawaban GET proyek di browser (`browser.route`). Hasil yang lulus: angka dialog (5 lembar x 6 varian: 24 job lain, 54 sampai 67,5 menit; 1 varian: 9 sampai 11,3 menit), pop up (23 job, 18 varian, 41,4 sampai 51,8 menit), kelompok L1 dan L3, lencana 23, teks lama tanpa job lain, serta batal, gagal, dan Topview yang tidak dihitung sebagai giliran Codex. Juga lulus: tampilan 360 px, keyboard, dan kalimat pop up dan kelompok yang berada di luar wilayah live. `codexTurns` cocok dengan antrean server (shift, lalu push ke ujung sesudah varian selesai), dengan 0 selisih pada 2000 state acak.

### 22.2 Bug

| Id | Keparahan | Ringkasan | Repro |
| --- | --- | --- | --- |
| V1 | Rendah | Kelompok yang dibatalkan, atau yang sedang menjalankan varian terakhir, tetap bertuliskan "jadi varian berikutnya di sini menunggu giliran job itu" walau tidak ada varian berikutnya (`codexGroupText`) | diag scratch `vinka-batal-diag.e2e.ts`, output di bukti |
| V2 | Rendah | Kalimat antrean ada di `#gen-varian-hint` (`role=status`), jadi sekitar 540 karakter dibacakan ulang setiap kali job Codex lembar lain maju selagi dialog terbuka | diag scratch `vinka-status-diag.e2e.ts` |

B6: tesnya yang rapuh, bukan bug produk. Saat teks status muncul, fokus selalu di BODY, lalu pindah ke DD status 4 sampai 9 ms kemudian (juga di HEAD). Fokus akhirnya selalu DD dalam 18 run. Repo: 10/10 bugbash lulus sebelum tes diubah. B6 sekarang membaca fokus dengan `expect.poll` dan menuntut DD. Mutan tanpa efek fokus tetap gagal.

### 22.3 Tes baru

| Berkas | Isi |
| --- | --- |
| `tests\smoke\antrean-codex.e2e.ts` | 8 tes smoke: lencana, pop up, kelompok L1 dan L3, dialog x6 dan x1, teks lama, batal/gagal/Topview |
| `tests\rilis\antrean-codex-sempit.e2e.ts` | 4 tes rilis: 360 px pop up dan kelompok, keyboard, wilayah live |
| `tests\bugbash\panah-varian-bugbash.e2e.ts` | B6 memakai poll |

### 22.4 Angka run (repo, port 4417)

| Run | Exit | Baris output |
| --- | --- | --- |
| `npm run bugbash` x10 (sebelum B6 diubah) | 0 x10 | `Tests  3 passed (3)` |
| `npm run smoke` | 0 | `Tests  130 passed (130)` (122 + 8) |
| `npm run rilis:tanpa-agen` | 0 | `Tests  146 passed (146)` (134 + 12) |
| `npm run bugbash` x3 | 0 x3 | `Tests  3 passed (3)` |

### 22.5 Mutan (salinan `scratchpad\vinka\salinan-kini`, repo tidak diubah)

Kontrol 12/12 lulus. Tertangkap 8 dari 8: M1 lencana dari baris, M2 batal dihitung, M3 giliran berurutan, M4 dialog mengabaikan jumlah varian, M5 job gagal jadi jalur, M6 kalimat kelompok di `role=status`, M7 teks lama hilang, M8 efek fokus B6 dihapus. Salinan HEAD: 11 gagal, 1 lulus ("teks lama"). Junction dilepas dengan `cmd /c rmdir` tanpa `/s`.

### 22.6 Belum terverifikasi

Target `hp`/`hp360` sendiri (viewport disetel di tes), pembaca layar sungguhan, job Codex asli dan event SSE asli (ditiru), job Codex proyek lain, langkah agen, dan suite Node penuh (angka 822/715/104 berasal dari Nisa).

Folder sementara (tidak dihapus): `scratchpad\vinka\`, folder run di `storyboard\e2e\.tmp\`. Tidak ada berkas yang dihapus.

## 23. Putaran 10b: verifikasi perbaikan V1 dan V2 (Tia, 29 Nov 2026)

Objek: repo `storyboard`, branch `main`, sha `ff2de6d` + perubahan belum di-commit. Bukti lengkap: `C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-29-vinka-e2e-antrean-codex.md`, bagian "Putaran 2".

### 23.1 Putusan

**LULUS.** V1 dan V2 tertutup, tidak ada bug baru.
- V2: `#gen-varian-hint` (`role=status`) tidak bermutasi saat job Codex lain maju (diag: `mutasi status=0`, kalimat antrean 24 -> 23 job), berubah saat jumlah varian diganti, dan sekali saat Codex jadi kosong. Kalimat antrean ada di `#gen-varian-antrean` tanpa role live dan ikut `aria-describedby` pilihan jumlah. Perilaku ini benar.
- V1: kelompok dibatalkan (berjalan atau antre) dan varian terakhir (berjalan atau antre di giliran 2) menulis "Varian terakhir lembar ini kira-kira selesai dalam ...", tanpa "varian berikutnya di sini menunggu giliran". Kelompok tanpa jalur lain yang masih punya varian tetap memakai kalimat lama.
- Catatan, bukan bug (sudah ada sebelumnya): saat jumlah diganti, status sempat berisi "Menghitung ulang rencana…" sebelum teks baru.

### 23.2 Tes

`tests\smoke\antrean-codex.e2e.ts`: :139 dan :167 disesuaikan (status tanpa kalimat antrean, kalimat antrean lewat `getByTestId('varian-antrean')`, cek di luar wilayah live; :139 juga cek `aria-describedby`). Baru: :222 kelompok dibatalkan, :238 varian terakhir antre di giliran 2.

### 23.3 Angka run (repo, port 4417)

| Run | Exit | Baris output |
| --- | --- | --- |
| `npm run smoke` | 0 | `Tests  132 passed (132)` (130 + 2) |
| `npm run rilis:tanpa-agen` | 0 | `Tests  148 passed (148)` (146 + 2) |
| `npm run bugbash` | 0 | `Tests  3 passed (3)` |
| `node --test test/antrean-codex.test.mjs test/varian-lembar.test.mjs` | 0 | `tests 21`, `pass 20`, `fail 0`, `skipped 1` |

### 23.4 Mutan (salinan `scratchpad\vinka\salinan-v12`, port 4419, repo tidak diubah)

Kontrol 14/14 lulus sebelum dan sesudah. Tertangkap 6 dari 6: M1 `role=status` di span antrean (2 gagal), M1b span di dalam `aria-live` (2 gagal, lewat cek wilayah live), M2 span keluar dari `aria-describedby` (1), M3 `queued` selalu false (1), M4 penjaga V1 dihapus (2), M5 kalimat V1 memakai total giliran (2).

### 23.5 Belum terverifikasi

Pembaca layar sungguhan, target `hp`/`hp360` sendiri, job Codex dan event SSE asli (ditiru lewat `browser.route` dan `store.setState`), job Codex proyek lain, langkah agen, suite Node penuh.

Folder sementara (tidak dihapus): `scratchpad\vinka\salinan-v12\`, `scratchpad\vinka\v12\`, `/tmp/vinka-ac.txt`, folder run di `storyboard\e2e\.tmp\`. Junction dilepas dengan `cmd /c rmdir` tanpa `/s`. Tidak ada berkas yang dihapus.

## 24. Putaran 11: prompt panel, tag wajah, dan kunci wajah di klip video (Tia, 29 Nov 2026)

Dinilai: perubahan belum di-commit di atas `ff2de6d` (branch `main`), diff `~/.agents/evidence/2026-11-29-tia-klip-tag-wajah/perubahan.diff`, kontrak `docs/kontrak-video.md` butir 10 dan bagian 5. Bukti lengkap: `~/.agents/evidence/2026-11-29-vinka-e2e-klip-tag-wajah.md`.

### 24.1 Putusan

**LULUS dengan dua bug kecil (rendah), tidak menahan.** Semua kasus tepi di brief berperilaku sesuai kontrak: tidak ada `@{` mentah (juga token setelan `@{as/os}`), token `<<@kode>>` satu per acuan (sebutan ganda, Karakter tanpa sebutan @, Karakter hanya di prompt gerak), frame akhir dari panel yang sama tidak dobel, panel tanpa Karakter tanpa kunci wajah, sakelar mati, batas role penuh oleh acuan manual, `text_to_video` tanpa panel, dan preview-stale saat prompt PANEL atau sakelar diubah sesudah pratinjau (409 lewat server sungguhan + MCP tiruan).

- **BUG-KTW-1 (rendah):** porsi di pesan batas prompt tidak menghitung kalimat peran input (`Visual reference <<@img_1>>.`, `Start frame ...`). Contoh: total 4576, jumlah porsi 4546 (selisih 30 = kalimat peran 28 + pemisah). Dampak: Ay tidak bisa mencocokkan angka porsi dengan total; arah "pendekkan bagian terpanjang" tetap benar. Repro: `test/klip-tag-wajah-vinka.test.mjs` "BUG-KTW-1" (todo, gagal).
- **BUG-KTW-2 (rendah):** saat acuan manual melebihi batas `reference_image`, catatan menulis "2 sudah dipakai" padahal 3 dipilih (`max - Math.max(0, room)` di `faceReferences`). Pesan masalah klipnya benar ("3 dipilih"), jadi klip tetap tertahan dengan benar; hanya catatannya menyesatkan. Repro: "BUG-KTW-2" (todo, gagal).
- Catatan, bukan bug: sebutan aset yang sudah dihapus menjadi string kosong dan paragraf panel diawali spasi (perilaku `renderMentions` yang sudah ada, sama di jalur gambar); kunci wajah `video_edit` menyebut "visual reference" juga saat node frame tanpa shortCode (tidak ada kalimat `Visual reference`); petunjuk "dan kunci wajah" tampil walau panel frame tanpa Karakter; petunjuk Prompt gerak tidak terhubung ke textarea lewat `aria-describedby` (pola lama).

### 24.2 Tes yang ditambah

- `test/klip-tag-wajah-vinka.test.mjs`: 9 kasus tepi lulus + 2 repro bug bertanda `todo`.
- `test/klip-tag-wajah-api-vinka.test.mjs`: 5 tes server sungguhan melawan MCP tiruan (port acak, bukan 4317, data di `os.tmpdir`): pratinjau, preview-stale karena prompt panel, preview-stale karena sakelar, prompt yang sampai di Topview tiruan = pratinjau, kartu `selection: 'primary'`.
- `scripts/seed.mjs`: proyek "Uji Klip Tag Wajah" (`seedKlipWajah`, `KLIP_WAJAH`).
- `helpers/klip-wajah.ts`: Topview tiruan di browser; `/video/preview` dijawab `planClip` aplikasi atas proyek seed dari API.
- `tests/smoke/klip-tag-wajah.e2e.ts` (5): petunjuk per mode, sakelar mati, isi "Lihat prompt yang dikirim" untuk tiga mode, baris "Acuan wajah otomatis: Wajah Vinka (+2 detail wajah), Wajah Afris (+1 detail wajah)."
- `tests/rilis/klip-tag-wajah-sempit.e2e.ts` (2): 360 px tanpa luber, target summary >= 44 px; Tab + Enter membuka "Lihat prompt yang dikirim" dengan cincin fokus.

### 24.3 Angka run (repo, port 4417, `E2E_TELEMETRY_DISABLED=1`)

| Run | Exit | Baris output |
| --- | --- | --- |
| `npm run smoke` | 0 | `Tests  137 passed (137)` (132 + 5) |
| `npm run rilis:tanpa-agen` | 0 | `Tests  155 passed (155)` (148 + 7) |
| `npm run bugbash` | 0 | `Tests  3 passed (3)` |
| `node --test` 7 berkas terkait (lihat bukti) | 0 | `tests 83`, `pass 81`, `fail 0`, `todo 2` |

### 24.4 Belum terverifikasi

Topview asli: apakah Seedance menerima kartu `selection: 'primary'` + node detail wajah sebagai `reference_image`, batas acuan video yang benar-benar diterima, dan kepatuhan hasil pada prompt panel dan kunci wajah. Di e2e, `refreshProjection`, `readNodes`, dan perkiraan biaya server tidak dilewati (dicakup tes API di atas). Suite Node penuh, target `hp`/`hp360` sendiri, pembaca layar sungguhan, langkah agen, uji mutasi.

Folder sementara (tidak dihapus): `storyboard\e2e\.tmp\vinka-seed-cek\` (cek seed), folder run di `storyboard\e2e\.tmp\`, log di scratchpad sesi. Probe `test\_vinka-probe.tmp.mjs` buatan sendiri sudah dihapus setelah isinya dipindah ke tes resmi.

## 25. Putaran 12: Sempurnakan Prompt gerak klip dengan Claude (Tia, 29 Nov 2026)

Dinilai: perubahan belum di-commit di atas `ff2de6d` (branch `main`), kontrak `docs/kontrak-claude.md` 4.8 dan 8, `docs/kontrak-video.md` butir 11. Bukti lengkap: `~/.agents/evidence/2026-11-29-vinka-e2e-klip-sempurnakan.md`.

### 25.1 Putusan

**LULUS BERSYARAT.** Alur yang dijanjikan berjalan: tombol di bawah Prompt gerak, memuat dengan "Batalkan penulisan", gagal dengan "Coba lagi"/"Tutup", sebelum/sesudah dengan `@Nama`, jumlah karakter, catatan, "Pakai" menyimpan token lewat PATCH, "Buang" tidak menyimpan, nonaktif dengan alasan tertulis (Topview belum siap, klip sedang dibuat), antrean "Sempurnakan klip" / "Scene 1 / Klip 1". Server: 401, 409 `clip-busy`, 409 `busy` dengan `jobId`, tiga klik bersamaan menghasilkan tepat satu job, batal tidak mengubah klip. Ada satu bug sedang yang sebaiknya diperbaiki sebelum rilis (BUG-KSC-3), satu bug sedang di batas karakter (BUG-KSC-1), dan tiga bug rendah.

| Bug | Tingkat | Dampak bagi Ay | Repro |
| --- | --- | --- | --- |
| BUG-KSC-3 | sedang | Hapus Karakter menulis ulang sebutannya jadi nama di prompt panel, tetapi tidak di Prompt gerak klip. Sejak fitur ini Prompt gerak memegang token, jadi subjek kalimat hilang diam-diam: editor tidak menampilkannya, prompt ke Topview membuangnya (`"@{as_…} waves."` tersisa, harapan `"Afris waves."`). Dialog konfirmasi hapus aset juga tidak menyebut klip. Akibat lanjutan (3b): Sempurnakan gagal "Claude menghapus sebutan @{as_…}" dengan token mentah yang tidak pernah dilihat Ay. | `test/klip-sempurnakan-vinka.test.mjs` BUG-KSC-3 dan 3b (todo) |
| BUG-KSC-1 | sedang | `maxlength` 3500 dihitung atas teks tampilan (`@Vinka` 6 karakter), batas server atas teks tersimpan (token 18 karakter). Dekat batas, kotak menerima ketikan, server menolak (400, notifikasi "Perubahan belum tersimpan"), dan ketikan hilang saat muat ulang. Penghitung menulis panjang tersimpan ("3500 / 3500") padahal yang terlihat 3488. | `tests/bugbash/klip-sempurnakan-bugbash.e2e.ts` BUG-KSC-1 |
| BUG-KSC-4 | rendah-sedang | Kotak Prompt gerak tetap bisa diketik selama Claude menulis, padahal layar berkata "Prompt gerak sekarang tidak berubah selama Claude menulis". "Pakai" menimpa ketikan baru tanpa peringatan (tidak ada cek draf usang seperti `applyAssetDraft`). Kotak "sekarang" di tinjauan memang menampilkan teks baru, jadi masih bisa terlihat. Pola sama dengan `PanelClaude`. | bugbash BUG-KSC-4; perilaku server dicatat di tes Node "Prompt gerak diubah selama Claude menulis" |
| BUG-KSC-2 | rendah (a11y) | Sesudah "Pakai tulisan Claude" atau "Buang draf" dengan keyboard, fokus jatuh ke `<body>`. Pola sama dengan `PanelClaude`. | bugbash BUG-KSC-2a, 2b |
| BUG-KSC-5 | rendah (warisan) | Salah ketik di dalam `@Vinka` lalu Ctrl+Z: teks kembali `@Vinka turns.`, tetapi yang tersimpan `@Vinka` mentah, bukan token. Layar terlihat sama, tag wajah hilang. Mekanisme sama dengan Prompt visual panel. | bugbash BUG-KSC-5 |

Catatan, bukan bug: pemeriksaan `clip-busy` terjadi sebelum `await clipPlanner`, jadi generate klip yang dimulai di sela itu tidak tertangkap (jendela sempit, belum dibuktikan); `measure` memakai proyek saat job dimulai, jadi jumlah karakter bisa usang bila prompt panel diubah selama Claude menulis.

Temuan lingkungan uji: mengosongkan `STORYBOARD_CLAUDE_BIN`/`STORYBOARD_CODEX_BIN` saja tidak cukup di PC ini. Dengan PATH user, `resolveBin()` menemukan `claude.exe` npm dan `resolveCodexBin()` menemukan `~/.agents/bin/codex.exe`, sehingga tes yang lupa `useFakeClaude` bisa menjalankan biner asli. Suite dijalankan dengan PATH bersih dan home sementara (keduanya `null`, dicek tanpa menjalankan apa pun).

### 25.2 Tes yang ditambah

- `test/klip-sempurnakan-vinka.test.mjs`: 8 lulus (401, 409 `clip-busy` termasuk antre dan job gagal yang tidak menahan, 409 `busy` + `jobId`, tiga klik bersamaan, batal, draf usang dicatat) + 2 todo (BUG-KSC-3, 3b).
- `e2e/helpers/klip-claude.ts`: proyek klip per tes lewat API, Claude tiruan di browser (POST clip-polish, GET job, batal), akhir job lewat `trackJob` di store aplikasi.
- `e2e/tests/smoke/klip-sempurnakan.e2e.ts` (14): tombol di bawah Prompt gerak, batal, sebelum/sesudah, Pakai, Buang, gagal + Coba lagi, gagal + Tutup, nonaktif (Topview, klip dibuat) dengan `aria-describedby`, 401 server sungguhan, `@Nama` ↔ token saat mengetik, nama kembar, nama aset diganti, antrean.
- `e2e/tests/rilis/klip-sempurnakan-sempit.e2e.ts` (3): 360 px tanpa luber dan tombol >= 44 px, Tab dari Prompt gerak ke tombol dengan cincin fokus lalu Enter, Tab ke "Pakai tulisan Claude" lalu Enter menyimpan.
- `e2e/tests/bugbash/klip-sempurnakan-bugbash.e2e.ts` (5 repro, gagal selama bug ada).

Catatan jujur: percobaan pertama BUG-KSC-5 lulus palsu karena simpanan tertunda belum terkirim saat dibaca; setelah `flushSaves()` repro gagal sesuai bugnya.

### 25.3 Angka run (repo, port 4417 untuk e2e, `E2E_TELEMETRY_DISABLED=1`)

| Run | Exit | Baris output |
| --- | --- | --- |
| `npm run smoke` | 0 | `Tests  151 passed (151)` (137 + 14) |
| `npm run rilis:tanpa-agen` | 0 | `Tests  172 passed (172)` (155 + 14 + 3) |
| `npm run bugbash` | 1 | `Tests  5 failed \| 3 passed (8)`: 5 yang gagal = repro BUG-KSC-1, 2a, 2b, 4, 5 |
| `npm test` (PATH bersih, home/data/CODEX_HOME sementara, port 45917) | 1 | `tests 879`, `pass 872`, `fail 2`, `skipped 3`, `todo 2`; 2 gagal = baseline (regex path Codex, KN3.5) |

### 25.4 Belum terverifikasi

Claude asli (mutu arahan, kepatuhan aturan token dan wajah), Topview asli (jatah dari capabilities dan kartu wajah sungguhan), event SSE `claude` asli di layar (ditiru lewat `trackJob`), cabang Windows `resolveBin`/`resolveCodexBin` di mesin lain, target `hp`/`hp360` sendiri, pembaca layar sungguhan, langkah agen, uji mutasi.

Folder sementara (tidak dihapus): `scratchpad\vinka-ksc\` (pembungkus `aman.sh`, log, folder `run-*`), folder run di `storyboard\e2e\.tmp\`, `os.tmpdir()\storyboard-vinka-ksc-*` dihapus sendiri oleh tes saat selesai.

## 26. Putaran 13: Tandai coretan dan wajah aset sebagai acuan klip (Tia, 29 Nov 2026)

Repo `main` @ `ff2de6d` + pohon kerja belum di-commit. Bukti lengkap: `C:\Users\Mochamad Yusuf\.agents\evidence\2026-11-29-vinka-tandai-coretan-wajah-aset.md` dan folder sebelahnya.

### 26.1 Verdict

- Tandai coretan: LULUS BERSYARAT. Luar coretan identik byte (alfa juga, juga di dalam kotak), batas, tepi gambar non-persegi, penghapus, Urungkan, pindah mode, data lama terbukti. Bug: BUG-T1 (sedang).
- Wajah aset di klip: LULUS BERSYARAT. Urutan slot, unggah sekali, gagal tanpa kredit, token satu per acuan, mode bawaan terbukti. Bug: BUG-W3 (sedang, a11y), BUG-W1 dan BUG-W2 (rendah).

### 26.2 Bug

| Id | Tingkat | Ringkas | Repro |
| --- | --- | --- | --- |
| BUG-T1 | sedang | Hitung coretan sinkron: 100 x 40 titik r 96 = 5,5 dtk per langkah; GET lain menunggu 3010 ms selama pratinjau | `test/tandai-coretan-vinka.test.mjs` V-T8, `test/tandai-coretan-api-vinka.test.mjs` V-A5 (todo) |
| BUG-W3 | sedang | Enter di "Pakai acuan wajah aset": peringatan hilang, fokus jatuh ke body | `e2e/tests/bugbash/klip-wajah-aset-bugbash.e2e.ts` KB1 (gagal selama bug ada) |
| BUG-W1 | rendah | shortCode wajah tidak pernah diketahui: tiap kiriman mengunggah ulang wajah, node yatim | `test/klip-wajah-aset-vinka.test.mjs` V-W2 (todo) |
| BUG-W2 | rendah | Dua generate serentak: submit 1, unggah wajah 2 | `test/klip-wajah-aset-vinka.test.mjs` V-W3 (todo) |

Catatan: kontras isian overlay kuning 45% di latar putih 1,18:1 (di latar kuning 1,02:1), hanya halo 1 px yang membedakan; perlu tinjauan Uci.

### 26.3 Tes yang ditambah

- Node: `test/tandai-coretan-vinka.test.mjs` (7 lulus + 1 todo), `test/tandai-coretan-api-vinka.test.mjs` (5 + 1 todo), `test/klip-wajah-aset-vinka.test.mjs` (4 + 2 todo). `test/fake-topview.mjs`: saklar `mediaNoShortCode` (bawaan mati).
- e2e bugbash: `tandai-coretan-bugbash.e2e.ts` (TB1 sampai TB5, lulus), `klip-wajah-aset-bugbash.e2e.ts` (KB1 repro gagal, KB2 sampai KB4 lulus).

### 26.4 Angka run

| Run | Exit | Baris output |
| --- | --- | --- |
| `npm test` baseline | 1 | tests 939, pass 934, fail 2, skipped 3 |
| `npm test` sesudah | 1 | tests 959, pass 950, fail 2, skipped 3, todo 4; 2 gagal = baseline (regex path Codex, KN3.5) |
| `npm run smoke` | 0 | `Tests  162 passed (162)` |
| `npm run rilis:tanpa-agen` | 0 | `Tests  190 passed (190)` |
| `npm run bugbash` | 1 | `Tests  1 failed \| 16 passed (17)`: yang gagal = repro KB1 (BUG-W3) |

### 26.5 Belum terverifikasi

Codex, Topview, Claude asli; Codex membaca petunjuk hitam-putih sebagai mask; sambungan 6 px di gambar asli; kontras overlay di gambar Ay; sentuh dan target `hp`; pembaca layar; voice di Audio dan Sempurnakan klip hanya lewat tes Tia; uji mutasi.
