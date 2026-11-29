import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import {
  closeDialog,
  deleteImage,
  findPanel,
  getState,
  imageUrl,
  notify,
  openDialog,
  previewGeneration,
  projectHref,
  selectScene,
  setActiveImage,
  startGeneration,
  useStore,
} from './store.js';
import { ConfirmDialog, Dialog, formatCredit, formatTime, parametersLabel } from './ui.js';
import { blockedText } from './aset.js';
import {
  VARIANTS_MAX,
  barsProblem,
  cinemaPlanText,
  deleteImageBody,
  variantEstimateText,
  variantNav,
  variantNavText,
  variationLabel,
} from './versi.js';
import { codexLanes, codexWaitText } from './antrean.js';
import { Icon } from './icons.js';
import { ClaudeWriteDialog } from './claude-view.js';
import { VideoGenerateDialog } from './video-view.js';
import { AddAssetDialog, AssetGalleryDialog, FaceCropDialog, GenerateAssets, MakeAssetDialog, PickAssetsDialog, makeAsset } from './aset-view.js';
import { CostFact, CreditNotice } from './biaya-view.js';
import { Similarity } from './kemiripan-view.js';
import { OutfitGalleryDialog, RedesignDialog } from './busana-view.js';
import { MarkCompareDialog } from './tandai-view.js';
import { ArrangeDialog } from './scene-lagu-view.js';
import { MusicGenerateDialog } from './musik-view.js';

/** Isi lembar storyboard di dialog Generate (kontrak-aset.md bagian 10): satu gambar dari panel-panel ini, urut frame. */
function SheetSummary({ sheet, variants = 1 }) {
  const titleOf = (panelId) => findPanel(panelId)?.panel.title || 'Tanpa judul';
  return html`
    <p class="meta" data-testid="sheet-summary">
      <strong>Lembar storyboard dari ${sheet.frames} ${sheet.subs ? 'sub adegan' : 'panel'}</strong>${`, satu gambar grid ${sheet.columns} kolom x ${sheet.rows} baris. ${
        variants > 1
          ? `Dibuat ${variants} varian. Tiap varian disimpan sebagai versi di panel ini, tanpa dipotong dan tanpa mengganti gambar aktif. Pilih satu lewat "Pakai lembar ini" di panel sesudah jadi.`
          : sheet.subs
            ? 'Disimpan sebagai versi di panel ini, lalu tiap frame dipotong menjadi gambar sub adegannya. Lembar jadi gambar aktif bila panel ini belum punya gambar aktif atau gambar aktifnya juga lembar.'
            : 'Disimpan sebagai versi di panel ini tanpa dipotong; gambar aktif yang sudah ada tidak diganti.'
      }`}
    </p>
    ${variants > 1
      ? html`<p class="meta" data-testid="variation-summary">
            Varian 1 memakai prompt apa adanya. Varian 2 dan seterusnya diberi arahan variasi di awal prompt-nya, dengan beat
            cerita, karakter, busana, dan grade yang sama:
          </p>
          <ol class="sheet-frames" start="2">
            ${Array.from({ length: variants - 1 }, (_, index) => html`<li key=${index}>${variationLabel(index + 2)}</li>`)}
          </ol>`
      : null}
    ${sheet.frames
      ? html`<ol class="sheet-frames">
          ${sheet.panelIds.map((panelId) => html`<li key=${panelId}>${titleOf(panelId)}</li>`)}
        </ol>`
      : null}
  `;
}

/**
 * Konfirmasi sebelum kredit terpakai. Rencana dan perkiraan biaya dihitung
 * server dari pengaturan saat ini, jadi yang tampil sama dengan yang dikirim.
 */
