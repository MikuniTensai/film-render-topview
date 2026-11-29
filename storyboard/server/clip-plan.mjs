// Fungsi murni untuk menyusun satu permintaan klip video (RENCANA-VIDEO V3, docs/kontrak-video.md
// bagian 4). Semua pilihan model, durasi, resolusi, rasio, dan role dibaca dari capabilities yang
// diberikan pemanggil; tidak ada daftar tetap di sini.

import { PROMPT_MAX } from './config.mjs';
import { DURATION_RULES, DURATION_WARNING_TEXT, durationWarning, recommendDuration } from '../public/js/durasi-klip.js';
import { MENTION_PATTERN, assetTexts, faceLockOn, localImageKind, panelOutfits, parseMentions, referenceInputs, renderMentions, shareFaces, sortAssets, videoFaceLockText } from './plan.mjs';

// Kalimat tempo klip (kontrak-video.md butir 15), selalu ada di prompt akhir sesudah prompt gerak.
export const TEMPO_TEXT = {
  normal: 'Pacing: real-time speed, natural human motion and natural speaking pace; no slow motion.',
  lambat: 'Deliberate slow motion.',
};

// Kalimat peran per input (reference-resolution.md: tiap input acuan punya kalimat peran di prompt).
const ROLE_SENTENCE = {
  start_frame: 'Start frame',
  end_frame: 'End frame',
  reference_image: 'Visual reference',
  reference_audio: 'Audio reference',
  reference_video: 'Video reference',
};
export const ROLE_LABEL = {
  start_frame: 'Frame awal',
  end_frame: 'Frame akhir',
  reference_image: 'Gambar acuan',
  reference_audio: 'Audio acuan',
  reference_video: 'Video acuan',
};
const roleLabel = (role) => ROLE_LABEL[role] || role;

/** Durasi keluaran yang boleh dipilih: bilangan bulat positif dari enum (nilai khusus seperti -1 dibuang). */
export function durationOptions(task) {
  const raw = task?.enums?.duration;
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map(Number).filter((value) => Number.isInteger(value) && value > 0))].sort((a, b) => a - b);
}

export const advertises = (task, key) => key in (task.enums || {}) || key in (task.defaults || {}) || (task.required || []).includes(key);

function rangeText(values) {
  const consecutive = values.every((value, index) => index === 0 || value === values[index - 1] + 1);
  return consecutive && values.length > 2 ? `${values[0]} sampai ${values[values.length - 1]} detik` : `${values.join(', ')} detik`;
}

/**
 * Model klip: pilihan klip, lalu default proyek, lalu `preferred` Topview untuk task itu, lalu entri
 * pertama yang punya task itu ("pilihan cadangan"). Pilihan klip yang hilang tidak pernah diganti.
 */
export function pickVideoModel(capabilities, mode, clip, settings) {
  const withTask = capabilities.models.filter((item) => item.tasks[mode]);
  if (clip.model) {
    const found = capabilities.models.find((item) => item.model === clip.model);
    if (!found) return { capability: null, source: 'clip', problem: `Model "${clip.model}" tidak ada di daftar Topview. Pilih model lain di klip ini.` };
    if (!found.tasks[mode]) return { capability: null, source: 'clip', problem: `${found.displayName} tidak mendukung mode klip ini. Pilih model lain atau mode lain.` };
    return { capability: found, source: 'clip' };
  }
  const notes = [];
  if (settings.videoModel) {
    const found = withTask.find((item) => item.model === settings.videoModel);
    if (found) return { capability: found, source: 'project', notes };
    notes.push(`Model video default proyek "${settings.videoModel}" tidak tersedia untuk mode ini, dipakai pilihan Topview.`);
  }
  const preferred = withTask.find((item) => item.preferred?.[mode]);
  if (preferred) return { capability: preferred, source: 'topview', notes };
  if (withTask.length) {
    notes.push(`Topview tidak menandai model bawaan untuk mode ini; dipakai ${withTask[0].displayName} sebagai pilihan cadangan.`);
    return { capability: withTask[0], source: 'fallback', notes };
  }
  return { capability: null, source: 'none', problem: 'Topview tidak menawarkan model untuk mode klip ini.' };
}

