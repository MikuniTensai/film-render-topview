// Strip dan pilihan Galeri. Tanpa impor browser supaya bisa diuji dengan node --test.

import { panelTree } from './pohon.js';

/**
 * Satu slot per panel dalam urutan pohon scene. Scene berpanel banyak diberi nomor 05.1, 05.2, 05.3
 * supaya slotnya bisa dibedakan (BACA.md mockup ui4-tata-letak, penyimpangan 2); sub adegan menyambung
 * nomor induknya, mis. 05.2.1 (kontrak-sub-adegan.md bagian 7).
 */
export function stripSlots(scenes) {
  return scenes.flatMap((scene, sceneIndex) => {
    const num = String(sceneIndex + 1).padStart(2, '0');
    return panelTree(scene.panels).map(({ panel, code }) => ({
      scene,
      panel,
      num: scene.panels.length > 1 ? `${num}.${code.replace(/^0+(?=\d)/, '')}` : num,
    }));
  });
}

/**
 * Pilihan saat Galeri dibuka: panel pertama yang bergambar; bila belum ada, panel pertama yang gagal
 * (supaya alasan penolakan Topview langsung terlihat); bila tidak ada, panel pertama.
 */
export function defaultPanelId(scenes) {
  const panels = scenes.flatMap((scene) => scene.panels);
  const pick =
    panels.find((panel) => panel.images.length) ||
    panels.find((panel) => panel.job?.status === 'failed') ||
    panels[0];
  return pick ? pick.id : null;
}

/** Panel tetangga di strip. Melingkar, jadi tombol sebelumnya dan berikutnya tidak pernah mati di ujung. */
export function stepPanel(slots, panelId, delta) {
  if (!slots.length) return null;
  const index = slots.findIndex((slot) => slot.panel.id === panelId);
  if (index === -1) return slots[0].panel.id;
  return slots[(index + delta + slots.length) % slots.length].panel.id;
}
