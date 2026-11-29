// Bagian "Kemiripan wajah" satu gambar panel (docs/kontrak-kemiripan-wajah.md bagian 8): tampil di tab Scene, pulau
// gambar Galeri, dan dialog Gambar. Aturan teksnya di kemiripan.js.
import { html } from '/vendor/preact-htm.js';
import { attempt, measureSimilarity, useStore } from './store.js';
import { SIMILARITY_NOTE, similarityCharacterIds, similarityFailure, similarityRow } from './kemiripan.js';

// Ringkasan lembar memakai frame terlemah di antara yang terukur. Frame yang tidak terukur ikut disebut, supaya
// "Mirip" di ringkasan tidak terbaca sebagai "semua frame sudah dicek".
function unmeasuredFrames(item, frames) {
  if (!frames || item.status === 'tidak-terukur') return '';
  const own = frames.flatMap((frame) => frame.characters.filter((entry) => entry.assetId === item.assetId));
  const missing = own.filter((entry) => entry.status === 'tidak-terukur').length;
  return missing ? `. Tidak terukur di ${missing} dari ${own.length} frame.` : '';
}

function Rows({ items, assets, frames }) {
  return html`
    <ul class="kemiripan-daftar">
      ${items.map((item) => {
        const row = similarityRow(item, assets);
        return html`
          <li key=${row.key} data-status=${row.status}>
            <span class="kemiripan-nama">${row.name}</span>
            <span class="kemiripan-nilai numeric"><strong>${row.label}</strong>${row.value ? `, ${row.value}` : ''}</span>
            <span class="meta numeric">${row.detail}${unmeasuredFrames(item, frames)}</span>
          </li>
        `;
      })}
    </ul>
  `;
}

/** Tidak menggambar apa pun untuk gambar yang tidak diukur (panel tanpa Karakter berdetail wajah). */
export function Similarity({ panel, image }) {
  const { project, similarityRunning } = useStore();
  if (!image) return null;
  const record = image.similarity || null;
  const running = similarityRunning.includes(image.id);
  if (!record && !running && !similarityCharacterIds(project, panel, image).length) return null;
  const done = record?.status === 'done';
  // Catatan "persen ini perkiraan" hanya bila ada persen yang tampil.
  const hasPercent = done && [record.characters, ...(record.frames || []).map((frame) => frame.characters)].flat().some((item) => item.percent !== undefined);
  return html`
    <section class="kemiripan" aria-label="Kemiripan wajah dengan detail wajah Karakter" data-testid="kemiripan">
      <h3 class="label-caps">Kemiripan wajah</h3>
      ${done ? html`<${Rows} items=${record.characters} assets=${project.assets} frames=${record.frames} />` : null}
      ${hasPercent ? html`<p class="meta">${SIMILARITY_NOTE}</p>` : null}
      ${done && record.frames
        ? html`<details class="prompt-details">
            <summary>Lihat per frame</summary>
            <ul class="kemiripan-frame">
              ${record.frames.map(
                (frame) => html`<li key=${frame.frame}>
                  <span class="slate">Frame ${frame.frame}</span>
                  <${Rows} items=${frame.characters} assets=${project.assets} />
                </li>`,
              )}
            </ul>
          </details>`
        : null}
      ${record?.status === 'failed' && !running ? html`<p class="message message-error" role="alert">${similarityFailure(record)}</p>` : null}
      ${!record && !running ? html`<p class="meta">Belum diukur.</p>` : null}
      ${running ? html`<p class="meta" role="status">Mengukur kemiripan wajah…</p>` : null}
      <div class="button-row">
        <button type="button" class=${done ? 'button button-quiet' : 'button'} disabled=${running} onClick=${() => attempt(() => measureSimilarity(panel.id, image.id))}>
          ${record ? 'Ukur ulang' : 'Ukur kemiripan wajah'}
        </button>
      </div>
    </section>
  `;
}