/** Parameter yang dikirim: hanya kunci yang diiklankan model (additionalProperties: false). */
export function resolveVideoParams(task, clip, settings, name, recommended = null) {
  const chosen = clip.params || {};
  const parameters = {};
  const notes = [];
  const problems = [];

  const durations = durationOptions(task);
  if (durations.length) {
    const has = chosen.duration !== undefined;
    if (has && !Number.isInteger(chosen.duration)) problems.push(`Durasi ${chosen.duration} detik bukan bilangan bulat.`);
    else if (has && !durations.includes(chosen.duration)) {
      problems.push(`Durasi ${chosen.duration} detik tidak tersedia di ${name}. Pilihan: ${rangeText(durations)}.`);
    } else if (has) parameters.duration = chosen.duration;
    else {
      // Bukan bawaan Topview (30 detik membuat beat tertarik panjang, laporan Ay 29 Nov 2026): rekomendasi durasi klip,
      // atau cadangan 5 detik dijepit ke pilihan model (kontrak-video.md butir 15).
      const fallback = durations.find((value) => value >= DURATION_RULES.fallback) ?? durations[durations.length - 1];
      parameters.duration = durations.includes(recommended) ? recommended : fallback;
      notes.push(`Klip ini belum memilih durasi; dipakai ${parameters.duration} detik (${durations.includes(recommended) ? 'rekomendasi' : 'durasi bawaan aplikasi'}).`);
    }
  } else if (chosen.duration !== undefined) {
    notes.push(`${name} tidak memberi pilihan durasi; durasi klip tidak dikirim.`);
  }

  const pickEnum = (key, label, fallback) => {
    const options = task.enums[key];
    const has = chosen[key] !== undefined;
    if (!Array.isArray(options)) {
      if (has) notes.push(`${label} tidak tersedia di ${name}, tidak dikirim.`);
      return;
    }
    const match = (value) => options.find((option) => String(option) === String(value));
    if (has) {
      const found = match(chosen[key]);
      if (found === undefined) problems.push(`${label} ${chosen[key]} tidak tersedia di ${name}. Pilihan: ${options.join(', ')}.`);
      else parameters[key] = found;
      return;
    }
    for (const candidate of [task.defaults[key], fallback]) {
      const found = match(candidate);
      if (found !== undefined) {
        parameters[key] = found;
        return;
      }
    }
    if (task.required.includes(key)) parameters[key] = options[0];
  };
  pickEnum('resolution', 'Resolusi');
  pickEnum('aspectRatio', 'Rasio', settings.aspectRatio);

  // KV2: suara bawaan mati untuk klip produksi, nyala untuk klip uji lip sync, kecuali Ay memilih lain di klip.
  if (advertises(task, 'nativeAudio')) {
    parameters.nativeAudio = typeof chosen.nativeAudio === 'boolean' ? chosen.nativeAudio : clip.purpose === 'uji-lipsync';
  } else if (chosen.nativeAudio === true) {
    notes.push(`${name} tidak punya suara bawaan; pilihan suara tidak dikirim.`);
  }

  if (chosen.draftMode === true) {
    const options = (task.enums.resolution || []).filter((value) => Number.isFinite(parseInt(value, 10)));
    if (!advertises(task, 'draftMode')) problems.push(`Mode draft tidak tersedia di ${name}.`);
    else if (!options.length) problems.push(`${name} tidak memberi daftar resolusi untuk mode draft.`);
    else {
      // Draft wajib dikirim bersama nilai resolusi terendah dari enum (referensi model plugin 1.0.6, bagian Draft mode).
      const lowest = options.reduce((low, value) => (parseInt(value, 10) < parseInt(low, 10) ? value : low));
      if (parameters.resolution !== undefined && String(parameters.resolution) !== String(lowest)) {
        notes.push(`Mode draft memakai resolusi ${lowest}.`);
      }
      parameters.draftMode = true;
      parameters.resolution = lowest;
    }
  }

  if (clip.mode === 'video_edit' && advertises(task, 'omniReferenceTaskType')) {
    const options = task.enums.omniReferenceTaskType;
    if (Array.isArray(options) && !options.includes('auto')) problems.push(`${name} tidak menawarkan mode acuan "auto".`);
    else parameters.omniReferenceTaskType = 'auto';
  }

  for (const key of task.required) {
    if (key in parameters) continue;
    if (task.defaults[key] !== undefined) parameters[key] = task.defaults[key];
    else problems.push(`${name} mewajibkan parameter yang belum didukung aplikasi: ${key}.`);
  }
  return { parameters, notes, problems };
}

function frameInput(project, scene, frame, role, nodes, problems, notes) {
  const label = roleLabel(role);
  const panel = scene.panels.find((item) => item.id === frame.panelId);
  const image = panel?.images.find((item) => item.id === frame.imageId);
  if (!image) {
    problems.push(`${label}: gambar panel tidak ada lagi. Pilih gambar lain.`);
    return null;
  }
  const where = `${label} "${panel.title || 'Tanpa judul'}"`;
  const onCanvas = image.nodeId && image.canvasId === project.settings.canvasId;
  if (image.storyboard) {
    // Lembar storyboard berisi beberapa frame dalam satu grid: sebagai frame video, video mulai atau berakhir di grid itu.
    const firstSub = (image.storyboard.panelIds || []).map((id) => scene.panels.find((item) => item.id === id)).find(Boolean);
    // Laporan Ay 29 Nov 2026 ("kenapa storyboardnya ikut di dalam video awal"): lembar sebagai frame awal/akhir menahan
    // klip; sebagai gambar acuan hanya peringatan.
    if (role === 'reference_image') {
      notes.push(`${where} adalah lembar storyboard ${image.storyboard.frames} frame; dikirim sebagai satu gambar acuan, dan grid-nya bisa muncul di video. Untuk adegan per sub, pakai "Buat klip per sub".`);
    } else {
      problems.push(
        `${where} adalah lembar storyboard ${image.storyboard.frames} frame, jadi video akan ${role === 'end_frame' ? 'berakhir' : 'mulai'} dari gambar grid itu. Pakai "Buat klip per sub" (satu klip per sub adegan), atau pilih gambar sub sebagai frame${firstSub ? `, misalnya "${firstSub.title || 'Tanpa judul'}"` : ''}.`,
      );
    }
  }
  // Frame yang tidak bisa dipakai langsung dari canvas diunggah dari berkas di PC ini saat klip dikirim (video.mjs),
  // bukan saat pratinjau, tanpa kredit; nodeId barunya disimpan, jadi tidak diunggah ulang. Tiga sebab: gambar dibuat di
  // PC ini (Codex, hasil tandai, lembar gabungan, potongan lembar), node-nya tidak terbaca lagi di canvas, atau gambar
  // dari canvas lain (canvas proyek diganti). Hanya gambar tanpa berkas lokal yang ditolak.
  const node = onCanvas ? nodes?.get(image.nodeId) : null;
  const usable = onCanvas && (!nodes || node);
  if (!usable) {
    const upload = () => ({ role, source: { kind: 'codex_upload', panelId: panel.id, imageId: image.id }, panelId: panel.id, imageId: image.id });
    const local = localImageKind(image);
    if (image.file) {
      if (onCanvas) notes.push(`${where} tidak terbaca lagi di canvas Topview (mungkin dihapus atau diarsipkan); gambarnya di PC ini diunggah ulang saat klip dikirim (tanpa kredit).`);
      else if (image.canvasId && image.canvasId !== project.settings.canvasId) notes.push(`${where} ada di canvas lain; gambarnya di PC ini diunggah ke canvas proyek saat klip dikirim (tanpa kredit).`);
      else notes.push(`${where} ${local || 'gambar'} diunggah ke canvas Topview saat klip dikirim (dibuat di PC ini, tanpa kredit).`);
      return upload();
    }
    problems.push(
      onCanvas
        ? `${where} sudah tidak ada di canvas Topview dan berkas gambarnya tidak ada di PC ini. Generate ulang panel itu, atau pilih gambar lain.`
        : `${where} tidak dibuat di canvas proyek ini dan berkas gambarnya tidak ada di PC ini, jadi Topview tidak bisa memakainya. Generate ulang panel itu di canvas proyek, atau pilih gambar lain.`,
    );
    return null;
  }
  return {
    role,
    source: { kind: 'canvas_node', nodeId: image.nodeId },
    ...(node?.shortCode ? { mention: { shortCode: node.shortCode } } : {}),
    panelId: panel.id,
    imageId: image.id,
  };
}

