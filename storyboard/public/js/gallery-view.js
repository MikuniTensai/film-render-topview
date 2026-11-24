import { html, useState } from '/vendor/preact-htm.js';
import { allImages, imageUrl, openDialog, projectHref, useStore } from './store.js';
import { formatTime, parametersLabel } from './ui.js';

export function GalleryView() {
  useStore();
  const [activeOnly, setActiveOnly] = useState(false);
  const everything = allImages();
  const shown = activeOnly ? everything.filter(({ panel, image }) => panel.activeImageId === image.id) : everything;

  return html`
    <div class="view">
      <div class="view-head">
        <div>
          <h1 class="page-title">Galeri</h1>
          <p class="meta numeric">
            ${everything.length
              ? `${shown.length} dari ${everything.length} gambar, urut sesuai scene.`
              : 'Semua gambar hasil generate terkumpul di sini.'}
          </p>
        </div>
        ${everything.length
          ? html`
              <label class="checkbox">
                <input type="checkbox" checked=${activeOnly} onChange=${(event) => setActiveOnly(event.target.checked)} />
                Hanya gambar aktif tiap panel
              </label>
            `
          : null}
      </div>

      ${everything.length
        ? html`
            <ul class="gallery">
              ${shown.map(
                ({ scene, panel, image }) => html`
                  <li class="gallery-item" key=${image.id}>
                    <button
                      type="button"
                      class="gallery-open"
                      onClick=${() => openDialog({ type: 'image', panelId: panel.id, imageId: image.id })}
                    >
                      <img
                        src=${imageUrl(image)}
                        alt=${`Gambar panel ${panel.title}, scene ${scene.title}. Buka ukuran penuh.`}
                        loading="lazy"
                      />
                    </button>
                    <div class="gallery-caption">
                      <strong>${scene.title} / ${panel.title}</strong>
                      <span class="slate numeric">
                        ${image.modelName} · ${parametersLabel(image.parameters)} · ${formatTime(image.createdAt)}
                      </span>
                    </div>
                  </li>
                `,
              )}
            </ul>
          `
        : html`
            <div class="empty">
              <p class="prose">
                Belum ada gambar. Buka tab Scene, pilih panel, lalu tekan Generate gambar. Hasilnya otomatis
                tersimpan di komputer ini dan muncul di halaman ini.
              </p>
              <a class="button" href=${projectHref('scene')}>Buka tab Scene</a>
            </div>
          `}
    </div>
  `;
}
