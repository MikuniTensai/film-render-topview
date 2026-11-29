import { html, useEffect, useMemo, useState } from '/vendor/preact-htm.js';
import { api } from './api.js';
import {
  attempt,
  checkClaude,
  createCanvas,
  currentModel,
  editSettings,
  editTitle,
  flushSaves,
  loadModels,
  notify,
  openDialog,
  refreshTopview,
  useStore,
} from './store.js';
import { formatCredit } from './ui.js';
import { ModelPicker } from './komponen.js';
import { CostSection } from './biaya-view.js';
import { SongSection, VideoSettingsSection } from './video-view.js';
import { KanvasTidy } from './kanvas-view.js';
import { ClaudeProfile } from './claude-view.js';
import { CINEMA_RATIOS, cinemaBand, cinemaSettings, percentText } from './versi.js';
import { FACE_LOCK_TEXT, faceLockOn } from './aset.js';

const STYLE_LIMIT = 2000;

function ConnectionSection({ topview }) {
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    setBusy(true);
    try {
      const result = await api.post('/api/topview/login', { returnTo: window.location.hash.split('?')[0] });
      if (result.authUrl) {
        // Pindah ke halaman izin Topview. Setelah disetujui, browser kembali ke halaman Pengaturan proyek ini.
        window.location.href = result.authUrl;
        return;
      }
      await refreshTopview();
    } catch (err) {
      notify('error', `Tidak bisa memulai login Topview: ${err.message}`);
    }
    setBusy(false);
  };

  const askDisconnect = () =>
    openDialog({
      type: 'confirm',
      title: 'Putuskan Topview?',
      body: 'Token login dihapus dari komputer ini dan berlaku untuk semua proyek. Gambar yang sudah tersimpan tetap ada. Untuk generate lagi, hubungkan ulang.',
      confirmLabel: 'Putuskan',
      onConfirm: async () => {
        await api.post('/api/topview/logout');
        await refreshTopview();
      },
    });

  return html`
    <section class="settings-section" aria-labelledby="set-connection">
      <h2 id="set-connection" class="label-caps">Koneksi Topview</h2>
      ${topview.checking
        ? html`<p class="meta" role="status">Memeriksa koneksi…</p>`
        : topview.connected
          ? html`
              <p class="prose">
                Terhubung. Saldo <strong class="numeric">${formatCredit(topview.credit)} kredit</strong>. Koneksi dan
                saldo ini dipakai bersama oleh semua proyek.
              </p>
              ${topview.error ? html`<p class="message message-error" role="alert">Saldo tidak terbaca: ${topview.error}</p>` : null}
              <div class="button-row">
                <button type="button" class="button" onClick=${() => refreshTopview()}>Perbarui saldo</button>
                <button type="button" class="button button-danger" onClick=${askDisconnect}>Putuskan</button>
              </div>
            `
          : html`
              <p class="prose">
                Belum terhubung. Aplikasi ini memanggil server MCP Topview memakai akun Topview yang login di
                browser ini. Tombol di bawah membuka halaman izin Topview, lalu kembali ke sini. Cukup sekali
                untuk semua proyek. Token disimpan di komputer ini saja (data/auth.json).
              </p>
              ${topview.error ? html`<p class="message message-error" role="alert">${topview.error}</p>` : null}
              <p class="meta">Rapikan canvas ada di bagian Canvas tujuan, yang muncul sesudah Topview terhubung.</p>
              <div class="button-row">
                <button type="button" class="button button-generate" disabled=${busy} onClick=${connect}>
                  ${busy ? 'Membuka Topview…' : 'Hubungkan Topview'}
                </button>
              </div>
            `}
    </section>
  `;
}

