# Papan Storyboard

Aplikasi lokal untuk menyusun scene dan panel MV per proyek, membuat gambar, klip video, dan musik lewat server MCP Topview, lalu menampilkan dan menyimpan hasilnya di komputer ini. Ringkasan untuk pengguna dan tautan unduh paket ada di [README utama](../README.md); berkas ini catatan rinci untuk pengembang.

## Menjalankan

```
cd storyboard
npm install     # sekali saja
npm start
```

Buka http://localhost:4317. Server hanya menerima sambungan dari komputer ini.

Bagian Musik butuh `ffprobe` (ikut dalam ffmpeg) di PATH untuk memeriksa berkas audio yang diunggah atau diunduh dari Topview. Tanpa itu unggahan ditolak dengan pesan "ffprobe tidak ditemukan". `npm test` juga memakai `ffmpeg` untuk membuat MP3 dan M4A uji.

Cek kemiripan wajah (gambar panel terhadap detail wajah Karakter, `docs/kontrak-kemiripan-wajah.md`) butuh bobot model yang tidak ikut git. Unduh sekali, 39 MB dari repo resmi OpenCV Zoo dengan sha256 dicek:

```
npm run model:wajah
```

Tanpa bobot itu aplikasi tetap jalan; gambar yang seharusnya diukur diberi catatan "cek kemiripan wajah gagal" beserta sebabnya, dan bisa diukur ulang sesudah bobotnya ada. `npm run tauri:build` mengunduh dan memaketkannya sendiri.

## Aplikasi desktop NiteMovie (Tauri)

Keputusan Ay no. 23: NiteMovie dibungkus Tauri (Rust). Server Node dan tampilan `public/` tidak berubah; Tauri hanya membuka jendela dan menjalankan server sebagai proses anak. Versi Electron di bawah tetap ada sebagai cadangan sampai Ay menyetujui versi Tauri.

Build paket (butuh Rust/cargo, `webkit2gtk-4.1`, dan jaringan saat build pertama karena Tauri mengunduh linuxdeploy):

```
cd storyboard
npm install
npm run tauri:build
```

Hasilnya `src-tauri/target/release/bundle/appimage/NiteMovie_0.1.0_amd64.AppImage`. `tauri build` lebih dulu menjalankan `scripts/siapkan-tauri.mjs`, yang menyalin `server/`, `public/`, dan dependensi produksi ke `src-tauri/aplikasi-node/`; salinan itu ikut di dalam AppImage, jadi paket tidak bergantung pada folder repo. Untuk `cargo build` biasa di `src-tauri/`, jalankan `npm run tauri:siapkan` dulu.