function GenerateDialog({ panelIds }) {
  const { project } = useStore();
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  // Panel yang Ay pilih "kirim tanpa acuan"; `round` naik saat aset baru dipasang, supaya preview diulang.
  const [without, setWithout] = useState([]);
  const [round, setRound] = useState(0);
  // Varian lembar (kontrak-sub-adegan.md bagian 13). `canVary` diingat dari rencana terakhir supaya pilihannya tetap di
  // layar (dan fokusnya tidak hilang) selagi rencana dihitung ulang untuk jumlah varian yang baru.
  const [variants, setVariants] = useState(1);
  const [canVary, setCanVary] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    // Rencana lama dibuang dulu supaya tombol Generate tidak mengirim pilihan yang belum dihitung ulang.
    setPlan(null);
    previewGeneration(panelIds, without, variants)
      .then((data) => {
        if (cancelled) return;
        setPlan(data);
        setCanVary(data.items.length === 1 && Boolean(data.items[0].storyboard?.subs));
      })
      .catch((err) => !cancelled && setError(err));
    return () => {
      cancelled = true;
    };
  }, [without, round, variants]);

  const toggleWithout = (panelId) =>
    setWithout((list) => (list.includes(panelId) ? list.filter((id) => id !== panelId) : [...list, panelId]));

  const ready = plan ? plan.items.filter((item) => !item.problems.length) : [];
  // Panel Codex dibuat di PC ini tanpa kredit, jadi saldo hanya dihitung untuk panel Topview.
  const credited = ready.filter((item) => item.engine !== 'codex');
  const codexCount = ready.length - credited.length;
  const hasTopview = plan ? plan.items.some((item) => item.engine !== 'codex') : false;
  const enough = plan ? !credited.length || plan.balance >= plan.total : false;
  const notes = plan ? [...new Set(plan.items.flatMap((item) => item.notes))] : [];
  // Job Codex panel lain menunda kiriman ini (kontrak-sub-adegan.md bagian 13.2, kontrak-antrean.md bagian 5).
  const lanes = codexLanes(project);
  const codexReady = ready.filter((item) => item.engine === 'codex');
  const codexQueue = codexWaitText(
    lanes,
    codexReady.map((item) => ({ owner: `panel:${item.panelId}`, noun: item.storyboard ? 'lembar' : 'panel', remaining: 1, pending: 0 })),
    codexReady.length === 1 ? { subject: 'Panel ini', last: 'gambarnya' } : { subject: 'Kiriman ini', last: 'job terakhirnya' },
  );

  const send = async () => {
    setSending(true);
    try {
      const ids = ready.map((item) => item.panelId);
      await startGeneration(ids, without.filter((id) => ids.includes(id)), variants);
      closeDialog();
    } catch (err) {
      setError(err);
      setSending(false);
    }
  };

  const needsSetup = error && (error.code === 'NOT_CONNECTED' || /canvas/i.test(error.message));

  const footer = html`
    <button type="button" class="button" onClick=${closeDialog}>Batal</button>
    ${needsSetup
      ? html`<a class="button" href=${projectHref('pengaturan')} onClick=${closeDialog}>Buka Pengaturan</a>`
      : html`
          <button
            type="button"
            class="button button-generate"
            disabled=${!plan || !ready.length || !enough || sending}
            onClick=${send}
          >
            ${sending ? 'Mengirim…' : variants > 1 ? `Generate ${variants} varian` : `Generate ${ready.length || ''} gambar`}
          </button>
        `}
  `;

  const sheet = plan?.items[0];
  const sheetQueue =
    sheet?.engine === 'codex'
      ? codexWaitText(
          lanes,
          [{ owner: `panel:${sheet.panelId}`, noun: 'lembar', remaining: variants, pending: variants - 1 }],
          variants > 1 ? { subject: 'Varian ini', last: 'varian terakhirnya' } : { subject: 'Lembar ini', last: 'lembarnya' },
        )
      : '';
  const variantField = canVary
    ? html`
        <div class="field" data-testid="variant-field">
          <label class="field-label" for="gen-varian">Jumlah varian lembar</label>
          <select
            id="gen-varian"
            class="select"
            value=${variants}
            aria-describedby=${sheetQueue ? 'gen-varian-hint gen-varian-antrean' : 'gen-varian-hint'}
            onChange=${(event) => {
              // Rencana lama dibuang di render yang sama: tanpa ini total dan tombol Generate sempat memakai rencana jumlah lama.
              setPlan(null);
              setVariants(Number(event.target.value));
            }}
          >
            ${Array.from({ length: VARIANTS_MAX }, (_, index) => html`<option key=${index + 1} value=${index + 1}>${index + 1}</option>`)}
          </select>
          <span id="gen-varian-hint" class="field-hint" role="status">
            ${sheet
              ? variantEstimateText(
                  sheet.engine === 'codex' ? 'codex' : 'topview',
                  variants,
                  Number.isFinite(sheet.estimate) ? formatCredit(sheet.estimate) : null,
                  Number.isFinite(sheet.estimate) ? formatCredit(sheet.estimate * variants) : null,
                  Boolean(sheetQueue),
                )
              : 'Menghitung ulang rencana…'}
          </span>
          ${sheet && sheetQueue
            ? html`<span id="gen-varian-antrean" class="field-hint" data-testid="varian-antrean">${sheetQueue}</span>`
            : null}
        </div>
      `
    : null;

  return html`
    <${Dialog}
      title=${plan?.items.length === 1 && plan.items[0].storyboard ? 'Generate lembar storyboard' : 'Generate gambar'}
      onClose=${closeDialog}
      footer=${footer}
    >
      ${error ? html`<p class="message message-error" role="alert">${error.message}</p>` : null}
      ${variantField}
      ${!plan && !error ? html`<p class="meta" role="status">Menghitung biaya di Topview…</p>` : null}
      ${plan
        ? html`
            ${hasTopview
              ? html`<p class="prose">
                  Gambar dibuat di canvas <strong>${plan.canvasName || 'terpilih'}</strong> lalu disalin ke
                  aplikasi ini. Kredit terpotong begitu dikirim dan tidak bisa dibatalkan.
                </p>`
              : null}
            ${plan.items.some((item) => item.engine === 'codex')
              ? html`<p class="prose" data-testid="codex-notice">
                  Panel bermodel Codex dibuat Codex di PC ini. Yang terpakai <strong>jatah Codex akunmu</strong>, bukan
                  kredit Topview. Satu gambar bisa makan beberapa menit; selama itu Codex bisa dihentikan dari panelnya.
                </p>`
              : null}
            ${!canVary && codexQueue ? html`<p class="prose" data-testid="codex-antrean">${codexQueue}</p>` : null}
            <ul class="plan-list">
              ${plan.items.map(
                (item) => html`
                  <li class="plan-item" key=${item.panelId}>
                    <div class="plan-row">
                      <strong>${item.sceneTitle} / ${item.panelTitle}</strong>
                      ${item.problems.length
                        ? null
                        : item.engine === 'codex'
                        ? html`<span>${item.variants > 1 ? `${item.variants} x ` : ''}jatah Codex</span>`
                        : html`<span class="numeric">${item.variants > 1 ? `${item.variants} x ` : ''}${formatCredit(item.estimate)} kredit</span>`}
                    </div>
                    ${item.storyboard ? html`<${SheetSummary} sheet=${item.storyboard} variants=${item.variants} />` : null}
                    ${item.problems.map((problem) => html`<p class="plan-problem">Dilewati: ${problem}</p>`)}
                    ${item.problems.length
                      ? html`<${GenerateAssets} item=${item} onChanged=${() => setRound((n) => n + 1)} />`
                      : null}
                    ${(item.canSendWithoutReferences && item.problems.length) || item.withoutReferences
                      ? html`
                          <div class="button-row">
                            <button type="button" class="button" onClick=${() => toggleWithout(item.panelId)}>
                              ${item.withoutReferences ? 'Kirim dengan gambar acuan' : 'Kirim tanpa acuan'}
                            </button>
                          </div>
                          ${item.withoutReferences
                            ? null
                            : html`<p class="meta">Tanpa acuan, deskripsi aset tetap ikut prompt tapi gambarnya tidak dikirim.</p>`}
                        `
                      : null}
                    ${item.problems.length
                      ? null
                      : html`
                          <p class="meta">
                            ${item.modelName}${item.modelSource === 'panel' ? ' (model panel)' : ''} ·
                            ${' '}${parametersLabel(item.parameters)}${item.withoutReferences ? ' · tanpa gambar acuan' : ''}
                          </p>
                          ${item.cinema ? html`<p class="meta" data-testid="cinema-plan">${cinemaPlanText(item)}</p>` : null}
                          <${GenerateAssets} item=${item} onChanged=${() => setRound((n) => n + 1)} />
                          <details>
                            <summary>${item.variants > 1 ? 'Lihat prompt varian 1' : 'Lihat prompt yang dikirim'}</summary>
                            ${item.variants > 1
                              ? html`<p class="meta">Prompt varian lain sama, diawali arahan variasinya. Prompt tiap varian tersimpan di gambarnya.</p>`
                              : null}
                            <pre class="plan-prompt">${item.prompt}</pre>
                          </details>
                        `}
                  </li>
                `,
              )}
            </ul>
            ${notes.map((note) => html`<p class="message">${note}</p>`)}
            <${CreditNotice} items=${credited} total=${plan.total} balance=${plan.balance} />
            ${credited.length
              ? html`<div class="totals">
              <div class="totals-row">
                <span>Perkiraan biaya ${variants > 1 ? `${variants} varian` : `${credited.length} gambar`}${codexCount ? ` Topview (${codexCount} gambar Codex tanpa kredit)` : ''}</span>
                <strong>${formatCredit(plan.total)} kredit</strong>
              </div>
              <div class="totals-row">
                <span>Saldo sekarang</span>
                <strong>${formatCredit(plan.balance)} kredit</strong>
              </div>
              <div class="totals-row">
                <span>Perkiraan sisa</span>
                <strong>${formatCredit(plan.balance - plan.total)} kredit</strong>
              </div>
            </div>`
              : null}
            ${ready.length && !enough
              ? html`<p class="message message-error" role="alert">
                  Saldo tidak cukup. Kurangi jumlah ${variants > 1 ? 'varian' : 'panel'} atau isi kredit di Topview.
                </p>`
              : null}
            ${!ready.length
              ? html`<p class="message message-error" role="alert">${blockedText(plan.items)}</p>`
              : null}
          `
        : null}
    <//>
  `;
}

