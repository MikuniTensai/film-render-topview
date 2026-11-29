// Tab Aset (A5) dan pemilih aset per panel (A6). Mockup: mockup/2026-11-25-aset/mockup-v1.html (SETUJU, Ay no. 20).
// API: docs/kontrak-aset.md.
import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import {
  addAssetImageFromPanel,
  allImages,
  assetImageUrl,
  attempt,
  closeDialog,
  createAsset,
  deleteAsset,
  deleteAssetImage,
  deleteFaceImage,
  orderFaceImages,
  uploadFaceImage,
  editAsset,
  editPanel,
  findAsset,
  findPanel,
  flushSaves,
  getState,
  imageUrl,
  modelForPanel,
  mountAsset,
  mountOutfit,
  notify,
  openAsset,
  openDialog,
  projectAssets,
  projectHref,
  refreshAssetTopview,
  selectAsset,
  selectPanel,
  setAssetKind,
  setAssetPrimary,
  uploadAssetImage,
  useStore,
} from './store.js';
import { Dialog, pad2 } from './ui.js';
import { Icon } from './icons.js';
import { Rail, RailButton } from './komponen.js';
import { SuaraAcuan } from './suara-view.js';
import {
  ASSET_DESCRIPTION_MAX,
  ASSET_KINDS,
  ASSET_NAME_MAX,
  FINAL_PROMPT_MAX,
  PANEL_ASSETS_MAX,
  UPLOAD_MAX_BYTES,
  MAX_FACE_IMAGES,
  CODEX_REFERENCE_MAX,
  activeOutfitImage,
  assetUsers,
  clipUsers,
  codexMentions,
  faceImagesOf,
  kindLabel,
  outfitsOf,
  panelFinalPrompt,
  panelMentions,
  panelOutfits,
  panelRefStatus,
  promptLimitText,
  referenceImageCount,
  referenceMax,
  referenceNotice,
  assetInputCount,
  referenceSummary,
  referenceStatus,
  refState,
  sentFaces,
  uploadProblem,
} from './aset.js';
import { outfitMentions, parseMentions, unmention } from './mention.js';
import { BODY_FIELDS, bodyValue } from './versi.js';
import { CODEX_MODEL } from './model-groups.js';
import { AssetClaude } from './claude-view.js';
import { BusanaSection, busanaLine } from './busana-view.js';

const WIDE = '(min-width: 1240px)';
const UPLOAD_HINT = `JPG atau PNG, paling besar ${UPLOAD_MAX_BYTES / 1024 / 1024} MB. Gambar pertama jadi gambar utama aset.`;
const DESCRIPTION_HINT = 'Tulis yang membuat aset ini dikenali, dalam bahasa Inggris. Ikut prompt setiap panel yang memakainya.';
const DESCRIPTION_PLACEHOLDER = 'Misalnya: young woman with long straight black hair, white cropped top';

