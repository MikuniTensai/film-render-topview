// Proyek berbentuk data Ay 26 Nov untuk susun scene dari lirik (RENCANA-SCENE-LAGU 1.3): 2 scene bergambar (Intro 11
// versi, Verse 1 2 versi) yang bertaut ke bagiannya, 12 bagian lirik, 10 tanpa scene, tempo 145. Buatan tes dari template.
import { ayLikeV9 } from './tandai-proyek.mjs';

const AT = '2026-11-26T03:00:00.000Z';

export function ayArrangeV9(id) {
  const project = ayLikeV9(id);
  const scenes = project.scenes.filter((scene) => ['Intro', 'Verse 1'].includes(scene.title)).map((scene) => structuredClone(scene));
  const verse = scenes[1].panels[0];
  verse.images = ['img_000000000801', 'img_000000000802'].map((imageId) => ({
    id: imageId,
    file: `${imageId}.png`,
    model: 'codex',
    modelName: 'Codex',
    canvasId: null,
    nodeId: null,
    cost: { quota: 'codex', estimate: null, actual: null },
    createdAt: AT,
  }));
  verse.activeImageId = verse.images[1].id;
  const sections = project.music.lyrics.sections.map((section) => ({ ...section, fromSceneId: null }));
  for (const scene of scenes) {
    const section = sections.find((item) => item.label === scene.title);
    section.fromSceneId = scene.id;
    scene.lyrics = section.lines.map((line) => line.text).join('\n');
  }
  return {
    ...project,
    scenes,
    music: { ...project.music, lyrics: { ...project.music.lyrics, sections }, timing: { tempo: 145, bars: {} } },
  };
}

/** Id versi gambar per scene, untuk membandingkan sebelum dan sesudah. */
export const imageIds = (scene) => scene.panels.flatMap((panel) => panel.images.map((image) => image.id));