/**
 * Acuan wajah otomatis untuk Karakter panel frame (kontrak-video.md butir 10 dan 14): gambar wajah aset sebagai acuan
 * utama, kartu aset sebagai acuan busana, lalu detail wajah. Slot `reference_image` (`max`) diisi berurutan (putusan Ay
 * 29 Nov 2026, "wajah otomatis didahulukan"): acuan utama tiap karakter (yang disebut @ lebih dulu menang), lalu
 * `frames` gambar frame klip, lalu kartu busana, lalu detail wajah bergilir; sisanya (`left`) untuk acuan manual klip.
 * Hasil: { refs, inputs, frameRoom, left }.
 */
function faceReferences(project, characters, outfits, frames, max, name, notes, cardNodes = null) {
  const sorted = sortAssets(project, characters, project.settings.canvasId, outfits);
  // `cardNodes` (pratinjau dan kirim): node kartu dan detail wajah yang terbaca di canvas. Kartu aset yang node-nya
  // hilang tidak dikirim (Topview akan menolak input itu). Node wajah tidak dibuang walau tidak terbaca: node media
  // unggahan belum tentu muncul di detail node (laporan Ay 29 Nov 2026, kontrak-video.md butir 8).
  const present = (id) => !cardNodes || cardNodes.has(id);
  const cards = new Map(sorted.references.filter((ref) => present(ref.nodeId)).map((ref) => [ref.assetId, ref]));
  const canvasId = project.settings.canvasId;
  // Wajah aset sebagai acuan utama (permintaan Ay 29 Nov 2026, "wajahnya tetap ikuti aturan wajah yang ada di asset"),
  // tidak bergantung pada kartu: gambar wajah pertama menjadi acuan bermention. shortCode-nya dari detail node atau
  // `faceCodes`; bila belum diketahui, wajah diunggah dari PC ini saat klip dikirim (`face_upload`, video.mjs). Kartu
  // aset hanya acuan busana. Karakter tanpa gambar wajah tetap memakai kartu sebagai acuan utama (aturan lama).
  const entries = characters.assetIds.flatMap((id) => {
    const asset = project.assets.find((item) => item.id === id);
    const card = cards.get(id) || null;
    const face = (asset?.faceImages || [])[0];
    if (!face) return card ? [{ ...card, primary: 'card', card: null, faceNodeIds: card.faceNodeIds.filter(Boolean) }] : [];
    const mapping = asset.topview?.[canvasId] || {};
    const node = mapping.faceNodes?.[face.id];
    const code = (node && (cardNodes?.get(node)?.shortCode || mapping.faceCodes?.[node])) || null;
    // Node yang diunggah aplikasi tetapi Topview tidak memberi shortCode-nya (faceCodes bernilai null): dipakai tanpa
    // mention, tidak diunggah ulang tiap kiriman (BUG-W1). Node lama tanpa catatan apa pun tetap diunggah sekali.
    const noCode = Boolean(node && !code && mapping.faceCodes && Object.hasOwn(mapping.faceCodes, node));
    const details = asset.faceImages.slice(1).map((item) => mapping.faceNodes?.[item.id]).filter(Boolean);
    return [{ assetId: id, name: asset.name, primary: 'face', faceId: face.id, faceNodeId: code || noCode ? node : null, shortCode: code, noCode, cardRef: card, faceNodeIds: details }];
  });
  const issueNote = (assetId) => [...sorted.issues, ...sorted.textOnly].find((issue) => issue.assetId === assetId);
  for (const entry of entries.filter((item) => item.primary === 'face' && !item.cardRef)) {
    const issue = issueNote(entry.assetId);
    const why = issue
      ? `belum bisa dipakai (${issue.reason})`
      : sorted.references.some((ref) => ref.assetId === entry.assetId)
        ? 'tidak terbaca di canvas Topview'
        : 'belum ada di canvas Topview';
    notes.push(`Kartu aset ${entry.name} ${why}; busana ${entry.name} hanya dari teks, wajahnya tetap dari gambar wajah aset.`);
  }
  // Catatan kartu yang tidak siap untuk karakter tanpa gambar wajah (aturan lama).
  for (const issue of sorted.issues.filter((item) => !entries.some((entry) => entry.assetId === item.assetId))) {
    notes.push(`Acuan wajah tidak ikut: ${issue.reason} Wajahnya tetap dijaga lewat gambar panel dan teks prompt.`);
  }
  const gone = sorted.references.filter((ref) => !present(ref.nodeId) && !entries.some((entry) => entry.assetId === ref.assetId));
  if (gone.length) {
    notes.push(
      `Acuan wajah ${gone.map((ref) => ref.name).join(', ')} tidak ikut: kartu asetnya tidak terbaca lagi di canvas Topview (mungkin dihapus). Wajahnya tetap dijaga lewat gambar panel dan teks prompt; kartu baru perlu dibuat di canvas (lihat tab Aset).`,
    );
  }
  const mentioned = parseMentions(characters.prompt);
  const rank = (ref) => (mentioned.includes(ref.assetId) ? mentioned.indexOf(ref.assetId) : mentioned.length);
  const ordered = [...entries].sort((a, b) => rank(a) - rank(b));
  const kept = ordered.slice(0, max);
  const dropped = ordered.slice(kept.length);
  if (dropped.length) {
    notes.push(`Acuan wajah ${dropped.map((ref) => ref.name).join(', ')} tidak ikut: ${name} menerima paling banyak ${max} gambar acuan. Namanya tetap ada di prompt.`);
  }
  for (const entry of kept.filter((item) => item.primary === 'face' && !item.shortCode)) {
    notes.push(
      entry.noCode
        ? `Topview tidak memberi shortCode untuk wajah aset ${entry.name}, jadi wajahnya dikirim sebagai gambar acuan tanpa token dan teks merujuk namanya.`
        : `Wajah aset ${entry.name} diunggah ke canvas saat klip dikirim (tanpa kredit), lalu dipakai sebagai acuan wajah.`,
    );
  }
  const frameRoom = Math.min(frames, max - kept.length);
  let room = max - kept.length - frameRoom;
  // Kartu busana untuk karakter berwajah-utama, urut seperti wajahnya, selama slot cukup.
  const wardrobe = new Set();
  for (const entry of kept) {
    if (entry.primary === 'face' && entry.cardRef && room > 0) {
      wardrobe.add(entry.assetId);
      room -= 1;
    }
  }
  // Detail wajah lain bergilir di sisa slot (gambar wajah utama sudah memakai slot karakternya).
  const extra = new Map(kept.map((entry) => [entry.assetId, entry.faceNodeIds.length]));
  const shared = shareFaces(extra, characters.prompt, extra.size + room);
  const refs = kept.map((entry) => ({
    ...entry,
    card: entry.primary === 'face' && wardrobe.has(entry.assetId) ? { ...entry.cardRef, faceNodeIds: [] } : null,
    faceNodeIds: entry.faceNodeIds.slice(0, shared.get(entry.assetId)),
  }));
  const detailCount = refs.reduce((sum, ref) => sum + ref.faceNodeIds.length, 0);
  const cut = [...extra.values()].reduce((sum, value) => sum + value, 0) - detailCount;
  if (cut) notes.push(`${cut} detail wajah tidak ikut karena slot ${name} (paling banyak ${max} gambar acuan) dipakai wajah karakter dan frame klip.`);
  const missingCards = refs.filter((ref) => ref.primary === 'face' && ref.cardRef && !ref.card).map((ref) => ref.name);
  if (missingCards.length) notes.push(`Kartu busana ${missingCards.join(', ')} tidak ikut karena slot ${name} penuh; wajahnya tetap dari gambar wajah aset.`);
  // Urutan kirim: acuan utama semua karakter (wajah aset; atau kartu beserta detail wajahnya bila wajah tidak
  // bermention, seperti sebelumnya), lalu kartu busana, lalu detail wajah lain.
  const primaryInputs = [];
  const wardrobeInputs = [];
  const detailInputs = [];
  for (const ref of refs) {
    const detail = (nodeId, index) => ({ role: 'reference_image', source: { kind: 'canvas_node', nodeId }, assetId: ref.assetId, face: 'detail', title: `Detail wajah ${ref.name} ${index}` });
    if (ref.primary === 'card') {
      primaryInputs.push(
        ...referenceInputs([ref]).map((input, index) => ({ ...input, assetId: ref.assetId, face: index ? 'detail' : 'card', title: index ? `Detail wajah ${ref.name} ${index}` : `Wajah ${ref.name}` })),
      );
      continue;
    }
    primaryInputs.push(
      ref.faceNodeId
        ? { role: 'reference_image', source: { kind: 'canvas_node', nodeId: ref.faceNodeId }, ...(ref.shortCode ? { mention: { shortCode: ref.shortCode } } : {}), assetId: ref.assetId, face: 'face', title: `Wajah aset ${ref.name}` }
        : { role: 'reference_image', source: { kind: 'face_upload', assetId: ref.assetId, faceId: ref.faceId }, assetId: ref.assetId, face: 'face', title: `Wajah aset ${ref.name}` },
    );
    if (ref.card) wardrobeInputs.push({ ...referenceInputs([ref.card])[0], assetId: ref.assetId, face: 'card', title: `Busana ${ref.name}` });
    detailInputs.push(...ref.faceNodeIds.map((nodeId, index) => detail(nodeId, index + 2)));
  }
  const inputs = [...primaryInputs, ...wardrobeInputs, ...detailInputs];
  return { refs, inputs, frameRoom, left: room - detailCount };
}

