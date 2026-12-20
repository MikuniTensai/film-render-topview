# NiteMovie

Papan storyboard desktop untuk video musik. Susun scene dan panel, buat gambar dan klip lewat akun Topview milikmu sendiri, dan simpan semua hasilnya di komputermu.

[![Rilis terbaru](https://img.shields.io/github/v/release/MikuniTensai/film-render-topview?label=rilis)](https://github.com/MikuniTensai/film-render-topview/releases/latest)
[![Tes](https://github.com/MikuniTensai/film-render-topview/actions/workflows/tes.yml/badge.svg)](https://github.com/MikuniTensai/film-render-topview/actions/workflows/tes.yml)
[![Lisensi Apache-2.0](https://img.shields.io/badge/lisensi-Apache--2.0-blue)](LICENSE)

![Layar Scene NiteMovie: daftar scene di kiri, panel dan prompt visual di tengah, lirik dan catatan adegan di kanan](storyboard/docs/gambar/layar-scene.png)

Gambar di atas memakai data uji bawaan repo (`scripts/data-uji.mjs`), bukan hasil generate.

<details>
<summary>English summary</summary>

NiteMovie is a desktop storyboard for music videos. You lay out scenes and panels, generate panel images and video clips through your own Topview account (over Topview's MCP server), and keep every result on your own machine. The interface is in Indonesian. Installers for Windows, macOS, and Linux are on the [releases page](https://github.com/MikuniTensai/film-render-topview/releases/latest). The project is not affiliated with Topview. Licensed under Apache-2.0.

</details>

## Unduh

Semua paket ada di [halaman rilis](https://github.com/MikuniTensai/film-render-topview/releases/latest).

| Sistem | Berkas | Keterangan |
| --- | --- | --- |
| Windows 10 dan 11, x64 | `NiteMovie_<versi>_x64-setup.exe` | Pemasang per pengguna, tanpa hak admin |
| macOS 13.5 ke atas, Apple Silicon | `NiteMovie_<versi>_aarch64.dmg` | Mac dengan chip M1 atau lebih baru |
| macOS 13.5 ke atas, Intel | `NiteMovie_<versi>_x64.dmg` | |
| Debian 12, Ubuntu 22.04, dan turunannya | `NiteMovie_<versi>_amd64.deb` | Disarankan untuk Linux |
| Fedora dan openSUSE | `NiteMovie-<versi>-1.x86_64.rpm` | |
| Distro Linux lain | `NiteMovie_<versi>_amd64.AppImage` | Lihat catatan codec di bawah |

Paket belum ditandatangani dengan sertifikat berbayar, jadi tiap sistem menampilkan peringatan saat pertama dibuka. Langkahnya:

<details>
<summary>Windows</summary>

1. Jalankan berkas `-setup.exe`. Bila muncul "Windows protected your PC", pilih **More info**, lalu **Run anyway**.
2. Aplikasi terpasang di `%LOCALAPPDATA%\NiteMovie` dan muncul di Start Menu sebagai NiteMovie.

NiteMovie memakai WebView2. Windows 11 sudah membawanya. Di Windows 10 yang belum punya, pemasang mengunduhnya.

</details>

<details>
<summary>macOS</summary>

1. Buka berkas `.dmg`, lalu seret NiteMovie ke folder Applications.
2. Buka NiteMovie. macOS akan menolak karena aplikasinya belum dinotarisasi Apple.
3. Buka **System Settings**, **Privacy & Security**, gulir ke bawah, lalu pilih **Open Anyway** untuk NiteMovie.

Cara lain lewat Terminal:

```bash
xattr -dr com.apple.quarantine /Applications/NiteMovie.app
```

</details>

<details>
<summary>Linux</summary>

```bash
# Debian, Ubuntu
sudo apt install ./NiteMovie_<versi>_amd64.deb

# Fedora
sudo dnf install ./NiteMovie-<versi>-1.x86_64.rpm

# AppImage
chmod +x NiteMovie_<versi>_amd64.AppImage
./NiteMovie_<versi>_amd64.AppImage
```

Catatan codec: paket `.deb` dan `.rpm` memutar audio dan video dengan GStreamer dari sistem. Untuk klip MP4 (H.264), pasang `gstreamer1.0-libav` di Debian dan Ubuntu, atau paket setaranya di distro lain. AppImage membawa plugin GStreamer dasar saja, tanpa codec H.264 dan AAC, jadi klip MP4 tidak bisa diputar di dalam AppImage.

</details>

Untuk memastikan berkas yang diunduh sama dengan yang dibangun dari repo ini, cocokkan dengan `SHA256SUMS.txt` di halaman rilis, atau cek buktinya:

```bash
gh attestation verify NiteMovie_<versi>_amd64.deb --repo MikuniTensai/film-render-topview
```

## Yang bisa dilakukan

- **Scene dan panel.** Tiap proyek berisi daftar scene. Tiap panel punya prompt visual, catatan adegan, dan lirik bagiannya. Scene bisa disusun dari bagian lirik lagu berikut rentang waktunya.
- **Gambar panel lewat Topview.** Sebelum kredit terpakai, dialog menampilkan prompt akhir, parameter, perkiraan kredit, dan sisa saldo. Tiap panel menyimpan semua versinya.
- **Aset sebagai acuan.** Karakter (beserta detail wajah dan busananya), properti, lingkungan, dan gaya disimpan sebagai aset proyek. Ketik `@` di prompt untuk menyebut aset supaya ikut terkirim sebagai gambar acuan.
- **Klip video.** Klip dibuat dari gambar panel dengan model video yang tersedia di akun Topview.
- **Musik.** Lirik dan versi lagu disimpan per proyek. Lagu bisa diunggah atau dibuat lewat Topview.
- **Tandai bagian.** Bagian gambar yang meleset bisa ditandai dan dibuat ulang bagian itu saja. Hasilnya menjadi versi baru, versi lama tidak berubah.
- **Cek kemiripan wajah.** Gambar hasil generate diukur terhadap detail wajah Karakter dengan model YuNet dan SFace yang jalan di komputer sendiri.
- **Galeri, antrean, dan log.** Semua gambar proyek, semua pekerjaan yang sedang berjalan, dan catatan tiap tahap generate.

![Layar Galeri NiteMovie: gambar aktif tiap panel, deretan versi, dan log pesanan](storyboard/docs/gambar/layar-galeri.png)

## Yang perlu disiapkan

- **Akun Topview dan kredit.** Generate gambar, klip, dan musik memakai kredit di akunmu. NiteMovie tidak menjual atau menyediakan kredit. Login dilakukan dari tab Pengaturan lewat halaman izin Topview di browser.
- **Claude Code atau Codex CLI (opsional).** Fitur tulisan (mengisi survei proyek baru, menulis scene) memakai Claude Code yang sudah login di komputermu. Tandai bagian bisa memakai Codex CLI. Tanpa keduanya, fitur lain tetap jalan.

NiteMovie tidak berafiliasi dengan Topview. Nama Topview dipakai hanya untuk menyebut layanan yang dihubungi aplikasi.

## Cara kerja

```mermaid
flowchart LR
  J["Jendela NiteMovie (Tauri)"] --> S["Server lokal Node, 127.0.0.1:4317"]
  S --> D[("Folder data di komputer ini")]
  S -->|"MCP dan OAuth"| T["Topview: gambar, klip, musik"]
  S -.->|opsional| C["Claude Code dan Codex CLI"]
  S --> W["Model wajah lokal: YuNet dan SFace"]
```

Jendela aplikasi hanya menampilkan halaman dari server lokal. Server itu menjadi klien MCP ke `https://mcp-browser.topview.ai` dan memesan generate atas nama akunmu. Paket rilis sudah membawa Node.js sendiri, jadi tidak perlu memasang Node.

## Data dan privasi

- Proyek, gambar, klip, dan log disimpan di komputermu:

  | Sistem | Lokasi |
  | --- | --- |
  | Windows | `%APPDATA%\NiteMovie` |
  | macOS | `~/Library/Application Support/NiteMovie` |
  | Linux | `~/.local/share/NiteMovie` |

- Token login Topview ada di `auth.json` di folder itu. Jangan dibagikan.
- Server lokal hanya menerima sambungan dari komputer yang sama.
- Cek kemiripan wajah berjalan di perangkat. Gambar tidak dikirim ke layanan lain untuk pengukuran itu.
- Prompt dan gambar acuan yang kamu pilih dikirim ke Topview saat generate, dan ke Claude Code atau Codex saat fitur itu dipakai.

## Status

Versi 0.1.0, masih dikembangkan. Yang sudah dan belum terbukti:

| Hal | Keadaan |
| --- | --- |
| Tes otomatis | 1.026 tes, memakai server MCP tiruan, tanpa akun dan tanpa kredit. Dijalankan di Linux, Windows, dan macOS pada tiap perubahan |
| Akun Topview asli | Login, saldo, daftar canvas, daftar model, perkiraan biaya, dan klip video sampai berkasnya tersimpan sudah jalan (November 2026) |
| Linux dan Windows | Dipakai tim di Linux berbasis Arch dan di Windows |
| macOS | Paket dibangun dan diuji otomatis di runner GitHub (aplikasi terbuka, server menjawab). Belum pernah dicoba tim di Mac sungguhan |
| Paket `.rpm` | Dibangun, belum diuji |
| Lip sync ke lagu unggahan | Belum terbukti |

Antarmuka hanya berbahasa Indonesia.

## Untuk pengembang

Kode aplikasi ada di `storyboard/`: server Node tanpa langkah build (`server/`), tampilan dengan `htm` (`public/`), dan pembungkus desktop Tauri 2 (`src-tauri/`).

```bash
cd storyboard
npm install
npm start          # buka http://localhost:4317
npm test           # butuh Node 22 atau lebih baru
```

Melihat semua layar tanpa akun Topview dan tanpa kredit:

```bash
STORYBOARD_DATA_DIR=$(mktemp -d) STORYBOARD_PORT=4318 node scripts/data-uji.mjs --serve
```

Membangun paket desktop untuk sistem yang sedang dipakai (butuh Rust, dan di Linux `webkit2gtk-4.1`):

```bash
npm run tauri:build
node scripts/uji-paket.mjs <berkas hasil build>   # buka paketnya, cek server menjawab dan ikut berhenti
```

Rincian tiap bagian ada di [`storyboard/README.md`](storyboard/README.md) dan dokumen kontrak di [`storyboard/docs/`](storyboard/docs/).

### Membuat rilis

1. Samakan nomor versi di `storyboard/package.json`, `storyboard/src-tauri/tauri.conf.json`, dan `storyboard/src-tauri/Cargo.toml`.
2. Buat tag `v<versi>` di commit itu, lalu push tagnya.
3. Workflow [Rilis](.github/workflows/rilis.yml) membangun paket di Linux, Windows, dan macOS, menguji tiap paket, lalu membuat draf rilis berisi paket, `SHA256SUMS.txt`, dan bukti asal build.
4. Periksa drafnya di halaman rilis, lalu terbitkan.

## Isi repo

| Path | Isi |
| --- | --- |
| `storyboard/` | Aplikasi NiteMovie beserta tes dan dokumennya |
| `Konsep Great To Grow.txt` | Konsep video musik "Great To Grow", proyek pertama yang dikerjakan dengan aplikasi ini |
| `CLAUDE.md` | Catatan kerja proyek untuk agen pengodean |
| `.github/workflows/` | Tes otomatis dan pembuatan rilis |

## Lisensi

Kode sumber berlisensi [Apache License 2.0](LICENSE). Komponen pihak ketiga yang ikut di paket rilis tercantum di [NOTICE](NOTICE).