- Versi dipatok: `tauri` 2.12.5, `tauri-build` 2.7.4, `tauri-plugin-single-instance` 2.5.5, `@tauri-apps/cli` 2.12.4 (devDependency npm). Semua rilis stabil yang sudah lebih dari dua minggu pada 25 November 2026. CLI lewat npm karena berupa biner jadi (satu paket npm), sedangkan `cargo install tauri-cli` harus mengompilasi ratusan crate.
- Node ikut di dalam paket: Node v24.22.3 (LTS, rilis 10 November 2026) resmi dari nodejs.org, hanya `bin/node` dan `LICENSE`. Skrip siapkan mengunduhnya sekali ke `src-tauri/target/unduhan-node/` dan menolak tarball yang sha256-nya tidak sama dengan baris di `SHASUMS256.txt` (dipatok di skrip). Bila Node bawaan tidak ada, aplikasi memakai `node` dari PATH, lalu `~/.local/bin/node`, `/usr/local/bin/node`, `/usr/bin/node`.
- Data: `~/.local/share/NiteMovie` (atau `$XDG_DATA_HOME/NiteMovie`), kecuali `STORYBOARD_DATA_DIR` diset. Saat pertama jalan, bila folder itu kosong dan `~/.copilot/jalur/film-render-topview/integrasi/storyboard/data` ada, isinya disalin sekali (folder lama tidak diubah atau dihapus). Folder data dibuat dengan izin 700 karena berisi token Topview.
- Port tetap 4317 (`STORYBOARD_PORT` untuk uji). Bila port dipakai, jendela menampilkan pesan "Port sedang dipakai" dan server tidak dijalankan.
- Satu instans: membuka lagi hanya memunculkan jendela yang ada. Menutup jendela mengirim SIGTERM ke server (sempat menyimpan `project.json`), lalu aplikasi keluar. Bila NiteMovie mati mendadak, server ikut berhenti (`PR_SET_PDEATHSIG`).
- Jendela hanya membuka halaman bawaan dan `http://localhost:<port>`. Alamat lain dan semua tab baru dibuka dengan `xdg-open` di browser bawaan. Halaman tidak diberi izin API Tauri apa pun (tanpa capability, `withGlobalTauri` mati); permintaan izin kamera, mikrofon, lokasi, dan notifikasi ditolak. CSP Tauri hanya berlaku untuk halaman bawaan (`src-tauri/halaman/`); halaman aplikasi dilayani server Node seperti sebelumnya.
- Ikon: ikon tema Adwaita `video-x-generic` (CC-BY-SA-3.0 atau LGPL-3.0) sampai ada logo resmi.

### Windows

Butuh Rust (target `x86_64-pc-windows-msvc`), WebView2, dan jaringan saat build pertama (Tauri mengunduh NSIS). `npm run tauri:build` menghasilkan `src-tauri/target/release/bundle/nsis/NiteMovie_0.1.0_x64-setup.exe`, installer per pengguna tanpa admin (ke `%LOCALAPPDATA%\NiteMovie`, shortcut Start Menu "NiteMovie"). Pengaturan khusus Windows ada di `src-tauri/tauri.windows.conf.json`.

- Node bawaan: `node-v24.22.3-win-x64.zip` resmi, sha256 dipatok di `scripts/siapkan-tauri.mjs`; hanya `node.exe` dan `LICENSE` yang ikut.
- Data: `%APPDATA%\NiteMovie`, kecuali `STORYBOARD_DATA_DIR` diset. Saat pertama jalan, bila folder itu kosong, isi `~\.buzz\REPOS\film-render-topview\storyboard\data` disalin sekali (sumber tidak diubah).
- Windows tidak punya SIGTERM: NiteMovie menjalankan server dengan `STORYBOARD_STOP_ON_STDIN_END=1` dan menutup stdin-nya saat jendela ditutup; server lalu menjalankan `shutdown()` yang sama (menyimpan `project.json`). Bila NiteMovie mati mendadak, server dan proses Claude/Codex anaknya ikut dimatikan lewat Job Object `KILL_ON_JOB_CLOSE`. Server jalan tanpa jendela konsol.
- Claude dan Codex dicari lewat variabel lingkungan pengguna `STORYBOARD_CLAUDE_BIN` dan `STORYBOARD_CODEX_BIN` (path ke `.exe`), karena pencarian di PATH hanya mengenal nama tanpa `.exe`.

### macOS

Butuh Rust dan Xcode Command Line Tools. `npm run tauri:build` menghasilkan `src-tauri/target/release/bundle/dmg/NiteMovie_0.1.0_aarch64.dmg` (Apple Silicon) atau `_x64.dmg` (Intel), sesuai Mac yang membangun. Pengaturan khusus macOS ada di `src-tauri/tauri.macos.conf.json`.

