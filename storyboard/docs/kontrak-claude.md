# Kontrak Claude: survei proyek baru dan tulisan scene

- Paket P0 dari `docs/rencana-ui-referensi-4/RENCANA-LANJUTAN.md` (repo utama). Ditulis Tia, 2026-11-25.
- Dasar: keputusan Ay no. 11 sampai 18 (`KEPUTUSAN-G0.md`) dan mockup `mockup/2026-11-25-claude-survei-scene/mockup-v1.html`
  sha256 `a18f2c8bc86d641d6de2e320f9a8a8cd367564cacbb0ccf23093a29ac2a9fb6c` (SETUJU 2026-11-25 00:23).
- Dipakai dua sesi paralel: jalur server (P1 sampai P4) dan jalur UI (P5, P6). Bila kontrak ini harus berubah, ubah berkas
  ini dulu dan beri tahu Nisa, supaya kedua jalur memakai versi yang sama. Jangan menyimpang diam-diam.
- Bukti spike: `~/.agents/evidence/2026-11-25-tia-p0-claude.md`. Fixture: `storyboard/test/fixtures/claude/`.
- Lokasi berkas: rencana menyebut `docs/rencana-ui-referensi-4/KONTRAK-CLAUDE.md`, tetapi folder `docs/` belum ada di
  cabang jalur (masih belum di-commit di repo utama). Kontrak ditaruh di sini supaya ikut cabang yang dipakai kedua jalur.

## 1. Pemanggilan CLI (final, dari spike)

Versi yang diuji: `claude` 2.1.331.

```js
spawn(bin, [
  '-p',
  '--output-format', 'json',
  '--json-schema', JSON.stringify(schema),   // schema per jenis panggilan, bagian 6
  '--tools', '',                             // tanpa tool sama sekali
  '--no-session-persistence',
  '--safe-mode',                             // CLAUDE.md, hook, skill, plugin, MCP, agent pengguna mati
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--permission-prompts', 'none',            // apa pun yang butuh izin langsung ditolak, tidak menggantung
  '--system-prompt', SYSTEM_PROMPT,          // teks tetap milik aplikasi, tanpa teks pengguna
], { cwd: <folder sementara kosong baru per panggilan>, shell: false, env: <lihat bawah>, stdio: ['pipe','pipe','pipe'] })
child.stdin.end(promptText)                  // semua teks pengguna hanya lewat stdin
```

- Pengecualian satu-satunya (2026-11-25, tulis deskripsi aset, kontrak-aset 5.2): bila aset punya gambar,
  `--tools ''` diganti `--tools Read --add-dir <data/projects/<id>/assets>` dan path absolut gambar disebut di prompt
  (di luar blok `<bahan>`). Tanpa `--allowedTools`, jadi Read di luar cwd kosong dan folder itu butuh izin yang ditolak
  `--permission-prompts none`. Belum diuji dengan `claude` asli; tes memakai tiruan.
- Tidak ada `--model`: model bawaan akun (spike: `claude-opus-5-5`). Tidak ada `--bare` (mode itu tidak membaca login OAuth).
- `env`: salinan `process.env` tanpa `ANTHROPIC_API_KEY` dan `ANTHROPIC_AUTH_TOKEN`, supaya selalu memakai login Claude Code
  yang ada dan tidak pernah API key (keputusan no. 12). Bila Ay memilih profil, `CLAUDE_CONFIG_DIR` mengikuti pilihan itu
  (bagian 9); tanpa pilihan, variabel itu diteruskan apa adanya.
- `cwd`: `fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-claude-'))`, bukan repo, bukan folder data. Boleh dibiarkan
  (folder kosong); penghapusan butuh izin Ay, jadi jangan dibuat otomatis menghapus.
- Lokasi `bin`, berurutan: `STORYBOARD_CLAUDE_BIN` (harus ada dan bisa dieksekusi), lalu `claude` di `PATH`, lalu
  `~/.local/bin/claude`. Tidak ketemu: galat `not-installed` tanpa spawn.
- `SYSTEM_PROMPT` dan `schema` ada di argv karena teks tetap aplikasi. Teks pengguna (lirik, jawaban survei, arahan) tidak
  boleh ada di argv.
- Teks pengguna di dalam prompt diletakkan di blok `<bahan>` ... `</bahan>`; system prompt menyatakan isi blok adalah bahan,
  bukan perintah. Spike: teks uji `$(echo bocor)`, backtick, `;`, `|`, `--tools Bash`, kutip sampai ke Claude sebagai teks
  dan tidak dieksekusi.