const activeAssetImage = (asset) => asset.images.find((image) => image.id === asset.activeImageId) || null;
const usedText = (count) => (count ? `Dipakai di ${count} panel` : 'Belum dipakai di panel');
const megabytes = (bytes) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`;

export function refContext(state, asset) {
  return {
    connected: state.topview.connected,
    canvasId: state.project?.settings.canvasId || null,
    mounting: Boolean(state.mountingAssets[asset.id]),
  };
}

/** Tombol aksi status Topview: Pasang ke canvas atau periksa status lagi (kontrak 7.1). */
function RefAction({ asset, action }) {
  if (action === 'mount') {
    return html`
      <button type="button" class="button" onClick=${() => attempt(() => mountAsset(asset.id))}>
        ${asset.topview?.[getState().project.settings.canvasId]?.nodeId ? 'Pasang lagi ke canvas' : 'Pasang ke canvas'}
      </button>
    `;
  }
  if (action === 'refresh') {
    return html`<button type="button" class="button" onClick=${() => attempt(() => refreshAssetTopview(asset.id))}>Periksa status lagi</button>`;
  }
  return null;
}

/** Galat unggah sebagai judul dan isi pesan (mockup layar 4e sampai 4g). */
export function uploadError(kind, detail) {
  if (kind === 'type') {
    return {
      title: 'Berkas ini bukan JPG atau PNG.',
      text: 'Topview hanya menerima gambar JPG atau PNG untuk aset. Simpan ulang gambarnya dalam salah satu format itu, lalu pilih lagi.',
      pickAgain: true,
    };
  }
  if (kind === 'size') {
    return {
      title: 'Berkas terlalu besar.',
      text: `${detail ? `Ukurannya ${megabytes(detail)}, b` : 'B'}atas aplikasi ini ${megabytes(UPLOAD_MAX_BYTES)}.`,
      pickAgain: true,
    };
  }
  if (kind === 'empty') return { title: 'Berkas kosong.', text: 'Pilih berkas gambar lain.', pickAgain: true };
  return { title: 'Gambar gagal diunggah.', text: detail, pickAgain: false };
}

export function errorFromApi(err) {
  if (err.status === 415) return uploadError('type');
  if (err.status === 413) return uploadError('size');
  return uploadError('upload', err.message);
}

export function RefLine({ state, className = '' }) {
  const icon = state.tone === 'error' ? 'x-circle' : state.tone === 'ready' ? null : 'info';
  const tone = state.tone === 'error' ? ' is-error' : state.tone === 'ready' ? ' is-ready' : '';
  return html`
    <p class=${`ref-state${tone}${className ? ` ${className}` : ''}`}>
      ${icon ? html`<${Icon} name=${icon} />` : null}<span>${state.short}</span>
    </p>
  `;
}

export function AssetThumb({ asset }) {
  const image = activeAssetImage(asset);
  return html`
    <span class="panel-asset-thumb">
      ${image
        ? html`<img src=${assetImageUrl(image)} alt="" loading="lazy" />`
        : html`<${Icon} name="file-text" /><span class="visually-hidden">Tanpa gambar</span>`}
    </span>
  `;
}

function KindChoice({ value, onChange, name }) {
  return html`
    <fieldset class="choice-group">
      <legend class="field-label">Kategori</legend>
      <div class="kind-choice">
        ${ASSET_KINDS.map(
          (item) => html`
            <label class="choice" key=${item.kind}>
              <input type="radio" name=${name} checked=${value === item.kind} onChange=${() => onChange(item.kind)} />
              ${item.label}
            </label>
          `,
        )}
      </div>
    </fieldset>
  `;
}

function DescriptionField({ id, value, onInput, hint = DESCRIPTION_HINT }) {
  return html`
    <div class="field">
      <div class="field-head">
        <label class="field-label" for=${id}>Deskripsi untuk prompt</label>
        <span class="field-hint numeric">${value.length} / ${ASSET_DESCRIPTION_MAX}</span>
      </div>
      <textarea
        id=${id}
        class="textarea textarea-prompt"
        rows="3"
        maxlength=${ASSET_DESCRIPTION_MAX}
        placeholder=${DESCRIPTION_PLACEHOLDER}
        value=${value}
        onInput=${(event) => onInput(event.target.value)}
      ></textarea>
      <span class="field-hint">${hint}</span>
    </div>
  `;
}

/**
 * Tinggi dan berat badan Karakter (kontrak-aset.md bagian 11). Ketikan disimpan dengan simpan tertunda begitu nilainya
 * sah; yang belum sah tetap tampil di kotaknya dan tidak dikirim.
 */
function BodyField({ asset, field }) {
  const id = `aset-${field.key}-${asset.id}`;
  const [text, setText] = useState(asset[field.key] == null ? '' : String(asset[field.key]));
  const bad = bodyValue(text, field) === undefined;
  const onInput = (event) => {
    setText(event.target.value);
    const value = bodyValue(event.target.value, field);
    if (value !== undefined) editAsset(asset.id, { [field.key]: value });
  };
  return html`
    <div class="field">
      <label class="field-label" for=${id}>${field.label}</label>
      <input
        id=${id}
        class="input"
        type="text"
        inputmode="numeric"
        autocomplete="off"
        maxlength="3"
        value=${text}
        aria-invalid=${bad ? 'true' : null}
        aria-describedby=${`${id}-hint`}
        onInput=${onInput}
      />
      <span id=${`${id}-hint`} class=${bad ? 'field-hint status-error' : 'field-hint'}>
        ${bad ? `Isi bilangan bulat ${field.min} sampai ${field.max}, atau kosongkan. Belum disimpan.` : `Boleh kosong. ${field.min} sampai ${field.max}.`}
      </span>
    </div>
  `;
}

function BodyFields({ asset }) {
  return html`
    <div class="field">
      <div class="field-grid">${BODY_FIELDS.map((field) => html`<${BodyField} key=${field.key} asset=${asset} field=${field} />`)}</div>
      <span class="field-hint">
        Angka ini ikut dikirim di prompt tiap panel yang memakai karakter ini, supaya proporsi tubuhnya konsisten antar shot.
        Bila dua karakter atau lebih di satu panel punya tinggi badan, urutan tingginya ikut disebut.
      </span>
    </div>
  `;
}

export function galleryLabel(scenes, scene, panel) {
  return `${pad2(scenes.indexOf(scene) + 1)} ${scene.title || 'Tanpa judul'} / ${panel.title || 'Tanpa judul'}`;
}

/** Kisi gambar Galeri untuk dipilih satu (mockup 4h). */
export function GalleryPicker({ picked, onPick }) {
  const { project } = useStore();
  const images = allImages();
  if (!images.length) {
    return html`<p class="meta">Galeri proyek ini masih kosong. Gambar hasil generate muncul di sini.</p>`;
  }
  return html`
    <ul class="pick-grid" aria-label="Gambar di Galeri">
      ${images.map(({ scene, panel, image }) => {
        const label = galleryLabel(project.scenes, scene, panel);
        return html`
          <li key=${image.id}>
            <button
              type="button"
              class="card"
              aria-pressed=${picked?.imageId === image.id ? 'true' : 'false'}
              onClick=${() => onPick({ panelId: panel.id, imageId: image.id })}
            >
              <img src=${imageUrl(image)} alt="" loading="lazy" />
              <span class="card-body"><span class="card-title">${label}</span></span>
            </button>
          </li>
        `;
      })}
    </ul>
  `;
}

// ---------- Dialog Tambah aset (mockup 4) ----------

export function AddAssetDialog({ kind: initialKind = null }) {
  const [kind, setKind] = useState(initialKind);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [source, setSource] = useState('upload');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null); // { url, width, height }
  const [pick, setPick] = useState(null);
  const [phase, setPhase] = useState('edit'); // edit | saving | uploading
  const [problem, setProblem] = useState(null); // { title, text, pickAgain }
  const [createdId, setCreatedId] = useState(null);
  const [faces, setFaces] = useState([]); // { key, file, url, error? }, foto detail wajah untuk Karakter
  const [faceFailed, setFaceFailed] = useState(false);
  const fileRef = useRef(null);
  const abortRef = useRef(null);
  const facesRef = useRef(faces);
  facesRef.current = faces;
  useEffect(() => () => facesRef.current.forEach((face) => URL.revokeObjectURL(face.url)), []);

  // Dicabut per alamat, bukan per objek: mencatat ukuran gambar mengganti objek tapi alamatnya tetap dipakai.
  const previewUrl = preview?.url;
  useEffect(() => () => previewUrl && URL.revokeObjectURL(previewUrl), [previewUrl]);

  const chooseFile = (event) => {
    const chosen = event.target.files[0];
    event.target.value = '';
    if (!chosen) return;
    const why = uploadProblem(chosen);
    if (why) {
      setProblem(uploadError(why, chosen.size));
      return;
    }
    setProblem(null);
    setFile(chosen);
    setPreview({ url: URL.createObjectURL(chosen), width: null, height: null });
  };

  const missing = () => {
    if (!kind) return { title: 'Pilih kategori dulu.', text: 'Topview memperlakukan karakter, prop, dan lokasi secara berbeda saat memilih gambar acuan.' };
    if (!name.trim()) return { title: 'Isi nama aset dulu.', text: 'Nama dipakai di daftar aset dan untuk sebutan @ di prompt.' };
    if (source === 'upload' && !file) return { title: 'Pilih berkas gambar dulu.', text: 'Atau pilih "Tanpa gambar dulu" bila gambarnya menyusul.' };
    if (source === 'gallery' && !pick) return { title: 'Pilih satu gambar dari Galeri dulu.', text: 'Atau pilih "Tanpa gambar dulu".' };
    return null;
  };

  const finish = (assetId) => {
    openAsset(assetId);
    closeDialog();
  };

  // Foto wajah diunggah sesudah asetnya ada. Yang berhasil dikeluarkan dari daftar supaya Coba lagi tidak
  // mengunggahnya dua kali; yang gagal tetap tampil dengan galatnya, dan asetnya tetap tersimpan.
  const finishWithFaces = async (assetId) => {
    const queue = kind === 'character' ? facesRef.current : [];
    if (!queue.length) {
      finish(assetId);
      return;
    }
    setPhase('faces');
    setProblem(null);
    const failed = [];
    for (const face of queue) {
      try {
        await uploadFaceImage(assetId, face.file);
        URL.revokeObjectURL(face.url);
      } catch (err) {
        failed.push({ ...face, error: errorFromApi(err).title });
      }
    }
    setFaces(failed);
    if (!failed.length) {
      finish(assetId);
      return;
    }
    setFaceFailed(true);
    setProblem({
      title: `${failed.length} foto wajah belum tersimpan.`,
      text: `Aset sudah tersimpan${queue.length > failed.length ? ` bersama ${queue.length - failed.length} foto wajah` : ''}. ${failed.map((face) => `${face.file.name}: ${face.error}`).join(' ')}`,
    });
    setPhase('edit');
  };

  const save = async () => {
    const why = missing();
    if (why) {
      setProblem(why);
      return;
    }
    setProblem(null);
    setPhase('saving');
    const fields = { kind, name: name.trim(), description };
    let assetId = createdId;
    try {
      if (assetId) {
        // Coba lagi setelah unggah gagal: aset sudah ada, jadi isiannya diperbarui, bukan dibuat dua kali.
        editAsset(assetId, fields);
        await flushSaves();
      } else {
        const asset = await createAsset(source === 'gallery' ? { ...fields, fromImage: pick } : fields);
        assetId = asset.id;
        setCreatedId(assetId);
      }
    } catch (err) {
      setProblem({ title: 'Aset belum tersimpan.', text: err.message });
      setPhase('edit');
      return;
    }
    if (source !== 'upload') {
      await finishWithFaces(assetId);
      return;
    }
    setPhase('uploading');
    abortRef.current = new AbortController();
    try {
      await uploadAssetImage(assetId, file, { signal: abortRef.current.signal });
    } catch (err) {
      setProblem(errorFromApi(err));
      setPhase('edit');
      return;
    }
    await finishWithFaces(assetId);
  };

  const pickAgain = () => fileRef.current?.click();
  const busy = phase !== 'edit';
  const failedUpload = problem && !problem.pickAgain && createdId && source === 'upload';

  let footer;
  if (phase === 'uploading') {
    footer = html`<button type="button" class="button" onClick=${() => abortRef.current?.abort()}>Batalkan unggahan</button>`;
  } else if (faceFailed && createdId) {
    footer = html`
      <button type="button" class="button" disabled=${busy} onClick=${() => finish(createdId)}>Selesai tanpa foto yang gagal</button>
      <button type="button" class="button" disabled=${busy || !faces.length} onClick=${() => finishWithFaces(createdId)}>
        ${busy ? 'Mengunggah…' : 'Coba lagi foto wajah'}
      </button>
    `;
  } else if (failedUpload) {
    footer = html`
      <button type="button" class="button" onClick=${() => finishWithFaces(createdId)}>Simpan tanpa gambar</button>
      <button type="button" class="button" onClick=${save}>Coba lagi</button>
    `;
  } else {
    footer = html`
      <button type="button" class="button button-quiet" onClick=${closeDialog}>Batal</button>
      ${problem?.pickAgain && source === 'upload'
        ? html`<button type="button" class="button" onClick=${pickAgain}>Pilih berkas lain</button>`
        : null}
      <button type="button" class="button" disabled=${busy} onClick=${save}>${busy ? 'Menyimpan…' : 'Simpan aset'}</button>
    `;
  }

  return html`
    <${Dialog} title="Tambah aset" onClose=${phase === 'uploading' ? () => abortRef.current?.abort() : closeDialog} footer=${footer}>
      <input
        ref=${fileRef}
        type="file"
        accept="image/png,image/jpeg"
        class="visually-hidden"
        tabindex="-1"
        aria-hidden="true"
        onChange=${chooseFile}
      />
      ${problem
        ? html`
            <div class="message message-error" role="alert">
              <p class="message-title">${problem.title}</p>
              ${problem.text ? html`<p>${problem.text}</p>` : null}
            </div>
            ${createdId && !faceFailed
              ? html`<p class="meta">Aset sudah tersimpan tanpa gambar. Nama, kategori, dan deskripsi yang sudah diisi tidak hilang.</p>`
              : problem.pickAgain
                ? html`<p class="meta">Nama, kategori, dan deskripsi yang sudah diisi tidak hilang.</p>`
                : null}
          `
        : null}
      ${phase === 'uploading'
        ? html`
            <div class="run" role="status">
              <p class="run-title">Mengunggah ${file?.name}…</p>
              <div class="progress-line" aria-hidden="true"></div>
              <p class="meta">Gambar disimpan di komputer ini sebagai gambar utama aset.</p>
            </div>
          `
        : html`
            <${KindChoice} value=${kind} onChange=${setKind} name="aset-baru-kategori" />
            <label class="field">
              <span class="field-label">Nama</span>
              <input
                class="input"
                type="text"
                maxlength=${ASSET_NAME_MAX}
                placeholder="Misalnya M1"
                value=${name}
                onInput=${(event) => setName(event.target.value)}
              />
              <span class="field-hint">Nama untuk kamu, dan dipakai untuk sebutan @ di prompt.</span>
            </label>
            <fieldset class="choice-group">
              <legend class="field-label">Gambar</legend>
              <div class="choice-row">
                ${[
                  ['upload', 'Unggah dari komputer'],
                  ['gallery', 'Ambil dari Galeri'],
                  ['none', 'Tanpa gambar dulu'],
                ].map(
                  ([value, label]) => html`
                    <label class="choice" key=${value}>
                      <input
                        type="radio"
                        name="aset-baru-sumber"
                        checked=${source === value}
                        disabled=${Boolean(createdId) && value === 'gallery'}
                        onChange=${() => {
                          setSource(value);
                          setProblem(null);
                        }}
                      />
                      ${label}
                    </label>
                  `,
                )}
              </div>
            </fieldset>
            ${source === 'upload'
              ? file
                ? html`
                    <div class="upload-preview">
                      <img
                        src=${preview.url}
                        alt="Gambar yang dipilih"
                        onLoad=${(event) =>
                          setPreview({ ...preview, width: event.target.naturalWidth, height: event.target.naturalHeight })}
                      />
                      <div>
                        <p class="prose upload-name">${file.name}</p>
                        <p class="meta numeric">
                          ${file.type === 'image/png' ? 'PNG' : 'JPG'}${preview.width ? `, ${preview.width} × ${preview.height} px` : ''}${`, ${megabytes(file.size)}`}
                        </p>
                      </div>
                      <div class="button-row">
                        <button type="button" class="button" onClick=${pickAgain}>Pilih berkas lain</button>
                      </div>
                    </div>
                    <span class="field-hint">${UPLOAD_HINT}</span>
                  `
                : html`
                    <div class="upload-drop">
                      <p class="prose">Belum ada berkas dipilih.</p>
                      <button type="button" class="button" onClick=${pickAgain}>
                        <${Icon} name="image" />Pilih berkas gambar
                      </button>
                      <span class="field-hint">${UPLOAD_HINT}</span>
                    </div>
                  `
              : null}
            ${source === 'gallery'
              ? html`
                  <p class="meta">Gambar disalin ke aset, jadi aset tetap ada walau gambar ini nanti dihapus dari Galeri.</p>
                  <${GalleryPicker} picked=${pick} onPick=${setPick} />
                `
              : null}
            ${source === 'none'
              ? html`<${RefLine}
                  state=${{ tone: 'info', short: 'Belum bisa jadi acuan gambar, deskripsinya tetap ikut prompt. Gambar bisa ditambahkan nanti dari halaman aset.' }}
                />`
              : null}
            ${kind === 'character' ? html`<${FaceDrafts} faces=${faces} onChange=${setFaces} disabled=${busy} />` : null}
            ${phase === 'faces' ? html`<p class="meta" role="status">Mengunggah foto wajah…</p>` : null}
            <${DescriptionField} id="aset-baru-deskripsi" value=${description} onInput=${setDescription} />
          `}
    <//>
  `;
}

// ---------- Dialog Jadikan aset dari Galeri atau panel (mockup 5a) ----------

export function MakeAssetDialog({ panelId, imageId }) {
  const { project } = useStore();
  const found = findPanel(panelId);
  const image = found?.panel.images.find((item) => item.id === imageId);
  const [kind, setKind] = useState(null);
  const [name, setName] = useState(() => (found?.panel.title || '').slice(0, ASSET_NAME_MAX));
  const [description, setDescription] = useState('');
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);

  // Gambar bisa dihapus dari tab lain selagi dialog terbuka.
  useEffect(() => {
    if (!image) closeDialog();
  }, [image]);
  if (!image) return null;
  const { scene, panel } = found;

  const save = async () => {
    if (!kind) {
      setProblem({ title: 'Pilih kategori dulu.', text: 'Topview memperlakukan karakter, prop, dan lokasi secara berbeda saat memilih gambar acuan.' });
      return;
    }
    if (!name.trim()) {
      setProblem({ title: 'Isi nama aset dulu.', text: 'Nama hanya untuk kamu dan tidak dikirim ke Topview.' });
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      const asset = await createAsset({ kind, name: name.trim(), description, fromImage: { panelId, imageId } });
      notify('info', `Aset "${asset.name}" dibuat dari gambar ${panel.title || 'tanpa judul'}.`);
      closeDialog();
    } catch (err) {
      setProblem({ title: 'Aset belum tersimpan.', text: err.message });
      setBusy(false);
    }
  };

  const footer = html`
    <button type="button" class="button button-quiet" onClick=${closeDialog}>Batal</button>
    <button type="button" class="button" disabled=${busy} onClick=${save}>${busy ? 'Menyimpan…' : 'Simpan aset'}</button>
  `;

  return html`
    <${Dialog} title="Jadikan aset" onClose=${closeDialog} footer=${footer}>
      ${problem
        ? html`
            <div class="message message-error" role="alert">
              <p class="message-title">${problem.title}</p>
              <p>${problem.text}</p>
            </div>
          `
        : null}
      <div class="upload-preview">
        <img src=${imageUrl(image)} alt=${`Gambar panel ${panel.title || 'tanpa judul'}`} />
        <div>
          <p class="prose">Dari Galeri: ${galleryLabel(project.scenes, scene, panel)}</p>
          <p class="meta">Gambar dipakai apa adanya. Bila gambar ini nanti dihapus dari Galeri, asetnya tetap ada.</p>
        </div>
      </div>
      <${KindChoice} value=${kind} onChange=${setKind} name="jadikan-aset-kategori" />
      <label class="field">
        <span class="field-label">Nama</span>
        <input
          class="input"
          type="text"
          maxlength=${ASSET_NAME_MAX}
          placeholder="Misalnya M1"
          value=${name}
          onInput=${(event) => setName(event.target.value)}
        />
        <span class="field-hint">Nama untuk kamu. Tidak dikirim ke Topview.</span>
      </label>
      <${DescriptionField} id="jadikan-aset-deskripsi" value=${description} onInput=${setDescription} />
      ${panel.prompt.trim()
        ? html`
            <details class="prompt-details">
              <summary><${Icon} name="file-text" />Lihat prompt panel ini</summary>
              <pre class="plan-prompt">${panel.prompt}</pre>
            </details>
            <div class="button-row">
              <button
                type="button"
                class="button"
                onClick=${() => setDescription(panel.prompt.trim().slice(0, ASSET_DESCRIPTION_MAX))}
              >
                Salin prompt panel ke deskripsi
              </button>
            </div>
            <p class="meta">Prompt panel menggambarkan seluruh adegan. Setelah disalin, sisakan bagian yang menggambarkan aset ini saja.</p>
          `
        : null}
    <//>
  `;
}

/** Konfirmasi Jadikan aset dipakai Galeri dan dialog Gambar. */
export const makeAsset = (panelId, imageId) => openDialog({ type: 'asset-make', panelId, imageId });

// ---------- Dialog Ambil gambar dari Galeri untuk aset yang sudah ada ----------

export function AssetGalleryDialog({ assetId }) {
  const asset = findAsset(assetId);
  const [pick, setPick] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!asset) closeDialog();
  }, [asset]);
  if (!asset) return null;

  const use = async () => {
    setBusy(true);
    setError(null);
    try {
      await addAssetImageFromPanel(asset.id, pick.panelId, pick.imageId, { makePrimary: true });
      closeDialog();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const footer = html`
    <button type="button" class="button button-quiet" onClick=${closeDialog}>Batal</button>
    <button type="button" class="button" disabled=${!pick || busy} onClick=${use}>
      ${busy ? 'Menyalin…' : 'Pakai gambar ini'}
    </button>
  `;
  return html`
    <${Dialog} title=${`Ambil gambar dari Galeri untuk ${asset.name}`} onClose=${closeDialog} footer=${footer} wide=${true}>
      ${error ? html`<p class="message message-error" role="alert">${error}</p>` : null}
      <p class="prose">
        Pilih satu gambar hasil generate. Gambarnya disalin ke aset dan jadi gambar utama, jadi aset tetap ada walau gambar
        ini nanti dihapus dari Galeri.
      </p>
      <${GalleryPicker} picked=${pick} onPick=${setPick} />
    <//>
  `;
}

// ---------- Hapus aset (mockup 7e) ----------

export function askDeleteAsset(asset) {
  const users = assetUsers(getState().project.scenes, asset.id);
  const clips = clipUsers(getState().project.scenes, asset.id);
  const list = users.map(({ panel, sceneIndex }) => `${pad2(sceneIndex + 1)} ${panel.title || 'Tanpa judul'}`).join(', ');
  const clipList = clips.map(({ clip, sceneIndex, clipIndex }) => `Scene ${sceneIndex + 1} / Klip ${clipIndex + 1} ${clip.title || 'Tanpa judul'}`).join(', ');
  const clipText = clips.length ? ` Prompt gerak atau Prompt adegan ${clips.length} klip menyebutnya (${clipList}); sebutan itu menjadi nama biasa.` : '';
  const body = users.length
    ? `Aset ini dipakai di ${users.length} panel: ${list}.${clipText} Setelah dihapus, deskripsinya tidak ikut lagi saat panel itu di-generate. Gambar yang sudah jadi di Galeri tidak berubah. Bila aset ini sudah terpasang di canvas Topview, kartunya tetap ada di sana.`
    : `Aset dan gambarnya dikeluarkan dari proyek.${clipText} Berkas gambar dipindah ke folder trash proyek. Bila aset ini sudah terpasang di canvas Topview, kartunya tetap ada di sana.`;
  openDialog({
    type: 'confirm',
    title: `Hapus aset ${asset.name}?`,
    body,
    confirmLabel: 'Hapus aset',
    onConfirm: () => deleteAsset(asset.id, { confirm: users.length > 0 || clips.length > 0 }),
  });
}

const askDeleteAssetImage = (asset, image) =>
  openDialog({
    type: 'confirm',
    title: 'Hapus gambar aset ini?',
    body: 'Gambar dikeluarkan dari aset. Berkasnya dipindah ke folder trash proyek. Gambar di Galeri tidak berubah.',
    confirmLabel: 'Hapus gambar',
    onConfirm: () => deleteAssetImage(asset.id, image.id),
  });

const openAddAsset = (kind = null) => openDialog({ type: 'asset-add', kind });

// ---------- Detail wajah Karakter (mockup mention-wajah layar 3 sampai 5, docs/kontrak-mention-wajah.md bagian 4) ----------

const FACE_INTRO = (name) =>
  `Close-up wajah dikirim sebagai acuan tambahan bersama gambar utama, supaya wajah ${name} lebih konsisten di tiap panel. Hasilnya tetap ditentukan model, jadi wajah bisa masih sedikit berbeda. Ketajaman saat gambar diperbesar ditentukan resolusi gambar hasil (1K, 2K, 4K), bukan oleh detail wajah.`;
const FACE_HINT = `JPG atau PNG, paling besar ${UPLOAD_MAX_BYTES / 1024 / 1024} MB, paling banyak ${MAX_FACE_IMAGES} detail wajah per karakter. Foto wajah yang tajam dan terang dari beberapa sudut paling membantu; potongan dari gambar 1K hanya berisi detail yang ada di gambar itu.`;
const FACE_UNDO_MS = 8000;

// Hapus detail wajah ditunda supaya bisa diurungkan (mockup 4g); server memindah berkasnya ke trash saat dikirim.
// Disimpan di tingkat modul supaya penghapusan tetap terkirim walau halaman aset sudah ditinggalkan.
const faceDeletes = new Map(); // id detail wajah -> { timer, assetId, number }

const faceSource = (face) =>
  !face.originalName ? 'Diunggah' : face.originalName.startsWith('Dari Galeri') ? face.originalName : `Diunggah: ${face.originalName}`;

function FaceSection({ asset, state }) {
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(null); // nama berkas
  const [problem, setProblem] = useState(null);
  const [sizes, setSizes] = useState({}); // id -> "W × H px"
  const [, rerender] = useState(0);
  const faces = asset.faceImages || [];
  const removed = faces.filter((face) => faceDeletes.has(face.id));
  const shown = faces.filter((face) => !faceDeletes.has(face.id));
  const canvasId = state.project.settings.canvasId;
  const mapping = asset.topview?.[canvasId];
  const hasPrimary = Boolean(activeAssetImage(asset));
  const full = faces.length >= MAX_FACE_IMAGES;

  const onFile = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const why = uploadProblem(file);
    if (why) {
      setProblem(uploadError(why, file.size));
      return;
    }
    setProblem(null);
    setUploading(file.name);
    try {
      await uploadFaceImage(asset.id, file);
    } catch (err) {
      setProblem(errorFromApi(err));
    } finally {
      setUploading(null);
    }
  };

  const move = (index, step) => {
    const ids = shown.map((face) => face.id);
    [ids[index], ids[index + step]] = [ids[index + step], ids[index]];
    attempt(() => orderFaceImages(asset.id, [...ids, ...removed.map((face) => face.id)]));
  };

  const remove = (face, number) => {
    const timer = setTimeout(() => {
      faceDeletes.delete(face.id);
      attempt(() => deleteFaceImage(asset.id, face.id)).finally(() => rerender((n) => n + 1));
    }, FACE_UNDO_MS);
    faceDeletes.set(face.id, { timer, assetId: asset.id, number });
    rerender((n) => n + 1);
  };

  const undo = (face) => {
    clearTimeout(faceDeletes.get(face.id)?.timer);
    faceDeletes.delete(face.id);
    rerender((n) => n + 1);
  };

  const buttons = html`
    <div class="button-row">
      <button type="button" class="button" disabled=${full || Boolean(uploading)} onClick=${() => fileRef.current?.click()}>
        Unggah close-up wajah
      </button>
      <button type="button" class="button" disabled=${full} onClick=${() => openDialog({ type: 'face-crop', assetId: asset.id })}>
        Ambil dari Galeri
      </button>
    </div>
  `;

  return html`
    <section class="face-box" aria-labelledby=${`wajah-${asset.id}`}>
      <input ref=${fileRef} type="file" accept="image/png,image/jpeg" class="visually-hidden" tabindex="-1" aria-hidden="true" onChange=${onFile} />
      <div class="field-head">
        <h3 id=${`wajah-${asset.id}`} class="field-label">Detail wajah</h3>
        <span class="field-hint numeric">${shown.length} dari ${MAX_FACE_IMAGES}</span>
      </div>
      <p class="meta">${FACE_INTRO(asset.name)}</p>
      ${!hasPrimary
        ? html`<${RefLine}
            state=${{ tone: 'info', short: `${asset.name} belum punya gambar utama. Detail wajah baru ikut sebagai acuan setelah gambar utama ada, karena Topview memakai kartu aset yang bergambar.` }}
          />`
        : null}
      ${removed.map(
        (face) => html`
          <div class="run" key=${`hapus-${face.id}`} role="status">
            <p class="prose">Detail wajah ${faceDeletes.get(face.id).number} dihapus dari ${asset.name}.</p>
            <div class="button-row"><button type="button" class="button" onClick=${() => undo(face)}>Urungkan</button></div>
          </div>
        `,
      )}
      ${shown.length || uploading
        ? html`
            <ol class="face-list" aria-label=${`Detail wajah ${asset.name}`}>
              ${shown.map((face, index) => {
                const sent = Boolean(mapping?.faceNodes?.[face.id]);
                return html`
                  <li class="face-row" key=${face.id}>
                    <span class="face-thumb">
                      <img
                        src=${assetImageUrl(face)}
                        alt=${`Detail wajah ${index + 1} ${asset.name}`}
                        onLoad=${(event) => setSizes((all) => ({ ...all, [face.id]: `${event.target.naturalWidth} × ${event.target.naturalHeight} px` }))}
                      />
                    </span>
                    <span class="face-body">
                      <span class="face-title">Detail wajah ${index + 1}</span>
                      <span class="meta numeric">${[faceSource(face), sizes[face.id], megabytes(face.bytes)].filter(Boolean).join(' · ')}</span>
                      ${sent
                        ? html`<${RefLine} state=${{ tone: 'ready', short: 'Siap dikirim sebagai acuan' }} />`
                        : html`<${RefLine} state=${{ tone: 'info', short: 'Belum terpasang di canvas Topview, belum bisa jadi acuan' }} />`}
                    </span>
                    <span class="face-actions">
                      <button type="button" class="button" disabled=${index === 0} onClick=${() => move(index, -1)}>Naik</button>
                      <button type="button" class="button" disabled=${index === shown.length - 1} onClick=${() => move(index, 1)}>Turun</button>
                      <button type="button" class="button button-danger" onClick=${() => remove(face, index + 1)}>
                        <${Icon} name="trash" />Hapus<span class="visually-hidden"> detail wajah ${index + 1}</span>
                      </button>
                    </span>
                  </li>
                `;
              })}
              ${uploading
                ? html`
                    <li class="face-row" role="status">
                      <span class="face-thumb"><${Icon} name="image" /></span>
                      <span class="face-body">
                        <span class="face-title">Detail wajah ${shown.length + 1}</span>
                        <span class="meta">${uploading}</span>
                        <span class="meta">Mengunggah…</span>
                        <div class="progress-line" aria-hidden="true"></div>
                      </span>
                    </li>
                  `
                : null}
            </ol>
          `
        : html`<p class="meta">${asset.name} belum punya detail wajah. Tambahkan close-up wajah bila wajahnya harus tetap sama di panel dekat.</p>`}
      ${shown.length > 1
        ? html`<p class="meta">Urutan menentukan mana yang ikut lebih dulu bila jumlah gambar acuan melebihi batas model.</p>`
        : null}
      ${problem
        ? html`
            <div class="message message-error" role="alert">
              <p class="message-title">${problem.title}</p>
              ${problem.text ? html`<p>${problem.text}</p>` : null}
            </div>
          `
        : null}
      ${full
        ? html`<${RefLine} state=${{ tone: 'info', short: `${asset.name} sudah punya ${MAX_FACE_IMAGES} detail wajah. Hapus satu untuk menambah yang baru.` }} />`
        : null}
      ${buttons}
      <span class="field-hint">${FACE_HINT}</span>
    </section>
  `;
}

/** Foto detail wajah di dialog Tambah aset, sebelum asetnya ada (permintaan Ay 25 Nov 2026). */
function FaceDrafts({ faces, onChange, disabled }) {
  const fileRef = useRef(null);
  const [problem, setProblem] = useState(null);
  const room = MAX_FACE_IMAGES - faces.length;

  const onFiles = (event) => {
    const files = [...event.target.files];
    event.target.value = '';
    const added = [];
    const rejected = [];
    for (const file of files) {
      const why = uploadProblem(file);
      if (why) rejected.push(`${file.name}: ${uploadError(why, file.size).title}`);
      else if (added.length < room) added.push({ key: `${file.name}-${file.size}-${Math.random()}`, file, url: URL.createObjectURL(file) });
      else rejected.push(`${file.name}: sudah ${MAX_FACE_IMAGES} foto wajah.`);
    }
    setProblem(rejected.length ? rejected.join(' ') : null);
    if (added.length) onChange([...faces, ...added]);
  };

  const move = (index, step) => {
    const next = [...faces];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    onChange(next);
  };

  const drop = (face) => {
    URL.revokeObjectURL(face.url);
    onChange(faces.filter((item) => item !== face));
  };

  return html`
    <fieldset class="choice-group face-drafts">
      <legend class="field-label">Detail wajah (boleh kosong)</legend>
      <input ref=${fileRef} type="file" accept="image/png,image/jpeg" multiple class="visually-hidden" tabindex="-1" aria-hidden="true" onChange=${onFiles} />
      <p class="meta">
        Foto close-up wajah ikut dikirim sebagai acuan bersama gambar utama. Foto yang tajam dan terang dari beberapa sudut
        membantu wajah tetap konsisten, tapi hasilnya tetap ditentukan model, jadi wajah bisa masih sedikit berbeda.
      </p>
      ${faces.length
        ? html`
            <ol class="face-list" aria-label="Foto detail wajah yang akan disimpan">
              ${faces.map(
                (face, index) => html`
                  <li class="face-row" key=${face.key}>
                    <span class="face-thumb"><img src=${face.url} alt=${`Foto wajah ${index + 1}`} /></span>
                    <span class="face-body">
                      <span class="face-title">Detail wajah ${index + 1}</span>
                      <span class="meta numeric">${face.file.name} · ${megabytes(face.file.size)}</span>
                      ${face.error ? html`<${RefLine} state=${{ tone: 'error', short: `Gagal diunggah: ${face.error}` }} />` : null}
                    </span>
                    <span class="face-actions">
                      <button type="button" class="button" disabled=${disabled || index === 0} onClick=${() => move(index, -1)}>Naik</button>
                      <button type="button" class="button" disabled=${disabled || index === faces.length - 1} onClick=${() => move(index, 1)}>Turun</button>
                      <button type="button" class="button button-danger" disabled=${disabled} onClick=${() => drop(face)}>
                        <${Icon} name="trash" />Hapus<span class="visually-hidden"> foto wajah ${index + 1}</span>
                      </button>
                    </span>
                  </li>
                `,
              )}
            </ol>
          `
        : null}
      ${problem ? html`<p class="message message-error" role="alert">${problem}</p>` : null}
      <div class="button-row">
        <button type="button" class="button" disabled=${disabled || room <= 0} onClick=${() => fileRef.current?.click()}>
          <${Icon} name="image" />${faces.length ? 'Tambah foto wajah' : 'Pilih foto wajah'}
        </button>
      </div>
      <span class="field-hint numeric">${faces.length} dari ${MAX_FACE_IMAGES}. ${FACE_HINT}</span>
    </fieldset>
  `;
}

/**
 * Potong wajah dari gambar Galeri lalu simpan sebagai detail wajah (mockup layar 5). Dipotong di browser dan
 * dikirim lewat rute unggah detail wajah, jadi server tidak berubah. `panelId`/`imageId` atau `assetId` boleh kosong:
 * yang kosong dipilih di dialog.
 */
export function FaceCropDialog({ panelId = null, imageId = null, assetId = null }) {
  const { project } = useStore();
  const [pick, setPick] = useState(panelId && imageId ? { panelId, imageId } : null);
  const [chosen, setChosen] = useState(assetId);
  const [natural, setNatural] = useState(null); // { w, h }
  const [box, setBox] = useState(null); // { x, y, side } dalam piksel gambar asli
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const imgRef = useRef(null);
  const drag = useRef(null);

  const found = pick && findPanel(pick.panelId);
  const image = found?.panel.images.find((item) => item.id === pick.imageId) || null;
  const characters = projectAssets().filter((asset) => asset.kind === 'character');
  const target = characters.find((asset) => asset.id === chosen) || null;
  const minSide = natural ? Math.min(natural.w, natural.h) : 0;
  const lowest = Math.min(32, minSide);

  const clamp = (next) => {
    const side = Math.round(Math.max(lowest, Math.min(next.side, minSide)));
    return {
      side,
      x: Math.round(Math.max(0, Math.min(next.x, natural.w - side))),
      y: Math.round(Math.max(0, Math.min(next.y, natural.h - side))),
    };
  };

  const onLoad = (event) => {
    const w = event.target.naturalWidth;
    const h = event.target.naturalHeight;
    setNatural({ w, h });
    const side = Math.round(Math.min(w, h) * 0.3);
    setBox({ side, x: Math.round((w - side) / 2), y: Math.round((h - side) / 3) });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !box || !imgRef.current) return;
    // shortcut: hasil dibatasi 1024 px per sisi, cukup untuk acuan wajah; naikkan bila Topview menerima lebih.
    const out = Math.min(box.side, 1024);
    canvas.width = out;
    canvas.height = out;
    canvas.getContext('2d').drawImage(imgRef.current, box.x, box.y, box.side, box.side, 0, 0, out, out);
  });

  const scale = () => (natural ? natural.w / stageRef.current.clientWidth : 1);
  const onPointerDown = (event) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { px: event.clientX, py: event.clientY, start: box };
  };
  const onPointerMove = (event) => {
    if (!drag.current) return;
    const k = scale();
    const { px, py, start } = drag.current;
    setBox(clamp({ ...start, x: start.x + (event.clientX - px) * k, y: start.y + (event.clientY - py) * k }));
  };
  const onKeyDown = (event) => {
    const step = Math.max(1, Math.round(minSide * (event.shiftKey ? 0.05 : 0.01)));
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (!moves[event.key]) return;
    event.preventDefault();
    setBox(clamp({ ...box, x: box.x + moves[event.key][0], y: box.y + moves[event.key][1] }));
  };
  const resize = (side) => {
    const center = { x: box.x + box.side / 2, y: box.y + box.side / 2 };
    setBox(clamp({ side, x: center.x - side / 2, y: center.y - side / 2 }));
  };

  const save = async () => {
    if (!target) {
      setProblem({ title: 'Pilih karakter dulu.', text: 'Detail wajah disimpan di satu aset Karakter.' });
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const blob = await new Promise((resolve, reject) =>
        canvasRef.current.toBlob((result) => (result ? resolve(result) : reject(new Error('Potongan gagal dibuat.'))), 'image/jpeg', 0.92),
      );
      const label = `Dari Galeri ${galleryLabel(project.scenes, found.scene, found.panel).replace(/\//g, '-')}, dipotong.jpg`;
      await uploadFaceImage(target.id, new File([blob], label, { type: 'image/jpeg' }), label);
      closeDialog();
      openAsset(target.id);
    } catch (err) {
      setProblem({ title: 'Detail wajah belum tersimpan.', text: err.message });
      setBusy(false);
    }
  };

  if (!characters.length) {
    return html`
      <${Dialog}
        title="Jadikan detail wajah"
        onClose=${closeDialog}
        footer=${html`
          <button type="button" class="button button-quiet" onClick=${closeDialog}>Batal</button>
          <a class="button" href=${projectHref('aset')} onClick=${() => openDialog({ type: 'asset-add', kind: 'character' })}>Buat aset Karakter</a>
        `}
      >
        <p class="prose">Proyek ini belum punya aset Karakter. Detail wajah disimpan di aset Karakter, jadi buat dulu karakternya.</p>
      <//>
    `;
  }

  const footer = html`
    <button type="button" class="button button-quiet" onClick=${closeDialog}>Batal</button>
    <button type="button" class="button" disabled=${busy || !image || !box} onClick=${save}>${busy ? 'Menyimpan…' : 'Simpan detail wajah'}</button>
  `;

  return html`
    <${Dialog} title="Jadikan detail wajah" onClose=${closeDialog} footer=${footer} wide=${true}>
      ${problem
        ? html`
            <div class="message message-error" role="alert">
              <p class="message-title">${problem.title}</p>
              ${problem.text ? html`<p>${problem.text}</p>` : null}
            </div>
          `
        : null}
      ${image
        ? html`
            <p class="prose">
              Dari Galeri: ${galleryLabel(project.scenes, found.scene, found.panel)}. Potong bagian wajah saja; gambar di Galeri
              tidak berubah.
            </p>
            <div class="crop-stage" ref=${stageRef}>
              <img ref=${imgRef} src=${imageUrl(image)} alt=${`Gambar ${found.panel.title || 'panel'} untuk dipotong`} onLoad=${onLoad} />
              ${box && natural
                ? html`
                    <button
                      type="button"
                      class="crop-box"
                      aria-label=${`Kotak potong, ${box.side} × ${box.side} px. Geser dengan tombol panah.`}
                      style=${{ left: `${(box.x / natural.w) * 100}%`, top: `${(box.y / natural.h) * 100}%`, width: `${(box.side / natural.w) * 100}%` }}
                      onPointerDown=${onPointerDown}
                      onPointerMove=${onPointerMove}
                      onPointerUp=${() => (drag.current = null)}
                      onKeyDown=${onKeyDown}
                    ></button>
                  `
                : null}
            </div>
            ${box
              ? html`
                  <label class="field">
                    <span class="field-label">Ukuran potongan</span>
                    <input class="crop-size" type="range" min=${lowest} max=${minSide} value=${box.side} onInput=${(event) => resize(Number(event.target.value))} />
                    <span class="field-hint">Seret kotak, atau fokuskan lalu tekan panah (Shift untuk langkah besar). Potongan selalu persegi.</span>
                  </label>
                  <div class="crop-result">
                    <canvas ref=${canvasRef} aria-label="Hasil potongan"></canvas>
                    <div>
                      <p class="prose numeric">
                        Hasil: ${Math.min(box.side, 1024)} × ${Math.min(box.side, 1024)} px${image.parameters?.resolution ? ` dari gambar ${image.parameters.resolution}` : ''}.
                      </p>
                      <p class="meta">Potongan hanya berisi detail yang ada di gambar asal. Wajah kecil di gambar 1K menghasilkan detail wajah yang kecil dan kabur.</p>
                    </div>
                  </div>
                `
              : html`<p class="meta" role="status">Memuat gambar…</p>`}
            <div class="button-row"><button type="button" class="button" onClick=${() => setPick(null)}>Pilih gambar lain</button></div>
          `
        : html`
            <p class="prose">Pilih satu gambar hasil generate, lalu potong bagian wajahnya.</p>
            <${GalleryPicker} picked=${pick} onPick=${(next) => { setNatural(null); setBox(null); setPick(next); }} />
          `}
      <fieldset class="choice-group">
        <legend class="field-label">Untuk karakter</legend>
        <div class="pick-list">
          ${characters.map((asset) => {
            const count = (asset.faceImages || []).length;
            const isFull = count >= MAX_FACE_IMAGES;
            return html`
              <label class="pick-row" key=${asset.id}>
                <input type="radio" name="wajah-karakter" checked=${chosen === asset.id} disabled=${isFull} onChange=${() => setChosen(asset.id)} />
                <${AssetThumb} asset=${asset} />
                <span class="panel-asset-text">
                  <span class="panel-asset-name">${asset.name}</span>
                  <span class="meta numeric">${count} dari ${MAX_FACE_IMAGES} detail wajah${isFull ? ', penuh' : ''}</span>
                </span>
              </label>
            `;
          })}
        </div>
      </fieldset>
    <//>
  `;
}