- Node bawaan: `node-v24.22.3-darwin-arm64.tar.gz` atau `-darwin-x64.tar.gz` resmi, sha256 dipatok di `scripts/siapkan-tauri.mjs`. Node 24 butuh macOS 13.5, jadi itu juga batas bawah aplikasinya.
- Data: `~/Library/Application Support/NiteMovie`, kecuali `STORYBOARD_DATA_DIR` diset.
- Tanda tangan ad-hoc (`signingIdentity: "-"`), tanpa sertifikat Apple Developer dan tanpa notarisasi. Gatekeeper menolak saat pertama dibuka; langkah membukanya ada di README utama.
- macOS tidak punya `PR_SET_PDEATHSIG`: server dijalankan dengan `STORYBOARD_STOP_ON_STDIN_END=1` dan pipa stdin yang dipegang NiteMovie. Bila NiteMovie mati mendadak, pipa tertutup dan server berhenti rapi. Menutup jendela tetap lewat SIGTERM.
- Alamat luar dibuka dengan `open`.
- Terbukti di runner GitHub macOS 15 (20 Desember 2026), Apple Silicon dan Intel: paket terbangun, `codesign --verify` lulus, `spctl` menolak (tanda tangan ad-hoc, sesuai perkiraan), dan `scripts/uji-paket.mjs` lulus. Belum pernah dipakai di Mac sungguhan, jadi alur Gatekeeper untuk berkas hasil unduhan belum dicoba.
- Keluar lewat Cmd+Q tidak melewati langkah "simpan sisa ketikan" yang dijalankan saat jendela ditutup. Server tetap berhenti rapi, tetapi ketikan pada setengah detik terakhir bisa belum terkirim.

### Paket rilis

Paket untuk halaman rilis GitHub dibangun `.github/workflows/rilis.yml` saat tag `v*` di-push: Linux (AppImage, `.deb`, `.rpm`), Windows (NSIS), dan macOS (dua `.dmg`). Tiap paket dibuka `scripts/uji-paket.mjs` di runner-nya sebelum diunggah. Workflow yang sama jalan tanpa membuat rilis pada PR yang mengubah pemaketan. Pada 20 Desember 2026 keempat job (Linux x64, Windows x64, macOS Apple Silicon, macOS Intel) lulus.

- Build Linux untuk rilis memakai `src-tauri/tauri.rilis-linux.conf.json`: tiga format paket, dan AppImage membawa plugin GStreamer dari Ubuntu 22.04 (`bundleMediaFramework: true`), karena plugin GStreamer sistem lain tidak cocok dengan pustaka GStreamer yang ikut di AppImage. Hanya plugin base dan good yang ikut (106 plugin, dicek dari isi AppImage), tanpa libav, jadi tidak ada dekoder H.264 dan AAC: klip MP4 dan lagu M4A tidak bisa diputar di AppImage rilis. libav tidak dipaketkan karena FFmpeg di Ubuntu dibangun dengan bagian GPL dan kedua codec itu berpaten. Pemutarannya sendiri belum diuji di AppImage rilis; kesimpulan ini dari daftar plugin dan dari hook AppImage yang hanya membaca plugin bawaan.
- Build lokal (`npm run tauri:build`) tetap seperti sebelumnya: AppImage tanpa plugin media, memakai GStreamer sistem di path Arch.
- Paket `.deb` merekomendasikan `gstreamer1.0-libav` supaya klip MP4 bisa diputar, dan `ffmpeg` untuk bagian Musik.
- Paket `.rpm` bergantung pada `libwebkit2gtk-4.1.so.0` dan `libgtk-3.so.0`. Dipasang dengan `dnf` di kontainer Fedora 45 bersih dan lulus `scripts/uji-paket.mjs` (20 Desember 2026); workflow rilis mengulang uji itu.

### Pasang AppImage di menu aplikasi

Tingkat pengguna, tanpa sudo. Perintah ini menimpa `~/.local/share/applications/nitemovie.desktop` (menu versi Electron), jadi jalankan setelah Ay setuju pindah ke Tauri. Tutup NiteMovie versi Electron dulu, supaya port 4317 bebas dan salinan data pertama memuat perubahan terakhir.

