// Rencana Tandai (docs/kontrak-tandai.md bagian 3 dan 4): pilihan untuk layar, pratinjau, dan kirim ke antrean Codex.
// Tidak ada yang berjalan di Codex dari berkas ini; job-nya dikerjakan codex-image.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { assetsDir, imagesDir } from './config.mjs';
import { ConflictError, InputError, NotFoundError, findPanel, hasActiveJob, newId, sha256 } from './store.mjs';
import { CODEX_MODEL, CODEX_NAME, CODEX_REFERENCE_MAX, MARK_CROP_TEXT, codexInstruction, enqueueMark, statusProblem } from './codex-image.mjs';
import { RESULT_NAME, getCodexStatus } from './codex-runner.mjs';
import { PngError, pngInfo } from './png.mjs';
import { BOX_SHAPE_PROBLEM, MARK_LIMITS, boxProblem, cropFor, featherFor, isBox, sideRange } from './mark-image.mjs';

export const MARK_TASK = 'mark';
export const MARK_SCOPES = ['face', 'region'];
const MARK_ASPECT = '1:1';
const MARK_NOTE = 'Tanpa kredit Topview. Memakai jatah Codex di PC ini. Satu tanda sekitar 1 sampai 2 menit (uji 26 Nov lewat tab worker: 95 detik; lewat aplikasi belum diukur).';
const SOURCE_TEXT = { face: 'face detail sheet', main: 'main character image' };

function findMarkImage(projectId, panelId, imageId) {
  const found = findPanel(projectId, panelId);
  const image = found.panel.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Gambar');
  return { ...found, image };
}

function findCharacter(project, assetId) {
  const asset = project.assets.find((item) => item.id === assetId);
  if (!asset) throw new NotFoundError('Aset');
  if (asset.kind !== 'character') throw new InputError(`Tanda hanya bisa ditujukan ke aset Karakter. "${asset.name}" bukan Karakter.`);
  return asset;
}

