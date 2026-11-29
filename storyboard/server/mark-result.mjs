// Potong, tempel, dan simpan versi hasil tandai (docs/kontrak-tandai.md bagian 5, 6, dan 13). Dipakai job tandai
// Codex (codex-image.mjs) dan job tandai Topview (generate.mjs), supaya aturan tempel dan rekamannya satu.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { imagesDir, marksDir, trashDir } from './config.mjs';
import { log } from './bus.mjs';
import { PngError, decodePng, encodePng } from './png.mjs';
import { MARK_LIMITS, MarkImageError, boxProblem, cropForCodex, featherFor, maskGuide, maskProblem, pasteMark } from './mark-image.mjs';
import { blackBars, letterbox } from './letterbox.mjs';
import { cinemaBand } from './plan.mjs';
import { addPanelImage, locatePanel, newId } from './store.mjs';

export const SOURCE_MISSING = 'Gambar asal sudah dihapus, jadi bagian yang ditandai tidak bisa ditempel. Tidak ada versi baru.';

/**
 * Bar sinema untuk hasil tempel (kontrak-bar-sinema.md bagian 5). Gambar asal yang ber-bar: baris bar yang sama
 * dihitamkan lagi, karena kotak tanda bisa menyentuh bar; tidak ada berkas asli tanpa bar, sebab tempelannya dibuat di
 * atas gambar yang sudah ber-bar. Gambar asal tanpa bar mengikuti setelan proyek, hanya bila ukurannya tidak berubah
 * supaya kotak tanda tetap pas. Hasil `{ image, cinemaBars?, unboxed? }`.
 */
function markBars(project, panel, origin, image) {
  const had = origin.cinemaBars && !origin.cinemaBars.skipped ? origin.cinemaBars : null;
  if (had) return { image: blackBars(image, had.top, had.bottom), cinemaBars: { ratio: had.ratio, top: had.top, bottom: had.bottom } };
  const band = cinemaBand(project.settings, panel.aspectRatio || project.settings.aspectRatio);
  if (!band) return { image };
  const boxed = letterbox(image, band);
  const size = `${image.width} x ${image.height}`;
  if (!boxed) return { image, cinemaBars: { ratio: band.ratio, skipped: `Gambar ${size} terlalu kecil untuk diberi bar.` } };
  if (boxed.image.width !== image.width || boxed.image.height !== image.height) {
    return { image, cinemaBars: { ratio: band.ratio, skipped: `Gambar asal ${size} tidak berasio frame, jadi hasil Tandai dibiarkan tanpa bar supaya kotak tandanya tetap pas.` } };
  }
  return { image: boxed.image, cinemaBars: { ratio: band.ratio, top: boxed.top, bottom: boxed.bottom }, unboxed: image };
}

/**
 * Gambar asal tanda (`origin`, `source` terurai), potongan PNG yang dikirim (`sent`), dan untuk tanda coretan petunjuk
 * area PNG (`guide`, lampiran Codex). Galat berbentuk `{ error: { code, message } }` untuk tahap `mark`.
 */
export async function readMarkSource(projectId, panel, job, mark) {
  const origin = panel.images.find((image) => image.id === job.fromImageId);
  if (!origin) return { error: { code: 'source-missing', message: SOURCE_MISSING } };
  let source;
  try {
    source = decodePng(await fsp.readFile(path.join(imagesDir(projectId), origin.file)));
  } catch (err) {
    return { error: { code: 'bad-source', message: `Gambar asal tidak bisa dibaca lagi. ${err instanceof PngError ? err.message : 'Berkasnya tidak ada di folder proyek.'}` } };
  }
  if (boxProblem(mark.box, source.width, source.height) || (mark.mask && maskProblem(mark.mask, source.width, source.height))) {
    return { error: { code: 'bad-source', message: 'Ukuran gambar asal berubah sejak pratinjau. Buka Tandai lagi.' } };
  }
  // shortcut: potong, skala, dan tulis PNG berjalan sinkron (sekitar 0,6 detik per langkah pada gambar 1672 x 941,
  // diukur 26 Nov), jadi server diam selama itu; pindahkan ke worker thread bila terasa di layar.
  const sent = encodePng(cropForCodex(source, mark.crop));
  return { origin, source, sent, ...(mark.mask ? { guide: encodePng(maskGuide(mark.mask, mark.box, mark.crop)) } : {}) };
}

/** Hasil yang sudah dibayar tapi tidak ditempel disimpan ke trash/ (tanpa pemilik). Mengembalikan kalimat untuk pesan. */
export async function keepRejected(projectId, mark, bytes, extension, who) {
  const name = `${mark.id}-hasil-ditolak.${extension}`;
  await fsp.mkdir(trashDir(projectId), { recursive: true });
  await fsp.writeFile(path.join(trashDir(projectId), name), bytes);
  return `Hasil ${who} disimpan di trash/${name}.`;
}