export const makeFace = (panelId, imageId) => openDialog({ type: 'face-crop', panelId, imageId });

// ---------- Detail aset (mockup 1 kolom kanan, 2a sampai 2d) ----------

function imageSource(image, scenes) {
  if (!image) return 'Tanpa gambar';
  if (image.source === 'upload') return image.originalName ? `Diunggah: ${image.originalName}` : 'Diunggah';
  if (image.source === 'panel') {
    const found = image.from && findPanel(image.from.panelId);
    return found ? `Dari Galeri: ${galleryLabel(scenes, found.scene, found.panel)}` : 'Dari Galeri, panelnya sudah dihapus';
  }
  return 'Dibuat di Topview';
}

function AssetDetail({ asset, state }) {
  const { project } = state;
  const image = activeAssetImage(asset);
  const ref = refState(asset, refContext(state, asset));
  const users = assetUsers(project.scenes, asset.id);
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [broken, setBroken] = useState(null);
  const titleId = `aset-detail-${asset.id}`;

  const onFile = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const why = uploadProblem(file);
    if (why) {
      const problem = uploadError(why, file.size);
      notify('error', `${problem.title} ${problem.text}`);
      return;
    }
    setUploading(true);
    try {
      await uploadAssetImage(asset.id, file, { makePrimary: true });
    } catch (err) {
      const problem = errorFromApi(err);
      notify('error', `${problem.title} ${problem.text}`);
    } finally {
      setUploading(false);
    }
  };

  const imageButtons = html`
    <button type="button" class="button" disabled=${uploading} onClick=${() => fileRef.current?.click()}>
      ${uploading ? 'Mengunggah…' : image ? 'Unggah gambar lain' : 'Unggah gambar'}
    </button>
    <button type="button" class="button" onClick=${() => openDialog({ type: 'asset-gallery', assetId: asset.id })}>
      Ambil dari Galeri
    </button>
  `;

  return html`
    <section class="island asset-detail" aria-labelledby=${titleId}>
      <input
        ref=${fileRef}
        type="file"
        accept="image/png,image/jpeg"
        class="visually-hidden"
        tabindex="-1"
        aria-hidden="true"
        onChange=${onFile}
      />
      <div class="island-head">
        <${Icon} name="stack" />
        <h2 id=${titleId} class="viewer-title">${asset.name}</h2>
      </div>
      ${image
        ? html`
            <div class="frame asset-frame">
              ${broken === image.id
                ? html`<div class="frame-note"><span>Berkas gambar tidak bisa dimuat.</span></div>`
                : html`<img src=${assetImageUrl(image)} alt=${`Gambar utama aset ${asset.name}`} onError=${() => setBroken(image.id)} />`}
            </div>
          `
        : html`
            <div class="frame frame-empty asset-frame">
              <div class="frame-note"><span class="slate">Tanpa gambar</span><span>Aset ini hanya punya deskripsi.</span></div>
            </div>
          `}
      ${asset.images.length > 1
        ? html`
            <div class="versions" role="group" aria-label="Gambar aset ini, tekan untuk dijadikan gambar utama">
              ${asset.images.map(
                (item, index) => html`
                  <button
                    key=${item.id}
                    type="button"
                    class="version"
                    aria-pressed=${item.id === asset.activeImageId ? 'true' : 'false'}
                    onClick=${() => attempt(() => setAssetPrimary(asset.id, item.id))}
                  >
                    <img src=${assetImageUrl(item)} alt=${`Gambar ${index + 1}`} loading="lazy" />
                  </button>
                `,
              )}
            </div>
          `
        : null}
      <dl class="galeri-facts">
        <div><dt>Kategori</dt><dd>${kindLabel(asset.kind)}</dd></div>
        <div><dt>Sumber gambar</dt><dd>${imageSource(image, project.scenes)}</dd></div>
      </dl>
      ${image
        ? html`
            <div class="button-row">
              ${imageButtons}
              <button type="button" class="button button-danger" onClick=${() => askDeleteAssetImage(asset, image)}>
                <${Icon} name="trash" />Hapus gambar ini
              </button>
            </div>
          `
        : null}
      <div class="ref-box">
        <${RefLine} state=${ref} />
        ${ref.detail ? html`<p class="meta">${ref.detail}</p>` : null}
        ${ref.needsImage ? html`<div class="button-row">${imageButtons}</div>` : null}
        ${ref.action ? html`<div class="button-row"><${RefAction} asset=${asset} action=${ref.action} /></div>` : null}
        ${ref.showLog ? html`<a class="text-link" href=${projectHref('log')}>Buka tab Log</a>` : null}
        ${ref.needsSetup ? html`<a class="button" href=${projectHref('pengaturan')}>Buka Pengaturan</a>` : null}
      </div>
      ${asset.kind === 'character' ? html`<${BusanaSection} key=${`busana-${asset.id}`} asset=${asset} state=${state} />` : null}
      ${asset.kind === 'character' ? html`<${FaceSection} key=${asset.id} asset=${asset} state=${state} />` : null}
      ${asset.kind === 'character' ? html`<${SuaraAcuan} key=${`suara-${asset.id}`} asset=${asset} />` : null}
      <label class="field">
        <span class="field-label">Nama</span>
        <input
          class="input"
          type="text"
          maxlength=${ASSET_NAME_MAX}
          value=${asset.name}
          onInput=${(event) => editAsset(asset.id, { name: event.target.value })}
        />
        <span class="field-hint">
          ${asset.name.trim() ? `Nama untuk kamu, dan dipakai untuk sebutan @${asset.name.trim()} di prompt.` : 'Nama belum disimpan: isi minimal satu huruf.'}
        </span>
      </label>
      <${DescriptionField}
        id=${`aset-deskripsi-${asset.id}`}
        value=${asset.description}
        onInput=${(description) => editAsset(asset.id, { description })}
        hint="Ikut prompt setiap panel yang memakai aset ini, jadi ditulis dalam bahasa Inggris."
      />
      ${asset.kind === 'character' ? html`<${BodyFields} key=${`badan-${asset.id}`} asset=${asset} />` : null}
      <${AssetClaude} key=${asset.id} asset=${asset} />
      <div class="field">
        <span class="field-label">${users.length ? `Dipakai di ${users.length} panel` : 'Belum dipakai di panel'}</span>
        ${users.length
          ? html`
              <ul class="used-list">
                ${users.map(
                  ({ panel, sceneIndex }) => html`
                    <li key=${panel.id}>
                      <a href=${projectHref('scene')} onClick=${() => selectPanel(panel.id)}>
                        <span class="tree-num">${pad2(sceneIndex + 1)}</span>${panel.title || 'Tanpa judul'}
                      </a>
                    </li>
                  `,
                )}
              </ul>
            `
          : html`<p class="meta">Belum dipakai. Pilih aset ini dari bagian Aset di panel, di tab Scene.</p>`}
      </div>
      <div class="button-row inline-actions">
        <button type="button" class="button button-danger" onClick=${() => askDeleteAsset(asset)}>
          <${Icon} name="trash" />Hapus aset
        </button>
      </div>
    </section>
  `;
}

