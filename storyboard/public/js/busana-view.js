// Bagian Busana di detail aset Karakter dan dialog Desain ulang busana (BS8). Mockup: mockup/2026-11-25-busana/
// mockup-v1.html layar 1 dan 2, SETUJU dengan perubahan (keputusan Ay no. 38). API: docs/kontrak-busana.md.
import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import {
  assetImageUrl,
  attempt,
  cancelJob,
  cancelRedesign,
  closeDialog,
  createOutfit,
  deleteOutfit,
  deleteOutfitImage,
  editOutfit,
  findAsset,
  getState,
  markJobSeen,
  mountOutfit,
  notify,
  openDialog,
  outfitImageFromPanel,
  previewRedesign,
  projectAssets,
  projectHref,
  selectPanel,
  setMainOutfit,
  startOutfitTextJob,
  startRedesign,
  uploadOutfitImage,
  useStore,
} from './store.js';
import { Dialog, Elapsed, pad2 } from './ui.js';
import { Icon } from './icons.js';
import { ClaudeError, RunBox, TAIL } from './claude-view.js';
import { GalleryPicker, RefLine, errorFromApi, uploadError } from './aset-view.js';
import {
  CODEX_REFERENCE_MAX,
  MAX_OUTFITS,
  MAX_OUTFIT_IMAGES,
  MAX_STYLE_IMAGES,
  OUTFIT_DESCRIPTION_MAX,
  OUTFIT_NAME_MAX,
  UPLOAD_MAX_BYTES,
  WARDROBE_KINDS,
  activeOutfitImage,
  kindLabel,
  mainFollowers,
  mainOutfit,
  modestyConflicts,
  outfitGenerateButton,
  outfitRefState,
  outfitUsers,
  outfitsOf,
  uploadProblem,
  wardrobeRules,
} from './aset.js';

const UNDO_MS = 8000;
const VERSION_HINT = `PNG atau JPEG, paling besar ${UPLOAD_MAX_BYTES / 1024 / 1024} MB. Bentuknya lembar turnaround 16:9: depan, tiga perempat, dan belakang seluruh badan, latar polos.`;

// Hapus setelan ditunda supaya bisa diurungkan (keputusan Ay no. 38 butir 3, pola hapus detail wajah). Di tingkat
// modul supaya penghapusan tetap terkirim walau halaman aset sudah ditinggalkan.
const outfitDeletes = new Map(); // id setelan -> { timer, assetId, text }

const panelName = ({ scene, panel, sceneIndex }) => `${pad2(sceneIndex + 1)} ${scene.title || 'Tanpa judul'} · ${panel.title || 'Tanpa judul'}`;
const versionNumber = (outfit, imageId) => outfit.images.findIndex((image) => image.id === imageId) + 1;
const isActiveJob = (job) => job && (job.status === 'queued' || job.status === 'running');

function sourceText(image) {
  if (image.source === 'codex') return 'Codex';
  if (image.source === 'panel') return 'Dari Galeri';
  if (image.source === 'topview') return 'Topview';
  return 'Diunggah';
}

/** Kartu aset Karakter: baris "Busana: …" (mockup layar 1). */
export function busanaLine(asset) {
  const outfits = outfitsOf(asset);
  const main = mainOutfit(asset);
  if (!main) return outfits.length ? `Busana: ${outfits.length} setelan, belum ada yang utama` : 'Busana: belum ada setelan';
  return `Busana: ${main.name}${outfits.length > 1 ? `, ${outfits.length} setelan` : ''}`;
}

function PanelLinks({ list }) {
  return html`
    <ul class="used-list">
      ${list.map(
        (item) => html`
          <li key=${item.panel.id}>
            <a href=${projectHref('scene')} onClick=${() => selectPanel(item.panel.id)}>
              <span class="tree-num">${pad2(item.sceneIndex + 1)}</span>${item.scene.title || 'Tanpa judul'} · ${item.panel.title || 'Tanpa judul'}
            </a>
          </li>
        `,
      )}
    </ul>
  `;
}

// ---------- Tulis dengan Claude (keputusan Ay no. 38 butir 2) ----------

/**
 * Tombol tulis satu isian dengan Claude. Hasilnya draf yang ditinjau dulu; "Pakai" hanya mengisi isian, yang
 * menyimpan tetap tombol Simpan atau Buat. `request()`: badan POST claude/outfit-text saat tombol ditekan.
 * Tandai memakainya dengan `startJob` (POST claude/mark-text) dan `context` "tandai".
 */