function CanvasSection({ settings, title }) {
  const [list, setList] = useState({ status: 'loading', canvases: [], hasMore: false, error: null });
  const [name, setName] = useState(title);
  const [creating, setCreating] = useState(false);

  const load = async () => {
    setList((current) => ({ ...current, status: 'loading', error: null }));
    try {
      const data = await api.get('/api/topview/canvases');
      setList({ status: 'ready', canvases: data.canvases, hasMore: data.hasMore, error: null });
    } catch (err) {
      setList({ status: 'error', canvases: [], hasMore: false, error: err.message });
    }
  };
  useEffect(() => {
    load();
  }, []);

  const choose = async (event) => {
    const canvas = list.canvases.find((item) => item.canvasId === event.target.value);
    if (!canvas) return;
    editSettings({ canvasId: canvas.canvasId, canvasName: canvas.name });
    await flushSaves();
    loadModels();
  };

  const create = async (event) => {
    event.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    await attempt(async () => {
      await flushSaves();
      await createCanvas(name.trim());
      await load();
      loadModels();
    });
    setCreating(false);
  };

  const known = list.canvases.some((item) => item.canvasId === settings.canvasId);

  return html`
    <section class="settings-section" aria-labelledby="set-canvas">
      <h2 id="set-canvas" class="label-caps">Canvas tujuan</h2>
      <p class="prose meta">
        Tiap gambar proyek ini dibuat sebagai kartu di satu Canvas Topview, satu baris per scene. Kartu itu nanti
        bisa langsung dipakai sebagai bahan video di Topview. Sebaiknya satu canvas untuk satu proyek.
      </p>
      ${list.status === 'error'
        ? html`
            <div class="message message-error" role="alert">
              <p>Daftar canvas tidak bisa dimuat: ${list.error}</p>
              <button type="button" class="button" onClick=${load}>Muat ulang</button>
            </div>
          `
        : null}
      ${list.status === 'loading' ? html`<p class="meta" role="status">Memuat daftar canvas…</p>` : null}
      ${list.status === 'ready'
        ? html`
            <label class="field">
              <span class="field-label">Pakai canvas</span>
              <select class="select" value=${settings.canvasId || ''} onChange=${choose}>
                ${settings.canvasId ? null : html`<option value="">Pilih canvas…</option>`}
                ${settings.canvasId && !known
                  ? html`<option value=${settings.canvasId}>${settings.canvasName || 'Canvas tersimpan'} (tidak ada di daftar)</option>`
                  : null}
                ${list.canvases.map((item) => html`<option key=${item.canvasId} value=${item.canvasId}>${item.name}</option>`)}
              </select>
              ${list.canvases.length
                ? null
                : html`<span class="field-hint">Akun ini belum punya canvas. Buat satu di bawah.</span>`}
              ${settings.canvasId
                ? null
                : html`<span class="field-hint">Pilih canvas dulu. Sesudah itu tombol Rapikan canvas dan Buka canvas di Topview muncul di bagian ini.</span>`}
              ${list.hasMore ? html`<span class="field-hint">Hanya 50 canvas terbaru yang ditampilkan.</span>` : null}
            </label>
          `
        : null}
      <form class="inline-form" onSubmit=${create}>
        <label class="field">
          <span class="field-label">Atau buat canvas baru</span>
          <input
            class="input"
            type="text"
            maxlength="200"
            required
            value=${name}
            onInput=${(event) => setName(event.target.value)}
          />
        </label>
        <button type="submit" class="button" disabled=${creating || !name.trim()}>
          ${creating ? 'Membuat…' : 'Buat canvas'}
        </button>
      </form>
      ${settings.canvasId ? html`<${KanvasTidy} settings=${settings} />` : null}
    </section>
  `;
}

/** Profil Claude Code berlaku untuk semua proyek, seperti koneksi Topview (docs/kontrak-claude.md bagian 9). */
function ClaudeSection({ claude }) {
  return html`
    <section class="settings-section" aria-labelledby="set-claude">
      <h2 id="set-claude" class="label-caps">Claude Code</h2>
      <p class="prose meta">
        Tulisan Claude di aplikasi ini memakai Claude Code yang sudah login di komputer ini. Bila langganan satu
        profil kena batas pemakaian, pindah ke profil lain di sini.
      </p>
      <${ClaudeProfile} />
      <div class="button-row">
        <button type="button" class="button" disabled=${claude.checking} onClick=${() => checkClaude()}>
          ${claude.checking ? 'Memeriksa…' : 'Cek login lagi'}
        </button>
      </div>
    </section>
  `;
}

