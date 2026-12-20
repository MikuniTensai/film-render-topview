## Unduh

| Sistem | Berkas |
| --- | --- |
| Windows x64 | `NiteMovie_*_x64-setup.exe` |
| macOS 13.5 ke atas, Apple Silicon | `NiteMovie_*_aarch64.dmg` |
| macOS 13.5 ke atas, Intel | `NiteMovie_*_x64.dmg` |
| Debian 12, Ubuntu 22.04, dan turunannya | `NiteMovie_*_amd64.deb` |
| Fedora | `NiteMovie-*.x86_64.rpm` |
| Distro Linux lain | `NiteMovie_*_amd64.AppImage` |

Paket belum ditandatangani dengan sertifikat berbayar, jadi Windows dan macOS menampilkan peringatan saat pertama dibuka. Langkah membukanya ada di [README](https://github.com/MikuniTensai/film-render-topview#unduh).

Di Linux, pilih `.deb` atau `.rpm` bila distromu cocok: AppImage tidak membawa dekoder H.264 dan AAC, jadi klip MP4 dan lagu M4A tidak bisa diputar di dalamnya.

Bagian Musik butuh `ffmpeg` terpasang di komputer (untuk `ffprobe`).

Cocokkan unduhan dengan `SHA256SUMS.txt`, atau cek bukti asal build:

```bash
gh attestation verify <berkas> --repo MikuniTensai/film-render-topview
```

Generate gambar, klip, dan musik memakai kredit di akun Topview milikmu sendiri. NiteMovie tidak berafiliasi dengan Topview.