// ---------- Kolom kiri: kategori (menggantikan DAFTAR SCENE di tab Aset) ----------

function kindCounts(assets) {
  const counts = { all: assets.length };
  for (const { kind } of ASSET_KINDS) counts[kind] = assets.filter((asset) => asset.kind === kind).length;
  return counts;
}

export function AssetTree() {
  const { assetKind } = useStore();
  const counts = kindCounts(projectAssets());
  const rows = [{ kind: 'all', label: 'Semua aset' }, ...ASSET_KINDS];
  return html`
    <nav class="island tree" aria-label="Kategori aset">
      <div class="list-head">
        <h2 class="label-caps">Aset proyek</h2>
        <button type="button" class="icon-button" aria-label="Tambah aset" title="Tambah aset" onClick=${() => openAddAsset()}>
          <${Icon} name="plus" />
        </button>
      </div>
      <ol class="tree-list">
        ${rows.map(
          (row) => html`
            <li key=${row.kind}>
              <button
                type="button"
                class="tree-row cat-row"
                aria-current=${assetKind === row.kind ? 'true' : null}
                onClick=${() => setAssetKind(row.kind)}
              >
                <span class="tree-text"><span class="tree-title">${row.label}</span></span>
                <span class="cat-count">${counts[row.kind]}</span>
              </button>
            </li>
          `,
        )}
      </ol>
    </nav>
  `;
}