```
mkdir -p ~/Applications ~/.local/share/applications
cp src-tauri/target/release/bundle/appimage/NiteMovie_0.1.0_amd64.AppImage ~/Applications/NiteMovie.AppImage
chmod +x ~/Applications/NiteMovie.AppImage
sed "s|@APPIMAGE@|$HOME/Applications/NiteMovie.AppImage|" src-tauri/nitemovie.desktop > ~/.local/share/applications/nitemovie.desktop
update-desktop-database ~/.local/share/applications
```

Kembali ke Electron: jalankan lagi perintah `sed` di bagian "Pasang di menu aplikasi" di bawah.

## Aplikasi desktop NiteMovie (Electron, cadangan)

Server yang sama bisa jalan di dalam jendela Electron, tanpa browser:

```
cd storyboard
npm install     # sekali saja, ikut mengunduh Electron
npm run desktop
```

- Electron 45.3.0, devDependency terpatok. Dipilih karena rilis stabil terbaru dari seri 45 yang sudah lebih dari dua minggu dirilis (10 November 2026).
- Port tetap 4317 karena alamat kembali login Topview terdaftar ke port itu. Bila port sudah dipakai (misalnya `npm start` masih jalan), aplikasi menampilkan pesan lalu keluar, tidak pindah port diam-diam.
- Data tetap di `storyboard/data`, atau di `STORYBOARD_DATA_DIR` bila diset.
- Hanya satu jendela: membuka aplikasi lagi memunculkan jendela yang sudah ada. Menutup jendela menghentikan server.
- Jendela hanya menampilkan halaman aplikasi. Login Topview, canvas, dan "Buka berkas asli" dibuka di browser bawaan; setelah login di browser, jendela aplikasi ikut berstatus terhubung.
- Keamanan halaman: `contextIsolation` aktif, `nodeIntegration` mati, `sandbox` aktif, tanpa preload, semua permintaan izin (kamera, notifikasi, dan sejenisnya) ditolak.

### Pasang di menu aplikasi

Hanya di tingkat pengguna, tanpa sudo. Jalankan dari folder `storyboard` yang akan dipakai seterusnya, karena path-nya ditulis ke berkas menu:

```
mkdir -p ~/.local/share/applications
sed "s|@STORYBOARD@|$PWD|g" desktop/nitemovie.desktop > ~/.local/share/applications/nitemovie.desktop
update-desktop-database ~/.local/share/applications
```

Cari "NiteMovie" (atau "storyboard", "mv") di menu aplikasi. Kalau folder `storyboard` pindah, jalankan ulang perintah `sed` di atas dari folder barunya. Melepas dari menu: hapus `~/.local/share/applications/nitemovie.desktop`.

Ikon memakai ikon tema `video-x-generic` sampai ada logo resmi.

## Profil Claude Code

Tulisan Claude memakai Claude Code yang sudah login di komputer ini. Bila langganan satu profil kena batas pemakaian, pindah profil dari Pengaturan, bagian "Claude Code", atau dari "Ganti profil Claude Code" di pesan "Batas pemakaian Claude sudah tercapai".

- Profil adalah folder `.claude` (bawaan) atau `.claude-<nama>` di folder pengguna. Aplikasi hanya membaca nama foldernya, lalu menjalankan `claude` dengan `CLAUDE_CONFIG_DIR` ke folder terpilih.
- Pilihan berlaku untuk semua proyek dan tersimpan di folder data (`claude-profile.json`), jadi tetap dipakai setelah aplikasi dibuka lagi. Tanpa pilihan, aplikasi memakai profil dari lingkungannya sendiri.
- Aplikasi tidak pindah profil sendiri. Profil yang belum login tampil "belum login"; login ke profil itu dilakukan dari terminal.
- Rincian: `docs/kontrak-claude.md` bagian 9.

## Proyek

Halaman awal adalah menu proyek: daftar proyek (yang terakhir diubah di atas), form proyek baru, dan tombol hapus. Tiap proyek punya scene, gambar, canvas Topview, model, dan gaya visualnya sendiri.

