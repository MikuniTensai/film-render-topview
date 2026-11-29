// Fungsi murni untuk menyusun satu permintaan klip video (RENCANA-VIDEO V3, docs/kontrak-video.md
// bagian 4). Semua pilihan model, durasi, resolusi, rasio, dan role dibaca dari capabilities yang
// diberikan pemanggil; tidak ada daftar tetap di sini.

import { PROMPT_MAX } from './config.mjs';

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
export function resolveVideoParams(task, clip, settings, name) {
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
    else if (durations.includes(task.defaults.duration)) parameters.duration = task.defaults.duration;
    else {
      parameters.duration = durations[0];
      notes.push(`Topview tidak memberi durasi bawaan yang bisa dipilih untuk ${name}; dipakai ${durations[0]} detik.`);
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
  // Gambar Codex dan versi hasil tandai (juga yang lewat Topview) dibuat di PC ini; baru diunggah ke canvas saat klip
  // dikirim (video.mjs), bukan saat pratinjau.
  if (!onCanvas && (image.model === 'codex' || image.mark)) {
    notes.push(`${where} ${image.model === 'codex' ? 'buatan Codex' : 'hasil tandai'} diunggah ke canvas Topview saat klip dikirim (tanpa kredit).`);
    return { role, source: { kind: 'codex_upload', panelId: panel.id, imageId: image.id }, panelId: panel.id, imageId: image.id };
  }
  if (!onCanvas) {
    problems.push(`${where} tidak dibuat di canvas proyek ini, jadi Topview tidak bisa memakainya. Generate ulang panel itu di canvas proyek.`);
    return null;
  }
  const node = nodes?.get(image.nodeId);
  if (nodes && !node) {
    problems.push(`${where} sudah tidak ada di canvas Topview. Generate ulang panel itu.`);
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
 * Rencana satu klip. `nodes`: Map nodeId -> { shortCode, durationMs } dari canvas, atau null bila
 * belum dibaca (pratinjau selalu membacanya). Hasil `problems` menahan pengiriman.
 */
export function planClip({ project, scene, clip, capabilities, nodes = null }) {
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

  const resolved = resolveVideoParams(task, clip, project.settings, name);
  notes.push(...resolved.notes);
  problems.push(...resolved.problems);

  const inputs = [];
  if (clip.mode === 'image_to_video') {
    if (clip.startFrame) inputs.push(frameInput(project, scene, clip.startFrame, 'start_frame', nodes, problems, notes));
    if (clip.endFrame) inputs.push(frameInput(project, scene, clip.endFrame, 'end_frame', nodes, problems, notes));
  } else if (clip.mode === 'video_edit') {
    if (clip.startFrame) inputs.push(frameInput(project, scene, clip.startFrame, 'reference_image', nodes, problems, notes));
    for (const reference of clip.references) {
      if (reference.canvasId !== project.settings.canvasId) {
        problems.push(`${roleLabel(reference.role)} "${reference.title || reference.nodeId}" milik canvas lain. Pilih ulang dari canvas proyek.`);
        continue;
      }
      const node = nodes?.get(reference.nodeId);
      if (nodes && !node) {
        problems.push(`${roleLabel(reference.role)} "${reference.title || reference.nodeId}" sudah tidak ada di canvas Topview.`);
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
  const sent = inputs.filter(Boolean);

  for (const input of sent) {
    if (!task.roles.some((role) => role.role === input.role)) problems.push(`${name} tidak menerima ${roleLabel(input.role).toLowerCase()}. Hapus pilihan itu atau pilih model lain.`);
  }
  for (const role of task.roles) {
    const count = sent.filter((input) => input.role === role.role).length;
    if (count < role.min || count > role.max) {
      problems.push(
        count < role.min
          ? `${roleLabel(role.role)} wajib diisi (${name} butuh paling sedikit ${role.min}).`
          : `${roleLabel(role.role)}: ${count} dipilih, ${name} menerima paling banyak ${role.max}.`,
      );
    }
  }
  if (clip.mode === 'video_edit' && !sent.some((input) => input.role === 'reference_image' || input.role === 'reference_video')) {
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
  const sentences = sent.filter((input) => input.mention).map((input) => `${ROLE_SENTENCE[input.role] || 'Reference'} <<@${input.mention.shortCode}>>.`);
  const prompt = [...sentences, clip.prompt.trim(), style].filter(Boolean).join('\n\n');
  if (!clip.prompt.trim()) problems.push('Prompt gerak masih kosong.');
  else if (prompt.length > PROMPT_MAX) problems.push(`Prompt akhir ${prompt.length} karakter, batas Topview ${PROMPT_MAX}. Pendekkan prompt gerak atau gaya visual.`);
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
    inputDetails: sent.map(({ role, panelId, imageId, durationMs, title }) => ({ role, panelId, imageId, durationMs, title })),
    prompt,
    notes,
    problems,
  };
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