/**
 * Konfirmasi hapus satu versi gambar; dipakai tombol Hapus di sebelah Tandai, dialog Gambar, dan pulau gambar di Galeri.
 * Tanpa Urungkan: berkasnya langsung dipindah ke trash proyek (alasannya di kontrak-sub-adegan.md bagian 12).
 */
export function askDeleteImage(panelId, imageId) {
  const panel = findPanel(panelId)?.panel;
  const image = panel?.images.find((item) => item.id === imageId);
  if (!image) return;
  openDialog({
    type: 'confirm',
    title: 'Hapus gambar ini?',
    body: deleteImageBody(panel, image),
    confirmLabel: 'Hapus gambar',
    onConfirm: () => deleteImage(panelId, imageId),
  });
}

/** Tombol dan teks posisi varian di dialog Gambar (kontrak-sub-adegan.md bagian 13.4). */
function VariantNav({ nav, image, navRef, onGo }) {
  const { index } = image.variantOf;
  return html`
    <div class="varian-nav" ref=${navRef} role="group" aria-label="Pindah varian lembar" data-testid="varian-nav">
      <p class="varian-nav-posisi" role="status">
        <strong>${variantNavText(nav, image)}</strong>
        ${nav.group.directed ? html`<span class="meta"><span class="visually-hidden">. </span>Arahan: ${variationLabel(index)}</span>` : null}
      </p>
      <button type="button" class="button" disabled=${!nav.prev} aria-keyshortcuts="ArrowLeft" onClick=${() => onGo(nav.prev)}>
        <${Icon} name="caret-left" />Varian sebelumnya
      </button>
      <button type="button" class="button" disabled=${!nav.next} aria-keyshortcuts="ArrowRight" onClick=${() => onGo(nav.next)}>
        Varian berikutnya<${Icon} name="caret-right" />
      </button>
      <p class="meta varian-nav-petunjuk">Panah kiri dan kanan juga berpindah varian. Varian gagal atau belum jadi dilewati.</p>
    </div>
  `;
}

