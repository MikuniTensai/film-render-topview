// Lirik lagu proyek MV: sidik, draf dari lirik scene, teks terkirim, dan kecocokan audio acuan
// (docs/kontrak-musik.md bagian 4 dan 6), serta waktu bagian dan lirik turunan scene (bagian 9). Murni: tanpa berkas dan
// tanpa jaringan.
import crypto from 'node:crypto';

export const ALL_SINGERS = 'semua';

/** Sidik isi lirik: label bagian dan teks baris berurutan. Penyanyi tidak ikut, null bila lirik kosong. */
export function lyricsFingerprint(sections) {
  if (!sections.length) return null;
  const content = JSON.stringify(sections.map((section) => [section.label, section.lines.map((line) => line.text)]));
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

/** Draf lirik lagu dari lirik scene: satu bagian per scene berlirik (RENCANA-MUSIK R5 butir 1). Scene tidak diubah. */
export function sectionsFromScenes(scenes) {
  return scenes
    .filter((scene) => (scene.lyrics || '').trim())
    .map((scene) => ({
      // Kurung siku di judul scene akan merusak penanda [label] di lirik terkirim.
      label: (scene.title || '').replace(/[\[\]\r\n]+/g, ' ').trim(),
      singers: [],
      voiceAssetId: null,
      fromSceneId: scene.id,
      lines: scene.lyrics
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((text) => ({ text, singers: null })),
    }));
}

/**
 * Draf lirik dari Claude ke bentuk badan PUT music/lyrics (kontrak bagian 4.6). Bagian draf dipasangkan ke bagian
 * tersimpan lewat `sectionId`, lalu `sceneId`, lalu label yang sama; pasangannya memberi id dan suara acuan, supaya waktu
 * bagian, rentang, dan bar tetap menempel. Tiap bagian tersimpan dipasangkan paling banyak sekali, dan `sectionId` yang
 * tidak ada di lirik tersimpan diabaikan. Label dan teks dirapikan seperti sectionsFromScenes; aturan lain tetap dicek
 * PUT saat Ay memakai draf.
 */
export function sectionsFromClaude(drafted, current) {
  const used = new Set();
  const singers = (ids) => (ids.includes(ALL_SINGERS) ? [ALL_SINGERS] : [...new Set(ids)]);
  const cleanLabel = (label) => label.replace(/[\[\]\s]+/g, ' ').trim();
  const free = (test) => current.find((section) => !used.has(section.id) && test(section));
  // sectionId dipasangkan dulu untuk seluruh draf, supaya bagian baru di depan tidak merebut pasangan lewat scene.
  const byId = drafted.map((item) => {
    const match = item.sectionId ? free((section) => section.id === item.sectionId) : null;
    if (match) used.add(match.id);
    return match;
  });
  return drafted.map((item, index) => {
    const fromSceneId = item.sceneId || null;
    const label = cleanLabel(item.label);
    const match =
      byId[index] ||
      (fromSceneId && free((section) => section.fromSceneId === fromSceneId)) ||
      (label && free((section) => section.label === label)) ||
      null;
    if (match) used.add(match.id);
    return {
      ...(match ? { id: match.id } : {}),
      label: label || match?.label || `Bagian ${index + 1}`,
      singers: singers(item.singers),
      voiceAssetId: match?.voiceAssetId ?? null,
      fromSceneId,
      lines: item.lines.map((line) => ({
        text: line.text.replace(/\s*[\r\n]+\s*/g, ' ').trim(),
        singers: line.singers.length ? singers(line.singers) : null,
      })),
    };
  });
}

/**
 * Teks lirik yang dikirim ke model musik (kontrak 4.4). Penanda bagian selalu ada; deskripsi suara hanya
 * bila `singerMarkers`. Nama karakter tidak pernah ditulis, karena bisa ikut dinyanyikan.
 */
export function compileLyrics(sections, assets, { singerMarkers = false } = {}) {
  const voiceOf = (assetId) => {
    const asset = assets.find((item) => item.id === assetId && item.kind === 'character');
    return (asset?.voice?.description || '').replace(/[\[\]\r\n]+/g, ' ').trim();
  };
  return sections
    .map((section) => {
      const sources = section.voiceAssetId ? [section.voiceAssetId] : section.singers;
      const voices = singerMarkers ? [...new Set(sources.map(voiceOf).filter(Boolean))] : [];
      const tag = voices.length ? `[${section.label}: ${voices.join('; ')}]` : `[${section.label}]`;
      return [tag, ...section.lines.map((line) => line.text)].join('\n');
    })
    .join('\n\n');
}

/**
 * Rentang tiap bagian di satu versi lagu. Bagian dari scene (`fromSceneId`) memakai rentang scene itu di `ranges`, tanpa
 * menandai waktu bagian terpisah (diputus Ay no. 35). Bagian lain: mulai dari `sectionTimes`, selesai = mulai bagian
 * berikutnya, atau akhir lagu untuk bagian terakhir. Bagian tanpa waktu, atau yang bagian berikutnya belum punya waktu,
 * tidak punya rentang: ditandai, tidak ditebak.
 */
export function sectionSpans(sections, sectionTimes, durationMs, ranges = {}) {
  const sceneRange = (section) => (section.fromSceneId && ranges[section.fromSceneId]) || null;
  const startOf = (section) => sceneRange(section)?.startMs ?? sectionTimes[section.id] ?? null;
  return sections.map((section, index) => {
    const range = sceneRange(section);
    if (range) return { section, startMs: range.startMs, endMs: range.endMs };
    const startMs = sectionTimes[section.id] ?? null;
    const next = sections[index + 1];
    const endMs = next ? startOf(next) : durationMs;
    return { section, startMs, endMs: startMs !== null && endMs > startMs ? endMs : null };
  });
}

/** Label bagian yang belum punya rentang di versi lagu ini. */
export function untimedLabels(spans) {
  return spans.filter((span) => span.startMs === null || span.endMs === null).map((span) => span.section.label);
}

/**
 * Lirik dan penyanyi turunan untuk satu rentang scene (MU6 butir 2 dan 3). Baris dibagi rata di dalam bagiannya hanya
 * untuk tampilan (`estimated`), karena waktu per baris tidak dicatat. `characterIds` dipakai mengurai "semua".
 */
export function deriveRange(spans, range, characterIds) {
  const lines = [];
  const partialSections = [];
  const singers = new Set();
  for (const { section, startMs, endMs } of spans) {
    if (startMs === null || endMs === null || startMs >= range.endMs || endMs <= range.startMs) continue;
    if (startMs < range.startMs || endMs > range.endMs) {
      partialSections.push({ sectionId: section.id, label: section.label, startMs, endMs });
    }
    const step = (endMs - startMs) / Math.max(section.lines.length, 1);
    section.lines.forEach((line, index) => {
      const lineStart = Math.round(startMs + step * index);
      const lineEnd = Math.round(startMs + step * (index + 1));
      if (lineStart >= range.endMs || lineEnd <= range.startMs) return;
      const lineSingers = line.singers ?? section.singers;
      for (const id of lineSingers) for (const singer of id === ALL_SINGERS ? characterIds : [id]) singers.add(singer);
      lines.push({ sectionId: section.id, id: line.id, text: line.text, singers: lineSingers, startMs: lineStart, endMs: lineEnd, estimated: true });
    });
  }
  return { lines, singers: characterIds.filter((id) => singers.has(id)), partialSections };
}

const angka = (value) => value.toLocaleString('id-ID');

/** Masalah satu berkas audio terhadap batas audio acuan satu model (`limits.audio` dari konfigurasi Topview). */
export function audioFit(audio, model) {
  const limits = model.limits.audio;
  if (!limits) return [`${model.displayName} tidak menyebut batas audio acuan.`];
  const problems = [];
  const extension = audio.file.split('.').pop();
  if (limits.extensions.length && !limits.extensions.includes(extension)) {
    problems.push(`Format .${extension} tidak diterima ${model.displayName} (yang diterima: ${limits.extensions.join(', ')}).`);
  }
  if (limits.minDurationSec !== null && audio.durationSec < limits.minDurationSec) {
    problems.push(`Terlalu pendek untuk ${model.displayName}: ${angka(audio.durationSec)} detik, paling sedikit ${angka(limits.minDurationSec)} detik.`);
  }
  if (limits.maxDurationSec !== null && audio.durationSec > limits.maxDurationSec) {
    problems.push(`Terlalu panjang untuk ${model.displayName}: ${angka(audio.durationSec)} detik, paling lama ${angka(limits.maxDurationSec)} detik.`);
  }
  if (limits.maxBytes !== null && audio.bytes > limits.maxBytes) {
    problems.push(`Terlalu besar untuk ${model.displayName}: ${angka(audio.bytes)} byte, paling besar ${angka(limits.maxBytes)} byte.`);
  }
  return problems;
}