- Proyek baru bisa kosong atau diisi 10 scene (12 panel) dari `Konsep Great To Grow.txt`. Pada isi awal itu, catatan adegan dan lirik memakai teks konsep apa adanya, sedangkan prompt panel adalah terjemahan catatan adegan ke bahasa Inggris dan masih draf.
- Alamat tiap proyek tetap: `#/p/<id proyek>/scene`, `/galeri`, `/pengaturan`, `/log`. Muat ulang halaman tetap di proyek yang sama, dan dua proyek bisa dibuka di dua tab browser.
- Di dalam proyek, judul di kiri atas ("Ganti proyek") kembali ke menu.
- Menghapus proyek memindahkan foldernya ke `data/trash-projects/`. Canvas di Topview tidak ikut dihapus. Proyek yang sedang membuat gambar tidak bisa dihapus.
- Koneksi Topview dan saldo kredit berlaku untuk semua proyek.

## Pemakaian pertama di satu proyek

1. Tab Pengaturan, tekan Hubungkan Topview (cukup sekali untuk semua proyek). Browser pindah ke halaman izin Topview, lalu kembali ke proyek yang sama.
2. Pilih canvas tujuan atau buat canvas baru. Sebaiknya satu canvas untuk satu proyek.
3. Pilih model, rasio, dan resolusi. Perkiraan kredit per gambar langsung tampil.
4. Tab Scene, pilih scene, sunting prompt panel, tekan Generate gambar. Dialog menampilkan prompt akhir, parameter, biaya, dan sisa saldo. Kredit baru terpakai setelah tombol Generate di dialog itu ditekan.

## Cara kerja generate

Aplikasi menjadi klien MCP sendiri ke `https://mcp-browser.topview.ai` (OAuth dengan PKCE, klien terdaftar otomatis). Satu gambar melewati urutan tool berikut:

| Langkah | Tool MCP | Berbayar |
| --- | --- | --- |
| Baca model dan parameter yang sah | `get_topview_canvas_generation_capabilities` | tidak |
| Perkiraan biaya dan saldo | `topview_estimate_task_credits`, `topview_get_credit` | tidak |
| Cari slot kosong di canvas | `get_topview_canvas_state` | tidak |
| Pesan gambar | `submit_topview_canvas_generation_task` | ya |
| Pantau sampai selesai | `refresh_topview_canvas_generation_task` | tidak |
| Ambil tautan unduh, salin berkas | `download_topview_canvas_nodes` | tidak |

Gambar tetap ada sebagai kartu di Canvas Topview (satu baris per scene), jadi nanti bisa dipakai sebagai `start_frame` untuk video tanpa unggah ulang. Tiap gambar di aplikasi menyimpan `nodeId` kartunya.

Kalau pemantauan atau penyalinan gagal setelah gambar dipesan, panel menawarkan "Cek lagi tanpa kredit baru". Itu melanjutkan pesanan yang sama, tidak memesan ulang.

## Data

Semua ada di `storyboard/data/` (tidak ikut git):

| Lokasi | Isi |
| --- | --- |
| `projects/<id>/project.json` | Scene, panel, pengaturan, dan daftar gambar satu proyek |
| `projects/<id>/images/` | Hasil generate proyek itu. Gambar yang diberi bar hitam sinema punya pasangan `<id>-asli.png`, berkas aslinya tanpa bar (`docs/kontrak-bar-sinema.md`) |
| `projects/<id>/trash/` | Gambar yang dihapus dari proyek (dipindah, tidak dimusnahkan) |
| `trash-projects/` | Folder proyek yang dihapus |
| `auth.json` | Pendaftaran klien dan token OAuth Topview. Rahasia. |
| `log.jsonl` | Arsip log semua proyek |
| `claude-profile.json` | Profil Claude Code yang dipilih di Pengaturan, berlaku untuk semua proyek. Tidak ada berarti ikut lingkungan aplikasi |

Di luar `data/`: `storyboard/models/` berisi bobot model cek kemiripan wajah (tidak ikut git, `npm run model:wajah`).