export function ClaudeFill({ what, request, onUse, savedBy, disabled = false, startJob = startOutfitTextJob, context = 'busana' }) {
  const { claudeJobs } = useStore();
  const [jobId, setJobId] = useState(null);
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);
  const job = jobId ? claudeJobs[jobId] : null;

  const act = async (work) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(err);
    }
    setBusy(false);
  };
  const start = () =>
    act(async () => {
      if (jobId) markJobSeen(jobId);
      setJobId((await startJob(request())).id);
    });
  const close = () => {
    markJobSeen(jobId);
    setJobId(null);
  };

  const problemBlock = problem
    ? problem.code === 'busy'
      ? html`
          <div class="message" role="alert">
            <p>Claude masih mengerjakan permintaan lain. Tunggu sampai selesai, atau batalkan permintaan itu.</p>
            <div class="button-row job-actions">
              <button type="button" class="button" onClick=${() => act(() => cancelJob(problem.data?.jobId))}>Batalkan permintaan itu</button>
            </div>
          </div>
        `
      : html`<p class="message message-error" role="alert">${problem.message}</p>`
    : null;

  if (job?.status === 'running') {
    return html`
      <div class="claude-fill">
        <${RunBox} title=${`Claude sedang menulis ${what}`} since=${job.startedAt} />
        <div class="button-row">
          <button type="button" class="button" disabled=${busy} onClick=${() => act(() => cancelJob(job.id))}>
            ${busy ? 'Membatalkan…' : 'Batalkan penulisan'}
          </button>
        </div>
      </div>
    `;
  }
  if (job?.status === 'done') {
    return html`
      <div class="claude-fill" role="group" aria-label=${`Tulisan Claude untuk ${what}`}>
        <div class="diff-box">
          <span class="diff-box-label">Tulisan Claude, periksa dulu</span>
          <p class="diff-text">${job.result.text}</p>
        </div>
        <p class="meta">Belum dipakai. ${savedBy}</p>
        <div class="button-row">
          <button type="button" class="button" onClick=${() => { onUse(job.result.text); close(); }}>Pakai tulisan ini</button>
          <button type="button" class="button button-quiet" onClick=${close}>Buang</button>
        </div>
      </div>
    `;
  }
  if (job && (job.status === 'failed' || job.status === 'cancelled')) {
    const closeButton = html`<button type="button" class="button" onClick=${close}>Tutup</button>`;
    return html`
      <div class="claude-fill">
        ${job.status === 'cancelled'
          ? html`<p class="message" role="status">Penulisan dibatalkan. ${TAIL[context]}</p><div class="button-row">${closeButton}</div>`
          : html`<${ClaudeError} error=${job.error} context=${context} timeoutMs=${job.timeoutMs} onRetry=${start}>${closeButton}<//>`}
      </div>
    `;
  }
  return html`
    <div class="claude-fill">
      <div class="button-row">
        <button type="button" class="button" disabled=${busy || disabled} onClick=${start}>${busy ? 'Memulai…' : `Tulis ${what} dengan Claude`}</button>
      </div>
      ${problemBlock}
    </div>
  `;
}

// ---------- Formulir setelan: buat baru dan ubah ----------

function OutfitForm({ asset, outfit = null, onDone }) {
  const [name, setName] = useState(outfit?.name || '');
  const [description, setDescription] = useState(outfit?.description || '');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef(null);
  const idp = `setelan-${outfit?.id || `baru-${asset.id}`}`;
  useEffect(() => nameRef.current?.focus(), []);

  const nameProblem = () => {
    const value = name.trim();
    if (!value) return 'Nama belum disimpan: isi minimal satu huruf.';
    if (outfitsOf(asset).some((item) => item !== outfit && item.name.toLowerCase() === value.toLowerCase())) return `${asset.name} sudah punya setelan bernama ${value}.`;
    return null;
  };
  const save = async () => {
    const why = nameProblem();
    if (why) {
      setError(why);
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body = { name: name.trim(), description };
      if (outfit) await editOutfit(asset.id, outfit.id, body);
      else await createOutfit(asset.id, body);
      onDone(outfit ? null : `Setelan ${name.trim()} dibuat. Tekan Generate gambar setelan untuk membuat versi pertamanya.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onDone(null);
    }
    if (event.key === 'Enter' && event.target.tagName === 'INPUT') {
      event.preventDefault();
      save();
    }
  };
  const draft = () => ({ assetId: asset.id, ...(outfit ? { outfitId: outfit.id } : {}), draft: { name, description } });
  const conflicts = modestyConflicts(description, getState().project.settings.stylePrompt);

  return html`
    <div class=${outfit ? 'setelan-rename' : 'run'} role="group" aria-labelledby=${`${idp}-h`} onKeyDown=${onKeyDown}>
      <p id=${`${idp}-h`} class=${outfit ? 'visually-hidden' : 'field-label'}>${outfit ? `Ubah setelan ${outfit.name}` : `Setelan baru untuk ${asset.name}`}</p>
      <div class="field">
        <div class="field-head">
          <label class="field-label" for=${`${idp}-nama`}>Nama setelan</label>
          <span class="field-hint numeric">${name.length} dari ${OUTFIT_NAME_MAX}</span>
        </div>
        <input
          ref=${nameRef}
          id=${`${idp}-nama`}
          class="input"
          type="text"
          maxlength=${OUTFIT_NAME_MAX}
          placeholder="Misalnya: Glam hitam"
          value=${name}
          aria-invalid=${error ? 'true' : null}
          aria-describedby=${`${idp}-nama-hint`}
          onInput=${(event) => setName(event.target.value)}
        />
        <span id=${`${idp}-nama-hint`} class=${error ? 'field-hint status-error' : 'field-hint'}>
          ${error || (outfit ? `Dipakai di sebutan @${asset.name} · nama. Sebutan yang sudah ada ikut berganti.` : `Dipakai di sebutan @${asset.name} · nama.`)}
        </span>
        <${ClaudeFill} what="nama setelan" request=${() => ({ ...draft(), field: 'name' })} onUse=${setName} savedBy=${outfit ? 'Pakai mengisi nama; tekan Simpan untuk menyimpan.' : 'Pakai mengisi nama; setelan dibuat saat kamu menekan Buat setelan.'} />
      </div>
      <div class="field">
        <div class="field-head">
          <label class="field-label" for=${`${idp}-deskripsi`}>Deskripsi busana</label>
          <span class="field-hint numeric">${description.length} dari ${OUTFIT_DESCRIPTION_MAX}</span>
        </div>
        <textarea
          id=${`${idp}-deskripsi`}
          class="textarea"
          rows="4"
          maxlength=${OUTFIT_DESCRIPTION_MAX}
          placeholder="Misalnya: long black leather coat, long-sleeve top, long skirt, black hijab"
          value=${description}
          aria-describedby=${`${idp}-deskripsi-hint`}
          onInput=${(event) => setDescription(event.target.value)}
        ></textarea>
        <span id=${`${idp}-deskripsi-hint`} class="field-hint">
          ${outfit
            ? 'Bahasa Inggris. Ikut prompt panel yang memakai setelan ini dan prompt desain ulang. Gambar yang ada tidak berubah.'
            : 'Bahasa Inggris. Boleh diisi nanti.'}
        </span>
        ${conflicts.length ? html`<${ConflictLine} words=${conflicts} />` : null}
        <${ClaudeFill} what="deskripsi busana" request=${() => ({ ...draft(), field: 'description' })} onUse=${setDescription} savedBy="Pakai mengganti isi deskripsi di atas; belum tersimpan sampai kamu menekan tombol di bawah." />
      </div>
      ${outfit ? null : html`<p class="meta">Setelan baru belum bergambar. Sesudah dibuat, tekan Generate gambar setelan untuk membuat versi pertamanya.</p>`}
      <div class="button-row">
        <button type="button" class="button" disabled=${busy} onClick=${save}>${busy ? 'Menyimpan…' : outfit ? 'Simpan' : 'Buat setelan'}</button>
        <button type="button" class="button button-quiet" onClick=${() => onDone(null)}>Batal</button>
      </div>
    </div>
  `;
}

