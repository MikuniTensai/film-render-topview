// Proyek "Great To Grow" versi 6 berbentuk seperti data Ay 25 Nov 2026: 12 scene berlirik (template ditambah
// Pre-Chorus 2 dan Chorus 2 sesudah Verse 2, keputusan no. 30), 5 Karakter dan 1 Style, gambar panel, klip bervideo.
// Isinya buatan tes dari template, bukan salinan data asli.
import fs from 'node:fs';
import { buildGreatToGrowContent } from '../../server/seed.mjs';

export const MEMBERS = ['Afris', 'Vinka', 'lila', 'Fara', 'Kay'];
const AT = '2026-11-25T03:00:00.000Z';

export function greatToGrowV6(id) {
  let count = 0;
  const newId = (prefix) => `${prefix}_${String(++count).padStart(12, '0')}`;
  const content = buildGreatToGrowContent(newId);
  const scenes = content.scenes.map((scene) => ({
    ...scene,
    concept: '',
    draft: null,
    clips: [],
    panels: scene.panels.map((panel) => ({ ...panel, assetIds: [], model: null })),
  }));
  const second = (title) => ({ ...scenes.find((scene) => scene.title === title), id: newId('sc'), title: `${title} 2`, panels: [], clips: [] });
  scenes.splice(scenes.findIndex((scene) => scene.title === 'Verse 2') + 1, 0, second('Pre-Chorus'), second('Chorus'));

  const assets = MEMBERS.map((name, index) => {
    const image = newId('ai');
    const face = newId('ai');
    return {
      id: newId('as'),
      kind: 'character',
      name,
      description: `${name}, member ${index + 1}.`,
      prompt: '',
      images: [{ id: image, file: `${image}.png`, mime: 'image/png', bytes: 3, source: 'upload', from: null, originalName: `${name}.png`, createdAt: AT }],
      activeImageId: image,
      faceImages: [{ id: face, file: `${face}.jpg`, mime: 'image/jpeg', bytes: 3, originalName: `${name}_Face_MultiAngle_3in1.jpg`, createdAt: AT }],
      job: null,
      draft: null,
      topview: { canvas_a: { nodeId: `node_asset_${index + 1}`, shortCode: `chr_${index + 1}`, consistencyStatus: 'projected', primaryImageId: image, faceNodes: { [face]: `node_media_${index + 1}` }, syncedAt: AT } },
      createdAt: AT,
      updatedAt: AT,
    };
  });
  assets.push({ id: newId('as'), kind: 'style', name: 'Gaya MV', description: 'Pearl-white soundstage.', prompt: '', images: [], activeImageId: null, faceImages: [], job: null, draft: null, topview: {}, createdAt: AT, updatedAt: AT });

  const chorus = scenes.find((scene) => scene.title === 'Chorus');
  const panel = chorus.panels[0];
  const image = newId('img');
  panel.images = [{ id: image, file: `${image}.png`, nodeId: 'node_gen_1', canvasId: 'canvas_a', taskId: 'task_1', model: 'seedream-5.5', createdAt: AT }];
  panel.activeImageId = image;
  panel.assetIds = assets.slice(0, 5).map((asset) => asset.id);
  panel.prompt = `@{${assets[0].id}} memimpin. ${panel.prompt}`;
  const video = newId('vid');
  chorus.clips = [
    {
      id: newId('vc'),
      title: 'Klip 01',
      mode: 'image_to_video',
      purpose: 'produksi',
      model: null,
      prompt: 'Kamera naik perlahan.',
      startFrame: { panelId: panel.id, imageId: image },
      endFrame: null,
      references: [],
      params: { duration: 5, resolution: 480 },
      videos: [{ id: video, file: `${video}.mp4`, mime: 'video/mp4', bytes: 3, durationSec: 5, canvasId: 'canvas_a', nodeId: 'node_gen_2', taskId: 'task_2', model: 'seedance-2.5', createdAt: AT }],
      activeVideoId: video,
      job: null,
    },
    { id: newId('vc'), title: 'Klip 02', mode: 'video_edit', purpose: 'uji-lipsync', model: null, prompt: 'x', startFrame: null, endFrame: null, references: [{ role: 'reference_audio', canvasId: 'canvas_a', nodeId: 'node_audio_1', title: 'potongan' }], params: {}, videos: [], activeVideoId: null, job: { status: 'failed', stage: 'submit', error: 'Please subscribe to generate.' } },
  ];

  return {
    id,
    version: 6,
    title: 'Great To Grow',
    createdAt: AT,
    updatedAt: AT,
    brief: { videoType: 'mv', videoTypeLabel: '', source: '', story: '', sceneCount: null, createdAt: AT },
    settings: { canvasId: 'canvas_a', canvasName: 'A', model: 'gpt-image-2', aspectRatio: '16:9', resolution: '1K', quality: 'medium', stylePrompt: content.stylePrompt, songDurationSec: null, videoModel: null },
    scenes,
    assets,
  };
}