Data versi pertama (satu proyek langsung di `data/`) dipindahkan otomatis ke `projects/<id>/` saat server mulai.

Port bawaan 4317. Mengganti port (`STORYBOARD_PORT`) membuat aplikasi mendaftar sebagai klien baru dan perlu login ulang, karena alamat kembali OAuth memuat port.

## Tes

```
npm test
```

1.026 tes pada 20 Desember 2026: tes unit dan tes integrasi yang menjalankan server sungguhan dan klien MCP sungguhan melawan server MCP tiruan (`test/fake-topview.mjs`). Tes tidak memakai kredit dan butuh Node 22 atau lebih baru. `npm test` menjalankan empat berkas tes sekaligus, bukan sebanyak inti CPU: pada 12 inti yang semuanya sibuk, tes berbatas waktu dan satu tes jaringan lokal gagal bergantian. `npm run test:ci` menjalankan dua berkas sekaligus untuk runner GitHub yang lebih kecil (Linux, Windows, dan macOS).

Yang sudah terbukti (24 November 2026):

- Lewat tes integrasi: menu proyek (buat, daftar, hapus), isolasi antarproyek, alur kirim, pantau, unduh, simpan, generate ulang, batch tiga panel, gagal di Topview, `capabilityVersion` kedaluwarsa, dan lanjut setelah unduhan gagal.
- Dengan akun Topview asli, lewat aplikasi ini: login OAuth sampai token tersimpan, baca saldo, daftar canvas, daftar 33 model gambar, dan perkiraan biaya. Server MCP menerima klien ini tanpa header `X-Topview-Plugin-*` milik plugin resmi.
- Pesanan gambar sampai ke Topview dan ditolak di sana: "Please subscribe to generate." Tidak ada kredit terpotong. Artinya akun belum berlangganan paket. Pesan itu tampil di panel beserta penjelasannya.
- Antarmuka di Chrome pada lebar 360, 390, 1024, dan 1440px: tanpa overflow mendatar, tanpa error konsol, Escape menutup dialog dan fokus kembali ke pemicunya. Target sentuh mengikuti aturan baru: kontrol minimal 44px di layar sentuh dan di bawah lebar 860px, 36px untuk mouse di 860px ke atas, rel 44px. Seluruh baris ini belum diuji ulang setelah tampilan baru (tema gelap), sampai ada bukti review visual dan QA.

Yang belum terbukti, karena butuh akun yang sudah berlangganan:

- Jawaban asli `submit` saat diterima, `refresh`, dan `download`. Parser mengikuti dokumen kontrak plugin, dengan cadangan membaca teks `key=value`.

Kalau generate gagal, tab Log mencatat tahap dan pesan dari Topview.

## Data uji

Untuk melihat semua keadaan Galeri dan Scene tanpa akun Topview dan tanpa kredit:

```
cd storyboard
STORYBOARD_DATA_DIR=$(mktemp -d) STORYBOARD_PORT=4318 node scripts/data-uji.mjs --serve
```

Buka http://localhost:4318. Skrip mengisi folder itu dengan satu proyek "Data uji galeri" (10 scene, 12 panel dari Konsep Great To Grow), lalu menjalankan server bersama server MCP tiruan (`test/fake-topview.mjs`): Topview tampil terhubung dengan saldo 10 kredit dan canvas "Canvas lama" sudah terpilih. Tanpa `--serve`, skrip hanya mengisi folder. Menjalankan `--serve` lagi dengan folder yang sama memakai isi yang sudah ada.

| Panel | Keadaan |
| --- | --- |
| 04 Segi lima dari atas | 3 versi, yang aktif versi 2 (12 gambar total, 10 gambar aktif) |
| 05 Pose Box | gagal di tahap kirim: "Please subscribe to generate." |
| 07 Satu sorot | kosong, tanpa gambar dan tanpa job |
| sembilan panel lain | satu gambar aktif |