function ConflictLine({ words }) {
  return html`<${RefLine}
    state=${{
      tone: 'info',
      short: `Teks menyebut "${words.join('", "')}", yang bertentangan dengan aturan tertutup dan berkerudung di gaya proyek. Aturan tetap dikirim, tetapi model bisa mengikuti salah satunya. Ubah teksnya supaya hasilnya pasti.`,
    }}
  />`;
}

// ---------- Satu setelan ----------

function Thumb({ outfit, label }) {
  const image = activeOutfitImage(outfit);
  return html`
    <span class="setelan-thumb">
      ${image ? html`<img src=${assetImageUrl(image)} alt=${label} loading="lazy" />` : html`<span class="ph">Belum ada gambar</span>`}
      ${outfit.job?.status === 'running' ? html`<span class="progress-line" aria-hidden="true"></span>` : null}
    </span>
  `;
}

const openRedesign = (asset, outfit, baseImageId = null) => openDialog({ type: 'outfit-redesign', assetId: asset.id, outfitId: outfit.id, baseImageId });

function JobBox({ asset, outfit, notice, onNotice }) {
  const job = outfit.job;
  const [busy, setBusy] = useState(false);
  const cancel = async () => {
    setBusy(true);
    const wasQueued = job.status === 'queued';
    try {
      await cancelRedesign(asset.id, outfit.id);
      if (job.status !== 'failed') onNotice({ tone: 'info', text: wasQueued ? 'Antrean dibatalkan. Versi yang ada tidak berubah.' : 'Generate dihentikan. Versi yang ada tidak berubah.' });
    } catch (err) {
      notify('error', err.message);
    }
    setBusy(false);
  };
  if (job?.status === 'queued') {
    return html`
      <div class="run" role="status">
        <p class="run-line"><span class="run-title">Antre di Codex</span></p>
        <p class="meta">Satu proses Codex berjalan sekaligus untuk gambar panel dan desain ulang semua proyek, urut masuk.</p>
        <div class="button-row"><button type="button" class="button" disabled=${busy} onClick=${cancel}>Batalkan antrean</button></div>
      </div>
    `;
  }
  if (job?.status === 'running') {
    const next = outfit.images.length + 1;
    return html`
      <div class="run" role="status">
        <p class="run-line">
          <span class="run-title">Sedang dibuat Codex di PC ini, sekitar 2 menit…</span>
          ${job.startedAt ? html`<span class="meta numeric">Berjalan <${Elapsed} since=${job.startedAt} /></span>` : null}
        </p>
        <p class="meta">Hasilnya menjadi versi ${next}${outfit.images.length ? '; versi aktif tidak berganti sendiri.' : ' dan langsung aktif.'}</p>
        <div class="progress-line" aria-hidden="true"></div>
        <div class="button-row"><button type="button" class="button" disabled=${busy} onClick=${cancel}>Hentikan Codex</button></div>
      </div>
    `;
  }
  if (job?.status === 'failed') {
    return html`
      <div class="message message-error" role="alert">
        <p class="message-title">Generate gambar setelan gagal.</p>
        <p>${job.error}</p>
        <p>Versi yang ada tidak berubah.</p>
      </div>
      <div class="button-row">
        <button type="button" class="button" onClick=${() => openRedesign(asset, outfit)}>Coba lagi</button>
        <button type="button" class="button" disabled=${busy} onClick=${cancel}>Tutup pesan</button>
      </div>
    `;
  }
  if (notice) {
    return html`
      <p class=${notice.tone === 'ready' ? 'ref-state is-ready' : 'ref-state'} role="status">
        ${notice.tone === 'ready' ? null : html`<${Icon} name="info" />`}<span>${notice.text}</span>
      </p>
      <div class="button-row"><button type="button" class="button" onClick=${() => onNotice(null)}>Tutup pesan</button></div>
    `;
  }
  return null;
}

