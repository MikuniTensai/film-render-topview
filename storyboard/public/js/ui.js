import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';

export function formatCredit(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'tidak diketahui';
  return Number(value).toLocaleString('id-ID', { maximumFractionDigits: 2 });
}

export function formatTime(iso) {
  return new Date(iso).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatClock(iso) {
  return new Date(iso).toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function pad2(number) {
  return String(number).padStart(2, '0');
}

export function parametersLabel(parameters) {
  return [parameters?.aspectRatio, parameters?.resolution, parameters?.quality].filter(Boolean).join(' · ');
}

/** Rasio "16:9" menjadi nilai CSS aspect-ratio. "auto" dan nilai aneh memakai 16/9. */
export function cssAspect(ratio) {
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ratio || '');
  return match ? `${match[1]} / ${match[2]}` : '16 / 9';
}

/**
 * Dialog modal di atas elemen <dialog>: Escape, jebakan fokus, dan
 * pengembalian fokus ke pemicu ditangani browser.
 */
export function Dialog({ title, onClose, wide = false, children, footer }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  // Klik pada latar gelap (elemen dialog itu sendiri) menutup dialog.
  const onBackdrop = (event) => {
    if (event.target === ref.current) onClose();
  };
  const onCancel = (event) => {
    event.preventDefault();
    onClose();
  };

  return html`
    <dialog
      ref=${ref}
      class=${wide ? 'dialog dialog-wide' : 'dialog'}
      aria-labelledby="dialog-title"
      onClick=${onBackdrop}
      onCancel=${onCancel}
    >
      <div class="dialog-head">
        <h2 id="dialog-title" class="section-title">${title}</h2>
        <button type="button" class="button button-quiet" onClick=${onClose}>Tutup</button>
      </div>
      <div class="dialog-body">${children}</div>
      ${footer ? html`<div class="dialog-foot">${footer}</div>` : null}
    </dialog>
  `;
}

/** Fokus awal di Batal (autofocus), supaya Enter atau Spasi yang terlanjur ditekan tidak menjalankan aksinya. */
export function ConfirmDialog({ title, body, confirmLabel, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return html`
    <${Dialog}
      title=${title}
      onClose=${onClose}
      footer=${html`
        <button type="button" class="button" autofocus onClick=${onClose}>Batal</button>
        <button type="button" class="button button-danger" disabled=${busy} onClick=${run}>
          ${busy ? 'Memproses…' : confirmLabel}
        </button>
      `}
    >
      <p class="prose">${body}</p>
      ${error ? html`<p class="message message-error" role="alert">${error}</p>` : null}
    <//>
  `;
}

/** Penghitung waktu berjalan sejak `since`, diperbarui tiap detik. */
export function Elapsed({ since }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  return html`<span class="numeric">${Math.floor(seconds / 60)}:${pad2(seconds % 60)}</span>`;
}