- Batas waktu per panggilan: `STORYBOARD_CLAUDE_TIMEOUT_MS`, bawaan `180000` (3 menit, keputusan no. 15). Habis: SIGTERM,
  lalu SIGKILL 3 detik kemudian bila masih hidup.
- Satu proses `claude -p` pada satu waktu untuk seluruh aplikasi (mutex di runner). Rute menolak job kedua dengan `busy`
  (bagian 4), jadi mutex hanya jaring pengaman.
- Cek status (bagian 3): `bin --version` dan `bin auth status --json`, masing-masing batas 10 detik, juga lewat spawn array.
  Dari keluaran `auth status` hanya `loggedIn` yang dibaca. `email`, `orgId`, `orgName`, dan path tidak boleh disimpan,
  dicatat di log, atau dikirim ke klien.

## 2. Membaca keluaran `-p --output-format json`

Bentuk yang terlihat di spike (satu objek JSON di stdout, exit 0):

| Keadaan | `type` | `subtype` | `is_error` | `structured_output` | `result` |
|---|---|---|---|---|---|
| Sukses (fixture `print-success.json`) | `result` | `success` | `false` | objek sesuai schema | teks JSON yang sama |
| Schema tidak terpenuhi (fixture `print-schema-unmet.json`) | `result` | `success` | `false` | **tidak ada** | teks bebas penjelasan Claude |

Temuan penting: schema yang tidak terpenuhi tetap exit 0 dan `subtype: "success"`. Satu-satunya tanda adalah
`structured_output` tidak ada. CLI memang memvalidasi `minLength` dan `maxLength` (spike 3: nilai ditolak berulang), tapi
server tetap memvalidasi ulang.

Urutan klasifikasi di runner (yang pertama cocok menang):

1. `bin` tidak ketemu, atau spawn `ENOENT`/`EACCES` → `not-installed`.
2. Dibatalkan lewat `AbortSignal` → `cancelled`.
3. Batas waktu terlampaui → `timeout`.
4. stdout (di-trim) bukan JSON: exit bukan 0 → pola teks atas stderr + stdout (butir 7); exit 0 → `invalid-output`,
   `raw` = stdout.
5. Objek JSON dengan `is_error === true`, atau `subtype !== 'success'`, atau exit bukan 0 → pola teks atas `result`,
   `api_error_status`, dan stderr (butir 7).
6. `structured_output` tidak ada atau bukan objek → `invalid-output`, `raw` = `result`.
7. Pola (konstanta yang mudah diperbarui; BELUM TERVERIFIKASI kecuali yang disebut di bawah, karena pesan lainnya
   belum pernah terlihat):
   - `api_error_status` 429, atau teks cocok
     `/usage limit|rate limit|limit reached|limit will reset|hit your (?:[\w-]+ ){0,2}limit|out of (extra )?usage|quota/i`
     → `usage-limit`. Pesan asli yang terlihat 27 Nov 2026: "You've hit your Fable limit · resets Nov 30, 6pm
     (Asia/Bangkok). Switch to another model to continue." Kalimat itu sendiri cukup, tanpa status 429 (alternatif
     `hit your … limit`, paling banyak dua kata di antaranya). Bentuk JSON lengkap jawaban `-p` saat itu tidak tercatat.
     Pola hanya dipakai di butir 4 dan 5 (keluaran yang ditandai galat). Jawaban exit 0 tanpa `is_error` tidak
     dipindai, supaya lirik atau teks Claude yang memuat kata serupa tidak menghentikan antrean; bila kalimat batas
     datang dalam bentuk itu, hasilnya `invalid-output` dengan kalimatnya di `raw`.
   - `api_error_status` 401 atau 403, atau teks cocok `/not logged in|please run \/login|invalid api key|authenticat|oauth/i`
     → `not-logged-in`.
   - selain itu → `failed`.
8. `structured_output` lolos ke validasi server (bagian 6). Gagal → `invalid-output`, `raw` = `JSON.stringify(structured_output)`.

Field lain di objek (`session_id`, `usage`, `modelUsage`, `total_cost_usd`, `credential_expires_at`, dll.) tidak dipakai dan
tidak disimpan. Nama model (`Object.keys(modelUsage)[0]`) dan `duration_ms` boleh masuk log.

## 3. Kode galat

Satu daftar untuk galat job (async) dan galat HTTP (sync).