// ---------- Tab Aset ----------

function AssetCard({ asset, current, state, onPick }) {
  const image = activeAssetImage(asset);
  const ref = refState(asset, refContext(state, asset));
  const used = assetUsers(state.project.scenes, asset.id).length;
  return html`
    <li>
      <button type="button" class="card asset-card" data-asset=${asset.id} aria-current=${current ? 'true' : null} onClick=${() => onPick(asset.id)}>
        ${image
          ? html`<span class="asset-thumb"><img src=${assetImageUrl(image)} alt="" loading="lazy" /></span>`
          : html`<span class="asset-noimg"><span class="slate">Tanpa gambar</span></span>`}
        <span class="card-body">
          <span class="card-title">${asset.name}</span>
          <span class="asset-desc">${asset.description.trim() || 'Belum ada deskripsi.'}</span>
          ${ref.tone === 'ready' ? null : html`<${RefLine} state=${ref} className="card-ref" />`}
          ${asset.kind === 'character' ? html`<span class="card-meta">${busanaLine(asset)}</span>` : null}
          <span class="card-meta numeric">${usedText(used)}</span>
        </span>
      </button>
    </li>
  `;
}

function AssetEmpty() {
  const hasImages = allImages().length > 0;
  return html`
    <div class="asset-empty">
      <h2 class="section-title">Belum ada aset di proyek ini</h2>
      <p class="prose">
        Aset adalah karakter, benda, atau tempat yang muncul di banyak panel. Pilih aset di panel, lalu saat Generate
        deskripsinya ikut prompt supaya tampilannya sama di tiap scene.
      </p>
      <ul class="kind-list">
        <li>Karakter: member, misalnya M1 sampai M5.</li>
        <li>Prop: benda yang muncul berulang, misalnya kunci krom.</li>
        <li>Lokasi: tempat, misalnya koridor pilar krom.</li>
        <li>Gaya dan Lainnya untuk yang tidak masuk kategori di atas.</li>
      </ul>
      <div class="button-row">
        <button type="button" class="button" onClick=${() => openAddAsset()}><${Icon} name="plus" />Tambah aset</button>
      </div>
      <p class="meta">
        ${hasImages
          ? 'Gambar di Galeri juga bisa dijadikan aset lewat tombol Jadikan aset.'
          : 'Galeri proyek ini masih kosong. Setelah ada gambar hasil generate, gambar itu bisa dijadikan aset dari tab Galeri.'}
      </p>
    </div>
  `;
}

