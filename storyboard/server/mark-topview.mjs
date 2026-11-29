// Tandai lewat model gambar Topview (docs/kontrak-tandai.md bagian 13): teks dengan token acuan Topview, unggah
// potongan dan acuan ke canvas proyek sebelum submit, lalu tempel hasil unduhan. Antrean, submit, refresh, dan unduh
// memakai alur generate yang ada (generate.mjs).
import fsp from 'node:fs/promises';
import path from 'node:path';
import { assetsDir } from './config.mjs';
import * as topview from './topview.mjs';
import { cardSize, findFreeSlot } from './plan.mjs';
import { keepRejected, readMarkSource, storeMarkResult } from './mark-result.mjs';

// Penanda acuan di teks rencana; diganti token <<@shortCode>> node unggahan saat submit (resolveMarkPrompt).
const ref = (number) => `<<@ref${number}>>`;
const REF_PATTERN = / <<@ref(\d+)>>/g;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

export const mimeOf = (file) => MIME[path.extname(file).slice(1).toLowerCase()] || null;

/** Galat yang menjadi job gagal di tahap `mark` (potong atau tempel), bukan tahap Topview. */
export class MarkStageError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.stage = 'mark';
  }
}

/**
 * Teks untuk model Topview dari `composedPrompt` (bagian 4.3 dan 12.3): daftar acuan di awal, satu penanda acuan per
 * gambar (aturan token kontrak-aset.md bagian 8: sebutan pertama token, berikutnya nama), lalu "attachment N" menjadi
 * "image N". Urut `inputs` sama dengan urut lampiran Codex; potongan selalu pertama.
 */
export function topviewMarkPrompt(composedPrompt, inputs) {
  return [
    'Reference images, in input order:',
    ...inputs.map((item, index) => `image ${index + 1} ${ref(index + 1)}: ${item.text}`),
    'Image 1 is the image to edit. Every other image is a reference only: do not copy its pose, framing, background, or lighting.',
    '',
    composedPrompt.replace(/attachment (\d+)/g, 'image $1'),
  ].join('\n');
}

/**
 * Penanda acuan menjadi token `<<@shortCode>>` node ke-N, dengan `mention` di tiap input. Bila satu saja node tanpa
 * shortCode, penanda dibuang dan input tanpa mention: token yang tidak punya input ditolak Topview.
 */
export function resolveMarkPrompt(prompt, nodes) {
  const mentioned = nodes.every((node) => node.shortCode);
  return {
    prompt: prompt.replace(REF_PATTERN, (_, number) => (mentioned ? ` <<@${nodes[number - 1].shortCode}>>` : '')),
    inputs: nodes.map((node) => ({
      role: 'reference_image',
      source: { kind: 'canvas_node', nodeId: node.nodeId },
      ...(mentioned ? { mention: { shortCode: node.shortCode } } : {}),
    })),
  };
}

/**
 * Sebelum submit: potongan dibuat dari gambar asal dan diunggah ke canvas bersama berkas acuan (tanpa kredit), satu
 * media node per gambar. Mengembalikan isian job untuk submit: `inputs`, `prompt`, dan `marks` dengan `inputNodes`.
 */
export async function uploadMarkInputs(project, scene, panel, job) {
  const [mark] = job.marks;
  const read = await readMarkSource(project.id, panel, job, mark);
  if (read.error) throw new MarkStageError(read.error.code, read.error.message);
  const label = `${scene.title} / ${panel.title}`;
  const files = [{ fileName: `${mark.id}-potongan.png`, bytes: read.sent, mime: 'image/png', title: `${label}: potongan tandai` }];
  for (const item of mark.attachments) {
    let bytes;
    try {
      bytes = await fsp.readFile(path.join(assetsDir(project.id), item.file));
    } catch {
      throw new MarkStageError('reference-missing', `Gambar acuan ${item.file} sudah tidak ada. Buka Tandai lagi; tidak ada kredit terpakai.`);
    }
    files.push({ fileName: item.file, bytes, mime: mimeOf(item.file), title: `${label}: acuan tandai ${mark.assetName}` });
  }
  const row = Math.max(0, project.scenes.indexOf(scene));
  const nodes = [];
  for (const file of files) {
    const objectKey = await topview.uploadImage({ canvasId: job.canvasId, fileName: file.fileName, bytes: file.bytes, mime: file.mime });
    const slot = findFreeSlot(await topview.getCanvasNodeBoxes(job.canvasId), row, cardSize('1:1'));
    const media = await topview.createMediaNode({ canvasId: job.canvasId, url: objectKey, mimeType: file.mime, title: file.title, ...slot });
    nodes.push({ nodeId: media.nodeId, shortCode: media.shortCode });
  }
  // shortCode bisa belum ada di jawaban create; dibaca sekali lagi sebelum menyerah ke "image N".
  const missing = nodes.filter((node) => !node.shortCode).map((node) => node.nodeId);
  if (missing.length) {
    const identities = await topview.getNodeIdentities(job.canvasId, missing);
    for (const node of nodes) node.shortCode ||= identities.get(node.nodeId)?.shortCode || null;
  }
  return { ...resolveMarkPrompt(mark.prompt, nodes), marks: [{ ...mark, inputNodes: nodes }] };
}

/**
 * Sesudah unduh: tempel hasil Topview dan simpan versi baru. Kredit sudah terpotong, jadi hasil yang tidak bisa
 * ditempel disimpan ke trash/. `fail(code, message)` mencatat job gagal di tahap `mark`.
 */
export async function finishTopviewMark(project, panel, job, { bytes, extension, actual }, fail) {
  const [mark] = job.marks;
  const read = await readMarkSource(project.id, panel, job, mark);
  if (read.error) return fail(read.error.code, `${read.error.message} ${await keepRejected(project.id, mark, bytes, extension, 'Topview')}`);
  return storeMarkResult({
    projectId: project.id,
    panelId: panel.id,
    job,
    mark,
    ...read,
    bytes,
    extension,
    who: 'Topview',
    image: { model: job.model, modelName: job.modelName, cost: { estimate: job.costEstimate ?? null, actual } },
    record: {
      engine: 'topview',
      model: job.model,
      prompt: job.prompt,
      canvasId: job.canvasId,
      nodeId: job.nodeId,
      taskId: job.taskId,
      inputNodeIds: (mark.inputNodes || []).map((node) => node.nodeId),
      ms: Date.parse(job.startedAt) ? Date.now() - Date.parse(job.startedAt) : null,
    },
    spent: `Memakai kredit Topview (${job.modelName}).`,
    fail,
  });
}