function Versions({ asset, outfit, open, onToggle }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);
  const full = outfit.images.length + (isActiveJob(outfit.job) ? 1 : 0) >= MAX_OUTFIT_IMAGES;
  const run = async (key, work) => {
    setBusy(key);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(err.status === 415 || err.status === 413 ? errorFromApi(err) : { title: err.message });
    }
    setBusy(null);
  };
  const onFile = (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const why = uploadProblem(file);
    if (why) {
      setProblem(uploadError(why, file.size));
      return;
    }
    run('upload', () => uploadOutfitImage(asset.id, outfit.id, file));
  };
  const remove = (image, number) =>
    openDialog({
      type: 'confirm',
      title: `Hapus versi ${number} ${outfit.name}?`,
      body: 'Berkasnya dipindah ke folder trash proyek. Gambar panel yang sudah jadi dan kartu di canvas Topview tidak berubah.',
      confirmLabel: 'Hapus versi',
      onConfirm: () => deleteOutfitImage(asset.id, outfit.id, image.id),
    });

  return html`
    <details class="versi-box" open=${open} onToggle=${(event) => onToggle(event.currentTarget.open)}>
      <summary><${Icon} name="image" />Versi (${outfit.images.length} dari ${MAX_OUTFIT_IMAGES})</summary>
      <input ref=${fileRef} type="file" accept="image/png,image/jpeg" class="visually-hidden" tabindex="-1" aria-hidden="true" onChange=${onFile} />
      ${outfit.images.length
        ? html`
            <ul class="versi-grid" aria-label=${`Versi ${outfit.name}`}>
              ${outfit.images.map((image, index) => {
                const active = image.id === outfit.activeImageId;
                return html`
                  <li class=${active ? 'versi is-active' : 'versi'} key=${image.id}>
                    <span class="setelan-thumb"><img src=${assetImageUrl(image)} alt=${`Versi ${index + 1} ${outfit.name}`} loading="lazy" /></span>
                    <span class="versi-line"><strong>Versi ${index + 1}</strong><span class="meta">${sourceText(image)}${active ? ', aktif' : ''}</span></span>
                    <span class="setelan-actions">
                      ${active
                        ? html`<span class="setelan-utama"><${Icon} name="push-pin" />Versi aktif, dikirim sebagai acuan</span>`
                        : html`<button type="button" class="button" disabled=${Boolean(busy)} onClick=${() => run(`pakai-${image.id}`, () => editOutfit(asset.id, outfit.id, { activeImageId: image.id }))}>
                            Pakai versi ini<span class="visually-hidden"> (versi ${index + 1})</span>
                          </button>`}
                      <button type="button" class="button" disabled=${isActiveJob(outfit.job) || full} onClick=${() => openRedesign(asset, outfit, image.id)}>
                        Perbaiki dari versi ini<span class="visually-hidden"> (versi ${index + 1})</span>
                      </button>
                      <button type="button" class="button button-danger" disabled=${Boolean(busy)} onClick=${() => remove(image, index + 1)}>
                        <${Icon} name="trash" />Hapus versi<span class="visually-hidden"> ${index + 1}</span>
                      </button>
                    </span>
                  </li>
                `;
              })}
            </ul>
          `
        : html`<p class="meta">Belum ada versi. Generate gambar setelan membuat versi pertama, atau unggah gambar.</p>`}
      ${full
        ? html`<${RefLine} state=${{ tone: 'info', short: `${outfit.name} sudah punya ${MAX_OUTFIT_IMAGES} versi${isActiveJob(outfit.job) ? ' termasuk yang sedang dibuat' : ''}. Hapus satu versi untuk membuat atau mengunggah yang baru.` }} />`
        : null}
      ${problem
        ? html`
            <div class="message message-error" role="alert">
              <p class="message-title">${problem.title}</p>
              ${problem.text ? html`<p>${problem.text}</p>` : null}
            </div>
          `
        : null}
      <div class="button-row">
        <button type="button" class="button" disabled=${full || Boolean(busy)} onClick=${() => fileRef.current?.click()}>
          ${busy === 'upload' ? 'Mengunggah…' : 'Unggah versi'}
        </button>
        <button type="button" class="button" disabled=${full || Boolean(busy)} onClick=${() => openDialog({ type: 'outfit-gallery', assetId: asset.id, outfitId: outfit.id })}>
          Ambil dari Galeri
        </button>
      </div>
      <span class="field-hint">${VERSION_HINT}</span>
    </details>
  `;
}

function OutfitRow({ asset, outfit, state, editing, onEdit, onAsk }) {
  const isMain = asset.mainOutfitId === outfit.id;
  const image = activeOutfitImage(outfit);
  // Setelan utama juga dipakai panel yang menyebut karakternya tanpa setelan (mockup layar 1).
  const users = deleteImpact(state.project, asset, outfit).list;
  const busyJob = isActiveJob(outfit.job);
  const generate = outfitGenerateButton(outfit);
  const ref = outfitRefState(asset, outfit, {
    connected: state.topview.connected,
    canvasId: state.project.settings.canvasId,
    mounting: Boolean(state.mountingAssets[outfit.id]),
  });
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState(null);
  // Versi baru dari job yang selesai: dikabarkan di setelan itu, galeri versi dibuka (mockup layar 1, "versi baru").
  const seen = useRef({ job: outfit.job?.status, count: outfit.images.length });
  useEffect(() => {
    const before = seen.current;
    if (before.job && !outfit.job && outfit.images.length > before.count) {
      const number = outfit.images.length;
      setNotice({
        tone: 'ready',
        text: number === 1 ? `Versi 1 ${outfit.name} jadi dan langsung aktif.` : `Versi ${number} jadi. Buka Versi, lalu tekan Pakai versi ini bila cocok.`,
      });
      setOpen(true);
    }
    seen.current = { job: outfit.job?.status, count: outfit.images.length };
  }, [outfit.job?.status, outfit.images.length]);

  const used = users.length ? `Dipakai di ${users.length} panel: ${users.map(panelName).join(', ')}` : 'Belum dipakai di panel';
  return html`
    <li class=${isMain ? 'setelan-row is-utama' : 'setelan-row'}>
      <${Thumb} outfit=${outfit} label=${image ? `Gambar setelan ${outfit.name}, versi ${versionNumber(outfit, image.id)}` : ''} />
      <span class="setelan-body">
        <span class="setelan-name">${outfit.name}</span>
        ${isMain ? html`<span class="setelan-utama"><${Icon} name="push-pin" />Setelan utama: dipakai @${asset.name} tanpa pilihan setelan</span>` : null}
        <span class="setelan-desc">${outfit.description.trim() || 'Belum ada deskripsi.'}</span>
        <span class="meta numeric">${image ? `Versi ${versionNumber(outfit, image.id)} aktif` : 'Belum ada gambar'} · ${used}</span>
      </span>
      <span class="setelan-run">
        <${RefLine} state=${ref} />
        ${ref.action === 'mount'
          ? html`<div class="button-row">
              <button type="button" class="button" disabled=${Boolean(state.mountingAssets[outfit.id])} onClick=${() => attempt(() => mountOutfit(asset.id, outfit.id))}>
                ${outfit.topview?.[state.project.settings.canvasId]?.nodeId ? 'Pasang lagi ke canvas' : 'Pasang ke canvas'}
              </button>
            </div>`
          : null}
        <${JobBox} asset=${asset} outfit=${outfit} notice=${notice} onNotice=${setNotice} />
      </span>
      ${editing
        ? html`<${OutfitForm} asset=${asset} outfit=${outfit} onDone=${() => onEdit(null)} />`
        : html`
            <span class="setelan-actions">
              <button type="button" class=${generate.primary ? 'button button-generate' : 'button'} disabled=${generate.disabled} onClick=${() => openRedesign(asset, outfit)}>
                <${Icon} name="paper-plane-tilt" />${generate.label}<span class="visually-hidden"> ${outfit.name}</span>
              </button>
              ${isMain || !image
                ? null
                : html`<button type="button" class="button" onClick=${() => onAsk({ type: 'main', outfitId: outfit.id })}>
                    Jadikan utama<span class="visually-hidden"> ${outfit.name}</span>
                  </button>`}
              <button type="button" class="button" onClick=${() => onEdit(outfit.id)}>
                Ubah nama dan deskripsi<span class="visually-hidden"> ${outfit.name}</span>
              </button>
              <button type="button" class="button button-danger" disabled=${busyJob} onClick=${() => onAsk({ type: 'delete', outfitId: outfit.id })}>
                <${Icon} name="trash" />Hapus<span class="visually-hidden"> setelan ${outfit.name}</span>
              </button>
            </span>
          `}
      <span class="setelan-run"><${Versions} asset=${asset} outfit=${outfit} open=${open} onToggle=${setOpen} /></span>
    </li>
  `;
}