| Kode | Di mana | Arti | UI (copy dari mockup) |
|---|---|---|---|
| `not-installed` | job, status | `claude` tidak ditemukan | "Claude Code tidak ditemukan di komputer ini." + Cek lagi |
| `not-logged-in` | job, status | belum login atau login kedaluwarsa | "Claude Code belum login." + `detail` sebagai "Pesan dari Claude Code: …" + Coba lagi |
| `timeout` | job | lewat 3 menit per panggilan | "Claude belum selesai setelah 3 menit." |
| `usage-limit` | job | kena batas pemakaian langganan | `message` + penjelasan + "Ganti profil Claude Code" (bagian 9.3) + Coba lagi. Copy belum dari Uci |
| `invalid-output` | job | jawaban bukan isian yang dikenali | "Jawaban Claude tidak bisa dibaca." + "Lihat jawaban mentah Claude" (`raw`) |
| `cancelled` | job | dibatalkan Ay | "Penulisan dibatalkan. …" / "Penyusunan dibatalkan. …" |
| `failed` | job, status | galat lain dari CLI | `message` + `detail` |
| `busy` | HTTP 409 | job Claude lain masih berjalan | balasan membawa `jobId` job yang berjalan |
| `draft-exists` | HTTP 409 | scene yang diminta masih punya draf belum ditinjau | balasan membawa `sceneIds` |
| `draft-conflict` | HTTP 409 | terapkan draf ke isian yang berisi tanpa konfirmasi yang cocok | balasan membawa `conflicts` |
| `draft-stale` | HTTP 409 | `draftId` bukan draf yang sekarang ada di scene | balasan membawa `sceneIds` |
| `job-finished` | HTTP 409 | batal untuk job yang sudah selesai | |

Bentuk galat HTTP mengikuti `index.mjs` yang ada: `{ "error": "<pesan bahasa Indonesia>", "code": "<kode>", ...tambahan }`.
400 (`InputError`) dan 404 (`NotFoundError`) yang sudah ada tetap tanpa `code`; UI membaca status HTTP-nya.

Bentuk galat job:

```json
{ "code": "not-logged-in", "message": "Claude Code belum login.", "detail": "<stderr atau teks CLI, maks 500 karakter>", "raw": null }
```

`raw` hanya diisi untuk `invalid-output` (maks 20000 karakter) dan hanya ada di memori serta jawaban job, tidak di log.

## 4. Rute

Semua di bawah `/api/`, otomatis kena penjaga Host, Origin, dan Content-Type di `index.mjs`. Rute Claude ditaruh di modul
sendiri (`server/claude-routes.mjs`); `index.mjs` hanya mendapat satu baris pemanggil (pemilik `index.mjs` = jalur desktop).

### 4.1 `GET /api/claude/status`

```json
{ "state": "ready", "version": "2.1.331 (Claude Code)", "timeoutMs": 180000, "activeJob": null }
```

- `state`: `ready` | `not-installed` | `not-logged-in` | `failed`. `failed` membawa `detail` (maks 500 karakter).
  Yang diperiksa adalah login profil terpilih (bagian 9). Folder profil terpilih sudah tidak ada: `failed` dengan
  `version: null`, tanpa menjalankan `claude`.
- `activeJob`: snapshot job yang sedang berjalan (bagian 5) atau `null`, supaya UI yang dimuat ulang bisa menyambung.
- Tidak ada cache; tiap panggilan menjalankan `--version` dan `auth status`. UI memanggilnya saat membuka survei atau
  dialog, dan dari tombol "Cek lagi".

### 4.2 `POST /api/claude/survey`

Permintaan:

```json
{
  "kind": "fill" | "style" | "scenes",
  "answers": {
    "title": "Goal Setting 2027",
    "videoType": "mv" | "cinema-studio" | "lainnya",
    "videoTypeLabel": "",
    "source": "",
    "story": "",
    "sceneCount": null,
    "aspectRatio": "16:9",
    "stylePrompt": ""
  }
}
```

Validasi `answers` (400 bila gagal):

| Field | Aturan |
|---|---|
| `title` | teks, setelah trim 1 sampai 120 |
| `videoType` | salah satu dari tiga nilai |
| `videoTypeLabel` | wajib 1 sampai 60 setelah trim bila `lainnya`; selain itu harus kosong |
| `source` | teks maks 8000 (lirik atau naskah, langkah 2) |
| `story` | teks maks 2000 (cerita dan suasana) |
| `sceneCount` | `null` atau bilangan bulat 1 sampai 30 |
| `aspectRatio` | `16:9`, `9:16`, `1:1`, `4:3`, `3:4` |
| `stylePrompt` | teks maks 2000 |