export function AssetView() {
  const state = useStore();
  const { project, assetKind, selectedAssetId } = state;
  const assets = projectAssets();
  const counts = kindCounts(assets);
  const detailRef = useRef(null);
  const kinds = assetKind === 'all' ? ASSET_KINDS : ASSET_KINDS.filter((item) => item.kind === assetKind);
  const shown = assets.filter((asset) => assetKind === 'all' || asset.kind === assetKind);
  const selected = shown.find((asset) => asset.id === selectedAssetId) || shown[0] || null;

  const pick = (assetId) => {
    selectAsset(assetId);
    if (!window.matchMedia(WIDE).matches) requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: 'start' }));
  };

  const title = assetKind === 'all' ? 'Semua aset' : kindLabel(assetKind);

  return html`
    <div class="zones aset">
      <div class="zone-main aset-main">
        <h1 class="visually-hidden">Aset</h1>
        <div class="scene-picker cat-picker">
          <label class="field">
            <span class="field-label">Kategori</span>
            <select class="select" value=${assetKind} onChange=${(event) => setAssetKind(event.target.value)}>
              <option value="all">Semua aset (${counts.all})</option>
              ${ASSET_KINDS.map((item) => html`<option key=${item.kind} value=${item.kind}>${item.label} (${counts[item.kind]})</option>`)}
            </select>
          </label>
          <button type="button" class="button" onClick=${() => openAddAsset(assetKind === 'all' ? null : assetKind)}>
            <${Icon} name="plus" />Tambah aset
          </button>
        </div>
        <section class="island" aria-labelledby="aset-judul">
          ${assets.length
            ? html`
                <div class="island-head">
                  <${Icon} name="stack" />
                  <h2 id="aset-judul" class="viewer-title">${title}</h2>
                  <button
                    type="button"
                    class="text-link link-button"
                    onClick=${() => openAddAsset(assetKind === 'all' ? null : assetKind)}
                  >
                    Tambah aset
                  </button>
                </div>
                <p class="meta">
                  Aset dipakai ulang di banyak panel. Deskripsinya ikut prompt setiap panel yang memakainya, supaya
                  karakter, benda, dan tempat yang sama terlihat konsisten di tiap scene.
                </p>
                <div class="asset-groups">
                  ${kinds.map(({ kind, label }) => {
                    const items = assets.filter((asset) => asset.kind === kind);
                    return html`
                      <section class="asset-group" key=${kind} aria-labelledby=${`aset-grup-${kind}`}>
                        <div class="asset-group-head">
                          <h3 id=${`aset-grup-${kind}`} class="label-caps">${label}</h3>
                          <span class="meta numeric">${items.length} aset</span>
                        </div>
                        ${items.length
                          ? html`
                              <ul class="cards asset-cards">
                                ${items.map(
                                  (asset) => html`<${AssetCard}
                                    key=${asset.id}
                                    asset=${asset}
                                    current=${asset.id === selected?.id}
                                    state=${state}
                                    onPick=${pick}
                                  />`,
                                )}
                              </ul>
                            `
                          : html`
                              <p class="meta">
                                Belum ada aset ${label}.${' '}
                                <button type="button" class="text-link link-button" onClick=${() => openAddAsset(kind)}>
                                  Tambah aset ${label}
                                </button>
                              </p>
                            `}
                      </section>
                    `;
                  })}
                </div>
              `
            : html`<h2 id="aset-judul" class="visually-hidden">Aset proyek</h2><${AssetEmpty} />`}
        </section>
      </div>
      ${selected
        ? html`
            <div class="zone-side" ref=${detailRef}>
              <${AssetDetail} key=${selected.id} asset=${selected} state=${state} />
            </div>
          `
        : null}
      <${Rail} label="Aksi aset">
        <${RailButton} icon="plus" label="Tambah aset" onClick=${() => openAddAsset(assetKind === 'all' ? null : assetKind)} />
        ${selected
          ? html`<${RailButton} icon="trash" label=${`Hapus aset ${selected.name}`} danger end onClick=${() => askDeleteAsset(selected)} />`
          : null}
      <//>
    </div>
  `;
}

