// Lirik lagu proyek MV: sidik, draf dari lirik scene, teks terkirim, dan kecocokan audio acuan
// (docs/kontrak-musik.md bagian 4 dan 6). Murni: tanpa berkas dan tanpa jaringan.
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