Aturan per `kind` (400 bila tidak terpenuhi):

| `kind` | Tombol di mockup | Syarat | `result` saat selesai |
|---|---|---|---|
| `fill` | langkah 2 "Isi yang masih kosong dengan Claude" | `story` kosong, `source` tidak kosong | `{ "story": "..." }` |
| `style` | langkah 3 "Minta saran gaya dari Claude" | `source` atau `story` tidak kosong | `{ "stylePrompt": "..." }` |
| `scenes` | langkah 4 "Disusun Claude dari jawaban survei", "Susun ulang" | `source` atau `story` tidak kosong | `{ "scenes": [ { "title", "concept", "lyrics", "note", "styleOverride" } ] }` |

- `fill` hanya mengisi `story`. `sceneCount` tidak diisi Claude: mockup bilang kosongkan bila Claude yang menentukan di
  langkah 4.
- Balasan sukses: `200 { "job": <snapshot> }` dengan `status: "running"`. Semua galat CLI datang lewat job, tidak lewat
  status HTTP. Job lain berjalan: `409 { code: "busy", jobId }`.
- Server tidak membuat atau mengubah proyek apa pun. Jawaban survei dipegang klien (klaim mockup "Jawaban survei tidak
  hilang bila dibatalkan" = klien tidak membuang isian form saat job gagal atau dibatalkan).

### 4.3 `POST /api/projects` (perluasan)

```json
{
  "title": "Goal Setting 2027",
  "template": "kosong" | "great-to-grow" | "claude",
  "brief": { "videoType": "mv", "videoTypeLabel": "", "source": "...", "story": "...", "sceneCount": null },
  "settings": { "aspectRatio": "16:9", "stylePrompt": "..." },
  "scenes": [ { "title": "Intro", "concept": "", "lyrics": "", "note": "", "styleOverride": "" } ]
}
```

- `brief` opsional (form lama tanpa survei tetap jalan, `brief` = `null`). Aturannya sama dengan `answers` di 4.2 untuk
  field yang sama; server menambah `createdAt`.
- `settings` opsional; field yang dikirim menimpa bawaan template (`stylePrompt` dari template Great To Grow ikut ditimpa
  bila dikirim, termasuk teks kosong).
- `scenes` wajib dan hanya boleh bila `template` = `claude`: 1 sampai 30 item, batas panjang field sesuai bagian 6,
  `title` tidak boleh kosong. Scene dibuat dengan `panels: []` dan `draft: null` (mockup: panel dan prompt gambar belum
  dibuat). Template lain menolak `scenes` dengan 400.
- Balasan tetap `{ "projectId": "pr_..." }`.
- `GET /api/projects` menyebut pilihan ini di `templates` sebagai `{ "id": "claude", "label": "Disusun Claude dari jawaban
  survei" }`, sesudah `kosong` dan `great-to-grow` (ditambahkan di P7).

### 4.4 `POST /api/projects/<id>/claude/scenes`

```json
{ "sceneIds": ["sc_..."], "fields": ["note", "styleOverride"], "instruction": "", "replaceDrafts": false }
```

- `sceneIds`: 1 sampai jumlah scene, unik, semua ada di proyek. Diproses dalam urutan scene di proyek, bukan urutan array.
- `fields`: tidak kosong, subset unik dari `title`, `concept`, `lyrics`, `note`, `styleOverride`.
- `instruction`: "Arahan tambahan", teks maks 1000.
- Ada scene dengan draf belum ditinjau dan `replaceDrafts` bukan `true`: `409 { code: "draft-exists", sceneIds }`.
- Job lain berjalan: `409 { code: "busy", jobId }`.
- Balasan: `200 { "job": <snapshot> }`.
- Satu `claude -p` per scene, berurutan (keputusan no. 15). Konteks prompt: `brief`, `settings.stylePrompt`, dan isian
  teks semua scene (judul, konsep, lirik, catatan, gaya khusus) dengan scene sasaran ditandai. Panel, prompt panel, dan
  gambar tidak dikirim (klaim mockup "Gambar tidak dikirim"). Tidak ada panggilan Topview (klaim "tidak memotong kredit").
- Hasil per scene langsung disimpan sebagai draf begitu scene itu selesai. Rute ini tidak pernah menulis ke field scene.
- Penghentian sisa antrean: `not-installed`, `not-logged-in`, `usage-limit`, `timeout`, `failed`, `cancelled` menghentikan
  job; item yang belum jalan jadi `skipped`. `invalid-output` hanya menggagalkan item itu, antrean lanjut. Tidak ada coba
  ulang otomatis.
- Scene yang dihapus selagi job berjalan: item `skipped`, hasilnya dibuang.
- Untuk proyek dengan `brief.videoType` `cinema-studio` atau `lainnya`, prompt menyebut lirik sebagai "lirik atau dialog"
  dan Claude boleh mengembalikan teks kosong untuk `lyrics` (keputusan no. 17).

### 4.5 `GET /api/claude/jobs/<jobId>` dan `POST /api/claude/jobs/<jobId>/cancel`

- `GET` → `200 { "job": <snapshot> }`; tidak dikenal → 404. Job disimpan di memori saja: 20 job selesai terakhir, hilang
  saat aplikasi ditutup.
- `cancel` → `200 { "job": <snapshot> }` dengan `status: "cancelled"` setelah proses berhenti; job sudah selesai →
  `409 { code: "job-finished" }`. Draf scene yang sudah selesai sebelum batal tetap ada.

### 4.6 `POST /api/projects/<id>/drafts/apply`

Satu rute untuk terapkan dan buang, satu atau banyak scene sekaligus (layar 9 "Terapkan pilihan" dan "Buang draf").

```json
{
  "items": [
    { "sceneId": "sc_...", "draftId": "df_...", "fields": ["note"], "confirm": { "note": "<sha256 hex teks isian sekarang>" } }
  ]
}
```

- `fields: []` = buang draf scene itu tanpa menerapkan apa pun.
- Field di `fields` harus ada di `draft.fields`, selain itu 400.
- Field tujuan yang sekarang berisi (teks setelah trim tidak kosong) hanya boleh diganti bila `confirm[field]` sama dengan
  sha256 hex (UTF-8) teks field itu di server. Tidak ada atau tidak cocok: `409 { code: "draft-conflict", conflicts:
  [ { sceneId, field, reason: "filled" | "changed" } ] }` (`filled` = tanpa konfirmasi, `changed` = teks sudah berubah sejak
  Ay melihatnya). Field kosong langsung diisi tanpa konfirmasi.
- `draftId` tidak sama dengan draf sekarang: `409 { code: "draft-stale", sceneIds }`.
- Atomik: semua item dicek dulu; satu gagal berarti tidak ada yang diterapkan atau dibuang.
- Sukses: tiap draf yang disebut dihapus dari scene (field yang tidak dipilih ikut dibuang). Balasan:
  `200 { "scenes": [ { "id", "title", "concept", "lyrics", "note", "styleOverride", "draft": null } ] }`.
- UI wajib menyelesaikan PATCH scene yang tertunda sebelum memanggil rute ini, lalu menghitung sha256 dari teks yang
  ditampilkan (`crypto.subtle.digest`, tersedia di `http://localhost`).

### 4.7 `PATCH /api/projects/<id>/scenes/<sid>` (perluasan)

Menerima `concept` (maks 2000) selain field yang sudah ada. Tidak menerima `draft`.

## 5. Job dan event SSE

Snapshot job (tidak pernah memuat prompt, jawaban survei, atau isi scene; satu-satunya teks pengguna adalah `instruction`
job `scenes`, yang juga sudah tersimpan di `draft.instruction`):

```json
{
  "id": "cj_0123456789ab",
  "kind": "survey-fill" | "survey-style" | "survey-scenes" | "scenes",
  "projectId": null,
  "status": "running" | "done" | "failed" | "cancelled",
  "startedAt": "2026-11-25T00:00:00.000Z",
  "finishedAt": null,
  "timeoutMs": 180000,
  "fields": ["note", "styleOverride"],
  "instruction": "",
  "items": [
    { "sceneId": "sc_...", "status": "queued" | "running" | "done" | "failed" | "skipped" | "cancelled",
      "startedAt": null, "finishedAt": null, "error": null }
  ],
  "result": null,
  "error": null
}
```

- `items`, `fields`, dan `instruction` hanya untuk `scenes`; job survei: `items: []`, `fields: []`, `instruction: ""`,
  `projectId: null`. `instruction` dipakai UI untuk "Coba lagi" setelah dialog ditutup (ditambahkan di P7).
- `result` hanya untuk job survei yang `done` (bentuk di 4.2).
- `status` job `scenes`: `done` bila antrean habis tanpa galat yang menghentikan (item `invalid-output` boleh ada; UI
  menampilkan jumlah item gagal); `failed` bila dihentikan galat (bagian 4.4), `error` = galat itu; `cancelled` bila
  dibatalkan.
- Waktu berjalan di UI dihitung dari `startedAt`; `claude -p` tidak memberi kemajuan.

Event SSE baru di `/api/events` (event lama tidak berubah):

| Event | `data` | Kapan |
|---|---|---|
| `claude` | snapshot job | job mulai, tiap item berubah status, job selesai |
| `draft` | `{ "projectId", "sceneId", "draft": <draft atau null> }` | draf disimpan, diterapkan, atau dibuang |

Event `project` (seluruh proyek) tidak dikirim untuk draf, supaya teks yang sedang diketik tidak tertimpa (pola
`emitPanel`).

## 6. Data dan JSON Schema keluaran Claude

Batas field scene (sama dengan `store.mjs`, `concept` baru):

| Field | Label UI | Maks |
|---|---|---|
| `title` | Judul scene | 120, tidak boleh kosong |
| `concept` | Konsep | 2000 |
| `lyrics` | "Lirik bagian ini" (MV atau tanpa brief), "Lirik atau dialog" (Cinema Studio, Lainnya) | 4000 |
| `note` | Catatan adegan | 2000 |
| `styleOverride` | Gaya visual khusus scene ini | 2000 |

Skema proyek naik ke `version: 3` (rincian migrasi: P2 di rencana).

```json
{
  "version": 3,
  "brief": { "videoType": "mv", "videoTypeLabel": "", "source": "", "story": "", "sceneCount": null, "createdAt": "..." },
  "scenes": [
    { "id": "sc_...", "title": "", "concept": "", "lyrics": "", "note": "", "styleOverride": "", "panels": [],
      "draft": {
        "id": "df_0123456789ab",
        "jobId": "cj_0123456789ab",
        "createdAt": "2026-11-25T00:00:00.000Z",
        "requested": ["note", "styleOverride"],
        "instruction": "",
        "fields": { "note": "...", "styleOverride": "..." }
      }
    }
  ]
}
```

- `brief` proyek lama: `null`. `concept` scene lama: `''`. `draft` scene lama: `null`.
- `draft.fields` hanya memuat field yang diminta dan berisi teks setelah trim. Teks kosong dari Claude dibuang; bila semua
  kosong, item gagal dengan `invalid-output`. `lyrics` kosong untuk Cinema Studio dan Lainnya berarti "tidak ada usulan
  lirik" dan diperlakukan sama.
- Sidik teks untuk konflik tidak disimpan di draf; pengamannya ada di `confirm` saat terapkan (4.6). Ini menggantikan
  `baseHash` di rencana bagian 5, karena konfirmasi yang membawa sha256 teks yang dilihat Ay sudah menutup kasus "Ay
  mengubah isian sesudah draf dibuat" dan kasus "konfirmasi dari tampilan yang basi".

Server membuat schema per panggilan dan memvalidasi ulang `structured_output` dengan aturan yang sama, ditambah trim.
Properti di luar schema, tipe salah, atau panjang lewat batas = `invalid-output`; tidak pernah dipotong diam-diam.

Scene (`kind` `scenes`): `properties` dan `required` = tepat field yang diminta di `fields`. Contoh untuk kelima field:

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["title", "concept", "lyrics", "note", "styleOverride"],
  "properties": {
    "title": { "type": "string", "minLength": 1, "maxLength": 120 },
    "concept": { "type": "string", "maxLength": 2000 },
    "lyrics": { "type": "string", "maxLength": 4000 },
    "note": { "type": "string", "maxLength": 2000 },
    "styleOverride": { "type": "string", "maxLength": 2000 }
  }
}
```

Survei `fill`:

```json
{ "type": "object", "additionalProperties": false, "required": ["story"],
  "properties": { "story": { "type": "string", "minLength": 1, "maxLength": 2000 } } }