// ---------- Pemilih aset panel (mockup 6, 6a) ----------

export function PickAssetsDialog({ panelId }) {
  const state = useStore();
  const found = findPanel(panelId);
  const [chosen, setChosen] = useState(() => [...(found?.panel.assetIds || [])]);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!found) closeDialog();
  }, [found]);
  if (!found) return null;
  const { panel } = found;
  const assets = projectAssets();
  const needle = query.trim().toLowerCase();
  const matches = assets.filter((asset) => !needle || asset.name.toLowerCase().includes(needle));
  const full = chosen.length >= PANEL_ASSETS_MAX;

  const toggle = (assetId, on) =>
    setChosen((list) => (on ? (list.includes(assetId) ? list : [...list, assetId]) : list.filter((id) => id !== assetId)));

  const apply = () => {
    const assetIds = chosen.filter((id) => findAsset(id));
    // Aset yang masih disebut di prompt hanya bisa dilepas bersama sebutannya (kontrak-mention-wajah.md bagian 3).
    let prompt = panel.prompt;
    for (const id of parseMentions(prompt)) if (!assetIds.includes(id)) prompt = unmention(prompt, id, findAsset(id)?.name || '');
    editPanel(panel.id, prompt === panel.prompt ? { assetIds } : { prompt, assetIds });
    closeDialog();
  };

  const footer = html`
    <span class="meta numeric pick-count" role="status">${chosen.length} aset dipilih</span>
    <button type="button" class="button button-quiet" onClick=${closeDialog}>Batal</button>
    <button type="button" class="button" disabled=${!assets.length} onClick=${apply}>Pakai aset</button>
  `;

  return html`
    <${Dialog} title=${`Pilih aset untuk ${panel.title || 'panel tanpa judul'}`} onClose=${closeDialog} footer=${footer}>
      ${assets.length
        ? html`
            <label class="field">
              <span class="field-label">Cari aset</span>
              <input class="input" type="search" placeholder="Nama aset" value=${query} onInput=${(event) => setQuery(event.target.value)} />
            </label>
            ${ASSET_KINDS.map(({ kind, label }) => {
              const items = matches.filter((asset) => asset.kind === kind);
              if (!items.length) return null;
              return html`
                <fieldset class="choice-group" key=${kind}>
                  <legend class="field-label">${label}</legend>
                  <div class="pick-list">
                    ${items.map((asset) => {
                      const on = chosen.includes(asset.id);
                      const ref = refState(asset, refContext(state, asset));
                      return html`
                        <label class="pick-row" key=${asset.id}>
                          <input type="checkbox" checked=${on} disabled=${!on && full} onChange=${(event) => toggle(asset.id, event.target.checked)} />
                          <${AssetThumb} asset=${asset} />
                          <span class="panel-asset-text">
                            <span class="panel-asset-name">${asset.name}</span>
                            ${ref.tone === 'ready' ? null : html`<${RefLine} state=${ref} />`}
                          </span>
                        </label>
                      `;
                    })}
                  </div>
                </fieldset>
              `;
            })}
            ${!matches.length ? html`<p class="meta" role="status">Tidak ada aset dengan nama "${query.trim()}".</p>` : null}
            <p class="meta">
              Satu panel bisa memakai paling banyak ${PANEL_ASSETS_MAX} aset. Urutan pilihan menjadi urutan deskripsi di
              prompt.${full ? ' Batas sudah tercapai: lepas satu aset untuk memilih yang lain.' : ''}
            </p>
          `
        : html`
            <p class="prose">Proyek ini belum punya aset. Buat karakter, prop, atau lokasi di tab Aset, lalu pilih di sini.</p>
            <a class="button" href=${projectHref('aset')} onClick=${closeDialog}>Buka tab Aset</a>
          `}
    <//>
  `;
}

export const pickAssets = (panelId) => openDialog({ type: 'asset-pick', panelId });

/** Blok peringatan acuan melebihi batas model (`referenceNotice`); gayanya sama dengan peringatan kredit di dialog Generate. */
function ReferenceNotice({ notice }) {
  if (!notice) return null;
  return html`
    <div class=${notice.blocked ? 'message message-error' : 'message'} role=${notice.blocked ? 'alert' : 'status'} data-testid="reference-notice">
      <p class="message-title">${notice.title}</p>
      ${notice.lines.map((line) => html`<p>${line}</p>`)}
    </div>
  `;
}

/**
 * "Prompt akhir" panel: hitungan, pesan batas, dan isi yang dikirim (`composed` = hasil panelFinalPrompt). Tampil juga
 * di panel tanpa aset, karena kalimat bar sinema dan gaya visual tetap ikut terkirim di sana. Panel bercentang lembar
 * storyboard mengirim prompt grid, bukan prompt panel ini, jadi judulnya menyebut lembar.
 */
function FinalPrompt({ composed, codex }) {
  const { prompt } = composed;
  // Batas 4000 karakter hanya untuk Topview.
  const over = !codex && prompt.length > FINAL_PROMPT_MAX;
  return html`
    <div class="field-head">
      <span class="field-label">${composed.sheet ? 'Prompt akhir lembar storyboard' : 'Prompt akhir'}</span>
      <span class=${over ? 'field-hint numeric status-error' : 'field-hint numeric'}>${prompt.length} / ${FINAL_PROMPT_MAX}</span>
    </div>
    ${over ? html`<p class="message message-error" role="alert">${promptLimitText(composed)}</p>` : null}
    <details class="prompt-details">
      <summary><${Icon} name="file-text" />Lihat prompt akhir</summary>
      <pre class="plan-prompt">${prompt}</pre>
    </details>
  `;
}

/** Bagian "Aset di panel ini" di isian panel (mockup 6, 3a). */
export function PanelAssets({ project, scene, panel }) {
  const state = useStore();
  const assets = projectAssets();
  const picked = (panel.assetIds || []).map((id) => findAsset(id)).filter(Boolean);
  const titleId = `panel-aset-${panel.id}`;
  const model = modelForPanel(panel);
  // Panel Codex: lampiran dihitung tanpa canvas, batas image_gen 5 (kontrak-busana bagian 4, mockup layar 4).
  const codex = panel.model === CODEX_MODEL ? codexMentions(project, panel) : null;
  const mentions = codex ? codex.mentions : panelMentions(project, panel, model);
  const refMax = codex ? CODEX_REFERENCE_MAX : referenceMax(model);
  // Sama dengan yang dikirim server: detail wajah di atas batas acuan sudah dibuang.
  const faces = codex ? codex.faces : sentFaces(project, mentions, refMax, panel.prompt);
  const composed = panelFinalPrompt(project, scene, panel, model);

  if (!assets.length) {
    return html`
      <section class="panel-assets" aria-labelledby=${titleId}>
        <h3 id=${titleId} class="field-label">Aset di panel ini</h3>
        <p class="meta">Proyek ini belum punya aset. Buat karakter, prop, atau lokasi di tab Aset, lalu pilih di sini.</p>
        <div class="button-row"><a class="button" href=${projectHref('aset')}>Buka tab Aset</a></div>
        <${FinalPrompt} composed=${composed} codex=${Boolean(codex)} />
      </section>
    `;
  }
  if (!picked.length) {
    return html`
      <section class="panel-assets" aria-labelledby=${titleId}>
        <h3 id=${titleId} class="field-label">Aset di panel ini</h3>
        <p class="meta">Belum ada aset untuk panel ini. Panel tetap bisa di-generate dari prompt saja.</p>
        <div class="button-row">
          <button type="button" class="button" onClick=${() => pickAssets(panel.id)}><${Icon} name="stack" />Pilih aset</button>
        </div>
        <${FinalPrompt} composed=${composed} codex=${Boolean(codex)} />
      </section>
    `;
  }

  const described = picked.filter((asset) => asset.description.trim()).length;
  const modelName = codex ? 'Codex' : model?.displayName;
  const worn = panelOutfits(project, panel);
  const waiting = codex
    ? []
    : picked.filter((asset) => ['not-mounted', 'pending', 'no-primary', 'no-faces', 'outfit-not-mounted', 'outfit-pending', 'outfit-no-primary'].includes(panelRefStatus(project, panel, asset)));
  const noImage = picked.filter((asset) => worn.has(asset.id) && !activeOutfitImage(worn.get(asset.id).outfit));
  const mentioned = new Set(parseMentions(panel.prompt));
  const tokens = new Map(outfitMentions(panel.prompt).map((item) => [item.assetId, item.outfitId]));
  const refCount = mentions.size + [...faces.values()].reduce((sum, n) => sum + n, 0);
  const wornSent = [...mentions.keys()].filter((id) => worn.has(id)).length;
  // Pengingat setelan hanya bila proyek sudah memakai Busana, supaya proyek tanpa setelan tidak diganggu.
  const bareCharacters = picked.filter((asset) => asset.kind === 'character' && !worn.has(asset.id));
  const usesBusana = assets.some((asset) => outfitsOf(asset).length);
  // Aset yang masih disebut dilepas bersama sebutannya, yang berubah jadi nama biasa (kontrak bagian 3).
  const release = (asset) =>
    editPanel(panel.id, {
      ...(mentioned.has(asset.id) ? { prompt: unmention(panel.prompt, asset.id, asset.name) } : {}),
      assetIds: panel.assetIds.filter((id) => id !== asset.id),
    });
  // Kalimat per karakter, sama dengan dialog Generate (mockup busana catatan no. 11).
  const readyLine = (asset) => {
    const sent = faces.get(asset.id);
    const cut = faceImagesOf(asset).length - sent;
    const outfit = worn.get(asset.id)?.outfit;
    if (outfit) {
      return { tone: 'ready', short: `${asset.name}: setelan ${outfit.name}${sent ? ` + ${sent} detail wajah` : ''}${cut ? `, ${cut} detail wajah tidak ikut` : ''}` };
    }
    const short = sent ? `Gambar utama dan ${sent} detail wajah dikirim sebagai acuan` : 'Gambar dikirim sebagai acuan';
    return { tone: 'ready', short: cut ? `${short}, ${cut} detail wajah tidak ikut karena batas acuan` : short };
  };
  const lineOf = (asset) => {
    if (mentions.has(asset.id)) return readyLine(asset);
    const outfit = worn.get(asset.id)?.outfit;
    if (outfit && !activeOutfitImage(outfit)) return { tone: 'info', short: `Setelan ${outfit.name} belum punya gambar, jadi Generate ditahan. Buat gambarnya di tab Aset, bagian Busana.` };
    if (outfit && !codex) {
      const status = panelRefStatus(project, panel, asset);
      if (status.startsWith('outfit-')) return { tone: 'info', short: `Setelan ${outfit.name} belum siap di canvas Topview. Pasang ke canvas di tab Aset, bagian Busana; Codex tidak butuh canvas.` };
    }
    return refState(asset, refContext(state, asset));
  };
  const viaText = (asset) => {
    if (!mentioned.has(asset.id)) return 'Dari Pilih aset, tidak disebut di prompt';
    const outfit = worn.get(asset.id)?.outfit;
    const pinned = tokens.has(asset.id) ? asset.outfits?.find((item) => item.id === tokens.get(asset.id)) : null;
    return `Disebut di prompt: @${asset.name}${pinned ? ` · ${pinned.name}` : ''}${outfit && !pinned ? ', ikut setelan utama' : ''}`;
  };

  return html`
    <section class="panel-assets" aria-labelledby=${titleId}>
      <div class="field-head">
        <h3 id=${titleId} class="field-label">Aset di panel ini</h3>
        <span class="field-hint numeric">${picked.length} aset</span>
      </div>
      <ul class="panel-asset-list">
        ${picked.map(
          (asset) => html`
            <li class="panel-asset" key=${asset.id}>
              ${worn.get(asset.id) && activeOutfitImage(worn.get(asset.id).outfit)
                ? html`<span class="panel-asset-thumb"><span class="setelan-thumb"><img src=${assetImageUrl(activeOutfitImage(worn.get(asset.id).outfit))} alt="" loading="lazy" /></span></span>`
                : html`<${AssetThumb} asset=${asset} />`}
              <span class="panel-asset-text">
                <span class="panel-asset-name">
                  ${asset.name}${worn.get(asset.id) ? html` <span class="mention-sub-sep">·</span> ${worn.get(asset.id).outfit.name}` : null}
                  ${' '}<span class="meta">${kindLabel(asset.kind)}</span>
                </span>
                <${RefLine} state=${lineOf(asset)} />
                <span class="panel-asset-via">${viaText(asset)}</span>
              </span>
              <button
                type="button"
                class="icon-button"
                aria-label=${`Lepas ${asset.name} dari panel ini`}
                title="Lepas dari panel ini"
                onClick=${() => release(asset)}
              >
                <${Icon} name="x-circle" />
              </button>
            </li>
          `,
        )}
      </ul>
      ${refMax
        ? html`
            <div class=${refCount > refMax ? 'ref-total is-over' : 'ref-total'}>
              <span>Gambar acuan untuk Generate</span>
              <strong>${refCount} dari ${refMax}</strong>
              <span class="meta">
                ${codex ? 'Batas image_gen Codex (uji 25 Nov).' : `Batas ${modelName} di Topview.`}
                ${wornSent ? ' Gambar setelan, gambar utama, dan detail wajah dihitung satu per satu.' : ' Gambar utama dan detail wajah dihitung satu per satu.'}
              </span>
            </div>
            <${ReferenceNotice} notice=${referenceNotice(modelName, referenceImageCount(project, mentions), mentions.size, refMax, wornSent)} />
          `
        : null}
      ${noImage.length
        ? html`<p class="message message-error" role="alert">
            Setelan ${noImage.map((asset) => `${asset.name} · ${worn.get(asset.id).outfit.name}`).join(', ')} belum punya gambar, jadi Generate ditahan. Buat
            atau unggah gambarnya di tab Aset, bagian Busana, atau sebut karakternya tanpa setelan.
          </p>`
        : null}
      ${bareCharacters.length && usesBusana
        ? html`<${RefLine}
            state=${{ tone: 'info', short: `${bareCharacters.map((asset) => asset.name).join(', ')} belum punya setelan bergambar. Buat di tab Aset, bagian Busana, supaya busananya sama di semua panel.` }}
          />`
        : null}
      <div class="button-row">
        <button type="button" class="button" onClick=${() => pickAssets(panel.id)}><${Icon} name="stack" />Pilih aset</button>
      </div>
      <p class="meta">
        ${[
          mentions.size
            ? `${refCount} gambar acuan dan deskripsi ${described} aset ikut terkirim saat Generate.`
            : `Deskripsi ${described} aset ikut terkirim saat Generate.`,
          picked.length > described ? `${picked.length - described} aset belum punya deskripsi.` : '',
          !codex && !mentions.size && model && picked.some((asset) => panelRefStatus(project, panel, asset) === 'ready')
            ? `${model.displayName} tidak menerima gambar acuan, jadi gambar aset tidak ikut terkirim.`
            : '',
          waiting.length
            ? `${waiting.map((asset) => asset.name).join(', ')} belum siap jadi acuan: pasang ke canvas dulu, atau pilih "Kirim tanpa acuan" di dialog Generate.`
            : '',
        ]
          .filter(Boolean)
          .join(' ')}
      </p>
      <${FinalPrompt} composed=${composed} codex=${Boolean(codex)} />
    </section>
  `;
}

