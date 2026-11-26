// Rencana "Susun scene dari lirik" (docs/kontrak-scene-lagu.md bagian 2). Murni: tanpa berkas, tanpa jaringan, tidak
// mengubah masukan. Penerapan dan urungkan ada di scene-lagu-routes.mjs.
import crypto from 'node:crypto';

export const SCENE_LYRICS_MAX = 4000; // SCENE_LIMITS.lyrics di store.mjs
const DEFAULT_TITLE = 'Scene baru'; // judul addScene

const lineList = (text) => (text || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
export const sectionLyrics = (section) => section.lines.map((line) => line.text.trim()).filter(Boolean).join('\n');
const blank = (text) => !(text || '').trim();

/** Scene berisi pekerjaan Ay selain judul dan lirik: gambar, klip, job, draf, prompt panel, konsep, catatan, gaya. */
export function hasWork(scene) {
  return Boolean(
    scene.panels.some((panel) => panel.images.length || panel.job || !blank(panel.prompt)) ||
      (scene.clips || []).length ||
      scene.draft ||
      !blank(scene.concept) ||
      !blank(scene.note) ||
      !blank(scene.styleOverride),
  );
}

const isEmpty = (scene) => !hasWork(scene) && blank(scene.lyrics);

/**
 * Baris per scene dalam urutan akhir. `busy(scene)`: scene punya job gambar atau klip aktif; isinya tidak diubah.
 * Scene tanpa bagian ikut scene bertaut yang tadinya tepat di atasnya (scene di atas tautan pertama tetap paling atas).
 */
export function planArrangement(scenes, sections, busy = () => false) {
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  const sceneOf = new Map(); // id bagian -> scene bertaut
  const sectionOf = new Map(); // id scene -> bagian
  for (const section of sections) {
    const scene = byId.get(section.fromSceneId);
    if (scene && !sectionOf.has(scene.id)) {
      sceneOf.set(section.id, scene);
      sectionOf.set(scene.id, section);
    }
  }

  const head = [];
  const followers = new Map(); // id scene bertaut -> scene tanpa bagian di bawahnya
  let anchor = null;
  for (const scene of scenes) {
    if (sectionOf.has(scene.id)) {
      anchor = scene.id;
      followers.set(anchor, []);
    } else if (anchor) followers.get(anchor).push(scene);
    else head.push(scene);
  }

  const rows = [];
  const existing = (scene, section) => {
    const fromIndex = scenes.indexOf(scene);
    const row = {
      action: 'keep',
      sceneId: scene.id,
      sectionId: section?.id ?? null,
      label: section?.label ?? null,
      title: scene.title,
      fromIndex,
      toIndex: rows.length,
      moved: fromIndex !== rows.length,
      titleChange: null,
      lyricsChange: null,
      lyricsTooLong: false,
      images: scene.panels.reduce((sum, panel) => sum + panel.images.length, 0),
      clips: (scene.clips || []).length,
      offerDelete: false,
    };
    if (!section) {
      row.action = 'orphan';
      row.offerDelete = isEmpty(scene) && !busy(scene);
    } else {
      const wanted = sectionLyrics(section);
      const titleChange = blank(scene.title) || scene.title.trim() === DEFAULT_TITLE ? { from: scene.title, to: section.label } : null;
      const lyricsDiffer = lineList(scene.lyrics).join('\n') !== wanted;
      row.lyricsTooLong = lyricsDiffer && wanted.length > SCENE_LYRICS_MAX;
      const lyricsChange = lyricsDiffer && !row.lyricsTooLong ? { from: scene.lyrics, to: wanted } : null;
      if (titleChange || lyricsChange) {
        if (busy(scene)) row.action = 'busy';
        else Object.assign(row, { action: 'update', titleChange, lyricsChange, title: titleChange?.to ?? scene.title });
      } else if (row.moved) row.action = 'move';
    }
    rows.push(row);
  };

  for (const scene of head) existing(scene, null);
  for (const section of sections) {
    const scene = sceneOf.get(section.id);
    if (scene) {
      existing(scene, section);
      for (const follower of followers.get(scene.id)) existing(follower, null);
      continue;
    }
    const wanted = sectionLyrics(section);
    const lyricsTooLong = wanted.length > SCENE_LYRICS_MAX;
    rows.push({
      action: 'create',
      sceneId: null,
      sectionId: section.id,
      label: section.label,
      title: section.label,
      fromIndex: null,
      toIndex: rows.length,
      moved: false,
      titleChange: null,
      lyricsChange: lyricsTooLong || !wanted ? null : { from: '', to: wanted },
      lyricsTooLong,
      images: 0,
      clips: 0,
      offerDelete: false,
    });
  }
  // Scene tanpa bagian yang tidak bisa ditempelkan selalu tertampung di `head` atau `followers`, jadi tidak ada yang hilang.

  // Pindah karena scene baru disisipkan di atasnya tetap dihitung "move": urutan scene lama memang berubah.
  const changeCount = rows.filter((row) => ['create', 'update', 'move'].includes(row.action)).length;
  return { rows, changeCount, fingerprint: arrangementFingerprint(scenes, sections, busy) };
}

/** Sidik isi yang menentukan rencana (kontrak bagian 2). Pratinjau usang bila berbeda saat diterapkan. */
export function arrangementFingerprint(scenes, sections, busy = () => false) {
  const content = JSON.stringify([
    scenes.map((scene) => [scene.id, scene.title, scene.lyrics, busy(scene), isEmpty(scene)]),
    sections.map((section) => [section.id, section.label, section.fromSceneId, section.lines.map((line) => line.text)]),
  ]);
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}
