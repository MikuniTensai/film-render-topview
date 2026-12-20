# NiteMovie

Papan storyboard desktop untuk video musik. Susun scene dan panel, buat gambar dan klip lewat akun Topview milikmu sendiri, dan simpan semua hasilnya di komputermu.

[![Rilis terbaru](https://img.shields.io/github/v/release/MikuniTensai/film-render-topview?label=rilis)](https://github.com/MikuniTensai/film-render-topview/releases/latest)
[![Tes](https://github.com/MikuniTensai/film-render-topview/actions/workflows/tes.yml/badge.svg?branch=main)](https://github.com/MikuniTensai/film-render-topview/actions/workflows/tes.yml)
[![Lisensi Apache-2.0](https://img.shields.io/badge/lisensi-Apache--2.0-blue)](LICENSE)

![Layar Scene NiteMovie: daftar scene di kiri, panel dan prompt visual di tengah, lirik dan catatan adegan di kanan](storyboard/docs/gambar/layar-scene.png)

Gambar di atas memakai data uji bawaan repo (`scripts/data-uji.mjs`), bukan hasil generate.

<details>
<summary>English summary</summary>

NiteMovie is a desktop storyboard for music videos. You lay out scenes and panels, generate panel images and video clips through your own Topview account (over Topview's MCP server), and keep every result on your own machine. The interface is in Indonesian. Installers for Windows, macOS, and Linux are on the [releases page](https://github.com/MikuniTensai/film-render-topview/releases/latest). The project is not affiliated with Topview. Licensed under Apache-2.0.

</details>

## Unduh

Ambil berkas untuk sistemmu dari [rilis terbaru](https://github.com/MikuniTensai/film-render-topview/releases/latest).

| Sistem | Berkas | Cara pasang |
| --- | --- | --- |
| Windows x64 | `NiteMovie_<versi>_x64-setup.exe` | Jalankan pemasangnya. Terpasang untuk pengguna yang sedang login, tanpa hak admin |
| macOS 13.5 ke atas, Apple Silicon | `NiteMovie_<versi>_aarch64.dmg` | Buka `.dmg`, seret NiteMovie ke Applications |
| macOS 13.5 ke atas, Intel | `NiteMovie_<versi>_x64.dmg` | Sama seperti di atas |
| Debian 12, Ubuntu 22.04, dan turunannya | `NiteMovie_<versi>_amd64.deb` | `sudo apt install ./NiteMovie_<versi>_amd64.deb` |
| Fedora | `NiteMovie-<versi>-1.x86_64.rpm` | `sudo dnf install ./NiteMovie-<versi>-1.x86_64.rpm` |
| Distro Linux lain | `NiteMovie_<versi>_amd64.AppImage` | `chmod +x` lalu jalankan berkasnya |

Di Linux, pilih `.deb` atau `.rpm` bila distromu cocok. AppImage tidak membawa dekoder H.264 dan AAC (alasan lisensi dan paten), jadi klip MP4 dan lagu M4A tidak bisa diputar di dalam aplikasi. Berkasnya tetap tersimpan di folder data dan bisa dibuka dengan pemutar lain. Paket `.deb` dan `.rpm` memakai GStreamer milik sistem: pasang `gstreamer1.0-libav` (Debian, Ubuntu) atau padanannya di distro lain supaya klip bisa diputar.

### Saat pertama dibuka

Paket belum ditandatangani dengan sertifikat berbayar, jadi sistem menampilkan peringatan.

- **Windows.** SmartScreen menampilkan "Windows protected your PC". Pilih **More info**, lalu **Run anyway**.
- **macOS.** Gatekeeper menolak aplikasinya pada percobaan pertama. Buka **System Settings > Privacy & Security**, gulir ke bawah, lalu pilih **Open Anyway** untuk NiteMovie. Cara lain lewat Terminal: `xattr -dr com.apple.quarantine /Applications/NiteMovie.app`.
- **AppImage.** Kalau muncul galat FUSE, pasang `libfuse2` atau jalankan dengan `--appimage-extract-and-run`.

Langkah Windows dan macOS di atas mengikuti perilaku umum kedua sistem untuk aplikasi tanpa sertifikat. Yang sudah dicek pada paket ini: tanda tangan ad-hoc di macOS sah dan `spctl` menolaknya, seperti yang diperkirakan. Alur klik di layarnya belum kami coba sendiri pada berkas hasil unduhan.

### Memeriksa unduhan

Tiap rilis menyertakan `SHA256SUMS.txt`. Paket juga membawa bukti asal build dari GitHub Actions:

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing    # di macOS: shasum -a 256 -c SHA256SUMS.txt --ignore-missing
gh attestation verify <berkas> --repo MikuniTensai/film-render-topview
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
- **ffmpeg.** Bagian Musik memeriksa tiap berkas audio dengan `ffprobe`, yang ikut dalam ffmpeg: saat lagu atau rekaman suara diunggah, dan saat lagu hasil generate disimpan. Tanpa ffmpeg berkasnya ditolak dengan pesan "ffprobe tidak ditemukan"; bagian lain tetap jalan. Pasang lewat `winget install Gyan.FFmpeg` (Windows), `brew install ffmpeg` (macOS), atau paket `ffmpeg` di distro Linux.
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
| Tes otomatis | 1.026 tes dengan server MCP tiruan, tanpa akun dan tanpa kredit. Dijalankan GitHub Actions di Ubuntu, Windows, dan macOS pada tiap push dan PR |
| Akun Topview asli | Login, saldo, daftar canvas, daftar model, perkiraan biaya, dan klip video sampai berkasnya tersimpan sudah jalan (November 2026) |
| Linux | Dipakai tim di Linux berbasis Arch. AppImage dan `.deb` rilis lulus uji paket di Ubuntu 22.04, `.rpm` di Fedora 45. Distro lain belum dicoba |
| Windows | Dipakai tim lewat pemasang NSIS. Pemasang rilis lulus uji paket di Windows Server 2025 |
| macOS | Paket Apple Silicon dan Intel lulus uji paket di runner macOS 15. Belum pernah dipakai tim di Mac sungguhan |
| Lip sync ke lagu unggahan | Belum terbukti |

Uji paket berarti: paket dipasang atau dibuka, jendela aplikasi tampil, server lokal menjawab, dan server ikut berhenti saat aplikasi dimatikan mendadak. Isi fitur tidak diuji lewat paket, hanya lewat tes otomatis.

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