/** Ukuran piksel gambar panel dari kepala berkasnya, atau alasan gambar itu belum bisa ditandai. */
function readSize(projectId, image) {
  const head = Buffer.alloc(64);
  let read;
  try {
    const fd = fs.openSync(path.join(imagesDir(projectId), image.file), 'r');
    try {
      read = fs.readSync(fd, head, 0, head.length, 0);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return { problem: 'Berkas gambar ini tidak ada di folder proyek.' };
  }
  try {
    const { width, height } = pngInfo(head.subarray(0, read));
    const side = sideRange(width, height);
    if (side.max < side.min) {
      return { problem: `Gambar ${width} x ${height} terlalu kecil untuk ditandai: kotak paling kecil ${side.min} px, sedangkan kotak terbesar untuk gambar ini ${side.max} px.` };
    }
    return { width, height, side };
  } catch (err) {
    if (!(err instanceof PngError)) throw err;
    return { problem: `Gambar ini belum bisa ditandai. ${err.message}` };
  }
}

/**
 * Acuan satu Karakter untuk gambar ini (kontrak bagian 4.1). `identity`: detail wajah pertama yang berkasnya ada,
 * lain dari itu gambar utama. `wardrobe`: setelan yang tercatat di gambar, lalu setelan utama, lalu gambar utama.
 */
function referencesFor(project, image, asset) {
  const onDisk = (item) => Boolean(item) && fs.existsSync(path.join(assetsDir(project.id), item.file));
  const activeOf = (owner) => owner?.images.find((item) => item.id === owner.activeImageId);
  const main = onDisk(activeOf(asset)) ? activeOf(asset) : null;
  const face = asset.faceImages.find(onDisk);
  const outfitWith = (outfitId) => {
    const outfit = asset.outfits.find((item) => item.id === outfitId);
    const picture = activeOf(outfit);
    return onDisk(picture) ? { outfitId: outfit.id, outfitName: outfit.name, imageId: picture.id, file: picture.file } : null;
  };
  const recorded = outfitWith(image.outfitIds?.[asset.id]);
  const current = recorded ? null : outfitWith(asset.mainOutfitId);
  let wardrobe = null;
  if (recorded) wardrobe = { kind: 'recorded', ...recorded };
  else if (current) wardrobe = { kind: 'main-outfit', ...current };
  else if (main) wardrobe = { kind: 'asset-main', outfitId: null, outfitName: null, imageId: main.id, file: main.file };
  if (face) return { identity: { kind: 'face', imageId: face.id, file: face.file }, wardrobe, note: null, problem: null };
  if (main) {
    return {
      identity: { kind: 'main', imageId: main.id, file: main.file },
      wardrobe,
      note: `${asset.name} belum punya detail wajah. Yang dikirim gambar utamanya: wajah di sana kecil, hasil bisa kurang mirip.`,
      problem: null,
    };
  }
  return { identity: null, wardrobe, note: null, problem: `${asset.name} belum punya detail wajah maupun gambar utama. Tambahkan dulu di tab Aset.` };
}

/** Yang dibutuhkan layar sebelum pratinjau pertama: batas, ukuran gambar, dan Karakter beserta acuannya. */
export function markOptions(projectId, panelId, imageId) {
  if (typeof imageId !== 'string' || !imageId) throw new InputError('Sebutkan gambar yang akan ditandai (imageId).');
  const { project, image } = findMarkImage(projectId, panelId, imageId);
  const { problem, width = null, height = null, side = null } = readSize(project.id, image);
  const inImage = (asset) => (image.assetIds || []).includes(asset.id);
  const characters = project.assets.filter((asset) => asset.kind === 'character');
  return {
    limits: MARK_LIMITS,
    referenceMax: CODEX_REFERENCE_MAX,
    image: { id: image.id, width, height, side },
    characters: [...characters.filter(inImage), ...characters.filter((asset) => !inImage(asset))].map((asset) => ({
      assetId: asset.id,
      name: asset.name,
      inImage: inImage(asset),
      ...referencesFor(project, image, asset),
    })),
    problems: problem ? [problem] : [],
  };
}

function checkInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('Isian tandai harus berupa objek.');
  const extra = Object.keys(input).filter((key) => !['imageId', 'marks', 'confirm', 'planSha'].includes(key));
  if (extra.length) throw new InputError(`Isian tandai tidak dikenal: ${extra.join(', ')}.`);
  if (typeof input.imageId !== 'string' || !input.imageId) throw new InputError('Sebutkan gambar yang akan ditandai (imageId).');
  if (!Array.isArray(input.marks) || input.marks.length !== MARK_LIMITS.marksPerSend) {
    throw new InputError(`Versi ini menerima ${MARK_LIMITS.marksPerSend} tanda per kirim.`);
  }
  return input.marks.map((mark) => {
    if (!mark || typeof mark !== 'object' || Array.isArray(mark)) throw new InputError('Tiap tanda harus berupa objek.');
    const unknown = Object.keys(mark).filter((key) => !['box', 'assetId', 'scope', 'instruction'].includes(key));
    if (unknown.length) throw new InputError(`Isian tanda tidak dikenal: ${unknown.join(', ')}.`);
    if (!isBox(mark.box)) throw new InputError(BOX_SHAPE_PROBLEM);
    if (typeof mark.assetId !== 'string' || !mark.assetId) throw new InputError('Pilih karakter untuk tanda ini (assetId).');
    const scope = mark.scope ?? 'face';
    if (!MARK_SCOPES.includes(scope)) throw new InputError('Cakupan tanda harus "face" atau "region".');
    const instruction = mark.instruction ?? '';
    if (typeof instruction !== 'string' || instruction.length > MARK_LIMITS.instructionMax) {
      throw new InputError(`Instruksi tambahan berupa teks, maksimal ${MARK_LIMITS.instructionMax} karakter.`);
    }
    return { box: { x: mark.box.x, y: mark.box.y, side: mark.box.side }, assetId: mark.assetId, scope, instruction: instruction.trim() };
  });
}

/** Lampiran urut kirim (kontrak 4.1 dan 4.2). Yang pertama potongan; acuan busana hanya untuk cakupan `region`. */
function inputsFor(asset, { identity, wardrobe }, scope) {
  const inputs = [{ role: 'crop', text: MARK_CROP_TEXT }];
  const worn = scope === 'region' ? wardrobe : null;
  if (!identity) return { inputs, wardrobeAt: null };
  const { kind, imageId, file } = identity;
  if (worn?.file === file) {
    // Cadangan gambar utama untuk wajah dan busana sekaligus: satu berkas, satu lampiran.
    inputs.push({ role: 'identity', kind, imageId, file, text: `Identity and wardrobe reference for "${asset.name}": main character image.` });
    return { inputs, wardrobeAt: 2 };
  }
  inputs.push({ role: 'identity', kind, imageId, file, text: `Identity reference for "${asset.name}": ${SOURCE_TEXT[kind]}. Use it for the face identity only.` });
  if (!worn) return { inputs, wardrobeAt: null };
  const from = worn.outfitName ? `, wardrobe "${worn.outfitName}".` : ': main character image.';
  inputs.push({ role: 'wardrobe', kind: worn.kind, outfitId: worn.outfitId, imageId: worn.imageId, file: worn.file, text: `Wardrobe reference for "${asset.name}"${from} Use it for the clothing only.` });
  return { inputs, wardrobeAt: 3 };
}

/**
 * Teks edit (kontrak 4.3). Kalimat dasarnya dari uji bukti 26 Nov; kata khusus proyek tidak ditulis di sini.
 * `wardrobe`: { at, name, description } untuk cakupan `region`, null untuk `face`.
 */