// ---------- Bagian Busana ----------

/** Panel yang terkena bila setelan dihapus: yang menyebutnya, dan bila setelan utama, yang ikut setelan utama. */
function deleteImpact(project, asset, outfit) {
  const pinned = outfitUsers(project.scenes, asset, outfit);
  const isMain = asset.mainOutfitId === outfit.id;
  const following = isMain ? mainFollowers(project.scenes, asset) : [];
  const list = [...pinned, ...following.filter((item) => !pinned.some((pin) => pin.panel.id === item.panel.id))];
  return { pinned, isMain, list };
}

function Confirm({ asset, ask, state, onClose, onDelete, onSaid }) {
  const outfit = outfitsOf(asset).find((item) => item.id === ask.outfitId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const yesRef = useRef(null);
  useEffect(() => yesRef.current?.focus(), []);
  if (!outfit) return null;
  const idp = `konfirmasi-${outfit.id}`;
  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  if (ask.type === 'main') {
    const old = mainOutfit(asset);
    const following = mainFollowers(state.project.scenes, asset);
    const yes = async () => {
      setBusy(true);
      setError(null);
      try {
        const { followingPanels } = await setMainOutfit(asset.id, outfit.id);
        onSaid(`${outfit.name} sekarang setelan utama ${asset.name}.${followingPanels.length ? ` ${followingPanels.length} panel memakainya di generate berikutnya.` : ''}`);
        onClose();
      } catch (err) {
        setError(err.message);
        setBusy(false);
      }
    };
    return html`
      <div class="run konfirmasi" role="group" aria-labelledby=${`${idp}-h`} onKeyDown=${onKeyDown}>
        <p id=${`${idp}-h`} class="field-label">Jadikan ${outfit.name} setelan utama ${asset.name}?</p>
        <p class="prose">
          ${following.length
            ? `${following.length} panel menyebut @${asset.name} tanpa setelan dan ikut setelan utama. Generate berikutnya di panel ini memakai ${outfit.name}${old ? `, bukan ${old.name}` : ''}:`
            : `Belum ada panel yang menyebut @${asset.name} tanpa setelan, jadi tidak ada panel yang berganti busana.`}
        </p>
        ${following.length ? html`<${PanelLinks} list=${following} />` : null}
        <p class="meta">Gambar yang sudah jadi tetap mencatat setelan saat dibuat. Panel yang menyebut setelan khusus tidak berubah.</p>
        ${error ? html`<p class="message message-error" role="alert">${error}</p>` : null}
        <div class="button-row">
          <button ref=${yesRef} type="button" class="button" disabled=${busy} onClick=${yes}>${busy ? 'Menyimpan…' : 'Jadikan utama'}</button>
          <button type="button" class="button button-quiet" onClick=${onClose}>Batal</button>
        </div>
      </div>
    `;
  }

  const { pinned, isMain, list } = deleteImpact(state.project, asset, outfit);
  const next = outfitsOf(asset).find((item) => item.id !== outfit.id && activeOutfitImage(item));
  const lines = [];
  if (pinned.length) {
    lines.push(`${pinned.length} panel menyebut @${asset.name} · ${outfit.name}. Sebutannya berubah menjadi @${asset.name} dan ikut setelan utama${!isMain && mainOutfit(asset) ? ` (${mainOutfit(asset).name})` : ''}.`);
  }
  if (isMain) {
    lines.push(next
      ? `${outfit.name} adalah setelan utama. Sesudah dihapus, ${next.name} menjadi setelan utama, dan panel yang menyebut @${asset.name} memakai ${next.name}.`
      : `${outfit.name} adalah setelan utama dan satu-satunya yang bergambar. Sesudah dihapus, panel yang menyebut @${asset.name} kembali memakai gambar utama ${asset.name}.`);
  }
  lines.push(`Versi gambarnya dipindah ke folder trash proyek. Kartu "${asset.name} · ${outfit.name}" di canvas Topview tidak dihapus. Gambar panel yang sudah jadi tidak berubah.`);
  return html`
    <div class="run konfirmasi" role="group" aria-labelledby=${`${idp}-h`} onKeyDown=${onKeyDown}>
      <p id=${`${idp}-h`} class="field-label">Hapus setelan ${outfit.name}?</p>
      ${list.length ? html`<${PanelLinks} list=${list} />` : null}
      ${lines.map((line) => html`<p class="prose">${line}</p>`)}
      <div class="button-row">
        <button ref=${yesRef} type="button" class="button button-danger" onClick=${() => { onDelete(outfit, pinned.length > 0); onClose(); }}>
          <${Icon} name="trash" />Hapus setelan
        </button>
        <button type="button" class="button button-quiet" onClick=${onClose}>Batal</button>
      </div>
    </div>
  `;
}

export function BusanaSection({ asset, state }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null); // id setelan
  const [ask, setAsk] = useState(null); // { type: 'main' | 'delete', outfitId }
  const [said, setSaid] = useState('');
  const [, rerender] = useState(0);
  const titleId = `busana-${asset.id}`;
  const outfits = outfitsOf(asset);
  const removed = outfits.filter((outfit) => outfitDeletes.has(outfit.id));
  const shown = outfits.filter((outfit) => !outfitDeletes.has(outfit.id));
  const full = outfits.length >= MAX_OUTFITS;

  const removeLater = (outfit, confirm) => {
    const { isMain } = deleteImpact(state.project, asset, outfit);
    const next = outfits.find((item) => item.id !== outfit.id && activeOutfitImage(item));
    const parts = [`Setelan ${outfit.name} dihapus dari ${asset.name}.`];
    if (isMain) parts.push(next ? `${next.name} menjadi setelan utama.` : `${asset.name} tidak punya setelan utama lagi; panel mengirim gambar utama.`);
    const timer = setTimeout(() => {
      outfitDeletes.delete(outfit.id);
      deleteOutfit(asset.id, outfit.id, { confirm })
        .catch((err) => notify('error', err.code === 'outfit-in-use' ? `${outfit.name} belum dihapus: setelan ini baru saja disebut panel. Hapus lagi untuk melihat panelnya.` : `${outfit.name} belum dihapus: ${err.message}`))
        .finally(() => rerender((n) => n + 1));
    }, UNDO_MS);
    outfitDeletes.set(outfit.id, { timer, assetId: asset.id, text: parts.join(' ') });
    setSaid('');
    rerender((n) => n + 1);
  };
  const undo = (outfit) => {
    clearTimeout(outfitDeletes.get(outfit.id)?.timer);
    outfitDeletes.delete(outfit.id);
    setSaid(`Setelan ${outfit.name} dikembalikan.`);
  };
  // Tidak dipakai: langsung hapus dengan Urungkan. Dipakai panel atau setelan utama yang diikuti: konfirmasi dulu.
  const onAsk = (next) => {
    if (next.type === 'delete') {
      const outfit = outfits.find((item) => item.id === next.outfitId);
      if (!deleteImpact(state.project, asset, outfit).list.length) {
        removeLater(outfit, false);
        return;
      }
    }
    setSaid('');
    setAsk(next);
  };

  let body;
  if (!shown.length && !adding) {
    body = html`
      <p class="prose">
        ${asset.name} belum punya setelan. Sampai ada setelan utama yang bergambar, panel mengirim gambar utama ${asset.name}
        seperti sekarang, dan busananya mengikuti prompt.
      </p>
      <div class="button-row">
        <button type="button" class="button" onClick=${() => setAdding(true)}><${Icon} name="plus" />Buat setelan</button>
      </div>
    `;
  } else {
    body = html`
      ${shown.length
        ? html`
            <ul class="setelan-list" aria-label=${`Setelan ${asset.name}`}>
              ${shown.map(
                (outfit) => html`<${OutfitRow}
                  key=${outfit.id}
                  asset=${asset}
                  outfit=${outfit}
                  state=${state}
                  editing=${editing === outfit.id}
                  onEdit=${setEditing}
                  onAsk=${onAsk}
                />`,
              )}
            </ul>
          `
        : null}
      ${adding
        ? html`<${OutfitForm} asset=${asset} onDone=${(message) => { setAdding(false); if (message) setSaid(message); }} />`
        : html`
            <div class="button-row">
              <button type="button" class="button" disabled=${full} aria-describedby=${full ? `${titleId}-penuh` : null} onClick=${() => setAdding(true)}>
                <${Icon} name="plus" />Tambah setelan
              </button>
            </div>
            ${full ? html`<span id=${`${titleId}-penuh`} class="field-hint">${asset.name} sudah punya ${MAX_OUTFITS} setelan, batasnya. Hapus satu untuk menambah.</span>` : null}
          `}
    `;
  }

  return html`
    <section class="busana-box" aria-labelledby=${titleId}>
      <div class="field-head">
        <h3 id=${titleId} class="field-label">Busana</h3>
        <span class="field-hint numeric">${shown.length ? `${shown.length} dari ${MAX_OUTFITS} setelan` : ''}</span>
      </div>
      <p class="meta">
        Setelan mengunci busana ${asset.name} di seluruh MV. Saat panel di-generate, gambar setelan menggantikan gambar utama
        sebagai acuan ${asset.name}, jadi wajah dan busana terbawa bersama. @${asset.name} memakai setelan utama saat
        generate; @${asset.name} · nama setelan memakai setelan itu.
      </p>
      ${ask
        ? html`<${Confirm} key=${`${ask.type}-${ask.outfitId}`} asset=${asset} ask=${ask} state=${state} onClose=${() => setAsk(null)} onDelete=${removeLater} onSaid=${setSaid} />`
        : null}
      ${removed.map(
        (outfit) => html`
          <div class="run" key=${`hapus-${outfit.id}`} role="status">
            <p class="prose">${outfitDeletes.get(outfit.id).text}</p>
            <div class="button-row"><button type="button" class="button" onClick=${() => undo(outfit)}>Urungkan</button></div>
          </div>
        `,
      )}
      ${said ? html`<p class="ref-state is-ready" role="status"><span>${said}</span></p>` : null}
      ${body}
    </section>
  `;
}

