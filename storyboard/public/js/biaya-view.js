import { html } from '/vendor/preact-htm.js';
import { ORDINARY_CREDIT, costLines, creditNotice, projectCost } from './biaya.js';
import { formatCredit } from './ui.js';

/** Peringatan kredit di dialog konfirmasi Generate gambar dan klip. */
export function CreditNotice({ items, total, balance }) {
  if (!items.length) return null;
  const [title, ...rest] = creditNotice(items, total, balance);
  return html`
    <div class="message" data-testid="credit-notice">
      <p class="message-title">${title}</p>
      ${rest.map((line) => html`<p>${line}</p>`)}
    </div>
  `;
}

/** Baris "Biaya" di detail gambar atau klip. */
export function CostFact({ cost }) {
  const lines = costLines(cost);
  return html`
    <div class="fact">
      <dt>Biaya</dt>
      <dd>
        ${lines.estimate}
        ${lines.actual ? html`<br />${lines.actual}` : null}
        ${lines.reason ? html`<br /><span class="meta">${lines.reason}</span>` : null}
      </dd>
    </div>
  `;
}

/** Total biaya proyek di Pengaturan, dihitung dari rekaman gambar dan klip. */
export function CostSection({ project }) {
  const sum = projectCost(project);
  return html`
    <section class="settings-section" aria-labelledby="set-cost">
      <h2 id="set-cost" class="label-caps">Biaya generate</h2>
      ${sum.orders
        ? html`
            <dl class="facts">
              <div class="fact">
                <dt>Perkiraan total</dt>
                <dd class="numeric">${formatCredit(sum.estimated)} kredit dari ${sum.estimatedCount} pesanan</dd>
              </div>
              <div class="fact">
                <dt>Potongan terkonfirmasi</dt>
                <dd class="numeric">${formatCredit(sum.confirmed)} kredit dari ${sum.confirmedCount} pesanan</dd>
              </div>
              <div class="fact">
                <dt>Belum terkonfirmasi</dt>
                <dd class="numeric">${sum.unconfirmedCount} pesanan</dd>
              </div>
              ${sum.unrecordedCount
                ? html`<div class="fact">
                    <dt>Tidak tercatat</dt>
                    <dd class="numeric">${sum.unrecordedCount} pesanan dibuat sebelum pencatatan</dd>
                  </div>`
                : null}
              ${sum.codexCount
                ? html`<div class="fact">
                    <dt>Dari Codex</dt>
                    <dd class="numeric">${sum.codexCount} gambar, memakai jatah Codex, tanpa kredit</dd>
                  </div>`
                : null}
            </dl>
          `
        : html`<p class="meta">Belum ada gambar atau klip di proyek ini.</p>`}
      <p class="field-hint">${ORDINARY_CREDIT} Potongan nyata dibaca dari log kredit Topview setelah pesanan selesai.</p>
    </section>
  `;
}
