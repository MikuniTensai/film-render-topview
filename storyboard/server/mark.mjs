// Rencana Tandai (docs/kontrak-tandai.md bagian 3 dan 4): pilihan untuk layar, pratinjau, dan kirim ke antrean Codex.
// Tidak ada yang berjalan di Codex dari berkas ini; job-nya dikerjakan codex-image.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { PROMPT_MAX, assetsDir, imagesDir } from './config.mjs';
import { ConflictError, InputError, NotFoundError, findPanel, getProject, hasActiveJob, newId, sha256 } from './store.mjs';
import { CODEX_MODEL, CODEX_NAME, CODEX_REFERENCE_MAX, MARK_CROP_TEXT, MARK_MASK_TEXT, codexInstruction, enqueueMark, statusProblem } from './codex-image.mjs';
import { RESULT_NAME, getCodexStatus } from './codex-runner.mjs';
import { PngError, pngInfo } from './png.mjs';
import {
  BOX_SHAPE_PROBLEM,
  MARK_LIMITS,
  boxProblem,
  cleanMask,
  cropFor,
  featherFor,
  isBox,
  maskBounds,
  maskBox,
  maskProblem,
  maskShapeProblem,
  sideRange,
} from './mark-image.mjs';
import { resolveParameters } from './plan.mjs';
import * as topview from './topview.mjs';
import { enqueueTopviewMark } from './generate.mjs';
import { mimeOf, topviewMarkPrompt } from './mark-topview.mjs';

export const MARK_TASK = 'mark';
export const MARK_SCOPES = ['face', 'region', 'object'];
// Aset bukan Karakter yang bisa jadi sasaran tanda, urut kelompok di layar (kontrak-tandai.md bagian 12).
export const OBJECT_KINDS = ['prop', 'environment', 'custom'];
const SCOPE_PROBLEM = 'Cakupan tanda harus "face", "region", atau "object".';
const MARK_ASPECT = '1:1';
const MARK_NOTE = 'Tanpa kredit Topview. Memakai jatah Codex di PC ini. Satu tanda sekitar 1 sampai 2 menit (uji 26 Nov lewat tab worker: 95 detik; lewat aplikasi belum diukur).';
const TOPVIEW_NOTE = 'Memakai kredit Topview (kredit biasa). Potongan dan acuannya diunggah dulu ke canvas proyek sebagai gambar (tanpa kredit), hasil Topview muncul sebagai node baru di canvas itu.';
const TOPVIEW_TASK = 'image_edit';
const MODEL_MAX = 160;
const SOURCE_TEXT = { face: 'face detail sheet', main: 'main character image' };

function findMarkImage(projectId, panelId, imageId) {
  const found = findPanel(projectId, panelId);
  const image = found.panel.images.find((item) => item.id === imageId);
  if (!image) throw new NotFoundError('Gambar');
  return { ...found, image };
}

/**
 * Aset sasaran tanda dan cakupannya. Karakter memakai `face` (bawaan) atau `region`; Prop, Lokasi, dan Lainnya hanya
 * `object` (bawaan untuk aset itu). Aset Gaya tidak bisa jadi sasaran.
 */