Gambarnya SVG placeholder bertulisan "DATA UJI" dengan nomor scene dan panel, bukan foto dan bukan hasil generate.

Keadaan antre dan sedang dibuat tidak bisa disimpan statis (server membuang job antre saat mulai). Untuk melihatnya, tekan Generate di panel kosong: server tiruan menjawab "sedang dibuat" selama sekitar 8 kali jeda cek (bawaan 4 detik, ubah dengan `STORYBOARD_POLL_MS`), lalu menyimpan PNG 1x1. Prompt yang memuat kata `GAGAL` berakhir gagal di tahap pantau.

Pengaman: skrip menolak jalan bila `STORYBOARD_DATA_DIR` kosong, menunjuk ke `storyboard/data` atau isinya, atau menunjuk ke folder berisi yang bukan buatan skrip ini. Mode `--serve` menolak port 4317. Server tidak pernah menghubungi Topview asli.

## Desain

Tema gelap saja: still sinematik menjadi satu-satunya warna jenuh di layar, dan gambar tetap duduk di bingkai hitam seperti lembar kontak. Kedalaman hanya dari tiga permukaan (latar, panel, terangkat), tanpa garis tepi pulau dan tanpa bayangan. Satu aksen kuning berarti aktif atau terpilih, ditambah tombol Generate dan penanda proses berjalan; cincin fokus memakai warna teks. Label mono untuk nomor proyek, scene, dan panel. Teks paling kecil 12px, bobot 400 dan 700. Font Lato dilayani dari `node_modules`, tanpa CDN. Nilai token berasal dari `docs/rencana-ui-referensi-4/SPEK-VISUAL.md` bagian 1.

Kontras WCAG 2.x, dihitung dari hex token di `public/styles.css` dengan `contrast-check.py` (skill `antislop-human`):

| Pasangan | Rasio | Batas |
| --- | --- | --- |
| Teks utama di latar #DEDBD3 / #0A0902 | 14,42:1 | 4,5:1 |
| Teks utama di panel #161512 | 13,20:1 | 4,5:1 |
| Teks utama di permukaan terangkat #2B2A26 | 10,38:1 | 4,5:1 |
| Teks utama di hover panel #211F1B | 11,89:1 | 4,5:1 |
| Teks utama di hover terangkat #36342F | 8,99:1 | 4,5:1 |
| Teks sekunder #A3A097 di latar | 7,63:1 | 4,5:1 |
| Teks sekunder di panel | 6,98:1 | 4,5:1 |
| Teks sekunder di terangkat | 5,49:1 | 4,5:1 |
| Teks sekunder di hover panel | 6,29:1 | 4,5:1 |
| Teks sekunder di hover terangkat | 4,76:1 | 4,5:1 |
| Aksen #F9D630 di panel (penanda) | 12,77:1 | 3:1 |
| Teks di tombol aksen | 13,95:1 | 4,5:1 |
| Teks di tombol aksen saat hover #EDC300 | 11,78:1 | 4,5:1 |
| Teks galat #E2553C di latar | 5,32:1 | 4,5:1 |
| Teks galat di panel | 4,87:1 | 4,5:1 |
| Teks di tombol bahaya saat hover | 5,32:1 | 4,5:1 |
| Garis isian #7C786E di panel / latar / terangkat | 4,15 / 4,53 / 3,26:1 | 3:1 |
| Teks utama di scrim bingkai di atas piksel putih (#474747) | 6,72:1 | 4,5:1 |

Larangan pakai yang lahir dari angka ini: teks galat hanya di atas latar atau panel (di terangkat 3,83:1, di hover panel 4,39:1); di atas gambar hanya teks utama (teks sekunder di scrim 3,55:1); item aktif di daftar tidak dibedakan dari latar terangkat saja (1,27:1 terhadap panel), jadi judulnya juga tebal.

## Belum dibuat

Ekspor ZIP dan menduplikasi proyek.