/**
 * Aset satu panel di dialog Generate (mockup 7a sampai 7c), dari jawaban generate/preview (kontrak-aset.md 8.3).
 * `onChanged`: aset baru dipasang ke canvas, jadi preview perlu diulang.
 */
export function GenerateAssets({ item, onChanged }) {
  const [mounting, setMounting] = useState(null);
  const [error, setError] = useState(null);
  if (!item.assets?.length) return null;
  const sent = new Set((item.references || []).map((ref) => ref.assetId));
  const textOnly = new Map((item.textOnlyAssets || []).map((entry) => [entry.assetId, entry]));
  const issues = new Map((item.referenceIssues || []).map((entry) => [entry.assetId, entry]));

  // `outfitId`: kartu setelan yang belum siap (kontrak-busana 4); selain itu kartu aset.
  const mount = async (assetId, outfitId = null) => {
    setMounting(assetId);
    setError(null);
    try {
      await (outfitId ? mountOutfit(assetId, outfitId) : mountAsset(assetId));
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setMounting(null);
    }
  };

  const faceCount = new Map((item.references || []).map((ref) => [ref.assetId, (ref.faceNodeIds || []).length]));
  const inputCount = (item.inputs || []).length;
  // Batas efektif dari server ikut rencana ini; daftar model di klien bisa belum memuat batas yang baru dipelajari.
  const max = item.referenceMax ?? referenceMax(getState().models.list.find((model) => model.model === item.model));

  const line = (entry) => {
    if (sent.has(entry.id)) {
      const faces = faceCount.get(entry.id);
      const outfit = item.references.find((ref) => ref.assetId === entry.id)?.outfitName;
      if (outfit) return { text: `Setelan ${outfit}${faces ? ` + ${faces} detail wajah` : ', detail wajah tidak ikut'}, deskripsi` };
      return { text: faces ? `Gambar utama dan ${faces} detail wajah, deskripsi` : 'Gambar acuan dan deskripsi' };
    }
    if (item.withoutReferences) return { text: 'Deskripsi saja: dikirim tanpa acuan atas pilihanmu' };
    if (textOnly.has(entry.id)) return { text: `Deskripsi saja: ${textOnly.get(entry.id).reason}` };
    if (issues.has(entry.id)) return { text: issues.get(entry.id).message, issue: issues.get(entry.id) };
    return { text: 'Deskripsi saja' };
  };

  // Pola tata letak ikut dihitung di batas lampiran di bawah, tetapi bukan gambar milik aset.
  const summary = referenceSummary(item.references || [], assetInputCount(item.inputs || []));

  return html`
    ${summary ? html`<p class="prose">${summary}</p>` : null}
    ${inputCount && max
      ? html`
          <div class=${inputCount > max ? 'ref-total is-over' : 'ref-total'}>
            <span>Gambar acuan</span>
            <strong>${inputCount} dari ${max}</strong>
            <span class="meta">${item.engine === 'codex' ? 'Batas image_gen Codex.' : `Batas ${item.modelName} di Topview.`}</span>
          </div>
        `
      : null}
    <${ReferenceNotice} notice=${referenceNotice(item.modelName, inputCount + (item.droppedFaces || 0), sent.size, max, item.references.filter((ref) => ref.outfitId).length)} />
    <ul class="ref-send" aria-label=${`Aset panel ${item.panelTitle}`}>
      ${item.assets.map((entry) => {
        const asset = findAsset(entry.id);
        const { text, issue } = line(entry);
        const canMount = issue && ['not-mounted', 'no-primary', 'no-faces', 'outfit-not-mounted', 'outfit-no-primary'].includes(issue.code) && !item.withoutReferences;
        // Hanya detail wajah yang ikut dikirim; sisanya dibuang server karena batas acuan.
        const faces = sent.has(entry.id) && asset ? faceImagesOf(asset).slice(0, faceCount.get(entry.id)) : [];
        // Yang dikirim adalah gambar setelan, bukan foto utama, jadi gambar kecilnya ikut setelan.
        const outfitId = item.references?.find((ref) => ref.assetId === entry.id)?.outfitId;
        const outfitImage = outfitId && asset ? activeOutfitImage(asset.outfits?.find((outfit) => outfit.id === outfitId)) : null;
        return html`
          <li key=${entry.id}>
            ${outfitImage
              ? html`<span class="panel-asset-thumb"><span class="setelan-thumb"><img src=${assetImageUrl(outfitImage)} alt="" loading="lazy" /></span></span>`
              : asset ? html`<${AssetThumb} asset=${asset} />` : html`<span class="panel-asset-thumb"></span>`}
            <span class="ref-send-text">
              <strong>${entry.name}</strong>
              ${issue && !item.withoutReferences
                ? html`<${RefLine} state=${{ tone: 'info', short: text }} />`
                : html`<span class="meta">${text}</span>`}
              ${faces.length
                ? html`
                    <span class="ref-thumbs">
                      ${faces.map((face, index) => html`<img key=${face.id} src=${assetImageUrl(face)} alt=${`Detail wajah ${index + 1} ${entry.name}`} />`)}
                    </span>
                  `
                : null}
              ${canMount
                ? html`
                    <span class="button-row">
                      <button type="button" class="button" disabled=${Boolean(mounting)} onClick=${() => mount(entry.id, issue.code.startsWith('outfit-') ? issue.outfitId : null)}>
                        ${mounting === entry.id ? 'Memasang…' : 'Pasang ke canvas'}
                      </button>
                    </span>
                  `
                : null}
            </span>
          </li>
        `;
      })}
    </ul>
    ${error ? html`<p class="message message-error" role="alert">${error}</p>` : null}
    ${item.assetChars ? html`<p class="meta numeric">Deskripsi aset menyumbang ${item.assetChars} karakter ke prompt.</p>` : null}
  `;
}
