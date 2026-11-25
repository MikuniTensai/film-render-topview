import { html, useEffect, useState } from '/vendor/preact-htm.js';
import {
  closeDialog,
  deleteImage,
  findPanel,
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
import { Icon } from './icons.js';
import { ClaudeWriteDialog } from './claude-view.js';

/**
 * Konfirmasi sebelum kredit terpakai. Rencana dan perkiraan biaya dihitung
 * server dari pengaturan saat ini, jadi yang tampil sama dengan yang dikirim.
 */
function GenerateDialog({ panelIds }) {
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    previewGeneration(panelIds)
      .then((data) => !cancelled && setPlan(data))
      .catch((err) => !cancelled && setError(err));
    return () => {
      cancelled = true;
    };
  }, []);

  const ready = plan ? plan.items.filter((item) => !item.problems.length) : [];
  const enough = plan ? plan.balance >= plan.total : false;
  const notes = plan ? [...new Set(plan.items.flatMap((item) => item.notes))] : [];

  const send = async () => {
    setSending(true);
    try {
      await startGeneration(ready.map((item) => item.panelId));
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
            ${sending ? 'Mengirim…' : `Generate ${ready.length || ''} gambar`}
          </button>
        `}
  `;

  return html`
    <${Dialog} title="Generate gambar" onClose=${closeDialog} footer=${footer}>
      ${error ? html`<p class="message message-error" role="alert">${error.message}</p>` : null}
      ${!plan && !error ? html`<p class="meta" role="status">Menghitung biaya di Topview…</p>` : null}
      ${plan
        ? html`
            <p class="prose">
              Gambar dibuat di canvas <strong>${plan.canvasName || 'terpilih'}</strong> lalu disalin ke
              aplikasi ini. Kredit terpotong begitu dikirim dan tidak bisa dibatalkan.
            </p>
            <ul class="plan-list">
              ${plan.items.map(
                (item) => html`
                  <li class="plan-item" key=${item.panelId}>
                    <div class="plan-row">
                      <strong>${item.sceneTitle} / ${item.panelTitle}</strong>
                      ${item.problems.length
                        ? null
                        : html`<span class="numeric">${formatCredit(item.estimate)} kredit</span>`}
                    </div>
                    ${item.problems.length
                      ? item.problems.map((problem) => html`<p class="plan-problem">Dilewati: ${problem}</p>`)
                      : html`
                          <p class="meta">${item.modelName} · ${parametersLabel(item.parameters)}</p>
                          <details>
                            <summary>Lihat prompt yang dikirim</summary>
                            <pre class="plan-prompt">${item.prompt}</pre>
                          </details>
                        `}
                  </li>
                `,
              )}
            </ul>
            ${notes.map((note) => html`<p class="message">${note}</p>`)}
            <div class="totals">
              <div class="totals-row">
                <span>Perkiraan biaya ${ready.length} gambar</span>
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
            </div>
            ${ready.length && !enough
              ? html`<p class="message message-error" role="alert">
                  Saldo tidak cukup. Kurangi jumlah panel atau isi kredit di Topview.
                </p>`
              : null}
            ${!ready.length
              ? html`<p class="message message-error" role="alert">
                  Tidak ada panel yang siap dikirim. Perbaiki catatan di atas dulu.
                </p>`
              : null}
          `
        : null}
    <//>
  `;
}

/** Konfirmasi hapus gambar; dipakai dialog Gambar (dari Scene) dan pulau gambar di Galeri. */
export function askDeleteImage(panelId, imageId) {
  openDialog({
    type: 'confirm',
    title: 'Hapus gambar ini?',
    body: 'Gambar dikeluarkan dari proyek. Berkasnya dipindah ke folder data/trash, jadi masih bisa diambil lagi secara manual.',
    confirmLabel: 'Hapus gambar',
    onConfirm: () => deleteImage(panelId, imageId),
  });
}

function ImageDialog({ panelId, imageId }) {
  const found = findPanel(panelId);
  const image = found?.panel.images.find((item) => item.id === imageId);

  // Gambar bisa hilang selagi dialog terbuka (dihapus dari tab lain).
  useEffect(() => {
    if (!image) closeDialog();
  }, [image]);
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
          <dl class="facts">
            <div class="fact">
              <dt>Model</dt>
              <dd>${image.modelName} · ${parametersLabel(image.parameters)}</dd>
            </div>
            <div class="fact">
              <dt>Dibuat</dt>
              <dd>${formatTime(image.createdAt)}</dd>
            </div>
            <div class="fact">
              <dt>Status</dt>
              <dd>${isActive ? 'Gambar aktif panel ini' : 'Versi lama, bukan gambar aktif'}</dd>
            </div>
          </dl>
          <details class="prompt-details">
            <summary><${Icon} name="file-text" />Lihat prompt yang dikirim</summary>
            <pre class="plan-prompt">${image.prompt}</pre>
          </details>
          <div class="button-row">
            ${isActive
              ? null
              : html`<button type="button" class="button" onClick=${makeActive}>
                  <${Icon} name="push-pin" />Jadikan gambar aktif
                </button>`}
            <a class="button" href=${projectHref('scene')} onClick=${openScene}><${Icon} name="film-slate" />Buka scene</a>
            <a class="button" href=${imageUrl(image)} target="_blank" rel="noopener">
              <${Icon} name="arrow-square-out" />Buka berkas asli
            </a>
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
    return html`<${ImageDialog} key=${dialog.imageId} panelId=${dialog.panelId} imageId=${dialog.imageId} />`;
  }
  if (dialog.type === 'claude-write') {
    return html`<${ClaudeWriteDialog} sceneId=${dialog.sceneId} showJob=${Boolean(dialog.showJob)} />`;
  }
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