// ---------- Ambil versi dari Galeri ----------

export function OutfitGalleryDialog({ assetId, outfitId }) {
  const asset = findAsset(assetId);
  const outfit = asset && outfitsOf(asset).find((item) => item.id === outfitId);
  const [pick, setPick] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!outfit) closeDialog();
  }, [outfit]);
  if (!outfit) return null;
  const use = async () => {
    setBusy(true);
    setError(null);
    try {
      await outfitImageFromPanel(asset.id, outfit.id, pick.panelId, pick.imageId);
      closeDialog();
    } catch (err) {
      setError(err.status === 415 ? 'Gambar ini WebP, dan setelan hanya menerima PNG atau JPEG karena dipasang ke kartu Topview. Pilih gambar lain.' : err.message);
      setBusy(false);
    }
  };
  const footer = html`
    <button type="button" class="button button-quiet" onClick=${closeDialog}>Batal</button>
    <button type="button" class="button" disabled=${!pick || busy} onClick=${use}>${busy ? 'Menyalin…' : 'Pakai sebagai versi baru'}</button>
  `;
  return html`
    <${Dialog} title=${`Ambil versi dari Galeri untuk ${asset.name} · ${outfit.name}`} onClose=${closeDialog} footer=${footer} wide=${true}>
      ${error ? html`<p class="message message-error" role="alert">${error}</p>` : null}
      <p class="prose">
        Pilih satu gambar hasil generate. Gambarnya disalin ke setelan sebagai versi baru${outfit.images.length ? '; versi aktif tidak berganti sampai kamu menekan Pakai versi ini' : ' dan langsung aktif'}.
      </p>
      <${GalleryPicker} picked=${pick} onPick=${setPick} />
    <//>
  `;
}

