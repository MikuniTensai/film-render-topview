// Tanpa impor browser supaya bisa diuji dengan node --test.

/**
 * Scene dan panel terpilih yang masih ada di proyek. Scene yang hilang diganti scene pertama,
 * panel yang hilang (atau milik scene lain) diganti panel pertama scene itu.
 */
export function resolveSelection(scenes, sceneId, panelId) {
  const scene = scenes.find((item) => item.id === sceneId) || scenes[0] || null;
  if (!scene) return { sceneId: null, panelId: null };
  const panel = scene.panels.find((item) => item.id === panelId) || scene.panels[0] || null;
  return { sceneId: scene.id, panelId: panel ? panel.id : null };
}