```

Survei `style`:

```json
{ "type": "object", "additionalProperties": false, "required": ["stylePrompt"],
  "properties": { "stylePrompt": { "type": "string", "minLength": 1, "maxLength": 2000 } } }
```

Survei `scenes`:

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["scenes"],
  "properties": {
    "scenes": {
      "type": "array", "minItems": 1, "maxItems": 30,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["title", "concept", "lyrics", "note", "styleOverride"],
        "properties": {
          "title": { "type": "string", "minLength": 1, "maxLength": 120 },
          "concept": { "type": "string", "maxLength": 2000 },
          "lyrics": { "type": "string", "maxLength": 4000 },
          "note": { "type": "string", "maxLength": 2000 },
          "styleOverride": { "type": "string", "maxLength": 2000 }
        }
      }
    }
  }
}
```

Bahasa: `concept`, `lyrics`, `note`, `story` dalam bahasa Indonesia (lirik mengikuti bahasa bahan); `styleOverride` dan
`stylePrompt` bahasa Inggris karena ditambahkan ke prompt panel (copy mockup langkah 3). Spike 2 menunjukkan system
prompt dipatuhi untuk aturan bahasa ini.

## 7. Log

Lewat `log()` di `bus.mjs`, satu baris per panggilan `claude -p` dan satu per job selesai:

```js
log(level, message, { projectId, detail: { claude: { jobId, kind, sceneId, ms, outcome, code, model, cliVersion, stderr } } })
```

- `outcome`: `done` atau kode galat. `stderr` dipotong 500 karakter.
- Tidak boleh masuk log: prompt, teks pengguna, `raw`, isi `structured_output`, dan field pribadi `auth status`.

## 8. Tiruan dan fixture untuk tes

- Tes tidak pernah memanggil Claude asli. `fake-claude.mjs` (P1) memakai amplop `test/fixtures/claude/print-success.json`
  dan mengganti `structured_output` serta `result` dengan objek yang cocok dengan schema di argv.
  `print-success.json` memuat field uji `sapaan` di `structured_output` (pemeriksa bocor persona); field itu bukan bagian
  kontrak dan, menurut bagian 6, akan menjadi `invalid-output` bila dikirim apa adanya.
- `print-schema-unmet.json`: keluaran asli schema yang tidak terpenuhi (tanpa `structured_output`), untuk tes `invalid-output`.
- `auth-status-logged-in.json`: bentuk asli `claude auth status --json`, nilai pribadi diganti contoh. Bentuk saat belum
  login terlihat 27 Nov 2026 pada profil yang belum login (`claude` 2.1.332): exit 1, stderr kosong, stdout
  `{ "loggedIn": false, "authMethod": "none", "apiProvider": "firstParty", "analyticsDisabled": false,
  "loginExpiresAt": null, "consoleProfileSignInOffered": true }` ditambah `projectsDirectory` dan `configDirectory`
  (path, tidak dipakai). Tiruan menjawab tiga field pertama dengan exit 1. Jawaban `-p` saat batas pemakaian masih
  asumsi tiruan.