function ImageDialog({ panelId, imageId }) {
  const found = findPanel(panelId);
  const image = found?.panel.images.find((item) => item.id === imageId);
  const nav = image ? variantNav(found.panel, image) : null;
  const navRef = useRef(null);
  const go = (target) => target && openDialog({ type: 'image', panelId, imageId: target.id });

  // Gambar bisa hilang selagi dialog terbuka (dihapus dari tab lain).
  useEffect(() => {
    if (!image) closeDialog();
  }, [image]);

  // Pendengar di document karena fokus bisa di tombol Tutup, di luar isi dialog; dialognya modal, jadi panah di
  // halaman belakang tidak ikut terbaca. Panah di isian teks diabaikan seperti di Galeri.
  useEffect(() => {
    if (!nav) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.target.matches?.('input, textarea, select')) return;
      event.preventDefault();
      // Urutan dihitung dari dialog di store, bukan `nav` render ini: tekanan kedua dalam satu frame tiba sebelum efek
      // ini dipasang ulang, dan `nav` lama membuatnya membuka varian yang sama lagi.
      const panel = findPanel(panelId)?.panel;
      const now = variantNav(panel, panel?.images.find((item) => item.id === getState().dialog?.imageId));
      if (now) go(event.key === 'ArrowLeft' ? now.prev : now.next);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [panelId, nav?.prev?.id, nav?.next?.id]);

  // Tombol yang baru saja ditekan bisa jadi nonaktif di ujung urutan; fokusnya dipindah ke tombol lain supaya tidak
  // jatuh ke BODY.
  useEffect(() => {
    const box = navRef.current;
    const active = document.activeElement;
    if (!box || (active && active !== document.body && !active.disabled)) return;
    box.querySelector('button:not([disabled])')?.focus();
  }, [imageId]);

  // "Jadikan gambar aktif" hilang sesudah berhasil. Fokus pindah ke teks status yang mengonfirmasinya, bukan ke tombol
  // sebelahnya: Enter kedua di "Buka scene" akan menutup dialog.
  const statusRef = useRef(null);
  const nowActive = found?.panel.activeImageId === imageId;
  const wasActive = useRef(nowActive);
  useEffect(() => {
    if (nowActive && !wasActive.current && document.activeElement === document.body) statusRef.current?.focus();
    wasActive.current = nowActive;
  }, [nowActive]);

  if (!image) return null;

  const { scene, panel } = found;
  const isActive = panel.activeImageId === image.id;

  const makeActive = async () => {
    try {
      await setActiveImage(panel.id, image.id);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const askDelete = () => askDeleteImage(panel.id, image.id);

  const openScene = () => {
    selectScene(scene.id);
    closeDialog();
  };

  return html`
    <${Dialog} title=${`${scene.title} / ${panel.title}`} onClose=${closeDialog} wide=${true}>
      <div class="lightbox-layout">
        <div class="lightbox-image">
          <img src=${imageUrl(image)} alt=${`Gambar panel ${panel.title}, scene ${scene.title}`} />
        </div>
        <div class="lightbox-side">
          ${nav ? html`<${VariantNav} nav=${nav} image=${image} navRef=${navRef} onGo=${go} />` : null}
          <dl class="facts">
            <div class="fact">
              <dt>Model</dt>
              <dd>${image.modelName} · ${parametersLabel(image.parameters)}</dd>
            </div>
            <div class="fact">
              <dt>Dibuat</dt>
              <dd>${formatTime(image.createdAt)}</dd>
            </div>
            <${CostFact} cost=${image.cost} />
            <div class="fact">
              <dt>Status</dt>
              <dd ref=${statusRef} tabindex="-1">${isActive ? 'Gambar aktif panel ini' : 'Versi lama, bukan gambar aktif'}</dd>
            </div>
            ${image.cinemaBars
              ? html`<div class="fact" data-testid="fact-bar">
                  <dt>Bar sinema</dt>
                  <dd>
                    ${image.cinemaBars.skipped
                      ? barsProblem(image)
                      : `${image.cinemaBars.ratio}, menempel di berkas (atas ${image.cinemaBars.top} px, bawah ${image.cinemaBars.bottom} px).${
                          image.unboxedFile ? ' Berkas asli tanpa bar tetap disimpan.' : ''
                        }`}
                  </dd>
                </div>`
              : null}
          </dl>
          <${Similarity} panel=${panel} image=${image} />
          ${image.prompt
            ? html`<details class="prompt-details">
                <summary><${Icon} name="file-text" />Lihat prompt yang dikirim</summary>
                <pre class="plan-prompt">${image.prompt}</pre>
              </details>`
            : null}
          <div class="button-row">
            ${isActive
              ? null
              : html`<button type="button" class="button" onClick=${makeActive}>
                  <${Icon} name="push-pin" />Jadikan gambar aktif
                </button>`}
            <a class="button" href=${projectHref('scene')} onClick=${openScene}><${Icon} name="film-slate" />Buka scene</a>
            <button type="button" class="button" onClick=${() => makeAsset(panel.id, image.id)}>
              <${Icon} name="stack" />Jadikan aset
            </button>
            <a class="button" href=${imageUrl(image)} target="_blank" rel="noopener">
              <${Icon} name="arrow-square-out" />Buka berkas asli
            </a>
            ${image.unboxedFile
              ? html`<a class="button" href=${imageUrl({ file: image.unboxedFile })} target="_blank" rel="noopener">
                  <${Icon} name="arrow-square-out" />Buka berkas tanpa bar
                </a>`
              : null}
            <button type="button" class="button button-danger" onClick=${askDelete}><${Icon} name="trash" />Hapus</button>
          </div>
        </div>
      </div>
    <//>
  `;
}

export function DialogHost() {
  const { dialog } = useStore();
  if (!dialog) return null;
  if (dialog.type === 'generate') return html`<${GenerateDialog} key=${dialog.panelIds.join()} panelIds=${dialog.panelIds} />`;
  if (dialog.type === 'image') {
    // Kunci per panel, bukan per gambar: pindah varian tidak boleh menutup lalu membuka ulang <dialog>, karena itu
    // memindah fokus ke Tutup dan menghapus elemen tujuan pengembalian fokus saat dialog ditutup.
    return html`<${ImageDialog} key=${dialog.panelId} panelId=${dialog.panelId} imageId=${dialog.imageId} />`;
  }
  if (dialog.type === 'claude-write') {
    return html`<${ClaudeWriteDialog} sceneId=${dialog.sceneId} showJob=${Boolean(dialog.showJob)} />`;
  }
  if (dialog.type === 'music-generate') return html`<${MusicGenerateDialog} />`;
  if (dialog.type === 'video-generate') return html`<${VideoGenerateDialog} key=${dialog.clipIds.join()} clipIds=${dialog.clipIds} />`;
  if (dialog.type === 'asset-add') return html`<${AddAssetDialog} kind=${dialog.kind} />`;
  if (dialog.type === 'asset-make') {
    return html`<${MakeAssetDialog} key=${dialog.imageId} panelId=${dialog.panelId} imageId=${dialog.imageId} />`;
  }
  if (dialog.type === 'asset-gallery') return html`<${AssetGalleryDialog} key=${dialog.assetId} assetId=${dialog.assetId} />`;
  if (dialog.type === 'asset-pick') return html`<${PickAssetsDialog} key=${dialog.panelId} panelId=${dialog.panelId} />`;
  if (dialog.type === 'face-crop') return html`<${FaceCropDialog} panelId=${dialog.panelId} imageId=${dialog.imageId} assetId=${dialog.assetId} />`;
  if (dialog.type === 'outfit-redesign') {
    return html`<${RedesignDialog} key=${dialog.outfitId} assetId=${dialog.assetId} outfitId=${dialog.outfitId} baseImageId=${dialog.baseImageId} />`;
  }
  if (dialog.type === 'outfit-gallery') return html`<${OutfitGalleryDialog} key=${dialog.outfitId} assetId=${dialog.assetId} outfitId=${dialog.outfitId} />`;
  if (dialog.type === 'mark-compare') return html`<${MarkCompareDialog} key=${dialog.imageId} panelId=${dialog.panelId} imageId=${dialog.imageId} />`;
  if (dialog.type === 'scene-arrange') return html`<${ArrangeDialog} />`;
  if (dialog.type === 'confirm') {
    return html`<${ConfirmDialog}
      key=${dialog.title}
      title=${dialog.title}
      body=${dialog.body}
      confirmLabel=${dialog.confirmLabel}
      onConfirm=${dialog.onConfirm}
      onClose=${closeDialog}
    />`;
  }
  return null;
}