function findTarget(project, assetId, scope) {
  const asset = project.assets.find((item) => item.id === assetId);
  if (!asset) throw new NotFoundError('Aset');
  if (asset.kind === 'character') {
    if (scope === 'object') throw new InputError(`Cakupan "object" untuk aset Prop, Lokasi, atau Lainnya. "${asset.name}" Karakter: pakai "face" atau "region".`);
    return { asset, scope: scope ?? 'face' };
  }
  if (!OBJECT_KINDS.includes(asset.kind)) {
    throw new InputError(`Tanda hanya bisa ditujukan ke aset Karakter, Prop, Lokasi, atau Lainnya. "${asset.name}" aset Gaya.`);
  }
  if (scope && scope !== 'object') throw new InputError(`"${asset.name}" bukan Karakter, jadi cakupannya "object" (isi tanda diganti dengan aset itu).`);
  return { asset, scope: 'object' };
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

/**
 * Acuan aset objek (kontrak-tandai.md bagian 12): gambar utama aktif yang berkasnya ada. Tanpa gambar, tanda ditahan:
 * deskripsi saja membuat Codex mengarang bentuknya.
 */
function objectReference(project, asset) {
  const main = asset.images.find((item) => item.id === asset.activeImageId);
  if (main && fs.existsSync(path.join(assetsDir(project.id), main.file))) {
    return { reference: { kind: 'main', imageId: main.id, file: main.file }, problem: null };
  }
  return { reference: null, problem: `${asset.name} belum punya gambar utama, jadi isi tanda tidak punya acuan. Tambahkan gambarnya dulu di tab Aset.` };
}

/** Yang dibutuhkan layar sebelum pratinjau pertama: batas, ukuran gambar, Karakter, dan aset objek beserta acuannya. */
export function markOptions(projectId, panelId, imageId) {
  if (typeof imageId !== 'string' || !imageId) throw new InputError('Sebutkan gambar yang akan ditandai (imageId).');
  const { project, image } = findMarkImage(projectId, panelId, imageId);
  const { problem, width = null, height = null, side = null } = readSize(project.id, image);
  const inImage = (asset) => (image.assetIds || []).includes(asset.id);
  const characters = project.assets.filter((asset) => asset.kind === 'character');
  const objects = OBJECT_KINDS.flatMap((kind) => {
    const group = project.assets.filter((asset) => asset.kind === kind);
    return [...group.filter(inImage), ...group.filter((asset) => !inImage(asset))];
  });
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
    objects: objects.map((asset) => ({ assetId: asset.id, name: asset.name, kind: asset.kind, inImage: inImage(asset), ...objectReference(project, asset) })),
    problems: problem ? [problem] : [],
  };
}

function checkInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('Isian tandai harus berupa objek.');
  const extra = Object.keys(input).filter((key) => !['imageId', 'marks', 'model', 'confirm', 'planSha'].includes(key));
  if (extra.length) throw new InputError(`Isian tandai tidak dikenal: ${extra.join(', ')}.`);
  if (typeof input.imageId !== 'string' || !input.imageId) throw new InputError('Sebutkan gambar yang akan ditandai (imageId).');
  if (input.model != null && (typeof input.model !== 'string' || !input.model.trim() || input.model.length > MODEL_MAX)) {
    throw new InputError(`Model tandai berupa teks: "codex", atau id model gambar Topview (maksimal ${MODEL_MAX} karakter).`);
  }
  if (!Array.isArray(input.marks) || input.marks.length !== MARK_LIMITS.marksPerSend) {
    throw new InputError(`Versi ini menerima ${MARK_LIMITS.marksPerSend} tanda per kirim.`);
  }
  return input.marks.map((mark) => {
    if (!mark || typeof mark !== 'object' || Array.isArray(mark)) throw new InputError('Tiap tanda harus berupa objek.');
    const unknown = Object.keys(mark).filter((key) => !['box', 'mask', 'assetId', 'scope', 'instruction'].includes(key));
    if (unknown.length) throw new InputError(`Isian tanda tidak dikenal: ${unknown.join(', ')}.`);
    // Tanda coretan (bagian 14): kotaknya dihitung server dari coretan, jadi `box` tidak boleh ikut.
    const brushed = mark.mask !== undefined && mark.mask !== null;
    if (brushed) {
      if (mark.box !== undefined) throw new InputError('Tanda coretan tidak membawa box: kotaknya dihitung dari coretan.');
      const shape = maskShapeProblem(mark.mask);
      if (shape) throw new InputError(shape);
    } else if (!isBox(mark.box)) throw new InputError(BOX_SHAPE_PROBLEM);
    if (typeof mark.assetId !== 'string' || !mark.assetId) throw new InputError('Pilih karakter atau aset untuk tanda ini (assetId).');
    // Tanpa cakupan: bawaannya ditentukan jenis aset (findTarget).
    const scope = mark.scope ?? null;
    if (scope !== null && !MARK_SCOPES.includes(scope)) throw new InputError(SCOPE_PROBLEM);
    const instruction = mark.instruction ?? '';
    if (typeof instruction !== 'string' || instruction.length > MARK_LIMITS.instructionMax) {
      throw new InputError(`Instruksi tambahan berupa teks, maksimal ${MARK_LIMITS.instructionMax} karakter.`);
    }
    const target = { assetId: mark.assetId, scope, instruction: instruction.trim() };
    if (brushed) return { box: null, mask: cleanMask(mark.mask), ...target };
    return { box: { x: mark.box.x, y: mark.box.y, side: mark.box.side }, ...target };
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

const OBJECT_SOURCE = {
  prop: (name) => `Object reference for "${name}": main asset image. Use it for the look of the object only.`,
  environment: (name) => `Location reference for "${name}": main asset image. Use it for the look of the place only.`,
  custom: (name) => `Reference for "${name}": main asset image. Use it for the look of that element only.`,
};

/** Lampiran tanda cakupan `object` (kontrak-tandai.md bagian 12): potongan, lalu gambar utama aset bila ada. */
function objectInputs(asset, reference) {
  const inputs = [{ role: 'crop', text: MARK_CROP_TEXT }];
  if (reference) inputs.push({ role: 'object', kind: reference.kind, imageId: reference.imageId, file: reference.file, text: OBJECT_SOURCE[asset.kind](asset.name) });
  return inputs;
}

const areaPercents = (box, crop) => {
  const percent = (value) => Math.round((value / crop.side) * 100);
  return [box.x - crop.x, box.x + box.side - crop.x, box.y - crop.y, box.y + box.side - crop.y].map(percent);
};

/** Tanda coretan lewat Codex: petunjuk area jadi lampiran terakhir. Nomor lampirannya, atau null. */
function addGuide(inputs, mark, codex) {
  if (!mark.mask || !codex) return null;
  inputs.push({ role: 'mask', text: MARK_MASK_TEXT });
  return inputs.length;
}

/**
 * Kalimat area coretan (kontrak bagian 14.3): letak goresan yang benar-benar tercoret di dalam potongan, dalam persen.
 * `guideAt`: nomor lampiran petunjuk area (Codex), atau null (Topview, hanya kalimat).
 */
function brushLine(mark, crop, guideAt) {
  const bounds = maskBounds(mark.mask, mark.box);
  const percent = (value, start) => Math.round(((value - start) / crop.side) * 100);
  const [left, right, top, bottom] = [percent(bounds.x0, crop.x), percent(bounds.x1, crop.x), percent(bounds.y0, crop.y), percent(bounds.y1, crop.y)];
  return `Only the brushed part of attachment 1 may change: the brushed strokes lie from ${left}% to ${right}% of the width and from ${top}% to ${bottom}% of the height of attachment 1${guideAt ? `, and attachment ${guideAt} shows them in white` : ''}. Change only what the strokes cover; everything outside the strokes stays exactly as in attachment 1, also inside the square area.`;
}

/**
 * Teks edit cakupan `object` (kontrak-tandai.md bagian 12.3): isi kotak diganti dengan aset itu mengikuti lampiran 2
 * dan deskripsi aset. Lokasi mengganti latar di dalam kotak; orang di dalamnya diminta tetap.
 */
export function markObjectPrompt({ name, kind, box, crop, instruction, description, brush = null }) {
  const [left, right, top, bottom] = areaPercents(box, crop);
  const lines = [
    `Edit attachment 1. The area to edit is the square from ${left}% to ${right}% of the width and from ${top}% to ${bottom}% of the height of attachment 1. The rest of attachment 1 is surrounding context.`,
    ...(brush ? [brush] : []),
    kind === 'environment'
      ? `Inside that area, replace the setting (background, walls, floor, and set pieces) with the location "${name}" so that it matches attachment 2: architecture, materials, colors, and details follow attachment 2. Match the perspective, lighting, and colors of attachment 1.`
      : `Replace what is inside that area with "${name}" so that it matches attachment 2: shape, proportions, colors, materials, and details follow attachment 2. Fit it into the scene with the same perspective, a scale that suits the surroundings, and the lighting and colors of attachment 1.`,
    'Do not change any person, inside or outside that area: face, body, clothing, and pose stay exactly as they are.',
    'Keep everything outside that area exactly as it is: background, lighting, colors, and sharpness.',
    'Do not shift, zoom, or re-crop the composition: the edges of the result must still match the edges of attachment 1.',
    'No text, no watermark.',
  ];
  if (instruction) lines.push(`Additional instruction: ${instruction}`);
  if (description) lines.push('', `Description of "${name}": ${description}`);
  return lines.join('\n');
}

/**
 * Teks edit (kontrak 4.3). Kalimat dasarnya dari uji bukti 26 Nov; kata khusus proyek tidak ditulis di sini.
 * `wardrobe`: { at, name, description } untuk cakupan `region`, null untuk `face`. `brush`: kalimat area coretan
 * (bagian 14.3), atau null untuk tanda kotak.
 */
export function markPrompt({ name, box, crop, instruction, wardrobe, stylePrompt, brush = null }) {
  const [left, right, top, bottom] = areaPercents(box, crop);
  // Kotak coretan bisa lebih kecil dari kepala (misalnya hanya mata), jadi "inside" tidak lagi benar.
  const where = brush ? 'whose face is at' : 'whose head is inside';
  const lines = [
    `Edit attachment 1. The person to edit is "${name}": the one ${where} the square area from ${left}% to ${right}% of the width and from ${top}% to ${bottom}% of the height of attachment 1. The rest of attachment 1 is surrounding context.`,
    ...(brush ? [brush] : []),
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

/** Satu tanda cakupan `object`: acuan gambar utama aset, teks dari markObjectPrompt. Masalah ditambahkan ke `problems`. */
function planObjectMark(project, asset, mark, size, problems, promptFor, codex) {
  const { reference, problem } = objectReference(project, asset);
  if (problem) problems.push(problem);
  const inputs = objectInputs(asset, reference);
  const guideAt = addGuide(inputs, mark, codex);
  const crop = size.problem ? null : cropFor(mark.box, size.width, size.height);
  const brush = crop && mark.mask ? brushLine(mark, crop, guideAt) : null;
  const composedPrompt =
    crop && reference
      ? markObjectPrompt({ name: asset.name, kind: asset.kind, box: mark.box, crop, instruction: mark.instruction, description: asset.description.trim(), brush })
      : null;
  return {
    ...mark,
    crop,
    feather: crop ? markFeather(mark) : null,
    assetName: asset.name,
    outfitId: null,
    inputs,
    composedPrompt,
    prompt: composedPrompt ? promptFor(composedPrompt, inputs) : null,
  };
}

const isCodex = (model) => model == null || model === CODEX_MODEL;

/** Lebar transisi tempel: dari sisi kotak, atau `maskFeather` untuk tanda coretan. */
const markFeather = (mark) => (mark.mask ? MARK_LIMITS.maskFeather : featherFor(mark.box.side));

/**
 * Model Topview untuk tanda (bagian 13.2): entri capabilities dengan task `image_edit` yang menerima `reference_image`,
 * rasio persegi, dan batas acuan efektif. Masalah masuk `problems`. `capabilities` null: Topview belum bisa dibaca.
 */
function topviewModel(project, modelId, capabilities, inputCount, problems, notes) {
  const fallback = { model: modelId, modelName: modelId, referenceMax: null, parameters: {} };
  if (!capabilities) return fallback;
  const capability = capabilities.models.find((item) => item.model === modelId);
  if (!capability) {
    problems.push(`Model "${modelId}" tidak ada di daftar model gambar Topview untuk canvas ini. Pilih model lain di Tandai.`);
    return fallback;
  }
  const name = capability.displayName;
  const task = capability.tasks[TOPVIEW_TASK];
  // `max` sudah batas efektif (reference-limits.mjs).
  const role = task?.roles.find((item) => item.role === 'reference_image');
  if (!role) {
    problems.push(`${name} tidak bisa mengedit gambar dengan acuan, jadi tidak bisa dipakai Tandai. Pilih model lain.`);
    return { ...fallback, modelName: name };
  }
  const resolved = resolveParameters({ displayName: name, ...task }, project.settings, { aspectRatio: MARK_ASPECT });
  problems.push(...resolved.problems);
  // Rasio lain dari bawaan model menghasilkan gambar yang tidak bisa ditempel ke kotak persegi, sedangkan kreditnya terpotong.
  if (resolved.parameters.aspectRatio !== MARK_ASPECT) problems.push(`${name} tidak menawarkan rasio ${MARK_ASPECT}, padahal potongan tanda persegi. Pilih model lain.`);
  else notes.push(...resolved.notes.filter((text) => !text.startsWith('Rasio')));
  if (inputCount > role.max) {
    problems.push(`Tanda ini mengirim ${inputCount} gambar (potongan dan ${inputCount - 1} acuan), ${name} menerima paling banyak ${role.max}. Pilih model lain, atau matikan acuan busana.`);
  } else if (inputCount < role.min) {
    problems.push(`${name} butuh paling sedikit ${role.min} gambar acuan, tanda ini mengirim ${inputCount}.`);
  }
  return { model: capability.model, modelName: name, referenceMax: role.max, parameters: resolved.parameters };
}

/**
 * Rencana tanda tanpa status Codex dan tanpa perkiraan biaya. Melempar 400 dan 404; yang menahan kirim masuk
 * `problems`. Tidak menulis apa pun. `topviewState`: { capabilities, problem } untuk model Topview (previewMark).
 */
export function planMark(projectId, panelId, input, topviewState = null) {
  const checked = checkInput(input);
  const codex = isCodex(input.model);
  const promptFor = codex
    ? (composedPrompt, inputs) => codexInstruction({ prompt: composedPrompt, attachments: inputs, aspectRatio: MARK_ASPECT, target: `<folder sementara job>/${RESULT_NAME}`, purpose: 'mark' })
    : topviewMarkPrompt;
  const { project, panel, image } = findMarkImage(projectId, panelId, input.imageId);
  const targets = checked.map((mark) => findTarget(project, mark.assetId, mark.scope));
  const marks = checked.map((mark, index) => ({ ...mark, scope: targets[index].scope }));
  const assets = targets.map((target) => target.asset);
  const size = readSize(project.id, image);
  const problems = [];
  const notes = [codex ? MARK_NOTE : TOPVIEW_NOTE];
  if (size.problem) problems.push(size.problem);
  else {
    const text = marks.map((mark) => (mark.mask ? maskProblem(mark.mask, size.width, size.height) : boxProblem(mark.box, size.width, size.height))).find(Boolean);
    if (text) throw new InputError(text);
    for (const mark of marks) if (mark.mask) mark.box = maskBox(mark.mask, size.width, size.height).box;
  }

  const planned = marks.map((mark, index) => {
    const asset = assets[index];
    if (mark.scope === 'object') return planObjectMark(project, asset, mark, size, problems, promptFor, codex);
    const references = referencesFor(project, image, asset);
    if (references.problem) problems.push(references.problem);
    if (references.note) notes.push(references.note);
    const region = mark.scope === 'region';
    if (region && !references.wardrobe) {
      problems.push(`${asset.name} belum punya gambar setelan maupun gambar utama, jadi busana di dalam kotak tidak punya acuan. Pakai cakupan wajah saja.`);
    }
    const { inputs, wardrobeAt } = inputsFor(asset, references, mark.scope);
    const crop = size.problem ? null : cropFor(mark.box, size.width, size.height);
    // Petunjuk area hanya bila tanda bisa dikirim: nomornya harus sesudah semua acuan.
    const guideAt = references.identity && (!region || wardrobeAt) ? addGuide(inputs, mark, codex) : null;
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
          brush: mark.mask ? brushLine(mark, crop, guideAt) : null,
        })
      : null;
    return {
      ...mark,
      crop,
      feather: crop ? markFeather(mark) : null,
      assetName: asset.name,
      outfitId: region ? (references.wardrobe?.outfitId ?? null) : null,
      inputs,
      composedPrompt,
      prompt: sendable ? promptFor(composedPrompt, inputs) : null,
    };
  });
  const { job } = panel;
  if (hasActiveJob(panel)) problems.push('Panel ini masih membuat gambar. Tunggu sampai selesai, atau batalkan.');
  // Job gagal yang masih bisa dilanjutkan memegang pesanan Topview yang sudah dibayar; job tandai akan menimpanya.
  else if (job?.nodeId && job.taskId && ['poll', 'download'].includes(job.stage)) {
    problems.push('Panel ini punya pesanan Topview yang gambarnya belum tersalin ke aplikasi. Lanjutkan pesanan itu dulu dari panelnya, baru tandai.');
  }
  const engine = codex
    ? { engine: 'codex', model: CODEX_MODEL, modelName: CODEX_NAME, taskType: MARK_TASK, parameters: { aspectRatio: MARK_ASPECT }, referenceMax: CODEX_REFERENCE_MAX }
    : { engine: 'topview', taskType: TOPVIEW_TASK, ...topviewModel(project, input.model, topviewState?.capabilities, Math.max(...planned.map((mark) => mark.inputs.length)), problems, notes) };
  if (!codex) {
    if (topviewState?.problem) problems.unshift(topviewState.problem);
    // Topview hanya menerima PNG dan JPEG untuk unggahan (kontrak-aset.md 7.4).
    const unsendable = planned.flatMap((mark) => mark.inputs).find((item) => item.file && !mimeOf(item.file));
    if (unsendable) problems.push(`Gambar acuan ${unsendable.file} bukan PNG atau JPEG, jadi tidak bisa diunggah ke Topview. Ganti gambarnya di tab Aset, atau pakai Codex.`);
    const long = planned.find((mark) => mark.prompt && mark.prompt.length > PROMPT_MAX);
    if (long) problems.push(`Prompt tanda ${long.prompt.length} karakter, batas Topview ${PROMPT_MAX}. Pendekkan instruksi tambahan, deskripsi aset atau setelan, atau gaya visual proyek.`);
  }
  return {
    panelId,
    imageId: image.id,
    ...engine,
    image: { width: size.width ?? null, height: size.height ?? null },
    limits: MARK_LIMITS,
    marks: planned,
    estimate: null,
    costEstimate: null,
    balance: null,
    notes,
    problems,
    planSha: sha256(
      JSON.stringify([
        image.id,
        image.file,
        // Coretan ikut hanya bila ada, supaya rencana tanda kotak tetap ber-sha yang sama dengan sebelum bagian 14.
        planned.map((mark) => [mark.box, mark.crop, mark.assetId, mark.scope, mark.inputs.map((item) => item.file ?? null), mark.composedPrompt, ...(mark.mask ? [mark.mask] : [])]),
        // Rencana Codex tetap ber-sha yang sama dengan sebelum ada pilihan mesin.
        ...(codex ? [] : [engine.model, engine.parameters]),
      ]),
    ),
  };
}

/**
 * Permintaan tulis instruksi tambahan dengan Claude (kontrak bagian 3.6). 400 dan 404 dilempar di sini, sebelum Claude
 * dipanggil. `outfit`: setelan yang menjadi acuan busana tanda ini (aturan lampiran yang sama), hanya untuk `region`.
 */
export function markTextRequest(projectId, body) {
  const extra = Object.keys(body).filter((key) => !['panelId', 'imageId', 'assetId', 'scope', 'draft', 'mask'].includes(key));
  if (extra.length) throw new InputError(`Isian tidak dikenal: ${extra.join(', ')}.`);
  for (const key of ['panelId', 'imageId', 'assetId']) {
    if (typeof body[key] !== 'string' || !body[key]) throw new InputError(`${key} wajib diisi.`);
  }
  if (body.scope !== undefined && !MARK_SCOPES.includes(body.scope)) throw new InputError(SCOPE_PROBLEM);
  const draft = body.draft ?? '';
  if (typeof draft !== 'string' || draft.length > MARK_LIMITS.instructionMax) {
    throw new InputError(`Catatan (draft) berupa teks, maksimal ${MARK_LIMITS.instructionMax} karakter.`);
  }
  const brushed = body.mask !== undefined && body.mask !== null;
  const shape = brushed ? maskShapeProblem(body.mask) : null;
  if (shape) throw new InputError(shape);
  const { project, panel, image } = findMarkImage(projectId, body.panelId, body.imageId);
  const { asset, scope } = findTarget(project, body.assetId, body.scope);
  const worn = scope === 'region' ? referencesFor(project, image, asset).wardrobe : null;
  return {
    project,
    panel,
    image,
    asset,
    scope,
    draft: draft.trim(),
    outfit: asset.outfits.find((item) => item.id === worn?.outfitId) ?? null,
    brush: brushed ? brushPlace(project.id, image, body.mask) : null,
  };
}

/** "atas kiri", "kanan", "tengah": letak titik (x, y) di bidang `left`, `top`, `width`, `height` per sepertiga. */
function thirdsPlace(x, y, left, top, width, height) {
  const third = (offset, size, words) => words[offset / size < 1 / 3 ? 0 : offset / size > 2 / 3 ? 2 : 1];
  const words = [third(y - top, height, ['atas', 'tengah', 'bawah']), third(x - left, width, ['kiri', 'tengah', 'kanan'])].filter((word) => word !== 'tengah');
  return words.length ? words.join(' ') : 'tengah';
}

/**
 * Ringkasan coretan untuk bahan Claude (bagian 14.5): jumlah goresan kuas dan letak tiap goresan di kotak tanda, arah
 * sebarannya, bagian kotak yang tercoret, dan letak kotak di gambar. Hanya letak relatif; nama bagian wajah atau tubuh
 * tidak ditebak dari situ. Kotak dipusatkan pada coretan, jadi letak seluruh coretan di kotak hampir selalu "tengah".
 */
function brushPlace(projectId, image, mask) {
  const size = readSize(projectId, image);
  if (size.problem) throw new InputError(size.problem);
  const problem = maskProblem(mask, size.width, size.height);
  if (problem) throw new InputError(problem);
  const { box } = maskBox(mask, size.width, size.height);
  const bounds = maskBounds(mask, box);
  const painted = mask.strokes.filter((stroke) => !stroke.erase);
  const centerOf = (points, axis) => points.reduce((sum, point) => sum + point[axis], 0) / points.length + 0.5;
  const places = [...new Set(painted.map(({ points }) => thirdsPlace(centerOf(points, 0), centerOf(points, 1), box.x, box.y, box.side, box.side)))];
  const [wide, tall] = [bounds.x1 - bounds.x0, bounds.y1 - bounds.y0];
  return {
    strokes: painted.length,
    places,
    spread: wide > 1.5 * tall ? 'melebar mendatar' : tall > 1.5 * wide ? 'memanjang tegak' : 'membulat',
    share: Math.max(1, Math.round(bounds.share * 100)),
    where: thirdsPlace(box.x + box.side / 2, box.y + box.side / 2, 0, 0, size.width, size.height),
  };
}

/** Daftar model gambar Topview canvas proyek, atau alasan belum bisa dibaca (masuk `problems`, bukan galat). */
async function readTopview(project) {
  if (!topview.isConnected()) return { capabilities: null, problem: 'Topview belum terhubung. Hubungkan di Pengaturan, atau pilih Codex.' };
  const { canvasId } = project.settings;
  if (!canvasId) return { capabilities: null, problem: 'Canvas tujuan belum dipilih. Pilih atau buat canvas di tab Pengaturan, atau pilih Codex.' };
  try {
    return { capabilities: await topview.getImageCapabilities(canvasId), problem: null };
  } catch (err) {
    if (err.code === 'NOT_CONNECTED') return { capabilities: null, problem: err.message };
    return { capabilities: null, problem: `Daftar model Topview tidak terbaca: ${err.message}` };
  }
}

/**
 * Perkiraan kredit dan saldo untuk rencana Topview tanpa masalah (bagian 13.3). Perkiraan yang tidak terbaca menahan
 * kirim: tanpa angka, konfirmasi tidak punya arti. Angkanya ikut `planSha`, jadi harga yang berubah sejak konfirmasi
 * dijawab 409.
 */
async function estimateTopview(plan) {
  if (plan.problems.length) return plan;
  try {
    const inputImageCount = Math.max(...plan.marks.map((mark) => mark.inputs.length));
    plan.costEstimate = { ...(await topview.estimateImageCredits({ taskType: TOPVIEW_TASK, model: plan.model, inputImageCount, ...plan.parameters })), at: new Date().toISOString() };
    plan.estimate = plan.costEstimate.credits;
  } catch (err) {
    plan.problems.push(`Perkiraan biaya Topview tidak terbaca, jadi tanda belum bisa dikirim. ${err.message}`);
    return plan;
  }
  plan.balance = await topview.getCredit().catch(() => null);
  plan.planSha = sha256(JSON.stringify([plan.planSha, plan.estimate ?? null]));
  return plan;
}

export async function previewMark(projectId, panelId, input) {
  // 400 dan 404 sebelum memanggil codex login status atau Topview.
  const plan = planMark(projectId, panelId, input);
  if (plan.engine === 'topview') return estimateTopview(planMark(projectId, panelId, input, await readTopview(getProject(projectId))));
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
  const topviewJob = plan.engine === 'topview';
  const job = {
    engine: plan.engine,
    kind: 'mark',
    status: 'queued',
    queuedAt: new Date().toISOString(),
    // Canvas dicatat saat kirim: pesanan yang sudah dibayar tetap dipantau di canvas itu walau pengaturan berganti.
    ...(topviewJob ? { canvasId: getProject(projectId).settings.canvasId } : {}),
    model: plan.model,
    modelName: plan.modelName,
    taskType: plan.taskType,
    parameters: plan.parameters,
    fromImageId: plan.imageId,
    marks: plan.marks.map(({ box, mask, crop, assetId, assetName, scope, instruction, outfitId, composedPrompt, prompt, inputs }) => ({
      id: newId('mk'),
      box,
      ...(mask ? { mask } : {}),
      crop,
      assetId,
      assetName,
      scope,
      instruction,
      outfitId,
      // Codex menerima teks edit dan membungkusnya saat berjalan; Topview menerima teks lengkap dengan penanda acuan.
      prompt: topviewJob ? prompt : composedPrompt,
      attachments: inputs.slice(1), // potongan dibuat saat job berjalan
    })),
    planSha: plan.planSha,
    ...(topviewJob ? { costEstimate: plan.costEstimate } : {}),
  };
  if (topviewJob) enqueueTopviewMark(projectId, panelId, job);
  else enqueueMark(projectId, panelId, job);
  return job;
}