export function markPrompt({ name, box, crop, instruction, wardrobe, stylePrompt }) {
  const percent = (value) => Math.round((value / crop.side) * 100);
  const [left, right, top, bottom] = [box.x - crop.x, box.x + box.side - crop.x, box.y - crop.y, box.y + box.side - crop.y].map(percent);
  const lines = [
    `Edit attachment 1. The person to edit is "${name}": the one whose head is inside the square area from ${left}% to ${right}% of the width and from ${top}% to ${bottom}% of the height of attachment 1. The rest of attachment 1 is surrounding context.`,
    `${wardrobe ? 'Replace the face' : 'Replace only the face'} of that person (the visible skin area of the face) so that its identity matches the person in attachment 2: face shape, eyes, eyebrows, nose, lips, cheeks, and skin tone follow attachment 2 as they are, not beautified.`,
  ];
  if (wardrobe) {
    lines.push(
      `Also correct the clothing of that person inside the square area so that it matches the wardrobe in attachment ${wardrobe.at}: garments, head covering, colors, materials, and accessories follow attachment ${wardrobe.at}.`,
      'Keep everything else from attachment 1 exactly as it is: position and size of the head and body in the frame, pose, head direction and gaze direction, expression, every other person, background, lighting, colors, and sharpness.',
    );
  } else {
    lines.push('Keep everything else from attachment 1 exactly as it is: position and size of the head in the frame, head direction and gaze direction, expression, head covering or hair, clothing, accessories, every other person, background, lighting, colors, and sharpness.');
  }
  lines.push('Do not shift, zoom, or re-crop the composition: the edges of the result must still match the edges of attachment 1.', 'No text, no watermark.');
  if (instruction) lines.push(`Additional instruction: ${instruction}`);
  if (wardrobe) {
    const rules = [];
    if (wardrobe.name) rules.push(`Wardrobe "${wardrobe.name}"${wardrobe.description ? `: ${wardrobe.description}` : '.'}`);
    if (stylePrompt.trim()) {
      rules.push(
        'Project style rules. Follow every clothing, wardrobe, and modesty rule below. Ignore set, location, lighting, and camera directions in them for this edit:',
        stylePrompt.trim(),
      );
    }
    if (rules.length) lines.push('', ...rules);
  }
  return lines.join('\n');
}

/** Rencana tanda tanpa status Codex. Melempar 400 dan 404; yang menahan kirim masuk `problems`. Tidak menulis apa pun. */
export function planMark(projectId, panelId, input) {
  const marks = checkInput(input);
  const { project, panel, image } = findMarkImage(projectId, panelId, input.imageId);
  const assets = marks.map((mark) => findCharacter(project, mark.assetId));
  const size = readSize(project.id, image);
  const problems = [];
  const notes = [MARK_NOTE];
  if (size.problem) problems.push(size.problem);
  else {
    const text = marks.map((mark) => boxProblem(mark.box, size.width, size.height)).find(Boolean);
    if (text) throw new InputError(text);
  }

  const planned = marks.map((mark, index) => {
    const asset = assets[index];
    const references = referencesFor(project, image, asset);
    if (references.problem) problems.push(references.problem);
    if (references.note) notes.push(references.note);
    const region = mark.scope === 'region';
    if (region && !references.wardrobe) {
      problems.push(`${asset.name} belum punya gambar setelan maupun gambar utama, jadi busana di dalam kotak tidak punya acuan. Pakai cakupan wajah saja.`);
    }
    const { inputs, wardrobeAt } = inputsFor(asset, references, mark.scope);
    const crop = size.problem ? null : cropFor(mark.box, size.width, size.height);
    const outfit = region ? asset.outfits.find((item) => item.id === references.wardrobe?.outfitId) : null;
    // Teks hanya disusun bila tandanya bisa dikirim: tanpa potongan atau acuan, nomor lampiran di dalamnya salah.
    const sendable = crop && references.identity && (!region || wardrobeAt);
    const composedPrompt = sendable
      ? markPrompt({
          name: asset.name,
          box: mark.box,
          crop,
          instruction: mark.instruction,
          wardrobe: region ? { at: wardrobeAt, name: outfit?.name ?? null, description: outfit?.description.trim() ?? '' } : null,
          stylePrompt: project.settings.stylePrompt || '',
        })
      : null;
    return {
      ...mark,
      crop,
      feather: crop ? featherFor(mark.box.side) : null,
      assetName: asset.name,
      outfitId: region ? (references.wardrobe?.outfitId ?? null) : null,
      inputs,
      composedPrompt,
      prompt: sendable
        ? codexInstruction({ prompt: composedPrompt, attachments: inputs, aspectRatio: MARK_ASPECT, target: `<folder sementara job>/${RESULT_NAME}`, purpose: 'mark' })
        : null,
    };
  });
  const { job } = panel;
  if (hasActiveJob(panel)) problems.push('Panel ini masih membuat gambar. Tunggu sampai selesai, atau batalkan.');
  // Job gagal yang masih bisa dilanjutkan memegang pesanan Topview yang sudah dibayar; job tandai akan menimpanya.
  else if (job?.nodeId && job.taskId && ['poll', 'download'].includes(job.stage)) {
    problems.push('Panel ini punya pesanan Topview yang gambarnya belum tersalin ke aplikasi. Lanjutkan pesanan itu dulu dari panelnya, baru tandai.');
  }
  return {
    panelId,
    imageId: image.id,
    engine: 'codex',
    model: CODEX_MODEL,
    modelName: CODEX_NAME,
    taskType: MARK_TASK,
    parameters: { aspectRatio: MARK_ASPECT },
    image: { width: size.width ?? null, height: size.height ?? null },
    limits: MARK_LIMITS,
    referenceMax: CODEX_REFERENCE_MAX,
    marks: planned,
    estimate: null,
    costEstimate: null,
    notes,
    problems,
    planSha: sha256(JSON.stringify([image.id, image.file, planned.map((mark) => [mark.box, mark.crop, mark.assetId, mark.scope, mark.inputs.map((item) => item.file ?? null), mark.composedPrompt])])),
  };
}