/**
 * Menempel hasil (`bytes`, `extension`) ke gambar asal dan menyimpan versi baru yang belum aktif. Hasil yang sudah
 * dibayar (jatah Codex atau kredit Topview) tetapi tidak bisa ditempel disimpan ke trash/ lalu `fail(code, pesan)`.
 * `who`: nama mesin di pesan. `image`: { model, modelName, cost } rekaman versi. `record`: isian tambahan tanda.
 */
export async function storeMarkResult({ projectId, panelId, job, mark, origin, source, sent, bytes, extension, who, image, record, spent, fail }) {
  let current;
  try {
    current = locatePanel(panelId);
  } catch {
    return; // panel dihapus selagi hasilnya dibuat
  }
  const reject = async (code, message) => fail(code, `${message} ${await keepRejected(projectId, mark, bytes, extension, who)}`);
  if (!current.panel.images.some((item) => item.id === job.fromImageId)) return reject('source-missing', SOURCE_MISSING);
  if (extension !== 'png') return reject('not-png', `Hasil ${who} bukan PNG, jadi tidak ditempel.`);
  let picture;
  let pasted;
  try {
    picture = decodePng(bytes);
    pasted = pasteMark(source, picture, mark.box, mark.crop, who, mark.mask ?? null);
  } catch (err) {
    if (err instanceof MarkImageError) return reject(err.code, err.message);
    if (err instanceof PngError) return reject('bad-result', `Hasil ${who} tidak bisa dibaca. ${err.message}`);
    throw err;
  }

  const imageId = newId('img');
  const file = `${imageId}.png`;
  const bars = markBars(current.project, current.panel, origin, pasted.image);
  // Ditulis tanpa chunk tambahan gambar asal: kredensial konten (caBX) terikat pada isi lama.
  const encoded = encodePng(bars.image);
  const unboxedFile = bars.unboxed ? `${imageId}-asli.png` : null;
  const cropFile = `${mark.id}-potongan.png`;
  const resultFile = `${mark.id}-hasil.png`;
  await fsp.mkdir(marksDir(projectId), { recursive: true });
  await fsp.writeFile(path.join(marksDir(projectId), cropFile), sent, { flag: 'wx' });
  await fsp.writeFile(path.join(marksDir(projectId), resultFile), bytes, { flag: 'wx' });
  await fsp.mkdir(imagesDir(projectId), { recursive: true });
  await fsp.writeFile(path.join(imagesDir(projectId), file), encoded, { flag: 'wx' });
  if (unboxedFile) await fsp.writeFile(path.join(imagesDir(projectId), unboxedFile), encodePng(bars.unboxed), { flag: 'wx' });
  if (bars.cinemaBars?.skipped) {
    log('warn', `${current.scene.title} / ${current.panel.title}: bar sinema ${bars.cinemaBars.ratio} tidak ditempel ke hasil tandai ${file}. ${bars.cinemaBars.skipped}`, { projectId });
  }
  const { parameters, prompt, assetIds, outfitIds } = structuredClone(origin);
  addPanelImage(
    panelId,
    {
      id: imageId,
      file,
      bytes: encoded.length,
      model: image.model,
      modelName: image.modelName,
      taskType: 'mark',
      parameters,
      prompt,
      assetIds,
      outfitIds,
      referenceNodeIds: [],
      // Selalu tanpa node walau gambar asal atau hasilnya ada di canvas: isi versi ini gabungan, bukan node itu.
      canvasId: null,
      nodeId: null,
      taskId: null,
      createdAt: new Date().toISOString(),
      cost: image.cost,
      ...(unboxedFile ? { unboxedFile } : {}),
      ...(bars.cinemaBars ? { cinemaBars: bars.cinemaBars } : {}),
      mark: {
        fromImageId: job.fromImageId,
        decision: null,
        decidedAt: null,
        marks: [
          {
            id: mark.id,
            box: mark.box,
            crop: mark.crop,
            feather: mark.mask ? MARK_LIMITS.maskFeather : featherFor(mark.box.side),
            // Coretan utuh supaya hasil bisa ditinjau dan "Tandai lagi" bisa memakainya lagi; batasnya MARK_LIMITS.
            ...(mark.mask ? { mask: mark.mask } : {}),
            assetId: mark.assetId,
            assetName: mark.assetName,
            scope: mark.scope,
            instruction: mark.instruction,
            outfitId: mark.outfitId,
            prompt: mark.prompt,
            references: mark.attachments.map(({ role, kind, imageId: id, file: name }) => ({ role, kind, imageId: id, file: name })),
            cropFile,
            resultFile,
            resultSize: { width: picture.width, height: picture.height },
            seam: pasted.seam,
            ...record,
          },
        ],
      },
    },
    { activate: false },
  );
  log('info', `${current.scene.title} / ${current.panel.title}: versi hasil tandai tersimpan (${file}), belum dijadikan gambar aktif. ${spent}`, { projectId });
}