// Saat model diganti, nilai lama yang tidak diterima model baru disesuaikan di sini,
// supaya yang tampil di Pengaturan sama dengan yang nanti dikirim.
function settingsForModel(model, settings) {
  const pick = (key, preferred) => {
    const options = model.enums[key];
    if (!options) return null;
    if (settings[key] && options.includes(settings[key])) return settings[key];
    return model.defaults[key] ?? (options.includes(preferred) ? preferred : options[0]);
  };
  return {
    model: model.model,
    aspectRatio: pick('aspectRatio', '16:9') || settings.aspectRatio,
    resolution: pick('resolution', '1K'),
    quality: pick('quality', 'medium'),
  };
}

/** Perkiraan biaya per gambar. Scene memberi rasio panel bila panel itu tidak memakai rasio default. */
export function Estimate({ settings, ratio = settings.aspectRatio }) {
  const [result, setResult] = useState({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    setResult({ status: 'loading' });
    api
      .post('/api/topview/estimate', {
        model: settings.model,
        aspectRatio: ratio,
        resolution: settings.resolution,
        quality: settings.quality,
      })
      .then((data) => !cancelled && setResult({ status: 'ready', estimate: data.estimate }))
      .catch((err) => !cancelled && setResult({ status: 'error', error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [settings.model, ratio, settings.resolution, settings.quality]);

  if (result.status === 'loading') return html`<p class="meta" role="status">Menghitung perkiraan biaya…</p>`;
  if (result.status === 'error') return html`<p class="meta">Perkiraan biaya tidak terbaca: ${result.error}</p>`;
  if (result.estimate === null) return html`<p class="meta">Topview tidak memberi perkiraan biaya untuk pilihan ini.</p>`;
  return html`
    <p class="prose">
      Perkiraan <strong class="numeric">${formatCredit(result.estimate)} kredit</strong> per gambar dengan pilihan ini.
      Angka pastinya ditampilkan lagi sebelum tiap pengiriman.
    </p>
  `;
}

function ModelSection({ settings, models, ready }) {
  const model = currentModel();
  const pinned = useMemo(() => [settings.model], [models.list]); // beku, lihat ModelPicker
  const select = (key) => (event) => editSettings({ [key]: event.target.value });
  const chooseModel = (value) => {
    const next = models.list.find((item) => item.model === value);
    if (next) editSettings(settingsForModel(next, settings));
  };

  let body;
  if (!ready) {
    const saved = [settings.model, settings.aspectRatio, settings.resolution, settings.quality].filter(Boolean).join(', ');
    body = html`
      <p class="prose meta">
        ${`Daftar model dibaca dari Topview. Hubungkan akun dan pilih canvas dulu. Pilihan yang tersimpan sekarang: ${saved}.`}
      </p>
    `;
  } else if (models.status === 'loading' || models.status === 'idle') {
    body = html`<p class="meta" role="status">Memuat daftar model dari Topview…</p>`;
  } else if (models.status === 'error') {
    body = html`
      <div class="message message-error" role="alert">
        <p>Daftar model tidak bisa dimuat: ${models.error}</p>
        <button type="button" class="button" onClick=${() => loadModels({ refresh: true })}>Muat ulang</button>
      </div>
    `;
  } else {
    body = html`
      <div class="field">
        <label class="field-label" for="set-model-gambar">Model gambar</label>
        <${ModelPicker}
          id="set-model-gambar"
          label="Model gambar"
          value=${settings.model}
          onChange=${chooseModel}
          list=${models.list}
          pinned=${pinned}
          note=${(item) => (item.preferred ? 'default Topview' : '')}
          extras=${model ? [] : [{ value: settings.model, label: `${settings.model} (tidak tersedia)` }]}
        />
      </div>
      ${model
        ? html`
            <div class="field-grid">
              ${model.enums.aspectRatio
                ? html`
                    <label class="field">
                      <span class="field-label">Rasio default</span>
                      <select class="select" value=${settings.aspectRatio} onChange=${select('aspectRatio')}>
                        ${model.enums.aspectRatio.map((option) => html`<option key=${option} value=${option}>${option}</option>`)}
                      </select>
                    </label>
                  `
                : null}
              ${model.enums.resolution
                ? html`
                    <label class="field">
                      <span class="field-label">Resolusi</span>
                      <select class="select" value=${settings.resolution || ''} onChange=${select('resolution')}>
                        ${model.enums.resolution.map((option) => html`<option key=${option} value=${option}>${option}</option>`)}
                      </select>
                    </label>
                  `
                : null}
              ${model.enums.quality
                ? html`
                    <label class="field">
                      <span class="field-label">Kualitas</span>
                      <select class="select" value=${settings.quality || ''} onChange=${select('quality')}>
                        ${model.enums.quality.map((option) => html`<option key=${option} value=${option}>${option}</option>`)}
                      </select>
                    </label>
                  `
                : null}
            </div>
            <${Estimate} settings=${settings} />
          `
        : html`
            <p class="message message-error" role="alert">
              Model tersimpan "${settings.model}" tidak ada di daftar Topview. Pilih model lain.
            </p>
          `}
    `;
  }

  return html`
    <section class="settings-section" aria-labelledby="set-model">
      <h2 id="set-model" class="label-caps">Model dan ukuran</h2>
      ${body}
    </section>
  `;
}

/**
 * Bar hitam sinema (docs/kontrak-bar-sinema.md): centang dan rasio bagian yang terlihat. Tanpa isian tersimpan berarti
 * tercentang 2.39:1, jadi proyek lama tampil sama dengan proyek baru. Tidak butuh Topview.
 */
function CinemaSection({ settings }) {
  const { enabled, ratio } = cinemaSettings(settings);
  const band = cinemaBand(settings, settings.aspectRatio);
  let hint = 'Hasil generate disimpan apa adanya, tanpa bar.';
  if (band) {
    hint = `Gambar panel baru dan potongan lembar di sub adegan disimpan ${settings.aspectRatio} dengan bar hitam atas dan bawah, masing-masing ${percentText(band.percent)}% tinggi gambar, sehingga bagian yang terlihat ${band.ratio}. Prompt ikut meminta komposisi di dalam bagian itu. Berkas asli tanpa bar tetap disimpan di folder proyek. Lembar storyboard-nya sendiri tidak diberi bar, dan gambar yang sudah ada tidak diubah.`;
  } else if (enabled) {
    hint = `Rasio default proyek ${settings.aspectRatio} bukan landscape yang lebih tinggi daripada ${ratio}, jadi bar tidak ditempel. Panel yang rasionya landscape tetap mendapat bar.`;
  }
  return html`
    <section class="settings-section" aria-labelledby="set-bar">
      <h2 id="set-bar" class="label-caps">Bar hitam sinema</h2>
      <label class="checkbox">
        <input type="checkbox" checked=${enabled} onChange=${(event) => editSettings({ cinemaBars: event.target.checked })} />
        Tempel bar hitam atas dan bawah ke hasil generate
      </label>
      <label class="field">
        <span class="field-label">Rasio bagian yang terlihat</span>
        <select class="select" value=${ratio} disabled=${!enabled} onChange=${(event) => editSettings({ cinemaBarsRatio: event.target.value })}>
          ${CINEMA_RATIOS.map((option) => html`<option key=${option} value=${option}>${option}</option>`)}
        </select>
      </label>
      <p class="field-hint" data-testid="bar-hint">${hint}</p>
    </section>
  `;
}

/** Kunci struktur wajah (docs/kontrak-kunci-wajah.md). Tanpa isian tersimpan berarti menyala. */
function FaceLockSection({ settings }) {
  const enabled = faceLockOn(settings);
  return html`
    <section class="settings-section" aria-labelledby="set-face-lock">
      <h2 id="set-face-lock" class="label-caps">Kunci struktur wajah</h2>
      <label class="checkbox">
        <input type="checkbox" role="switch" checked=${enabled} onChange=${(event) => editSettings({ faceLock: event.target.checked })} />
        Jangan ubah wajah karakter dari acuannya
      </label>
      <p class="field-hint" data-testid="face-lock-hint">
        ${enabled
          ? `Panel yang mengirim gambar karakter sebagai acuan mendapat aturan tegas di akhir prompt: bentuk wajah, mata, hidung, bibir, garis rambut, warna kulit, dan usia harus sama dengan acuan dari sudut mana pun, termasuk profil kiri dan kanan di lembar wajah 3in1. Aturan ini berlaku juga untuk varian dengan arahan kamera. Ekspresi tetap boleh berubah. Untuk Topview, aturan ini memakai ${FACE_LOCK_TEXT.length + 2} karakter dari batas 4000.`
          : 'Prompt hanya membawa kalimat acuan biasa. Wajah bisa bergeser saat sudut kamera atau pose berubah.'}
      </p>
    </section>
  `;
}

export function SettingsView() {
  const { project, topview, models, claude } = useStore();
  const { settings } = project;
  const ready = topview.connected && Boolean(settings.canvasId);

  useEffect(() => {
    if (ready && models.status === 'idle') loadModels();
  }, [ready]);

  // Dua kolom di 1240px ke atas (SPEK 2.5): kiri Koneksi, Canvas, Proyek; kanan Model, Gaya.
  return html`
    <div class="settings">
      <h1 class="visually-hidden">Pengaturan</h1>
      <div class="settings-col">
        <${ConnectionSection} topview=${topview} />
        ${topview.connected ? html`<${CanvasSection} settings=${settings} title=${project.title} />` : null}
        <${ClaudeSection} claude=${claude} />
        <section class="settings-section" aria-labelledby="set-project">
          <h2 id="set-project" class="label-caps">Proyek</h2>
          <label class="field">
            <span class="field-label">Judul proyek</span>
            <input
              class="input"
              type="text"
              maxlength="120"
              value=${project.title}
              onInput=${(event) => editTitle(event.target.value)}
            />
            ${project.title.trim() ? null : html`<span class="field-hint">Judul kosong tidak disimpan.</span>`}
          </label>
        </section>
        <${CostSection} project=${project} />
      </div>
      <div class="settings-col">
        <${ModelSection} settings=${settings} models=${models} ready=${ready} />
        <${CinemaSection} settings=${settings} />
        <${FaceLockSection} settings=${settings} />
        <${VideoSettingsSection} settings=${settings} ready=${ready} />
        <${SongSection} settings=${settings} />

        <section class="settings-section" aria-labelledby="set-style">
          <h2 id="set-style" class="label-caps">Gaya visual default</h2>
          <div class="field">
            <div class="field-head">
              <label class="field-label" for="style-prompt">Ditambahkan di belakang setiap prompt panel</label>
              <span class="field-hint numeric">${(settings.stylePrompt || '').length} / ${STYLE_LIMIT}</span>
            </div>
            <textarea
              id="style-prompt"
              class="textarea textarea-prompt"
              rows="9"
              maxlength=${STYLE_LIMIT}
              value=${settings.stylePrompt}
              onInput=${(event) => editSettings({ stylePrompt: event.target.value })}
            ></textarea>
            <span class="field-hint">
              Scene yang punya gaya khusus memakai gaya itu sebagai pengganti. Isi awalnya diambil dari prompt di
              berkas konsep.
            </span>
          </div>
        </section>
      </div>
    </div>
  `;
}