- Profil (bagian 9): tiruan mencatat `configDir` (nilai `CLAUDE_CONFIG_DIR` yang diterimanya) per panggilan `-p`, dan
  `FAKE_CLAUDE_LOGGED_OUT_DIR` membuat `auth status` menjawab belum login hanya untuk folder profil itu.
- `session_id`, `uuid`, dan `credential_expires_at` di fixture diganti nilai nol.
- Perintah tes: `node --test test/*.test.mjs` (bukan `npm test`, yang gagal di Node 24 menurut antrean).
- Di Windows tiruan `claude` dan `codex` tidak bisa dijalankan (skrip ber-shebang, spawn tanpa shell), jadi tes yang
  memakainya gagal di sana. `test/claude-profil.test.mjs` melewati dua tes yang butuh tiruan bila tiruan tidak bisa
  dijalankan; sisanya memakai `node` sebagai proses anak dan jalan di semua sistem.

## 9. Profil Claude Code (ditambahkan 2026-11-27)

Permintaan Ay 27 Nov 2026 ("buat bisa ganti profile claude") sesudah profil bawaan kena batas pemakaian. Keputusan lama
tetap berlaku: selalu login Claude Code, tidak pernah API key, dan aplikasi tidak mencoba ulang atau pindah profil
sendiri. Ay yang memilih.

- Profil = folder konfigurasi Claude Code di home: `.claude` (bawaan) atau `.claude-<nama>`, dengan `<nama>` hanya huruf,
  angka, `_`, dan `-`. Daftarnya dibaca dari nama folder saja (`server/claude-profile.mjs`). Isi folder tidak pernah
  dibaca aplikasi, jadi folder lain yang kebetulan bernama `.claude-<nama>` ikut tampil di daftar; bila dipilih,
  statusnya "belum login".
- Pilihan berlaku untuk seluruh aplikasi, bukan per proyek, dan tersimpan di `DATA_DIR/claude-profile.json`
  (`{ "profile": ".claude-adms" }` atau `{ "profile": null }`), ditulis ke `.tmp` lalu rename. Berkas tidak ada berarti
  tanpa pilihan.
