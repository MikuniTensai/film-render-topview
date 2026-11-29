// Tanpa impor browser supaya bisa diuji dengan node --test (pola selection.js).
// Aturan pilih model dan durasi sama dengan server/clip-plan.mjs; angka pastinya tetap dari pratinjau server.
import { DURATION_RULES, recommendDuration } from './durasi-klip.js';

/** Durasi yang bisa dipilih: bilangan bulat positif dari enum capabilities. */
export function durationOptions(task) {
  const raw = task?.enums?.duration;
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map(Number).filter((value) => Number.isInteger(value) && value > 0))].sort((a, b) => a - b);
}

/** Model yang akan dipakai klip: pilihan klip, default proyek (bila mendukung mode), preferred Topview, entri pertama. */
export function clipModel(models, clip, settings) {
  if (clip.model) return { entry: models.find((item) => item.model === clip.model && item.tasks[clip.mode]) || null, source: 'clip' };
  const withTask = models.filter((item) => item.tasks[clip.mode]);
  const project = settings.videoModel && withTask.find((item) => item.model === settings.videoModel);
  if (project) return { entry: project, source: 'project' };
  const preferred = withTask.find((item) => item.preferred?.[clip.mode]);
  if (preferred) return { entry: preferred, source: 'topview' };
  return { entry: withTask[0] || null, source: 'fallback' };
}

/** Durasi rencana klip dalam detik, atau null bila belum bisa ditentukan (daftar model belum terbaca). */
export function plannedSeconds(clip, models, settings, scene = null) {
  if (Number.isInteger(clip.params?.duration)) return clip.params.duration;
  const task = clipModel(models, clip, settings).entry?.tasks[clip.mode];
  const options = durationOptions(task);
  if (!options.length) return null;
  // Sama dengan resolveVideoParams di server: rekomendasi durasi, atau cadangan 5 detik dijepit ke pilihan model.
  const sound = typeof clip.params?.nativeAudio === 'boolean' ? clip.params.nativeAudio : clip.purpose === 'uji-lipsync';
  if (scene) return recommendDuration({ scene, clip, options, soundOn: sound && ('nativeAudio' in task.enums || 'nativeAudio' in task.defaults) }).seconds;
  return options.find((value) => value >= DURATION_RULES.fallback) ?? options[options.length - 1];
}

const activeVideo = (clip) => clip.videos.find((video) => video.id === clip.activeVideoId) || null;

/**
 * Ringkasan V5: klip produksi yang selesai dan yang belum, per scene dan total, dibanding panjang lagu.
 * Klip uji lip sync tidak dihitung. `estimates`: id klip -> kredit dari pratinjau terakhir; klip tanpa
 * angka dihitung jumlahnya, tidak dijumlah sebagai nol. Tidak memanggil Topview.
 * `song`: panjang lagu dalam detik (lagu aktif, musik.js songSeconds); bawaannya isian Pengaturan.
 */
export function summarizeDurations(project, models = [], estimates = {}, song = project.settings.songDurationSec ?? null) {
  const empty = () => ({ seconds: 0, count: 0, unknown: 0 });
  const add = (bucket, seconds) => {
    bucket.count += 1;
    if (seconds === null) bucket.unknown += 1;
    else bucket.seconds += seconds;
  };
  const total = { done: empty(), pending: empty(), credits: { sum: 0, known: 0, unknown: 0 } };
  const scenes = project.scenes.map((scene) => {
    const row = { sceneId: scene.id, done: empty(), pending: empty() };
    for (const clip of scene.clips || []) {
      if (clip.purpose !== 'produksi') continue;
      const video = activeVideo(clip);
      if (video) {
        const seconds = Number.isFinite(video.durationSec) ? video.durationSec : plannedSeconds(clip, models, project.settings, scene);
        add(row.done, seconds);
        add(total.done, seconds);
      } else {
        const seconds = plannedSeconds(clip, models, project.settings, scene);
        add(row.pending, seconds);
        add(total.pending, seconds);
        if (Number.isFinite(estimates[clip.id])) {
          total.credits.sum += estimates[clip.id];
          total.credits.known += 1;
        } else total.credits.unknown += 1;
      }
    }
    return row;
  });
  const planned = total.done.seconds + total.pending.seconds;
  return {
    scenes,
    total,
    planned,
    song,
    // Positif: klip masih kurang dari lagu; negatif: klip lebih panjang dari lagu.
    gap: song === null ? null : song - planned,
  };
}

/** "3:05" dari detik. */
export function formatSeconds(seconds) {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** "m:dd" atau detik polos menjadi detik; null bila kosong; NaN bila tidak terbaca. */
export function parseSongLength(text) {
  const value = text.trim();
  if (!value) return null;
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(value) || /^()(\d{1,4})$/.exec(value);
  if (!match) return NaN;
  return Number(match[1] || 0) * 60 + Number(match[2]);
}

/** Model `video_edit` yang akan dipakai klip ini menerima gambar acuan, jadi wajah aset bisa dikirim. */
export function editTakesFaces(models, clip, settings) {
  const entry = clipModel(models, { ...clip, mode: 'video_edit' }, settings).entry;
  return Boolean(entry?.tasks.video_edit?.roles.some((role) => role.role === 'reference_image' && role.max > 0));
}