/**
 * Permintaan tulis instruksi tambahan dengan Claude (kontrak bagian 3.6). 400 dan 404 dilempar di sini, sebelum Claude
 * dipanggil. `outfit`: setelan yang menjadi acuan busana tanda ini (aturan lampiran yang sama), hanya untuk `region`.
 */
export function markTextRequest(projectId, body) {
  const extra = Object.keys(body).filter((key) => !['panelId', 'imageId', 'assetId', 'scope', 'draft'].includes(key));
  if (extra.length) throw new InputError(`Isian tidak dikenal: ${extra.join(', ')}.`);
  for (const key of ['panelId', 'imageId', 'assetId']) {
    if (typeof body[key] !== 'string' || !body[key]) throw new InputError(`${key} wajib diisi.`);
  }
  const scope = body.scope ?? 'face';
  if (!MARK_SCOPES.includes(scope)) throw new InputError('Cakupan tanda harus "face" atau "region".');
  const draft = body.draft ?? '';
  if (typeof draft !== 'string' || draft.length > MARK_LIMITS.instructionMax) {
    throw new InputError(`Catatan (draft) berupa teks, maksimal ${MARK_LIMITS.instructionMax} karakter.`);
  }
  const { project, panel, image } = findMarkImage(projectId, body.panelId, body.imageId);
  const asset = findCharacter(project, body.assetId);
  const worn = scope === 'region' ? referencesFor(project, image, asset).wardrobe : null;
  return { project, panel, image, asset, scope, draft: draft.trim(), outfit: asset.outfits.find((item) => item.id === worn?.outfitId) ?? null };
}

export async function previewMark(projectId, panelId, input) {
  const plan = planMark(projectId, panelId, input); // 400 dan 404 sebelum memanggil codex login status
  const statusText = statusProblem(await getCodexStatus());
  if (statusText) plan.problems.push(statusText);
  return plan;
}

/** Kirim ke antrean Codex hanya dengan `confirm: true` dan `planSha` rencana terbaru (kontrak 3.3). */
export async function startMark(projectId, panelId, input) {
  if (input?.confirm !== true) throw new InputError('Tandai butuh konfirmasi dari layar (confirm: true).');
  const { confirm, planSha, ...rest } = input;
  const plan = await previewMark(projectId, panelId, rest);
  if (plan.problems.length) throw new InputError(plan.problems[0]);
  if (planSha !== plan.planSha) throw new ConflictError('plan-changed', 'Rencana tandai berubah sejak pratinjau dibuka. Lihat pratinjaunya lagi.', { plan });
  const job = {
    engine: 'codex',
    kind: 'mark',
    status: 'queued',
    queuedAt: new Date().toISOString(),
    model: CODEX_MODEL,
    modelName: CODEX_NAME,
    taskType: MARK_TASK,
    parameters: plan.parameters,
    fromImageId: plan.imageId,
    marks: plan.marks.map(({ box, crop, assetId, assetName, scope, instruction, outfitId, composedPrompt, inputs }) => ({
      id: newId('mk'),
      box,
      crop,
      assetId,
      assetName,
      scope,
      instruction,
      outfitId,
      prompt: composedPrompt,
      attachments: inputs.slice(1), // potongan dibuat saat job berjalan
    })),
    planSha: plan.planSha,
  };
  enqueueMark(projectId, panelId, job);
  return job;
}