/**
 * Versi 7 berbentuk data Ay malam 25 Nov (RENCANA-BUSANA "Keadaan saat dicek"): lirik musik 12 bagian 67 baris, aset
 * Gaya bergambar JPEG (jesika), panel Intro model codex menyebut 5 member dengan 11 gambar.
 */
export function greatToGrowV7(id) {
  const project = greatToGrowV6(id);
  let count = 900;
  const newId = (prefix) => `${prefix}_${String(++count).padStart(12, '0')}`;
  const members = project.assets.filter((asset) => asset.kind === 'character');
  const style = project.assets.find((asset) => asset.kind === 'style');
  const styleImage = newId('ai');
  Object.assign(style, {
    description: 'baju yang dikenakan masing-masing member seperti ini, buat agar lebih tertutup namun masih 1 konsep',
    images: [{ id: styleImage, file: `${styleImage}.jpg`, mime: 'image/jpeg', bytes: 3, source: 'upload', from: null, originalName: 'jesika.jpg', createdAt: AT }],
    activeImageId: styleImage,
  });
  const intro = project.scenes.find((scene) => scene.title === 'Intro').panels[0];
  intro.model = 'codex';
  intro.prompt = `Lima member berjalan: ${members.map((asset) => `@{${asset.id}}`).join(', ')}.`;
  intro.assetIds = members.map((asset) => asset.id);
  intro.images = Array.from({ length: 11 }, () => {
    const image = newId('img');
    return { id: image, file: `${image}.png`, model: 'codex', modelName: 'Codex', canvasId: null, nodeId: null, cost: { quota: 'codex', estimate: null, actual: null }, createdAt: AT };
  });
  intro.activeImageId = intro.images.at(-1).id;
  const text = fs.readFileSync(new URL('./lirik-gtg.txt', import.meta.url), 'utf8');
  const sections = text.split(/\n(?=\[)/).map((block) => {
    const [label, ...lines] = block.trim().split('\n');
    return {
      id: newId('ls'),
      label: label.slice(1, -1),
      singers: [members[0].id],
      voiceAssetId: null,
      fromSceneId: null,
      lines: lines.filter((line) => line.trim()).map((line) => ({ id: newId('ll'), text: line.trim(), singers: null })),
    };
  });
  return {
    ...project,
    version: 7,
    scenes: project.scenes.map((scene) => ({ ...scene, lipSync: {}, clips: scene.clips.map((clip) => ({ ...clip, lipSync: null })) })),
    assets: project.assets.map((asset) => ({ ...asset, voice: null })),
    music: {
      lyrics: { sections, lockedAt: null, sha: 'sha-uji' },
      draft: { model: null, styles: '', instrumental: false, enhancePrompt: false, singerMarkers: true, reference: null },
      references: [],
      tracks: [],
      activeTrackId: null,
      job: null,
    },
  };
}

/** Berkas yang dirujuk proyek di atas, relatif ke folder proyek. Isinya tiga byte, cukup untuk cek "tidak tersentuh". */
export function greatToGrowFiles(project) {
  const panels = project.scenes.flatMap((scene) => scene.panels);
  return [
    ...panels.flatMap((panel) => panel.images.map((image) => `images/${image.file}`)),
    ...project.assets.flatMap((asset) => [...asset.images, ...asset.faceImages].map((image) => `assets/${image.file}`)),
    ...project.scenes.flatMap((scene) => scene.clips.flatMap((clip) => clip.videos.map((video) => `videos/${video.file}`))),
  ];
}