- Lingkungan proses anak untuk `runClaude` dan cek status:

  | Pilihan | `CLAUDE_CONFIG_DIR` di proses anak |
  |---|---|
  | tanpa pilihan (`null`) | apa adanya dari lingkungan aplikasi, sama seperti sebelum fitur ini |
  | `.claude` | dihapus |
  | `.claude-<nama>` | `<home>/.claude-<nama>` |

  Profil bawaan sengaja tanpa variabel, karena mengisinya dengan `~/.claude` tidak sama dengan mengosongkannya: di PC
  Ay (27 Nov 2026, `claude` 2.1.332) `claude auth status --json` dengan `CLAUDE_CONFIG_DIR=~/.claude` tetap
  `loggedIn: true` tetapi `email` kosong, sedangkan tanpa variabel `email` terisi. Dugaan sebabnya: `.claude.json`
  dicari di dalam folder itu, bukan di home.
- Folder profil terpilih sudah tidak ada: cek status menjawab `failed` dan `runClaude` gagal `failed`, keduanya dengan
  `detail` berisi nama folder itu, tanpa menjalankan `claude`. Aplikasi tidak pindah diam-diam ke profil lain, dan
  Claude Code tidak sempat membuat lagi folder yang sudah dihapus.
- Cek status bukan operasi baca murni bagi profil itu. Aplikasi sendiri tidak membaca atau menulis isi folder profil,
  tetapi Claude Code yang dijalankan dengan profil itu bisa menulisnya: pada 27 Nov 2026 `claude auth status --json`
  menulis ulang `.credentials.json` di dua profil yang lama tidak dipakai (waktu ubah berkas sama dengan waktu
  panggilan). Satu tetap login; satu lagi sesudah itu berstatus belum login. Dugaan: token profil itu sudah tidak bisa
  diperbarui. Belum dibuktikan, karena isi berkas kredensial tidak boleh dibaca.
- Codex tidak terpengaruh: `codex-runner.mjs` menyusun lingkungannya sendiri.
- Log (bagian 7): satu baris umum tiap pilihan berganti, berisi nama folder profil saja.

### 9.1 `GET /api/claude/profile`

```json
{ "profiles": [".claude", ".claude-adms", ".claude-nite"], "selected": null, "inherited": ".claude" }
```

- `profiles`: nama folder, urut abjad. Path lengkap tidak pernah dikirim ke klien.
- `selected`: id terpilih atau `null`. Bisa berisi id yang foldernya sudah hilang (tidak ada di `profiles`).
- `inherited`: profil yang dipakai bila tanpa pilihan: dari `CLAUDE_CONFIG_DIR` aplikasi, atau `.claude` bila variabel
  itu kosong. `null` bila menunjuk ke folder di luar daftar.
- Tidak menjalankan `claude`. Status login profil terpilih dibaca dari `GET /api/claude/status` (4.1), yang bentuk
  jawabannya tidak berubah.

### 9.2 `PUT /api/claude/profile`

```json
{ "profile": ".claude-adms" }
```

- `profile`: id yang saat itu ada di `profiles`, atau `null` untuk kembali ikut lingkungan aplikasi. Nilai lain
  (id tak dikenal, path, bukan teks, isian tidak ada) → 400 "Profil Claude Code tidak dikenal." dan pilihan lama tetap.
- Job Claude sedang berjalan → `409 { code: "busy", jobId }`. Login job itu sudah dicek dengan profil lama, jadi sisa
  antreannya tidak boleh pindah akun di tengah.
- Sukses: `200` dengan bentuk yang sama dengan 9.1.

### 9.3 Layar

- Pengaturan, bagian "Claude Code": daftar pilihan (ikut lingkungan aplikasi, lalu tiap profil), tombol "Pakai profil
  ini", status login profil yang sedang dipakai, dan "Cek login lagi". Profil hanya berganti lewat tombol, bukan saat
  daftar digeser. Hanya satu profil di komputer: daftar diganti penjelasan.
- Kotak galat `usage-limit` dan `not-logged-in` (semua layar yang memakai `ClaudeError`): ringkasan "Ganti profil Claude
  Code" membuka pemilih yang sama di tempat, lalu Ay menekan Coba lagi.
- Belum ada mockup dan belum ada tanda tangan Uci untuk layar ini: disusun dari kelas yang sudah ada (`settings-section`,
  `inline-form`, `field`, `select`, `button`, `prompt-details`, `meta`, `status-error`) ditambah satu aturan tata letak
  `.claude-profile` di `claude.css`.