// Kutipan dialog di prompt panel: "…" atau “…”.
const QUOTE = /["“]([^"”\n]{1,300})["”]/g;

/**
 * Paragraf "Audio:" saat suara bawaan klip nyala (permintaan Ay 29 Nov 2026): kutipan dialog di prompt panel frame
 * dengan penuturnya (Karakter pertama di kalimat kutipan itu), lalu lirik atau dialog scene, lalu
 * suasana suara. Tanpa kutipan dan lirik tetap ada kalimat suasana, supaya model tidak mengarang ucapan.
 */
export function audioText(project, scene, panels) {
  const assets = project.assets || [];
  const lines = [];
  const seen = new Set();
  for (const panel of panels) {
    const text = panel.prompt || '';
    for (const match of text.matchAll(QUOTE)) {
      const characters = (part) =>
        [...part.matchAll(MENTION_PATTERN)].map((found) => assets.find((asset) => asset.id === found[1])).filter((asset) => asset?.kind === 'character');
      const before = text.slice(0, match.index);
      // Subjek kalimat yang memuat kutipan ("@Vinka turns to @Afris and says ..."), atau Karakter terakhir sebelumnya.
      const sentence = before.slice(Math.max(...[...before.matchAll(/[.!?]["”]?\s/g)].map((end) => end.index + end[0].length), 0));
      const speaker = characters(sentence)[0] || characters(before).at(-1);
      const line = renderMentions(project, match[1].trim());
      // Kutipan yang sama di panel induk lembar dan sub-nya hanya ditulis sekali.
      if (seen.has(line)) continue;
      seen.add(line);
      // Suara aset ikut bila terisi, supaya suara bawaan model mendekati suara karakter itu.
      const voice = speaker?.voice?.description?.trim();
      lines.push(`${speaker ? `${speaker.name}${voice ? ` (voice: ${voice})` : ''}: ` : ''}"${line}"`);
    }
  }
  const lyrics = (scene.lyrics || '').trim().split(/\s*\n\s*/).filter(Boolean).join(' / ');
  return [
    'Audio: native sound on.',
    ...(lines.length ? [`Dialogue, lips in sync with each speaker: ${lines.join(' ')}`] : []),
    ...(lyrics ? [`Scene lyrics or dialogue: ${lyrics}`] : []),
    lines.length || lyrics ? 'Ambient sound matches the scene.' : 'No spoken lines; ambient sound matches the scene.',
  ].join(' ');
}

/**
 * Panel asal frame yang dipakai mode klip: prompt dan Karakternya ikut, karena hasil Seedance lebih menentukan daripada
 * gambar frame (permintaan Ay 29 Nov 2026).
 */
export function framePanelsOf(scene, clip) {
  return frameSheetsOf(scene, clip).map(({ panel }) => panel).filter((panel, index, all) => all.indexOf(panel) === index);
}

const clipFrames = (clip) => ({ image_to_video: [clip.startFrame, clip.endFrame], video_edit: [clip.startFrame] })[clip.mode] || [];

/**
 * Tiap frame klip yang dipakai mode itu: `{ panel, subs }`. `subs` berisi sub adegan bila gambar frame adalah lembar
 * storyboard, urut frame di lembar (`storyboard.panelIds`, lalu `composedOf`, lalu urutan sub di scene); kosong untuk
 * gambar biasa. Keputusan Ay 29 Nov 2026: dialog dan Karakter sub ikut, karena video mulai dari gambar grid itu.
 */
export function frameSheetsOf(scene, clip) {
  return clipFrames(clip).filter(Boolean).flatMap((frame) => {
    const panel = scene.panels.find((item) => item.id === frame.panelId);
    if (!panel) return [];
    const image = panel.images?.find((item) => item.id === frame.imageId);
    if (!image?.storyboard) return [{ panel, subs: [] }];
    const listed = image.storyboard.panelIds?.length ? image.storyboard.panelIds : (image.composedOf || []).filter(Boolean).map((item) => item.panelId);
    const ids = listed.length ? listed : scene.panels.filter((item) => item.parentId === panel.id).map((item) => item.id);
    return [{ panel, subs: ids.map((id) => scene.panels.find((item) => item.id === id)).filter(Boolean) }];
  });
}

/** Panel frame ditambah sub adegan lembarnya, tanpa duplikat: sumber Karakter, setelan, dan dialog klip. */
export function frameSourcePanelsOf(scene, clip) {
  return [...new Set(frameSheetsOf(scene, clip).flatMap(({ panel, subs }) => [panel, ...subs]))];
}

/**
 * Rencana satu klip. `nodes`: Map nodeId -> { shortCode, durationMs } dari canvas, atau null bila
 * belum dibaca (pratinjau selalu membacanya). `cardNodes`: Map node kartu aset dan detail wajah yang terbaca di
 * canvas, atau null bila tidak dicek. Hasil `problems` menahan pengiriman.
 */
export function planClip({ project, scene, clip, capabilities, nodes = null, cardNodes = null }) {
  const base = {
    clipId: clip.id,
    sceneId: scene.id,
    sceneTitle: scene.title,
    clipTitle: clip.title,
    mode: clip.mode,
    purpose: clip.purpose,
  };
  const picked = pickVideoModel(capabilities, clip.mode, clip, project.settings);
  if (!picked.capability) {
    return { ...base, model: clip.model, modelName: clip.model, modelSource: picked.source, taskType: null, parameters: {}, inputs: [], prompt: '', notes: [], problems: [picked.problem] };
  }
  const capability = picked.capability;
  const name = capability.displayName;
  const task = capability.tasks[clip.mode];
  const problems = [];
  const notes = [...(picked.notes || [])];

  // Rekomendasi durasi (kontrak-video.md butir 15): durasi awal klip yang belum memilih, dan pembanding pilihan Ay.
  const soundGuess = typeof clip.params?.nativeAudio === 'boolean' ? clip.params.nativeAudio : clip.purpose === 'uji-lipsync';
  const advice = recommendDuration({ scene, clip, options: durationOptions(task), soundOn: soundGuess && advertises(task, 'nativeAudio') });
  const resolved = resolveVideoParams(task, clip, project.settings, name, advice.seconds);
  notes.push(...resolved.notes);
  problems.push(...resolved.problems);
  const chosen = Number.isInteger(clip.params?.duration) ? clip.params.duration : null;
  const durationAdvice = durationOptions(task).length
    ? { recommended: advice.seconds, reason: advice.reason, chosen, warning: chosen === null ? null : durationWarning(chosen, advice.seconds) }
    : null;
  if (durationAdvice?.warning) {
    notes.push(`Durasi ${chosen} detik, rekomendasi ${advice.seconds} detik (${advice.reason}): ${DURATION_WARNING_TEXT[durationAdvice.warning]}.`);
  }

  const inputs = [];
  // Role yang framenya sudah ditolak dengan alasannya sendiri: pesan "wajib diisi" untuk role itu tidak diulang.
  const rejected = new Set();
  const addFrame = (frame, role) => {
    const input = frameInput(project, scene, frame, role, nodes, problems, notes);
    if (!input) rejected.add(role);
    inputs.push(input);
  };
  if (clip.mode === 'image_to_video') {
    if (clip.startFrame) addFrame(clip.startFrame, 'start_frame');
    if (clip.endFrame) addFrame(clip.endFrame, 'end_frame');
  } else if (clip.mode === 'video_edit') {
    if (clip.startFrame) addFrame(clip.startFrame, 'reference_image');
    // Mode acuan tidak punya role frame akhir; pilihannya disimpan untuk bila Ay kembali ke "Dari gambar panel".
    if (clip.endFrame) notes.push('Frame akhir klip ini tidak dipakai di mode Edit dengan acuan; hanya frame awal yang ikut sebagai gambar acuan.');
    for (const reference of clip.references) {
      if (reference.canvasId !== project.settings.canvasId) {
        problems.push(`${roleLabel(reference.role)} "${reference.title || reference.nodeId}" milik canvas lain. Pilih ulang dari canvas proyek.`);
        continue;
      }
      const node = nodes?.get(reference.nodeId);
      if (nodes && !node) {
        // Acuan manual hanya ada di canvas (dipilih dari node canvas), jadi tidak bisa diunggah ulang dari PC ini.
        problems.push(`${roleLabel(reference.role)} "${reference.title || reference.nodeId}" sudah tidak ada di canvas Topview. Pilih ulang acuan itu dari canvas proyek, atau lepaskan dari klip ini.`);
        continue;
      }
      inputs.push({
        role: reference.role,
        source: { kind: 'canvas_node', nodeId: reference.nodeId },
        ...(node?.shortCode ? { mention: { shortCode: node.shortCode } } : {}),
        durationMs: node?.durationMs ?? null,
        title: reference.title || node?.title || null,
      });
    }
  }

  const framePanels = framePanelsOf(scene, clip);
  // Karakter, setelan, dan dialog dari panel frame beserta sub adegan bila framenya lembar storyboard.
  const sources = frameSourcePanelsOf(scene, clip);
  const outfits = new Map();
  for (const panel of sources) for (const [id, worn] of panelOutfits(project, panel)) if (!outfits.has(id)) outfits.set(id, worn);
  const characters = {
    assetIds: [...new Set(sources.flatMap((panel) => panel.assetIds || []))].filter((id) => (project.assets || []).find((asset) => asset.id === id)?.kind === 'character'),
    prompt: sources.map((panel) => panel.prompt || '').join('\n'),
  };
  const imageRole = task.roles.find((role) => role.role === 'reference_image');
  let faceRefs = [];
  let sent = inputs.filter(Boolean);
  if (characters.assetIds.length && imageRole) {
    const frames = sent.filter((input) => input.role === 'reference_image' && input.panelId);
    const faces = faceReferences(project, characters, outfits, frames.length, imageRole.max, name, notes, cardNodes);
    faceRefs = faces.refs;
    if (faceRefs.length) {
      // Gambar frame dan acuan manual yang tidak muat sesudah wajah tidak menahan klip; disebut di catatan.
      const manual = sent.filter((input) => input.role === 'reference_image' && !input.panelId);
      const dropped = new Set([...frames.slice(faces.frameRoom), ...manual.slice(Math.max(0, faces.left))]);
      for (const input of dropped) {
        const title = input.panelId ? scene.panels.find((panel) => panel.id === input.panelId)?.title : input.title || input.source.nodeId;
        notes.push(`Gambar acuan "${title || 'Tanpa judul'}" tidak ikut karena slot ${name} (paling banyak ${imageRole.max} gambar acuan) dipakai wajah karakter.`);
      }
      sent = sent.filter((input) => !dropped.has(input));
    }
    // Wajah aset di depan: acuan identitas pertama, frame scene sesudahnya sebagai pendukung aksi.
    sent = [...faces.inputs, ...sent];
  } else if (characters.assetIds.length) {
    const editRoles = capability.tasks.video_edit?.roles || [];
    const names = characters.assetIds.map((id) => project.assets.find((asset) => asset.id === id)?.name).filter(Boolean).join(', ');
    notes.push(
      `${name} tidak menerima gambar acuan di mode ini; wajah karakter dijaga lewat frame awal dan teks prompt.` +
        (editRoles.some((role) => role.role === 'reference_image')
          ? ` Wajah aset ${names} TIDAK dikirim, jadi wajah di video mengikuti wajah di frame awal. Pakai "Edit dengan acuan" (tombol "Pakai acuan wajah aset" di editor klip) supaya wajah mengikuti gambar wajah aset.`
          : ''),
    );
  }

  for (const input of sent) {
    if (!task.roles.some((role) => role.role === input.role)) problems.push(`${name} tidak menerima ${roleLabel(input.role).toLowerCase()}. Hapus pilihan itu atau pilih model lain.`);
  }
  for (const role of task.roles) {
    const count = sent.filter((input) => input.role === role.role).length;
    if (count < role.min && rejected.has(role.role)) continue;
    if (count < role.min || count > role.max) {
      problems.push(
        count < role.min
          ? `${roleLabel(role.role)} wajib diisi (${name} butuh paling sedikit ${role.min}).`
          : `${roleLabel(role.role)}: ${count} dipilih, ${name} menerima paling banyak ${role.max}.`,
      );
    }
  }
  if (clip.mode === 'video_edit' && !rejected.has('reference_image') && !sent.some((input) => input.role === 'reference_image' || input.role === 'reference_video')) {
    problems.push('Edit dengan acuan butuh paling sedikit satu gambar atau video acuan.');
  }

  const audio = sent.filter((input) => input.role === 'reference_audio');
  if (audio.length) {
    const limit = Number(task.limits?.maxAudioDurationSec ?? task.limits?.maxVideoDurationSec);
    const known = audio.filter((input) => input.durationMs !== null);
    const totalSec = known.reduce((sum, input) => sum + input.durationMs, 0) / 1000;
    if (known.length < audio.length) notes.push('Durasi audio acuan tidak terbaca dari canvas; batasnya dicek Topview saat dikirim.');
    if (Number.isFinite(limit) && totalSec > limit) {
      problems.push(`Audio acuan ${Math.round(totalSec * 10) / 10} detik, ${name} menerima paling lama ${limit} detik. Potong lagunya di canvas.`);
    } else if (!Number.isFinite(limit)) notes.push('Topview tidak menyebut batas panjang audio acuan untuk model ini.');
  }

  const style = (scene.styleOverride || '').trim() || (project.settings.stylePrompt || '').trim();
  // Kartu wajah mendapat kalimat perannya dari assetTexts ("Identity reference"), bukan kalimat peran input. Bila wajah
  // aset ikut terkirim, frame scene hanya pendukung: komposisi, aksi, dan latar, bukan acuan identitas.
  const sentences = sent
    .filter((input) => input.mention && !input.assetId)
    .map((input) =>
      input.panelId && input.role === 'reference_image' && faceRefs.length
        ? `Scene reference <<@${input.mention.shortCode}>>: composition, action and setting only; the faces in it are not identity references.`
        : `${ROLE_SENTENCE[input.role] || 'Reference'} <<@${input.mention.shortCode}>>.`,
    );
  // Kartu aset yang ikut sebagai acuan busana di samping wajah aset: satu token per kartu.
  const wardrobe = faceRefs
    .filter((ref) => ref.card)
    .map((ref) => `Wardrobe reference <<@${ref.card.shortCode}>>: outfit and body of ${ref.name} only; ${ref.name}'s face comes from the face reference.`)
    .join('\n\n');
  // Token <<@…>> satu per acuan di seluruh prompt: sebutan pertama di prompt panel, lalu kalimat identitas, sisanya nama.
  // Wajah yang baru diunggah saat dikirim belum punya shortCode di pratinjau: tanpa token sampai rencana disusun ulang.
  const mentions = new Map(faceRefs.filter((ref) => ref.shortCode).map((ref) => [ref.assetId, ref.shortCode]));
  const used = new Set();
  const scenePrompt = (clip.scenePrompt || '').trim();
  let sceneParts;
  if (scenePrompt) {
    // Prompt adegan klip (Sempurnakan klip) menggantikan prompt panel frame, urutan lembar, dan deskripsi karakter.
    // Kartu wajah yang tidak disebut di dalamnya tetap mendapat satu token lewat kalimat identitas singkat, supaya
    // jumlah `<<@…>>` tetap sama dengan jumlah input bermention.
    const sceneText = renderMentions(project, scenePrompt, mentions, used);
    const fallback = faceRefs.filter((ref) => ref.shortCode && !used.has(ref.assetId)).map((ref) => `Identity reference <<@${ref.shortCode}>>: ${ref.name}.`);
    for (const ref of faceRefs) used.add(ref.assetId);
    sceneParts = [
      ['prompt adegan klip', sceneText],
      ['kalimat identitas acuan', fallback.join('\n\n')],
    ];
  } else {
    const panelText = framePanels.map((panel) => renderMentions(project, (panel.prompt || '').trim(), mentions, used)).filter(Boolean).join('\n\n');
    // Prompt sub tidak dirender (hanya judulnya di `beats`), jadi Karakter yang hanya disebut di sub mendapat tokennya di
    // kalimat identitas; `prompt` di sini harus teks yang benar-benar ada di panelText.
    const rendered = { assetIds: characters.assetIds, prompt: framePanels.map((panel) => panel.prompt || '').join('\n') };
    const faceCounts = new Map(faceRefs.map((ref) => [ref.assetId, ref.faceNodeIds.length + (ref.primary === 'face' ? 1 : 0)]));
    const identity = assetTexts(project, rendered, mentions, faceCounts, outfits).subject.join('\n\n');
    // Urutan shot lembar storyboard: judul sub saja, bukan prompt penuhnya, supaya ringkas dan muat batas prompt.
    const beats = frameSheetsOf(scene, clip)
      .filter(({ subs }) => subs.length)
      .map(({ subs }) => `Storyboard grid frames, in order: ${subs.map((sub, index) => `${index + 1}. ${(sub.title || '').trim() || 'Untitled'}`).join('; ')}.`)
      .join('\n');
    sceneParts = [
      ['prompt panel frame', panelText],
      ['urutan frame lembar', beats],
      ['deskripsi karakter', identity],
    ];
  }
  const motion = renderMentions(project, clip.prompt.trim(), mentions, new Set(mentions.keys()));
  const lock = faceLockOn(project.settings) && characters.assetIds.length
    ? videoFaceLockText(faceRefs.length > 0, clip.mode === 'image_to_video' ? 'start frame' : 'visual reference', faceRefs.some((ref) => ref.primary === 'face'))
    : '';
  const sound = resolved.parameters.nativeAudio === true ? audioText(project, scene, sources) : '';
  // Laporan Ay 29 Nov 2026: semua adegan jadi slow motion. Tempo normal menyatakan kecepatan nyata secara eksplisit.
  const tempo = TEMPO_TEXT[clip.tempo === 'lambat' ? 'lambat' : 'normal'];
  const parts = [
    ['kalimat peran input', sentences.join('\n\n')],
    ...sceneParts,
    ['acuan busana', wardrobe],
    ['prompt gerak', motion],
    ['tempo', tempo],
    ['audio', sound],
    ['gaya visual', style],
    ['kunci wajah', lock],
  ].filter(([, text]) => text);
  const prompt = parts.map(([, text]) => text).join('\n\n');
  if (!clip.prompt.trim()) problems.push('Prompt gerak masih kosong.');
  else if (prompt.length > PROMPT_MAX) {
    problems.push(
      `Prompt akhir ${prompt.length} karakter, batas Topview ${PROMPT_MAX}. Porsinya: ${parts.map(([label, text]) => `${label} ${text.length + 2}`).join(', ')} karakter (termasuk pemisah). ` +
        `Pendekkan bagian yang paling panjang${lock ? '; kunci wajah bisa dimatikan di Pengaturan' : ''}.`,
    );
  }
  if (clip.job && clip.job.status !== 'failed') problems.push('Klip ini masih dibuat.');

  return {
    ...base,
    model: capability.model,
    modelName: name,
    modelSource: picked.source,
    taskType: clip.mode,
    parameters: resolved.parameters,
    // Yang dikirim ke Topview hanya role, source, mention. Sisanya untuk dialog.
    inputs: sent.map(({ role, source, mention }) => ({ role, source, ...(mention ? { mention } : {}) })),
    inputDetails: sent.map(({ role, panelId, imageId, durationMs, title, assetId, face }) => ({ role, panelId, imageId, durationMs, title, assetId, face })),
    prompt,
    // Porsi tiap bagian prompt akhir (tanpa pemisah), untuk jatah dan pesan Sempurnakan klip.
    parts: parts.map(([label, text]) => ({ label, chars: text.length })),
    durationAdvice,
    tempo: clip.tempo === 'lambat' ? 'lambat' : 'normal',
    notes,
    problems,
  };
}

/**
 * Jatah gabungan Prompt adegan dan Prompt gerak di prompt akhir. `probe`: planClip dengan Prompt adegan berisi satu
 * karakter dan Prompt gerak kosong, jadi bagian tetap (kalimat peran, kalimat identitas cadangan, audio, gaya, kunci
 * wajah) persis seperti saat draf dipakai; kalimat identitas cadangan dihitung penuh (batas atas). Dua pemisah untuk
 * kedua isian. Hasil: `{ fixed, room, parts }`, `parts` = porsi bagian tetap.
 */
export function sceneRoom(probe) {
  const parts = probe.parts.filter((part) => part.label !== 'prompt adegan klip' && part.label !== 'prompt gerak');
  const fixed = parts.reduce((sum, part) => sum + part.chars, 0) + Math.max(0, parts.length - 1) * 2;
  return { fixed, room: PROMPT_MAX - fixed - (parts.length ? 2 : 0) - 2, parts };
}

/** Argumen `topview_estimate_task_credits`. video_edit diperkirakan lewat taskType omni_reference (V0). */
export function estimateRequest(plan) {
  const { parameters, inputs } = plan;
  const req = {
    taskType: plan.taskType === 'video_edit' ? 'omni_reference' : plan.taskType,
    model: plan.model,
    duration: parameters.duration,
    resolution: parameters.resolution,
    sound: typeof parameters.nativeAudio === 'boolean' ? (parameters.nativeAudio ? 'on' : 'off') : undefined,
    draftMode: parameters.draftMode === true ? true : undefined,
  };
  if (plan.taskType === 'video_edit') {
    req.inputImageCount = inputs.filter((input) => input.role === 'reference_image').length;
    req.hasReferenceVideo = inputs.some((input) => input.role === 'reference_video');
  }
  return req;
}

/** Sidik rencana yang dikonfirmasi; kirim ditolak bila rencana sekarang berbeda (V4 butir 3). */
export function planFingerprint(plan, capabilityVersion) {
  return JSON.stringify([capabilityVersion, plan.clipId, plan.model, plan.taskType, plan.parameters, plan.inputs, plan.prompt]);
}

/** Setelah capabilityVersion kedaluwarsa: rencana yang sudah dikonfirmasi masih sah di daftar baru? */
export function videoPlanStillValid(capabilities, request) {
  const task = capabilities.models.find((item) => item.model === request.model)?.tasks[request.taskType];
  if (!task) return false;
  for (const [key, value] of Object.entries(request.parameters)) {
    if (!advertises(task, key)) return false;
    if (key === 'duration' && durationOptions(task).length && !durationOptions(task).includes(value)) return false;
    const options = task.enums[key];
    if (key !== 'duration' && Array.isArray(options) && !options.some((option) => String(option) === String(value))) return false;
  }
  return task.roles.every((role) => {
    const count = (request.inputs || []).filter((input) => input.role === role.role).length;
    return count >= role.min && count <= role.max;
  });
}