// ---------- Dialog Desain ulang busana (mockup layar 2) ----------

/** Gambar aktif aset Gaya, Prop, dan Lainnya yang bisa jadi acuan busana (PNG atau JPEG, kontrak-busana 6.1). */
function wardrobeSources() {
  return projectAssets()
    .filter((asset) => WARDROBE_KINDS.includes(asset.kind))
    .map((asset) => ({ asset, image: asset.images.find((image) => image.id === asset.activeImageId) }))
    .filter(({ image }) => image && ['image/png', 'image/jpeg'].includes(image.mime));
}

export function RedesignDialog({ assetId, outfitId, baseImageId = null }) {
  const state = useStore();
  const asset = findAsset(assetId);
  const outfit = asset && outfitsOf(asset).find((item) => item.id === outfitId);
  // Acuan Gaya tidak tercentang otomatis (keputusan Ay no. 38 butir 1); Ay menambahkannya sendiri.
  const [styles, setStyles] = useState([]);
  const [base, setBase] = useState(baseImageId);
  const [instruction, setInstruction] = useState('');
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!outfit) closeDialog();
  }, [outfit]);
  const body = { model: 'codex', styleImages: styles, baseImageId: base, instruction };
  const key = JSON.stringify(body);
  // Pratinjau dari server dihitung ulang saat pilihan berubah; ketikan instruksi ditunggu sebentar.
  useEffect(() => {
    if (!outfit) return undefined;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      previewRedesign(asset.id, outfit.id, body)
        .then((next) => !cancelled && (setPlan(next), setError(null)))
        .catch((err) => !cancelled && (setPlan(null), setError(err.message)))
        .finally(() => !cancelled && setLoading(false));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, outfit?.updatedAt]);
  if (!outfit) return null;

  const main = asset.images.find((image) => image.id === asset.activeImageId);
  const [face] = asset.faceImages || [];
  const sources = wardrobeSources();
  const rules = wardrobeRules(state.project.settings.stylePrompt);
  const conflicts = modestyConflicts(`${outfit.description} ${instruction}`, state.project.settings.stylePrompt);
  const next = outfit.images.length + 1;
  const toggleStyle = (item, on) =>
    setStyles((list) => (on ? [...list, { assetId: item.asset.id, imageId: item.image.id }] : list.filter((entry) => entry.imageId !== item.image.id)));

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      await startRedesign(asset.id, outfit.id, { ...body, confirm: true, planSha: plan.planSha });
      closeDialog();
    } catch (err) {
      if (err.code === 'plan-changed' && err.data?.plan) {
        setPlan(err.data.plan);
        setError('Rencana berubah sejak pratinjau tampil (gambar atau teks setelan diganti di tempat lain). Periksa lagi, lalu tekan Generate 1 versi.');
      } else setError(err.message);
      setSending(false);
    }
  };

  const blocked = loading || sending || !plan || plan.problems.length > 0;
  const footer = html`
    <button type="button" class="button button-quiet" onClick=${closeDialog}>Batal</button>
    <button type="button" class="button button-generate" disabled=${blocked} onClick=${send}>
      <${Icon} name="paper-plane-tilt" />${sending ? 'Mengirim…' : 'Generate 1 versi'}
    </button>
  `;

  return html`
    <${Dialog} title=${`${outfitGenerateButton(outfit).label}: ${asset.name} · ${outfit.name}`} onClose=${closeDialog} footer=${footer} wide=${true}>
      <div class="busana-dialog-body">
        <div class="dlg-cols">
          <div>
            <div class="dlg-part">
              <p class="field-label">Setelan</p>
              <p class="prose"><strong>${outfit.name}</strong>: ${outfit.description.trim() || 'Belum ada deskripsi.'}</p>
              <p class="meta">
                Nama dan deskripsi diubah di bagian Busana. Hasilnya menjadi versi ${next} dari ${MAX_OUTFIT_IMAGES}${outfit.images.length
                  ? '; versi aktif tidak berganti sampai kamu menekan Pakai versi ini.'
                  : ' dan langsung aktif.'}
              </p>
            </div>
            <div class="dlg-part">
              <p class="field-label">Acuan identitas, otomatis</p>
              <ul class="acuan-list">
                ${main
                  ? html`<li class="acuan-row is-locked">
                      <span class="acuan-lock"><${Icon} name="push-pin" /><span class="visually-hidden">Otomatis:</span></span>
                      <img src=${assetImageUrl(main)} alt="" />
                      <span class="acuan-text"><span>Gambar utama ${asset.name}</span><span class="meta">Identitas seluruh badan dan bentuk kerudung.</span></span>
                    </li>`
                  : null}
                ${face
                  ? html`<li class="acuan-row is-locked">
                      <span class="acuan-lock"><${Icon} name="push-pin" /><span class="visually-hidden">Otomatis:</span></span>
                      <img src=${assetImageUrl(face)} alt="" />
                      <span class="acuan-text"><span>Detail wajah 1</span><span class="meta">Wajah dikunci di lembar setelan, lalu dibawa ke semua panel.</span></span>
                    </li>`
                  : null}
              </ul>
              ${!main ? html`<p class="message message-error" role="alert">${asset.name} belum punya gambar utama. Desain ulang memakai wajah dan badan dari gambar itu; tambahkan dulu di atas.</p>` : null}
            </div>
            <fieldset class="dlg-part">
              <legend class="field-label">Acuan busana, paling banyak ${MAX_STYLE_IMAGES}, boleh kosong</legend>
              ${sources.length
                ? html`<div class="acuan-list">
                    ${sources.map((item) => {
                      const on = styles.some((entry) => entry.imageId === item.image.id);
                      return html`
                        <label class="acuan-row" key=${item.image.id}>
                          <input type="checkbox" checked=${on} disabled=${!on && styles.length >= MAX_STYLE_IMAGES} onChange=${(event) => toggleStyle(item, event.target.checked)} />
                          <img src=${assetImageUrl(item.image)} alt="" />
                          <span class="acuan-text">
                            <span>${item.asset.name} <span class="meta">${kindLabel(item.asset.kind)}</span></span>
                            ${item.asset.description.trim() ? html`<span class="meta">"${item.asset.description.trim()}"</span>` : null}
                          </span>
                        </label>
                      `;
                    })}
                  </div>`
                : html`<p class="meta">Proyek ini belum punya aset Gaya, Prop, atau Lainnya bergambar PNG atau JPEG.</p>`}
              <p class="meta">Tidak ada yang tercentang otomatis; busana diambil dari deskripsi. Di panel, aset Gaya hanya teks; di sini gambarnya ikut sebagai acuan bila dicentang.</p>
            </fieldset>
            ${outfit.images.length
              ? html`
                  <fieldset class="dlg-part">
                    <legend class="field-label">Versi dasar</legend>
                    <div class="choice-group">
                      <label class="choice"><input type="radio" name="versi-dasar" checked=${!base} onChange=${() => setBase(null)} />Tanpa versi dasar: buat dari deskripsi</label>
                      ${outfit.images.map(
                        (image, index) => html`
                          <label class="choice" key=${image.id}>
                            <input type="radio" name="versi-dasar" checked=${base === image.id} onChange=${() => setBase(image.id)} />
                            Perbaiki dari versi ${index + 1}${image.id === outfit.activeImageId ? ' (aktif)' : ''}
                          </label>
                        `,
                      )}
                    </div>
                  </fieldset>
                `
              : null}
            <div class="field">
              <div class="field-head">
                <label class="field-label" for="desain-instruksi">Instruksi tambahan</label>
                <span class="field-hint numeric">${instruction.length} dari ${OUTFIT_DESCRIPTION_MAX}</span>
              </div>
              <textarea
                id="desain-instruksi"
                class="textarea"
                rows="3"
                maxlength=${OUTFIT_DESCRIPTION_MAX}
                placeholder="Opsional, misalnya: make the coat shorter, add silver buttons"
                value=${instruction}
                aria-describedby="desain-instruksi-hint"
                onInput=${(event) => setInstruction(event.target.value)}
              ></textarea>
              <span id="desain-instruksi-hint" class="field-hint">Bahasa Inggris. Hanya untuk desain ulang ini, tidak disimpan di setelan.</span>
              <${ClaudeFill}
                what="instruksi tambahan"
                request=${() => ({ assetId: asset.id, outfitId: outfit.id, field: 'instruction', draft: { instruction } })}
                onUse=${setInstruction}
                savedBy="Pakai mengisi instruksi di atas; dikirim saat kamu menekan Generate 1 versi."
              />
            </div>
            <div class="aturan-box" role="note" aria-labelledby="desain-aturan-h">
              <p id="desain-aturan-h" class="field-label">Aturan busana dari gaya proyek</p>
              ${rules
                ? html`<blockquote>${rules}</blockquote>`
                : html`<p class="meta">Gaya visual proyek masih kosong. Isi di Pengaturan bila busana harus mengikuti aturan tertentu.</p>`}
              <p class="meta">Dikutip dari Pengaturan, Gaya visual. Selalu ikut prompt desain ulang dan tidak bisa dimatikan di sini; set dan pencahayaan dari gaya itu diabaikan untuk lembar setelan.</p>
              ${conflicts.length ? html`<${ConflictLine} words=${conflicts} />` : null}
            </div>
          </div>
          <div>
            <div class="dlg-part">
              <p class="field-label">Bentuk gambar</p>
              <p class="prose">Satu lembar turnaround seluruh badan, 16:9: depan, tiga perempat, dan belakang, latar polos terang. Sama bentuknya dengan gambar utama karakter.</p>
            </div>
            <fieldset class="dlg-part">
              <legend class="field-label">Model</legend>
              <div class="engine-list">
                <label class="engine">
                  <input type="radio" name="desain-model" checked />
                  <span class="engine-body"><strong>Codex di PC ini (tanpa kredit)</strong><span class="meta">Bawaan. Acuan paling banyak ${CODEX_REFERENCE_MAX}.</span></span>
                </label>
                <label class="engine is-off">
                  <input type="radio" name="desain-model" disabled aria-describedby="desain-topview-hint" />
                  <span class="engine-body">
                    <strong>Model gambar Topview</strong>
                    <span id="desain-topview-hint" class="meta">Belum tersedia di versi ini. Desain ulang lewat Topview menyusul di paket berikutnya; akun Topview juga belum berlangganan.</span>
                  </span>
                </label>
              </div>
            </fieldset>
            <div class="dlg-part totals" aria-live="polite">
              <div class="totals-row"><span>Gambar acuan</span><strong class="numeric">${plan ? `${plan.inputs.length} dari ${plan.referenceMax}` : '…'}</strong></div>
              <div class="totals-row"><span>Biaya</span><strong>tanpa kredit Topview</strong></div>
              ${plan ? plan.notes.map((note) => html`<p class="meta">${note}</p>`) : null}
              <p class="meta">Masuk antrean Codex yang sama dengan gambar panel, urut masuk.</p>
            </div>
            ${loading && !plan ? html`<p class="meta" role="status">Menyusun prompt yang dikirim…</p>` : null}
            ${error ? html`<p class="message message-error" role="alert">${error}</p>` : null}
            ${plan?.problems.length
              ? html`
                  <div class="message message-error" role="alert">
                    <p class="message-title">Belum bisa dibuat.</p>
                    ${plan.problems.map((problem) => html`<p>${problem}</p>`)}
                  </div>
                `
              : null}
            ${plan
              ? html`
                  <details class="prompt-details">
                    <summary><${Icon} name="file-text" />Lihat prompt yang dikirim</summary>
                    <pre class="plan-prompt">${plan.prompt}</pre>
                  </details>
                `
              : null}
          </div>
        </div>
      </div>
    <//>
  `;
}
