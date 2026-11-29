// Kunci struktur wajah (fitur Tia 29 Nov 2026, docs/kontrak-kunci-wajah.md). Proyek dibuat lewat API per tes, Karakter
// bergambar lewat rute unggah aplikasi. Panel Codex dibandingkan dengan composedPrompt dari generate/preview server
// (tanpa menjalankan Codex). Panel Topview butuh acuan `ready` dan daftar model, yang tidak ada di lab tanpa Topview:
// tes batas 4000 mengubah jawaban status Topview, model, dan proyek di browser, jadi yang diuji hanya salinan klien
// (pratinjau dan pesan batas di panel). Paragrafnya ditulis ulang di sini, tidak diimpor, supaya pergeseran kalimat tertangkap.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import pngjs from 'pngjs';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { KEY_VARIANT_BASE_PROMPT, SEED } from '../../scripts/seed.mjs';

const FACE_LOCK =
  'Face lock, overriding any camera, pose, light or alternate-take direction: every referenced character keeps the exact face structure of their reference images. Do not change skull or jaw shape, eyes, nose, lips, brows, ears, hairline, proportions, skin tone or age. The face matches the references from every angle; the left and right profiles of a 3-in-1 face sheet, when given, set the side view. Expressions may change, face structure may not.';
const SWITCH = 'Jangan ubah wajah karakter dari acuannya';
const LOCK_SENTENCE = 'Aturan kunci wajah menyumbang 448 karakter; sakelarnya ada di Pengaturan.';
const LIMIT = 4000;

function png(shade: number) {
  const image = new pngjs.PNG({ width: 8, height: 8 });
  image.data.fill(shade);
  for (let at = 3; at < image.data.length; at += 4) image.data[at] = 255;
  return pngjs.PNG.sync.write(image);
}

async function upload(baseUrl: string, projectId: string, assetId: string, kind: 'images' | 'faces', shade: number) {
  const res = await fetch(`${baseUrl}/api/projects/${projectId}/assets/${assetId}/${kind}?name=uji-${shade}.png`, {
    method: 'POST',
    headers: { 'content-type': 'image/png' },
    body: png(shade),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`unggah ${kind} -> ${res.status}: ${data.error}`);
  return data.asset;
}

type Asset = { kind: 'character' | 'prop'; image: boolean; faces?: number };

/** Proyek dengan satu panel yang memilih aset `assets`. `codex`: model panel Codex; selain itu ikut model proyek. */
async function lockProject(baseUrl: string, assets: Asset[], { codex = true, prompt = 'Rani menari di aula.', style = 'Gaya uji kunci wajah.' } = {}) {
  const api = nitemovie(baseUrl);
  const projectId = await api.newProject(namaUnik('Proyek kunci wajah'), { stylePrompt: style });
  const assetIds: string[] = [];
  for (const [index, asset] of assets.entries()) {
    const id = await api.newAsset(projectId, {
      kind: asset.kind,
      name: asset.kind === 'character' ? `Rani Kunci ${index + 1}` : `Kotak Kunci ${index + 1}`,
      description: asset.kind === 'character' ? 'Penari berkerudung biru.' : 'Kotak kayu.',
    });
    if (asset.image) await upload(baseUrl, projectId, id, 'images', 40 + index * 30);
    for (let n = 0; n < (asset.faces ?? 0); n += 1) await upload(baseUrl, projectId, id, 'faces', 120 + n * 20);
    assetIds.push(id);
  }
  const sceneId = await api.newScene(projectId, { title: 'Scene Kunci' });
  const panelId = await api.newPanel(projectId, sceneId, { title: 'Panel kunci', prompt, assetIds, ...(codex ? { model: 'codex' } : {}) });
  return { api, projectId, panelId, assetIds };
}

const finalTexts = (browser: any) =>
  browser.evaluate(() => [...document.querySelectorAll('section.panel-assets pre.plan-prompt')].map((node) => node.textContent || ''));

const assetRegion = (screen: any) => screen.getByRole('region', 'Aset di panel ini');
const openFinal = async (screen: any) => assetRegion(screen).getByText('Lihat prompt akhir').tap();
const sectionLink = (screen: any, name: RegExp) => screen.getByRole('navigation', 'Bagian proyek').getByRole('link', { name });

describe('kunci struktur wajah', { tags: ['smoke'] }, () => {
  test('proyek tanpa isian faceLock: sakelar menyala dan Lihat prompt akhir diakhiri paragraf kunci wajah, sama dengan server', async ({ app, screen, browser }) => {
    const { api, projectId, panelId } = await lockProject(app.baseUrl, [{ kind: 'character', image: true, faces: 1 }]);
    const settings = (await api.project(projectId)).settings;
    await app.open(projectPath(projectId, 'pengaturan'));
    await expect(screen.getByRole('switch', SWITCH)).toBeChecked();
    await sectionLink(screen, /^Scene\b/).tap();

    await openFinal(screen);

    const { items } = await api.preview(projectId, [panelId]);
    await expect.poll(async () => (await finalTexts(browser))[0]?.split('\n\n').at(-1)).toBe(FACE_LOCK);
    expect('faceLock' in settings, 'proyek baru tidak menulis isian faceLock').toBe(false);
    expect((await finalTexts(browser))[0]).toBe(items[0].composedPrompt);
    expect(items[0].composedPrompt.endsWith(`\n\n${FACE_LOCK}`)).toBe(true);
  });

  test('sakelar dipakai dengan keyboard: Tab sampai sakelar, cincin fokus terlihat, Spasi mematikan dan tersimpan sesudah muat ulang', async ({ app, screen, browser }) => {
    const { api, projectId } = await lockProject(app.baseUrl, [{ kind: 'character', image: true }]);
    await app.open(projectPath(projectId, 'pengaturan'));
    const toggle = screen.getByRole('switch', SWITCH);
    await toggle.waitFor();
    // Kontrol sebelum sakelar: rasio bar sinema (bagian di atasnya).
    await screen.getByRole('combobox', 'Rasio bagian yang terlihat').focus();

    await browser.keyboard.press('Tab');
    await expect(toggle).toBeFocused();
    const ring = await browser.evaluate(() => {
      const node = document.activeElement as HTMLElement;
      const style = getComputedStyle(node);
      return { focusVisible: node.matches(':focus-visible'), outline: `${style.outlineStyle} ${style.outlineWidth}` };
    });
    await browser.keyboard.press('Space');
    await expect.poll(async () => (await api.project(projectId)).settings.faceLock, { timeout: 5000 }).toBe(false);
    await expect(screen.getByTestId('face-lock-hint')).toHaveText('Prompt hanya membawa kalimat acuan biasa. Wajah bisa bergeser saat sudut kamera atau pose berubah.');
    await browser.reload();
    await expect(screen.getByRole('switch', SWITCH)).not.toBeChecked();
    await screen.getByRole('switch', SWITCH).focus();
    await browser.keyboard.press('Space');

    await expect.poll(async () => (await api.project(projectId)).settings.faceLock, { timeout: 5000 }).toBe(true);
    expect(ring).toEqual({ focusVisible: true, outline: 'solid 2px' });
    await expect(screen.getByTestId('face-lock-hint')).toContainText('Untuk Topview, aturan ini memakai 448 karakter dari batas 4000.');
  });

  test('sakelar dimatikan di Pengaturan: paragraf hilang dari Lihat prompt akhir dan dari rencana server', async ({ app, screen, browser }) => {
    const { api, projectId, panelId } = await lockProject(app.baseUrl, [{ kind: 'character', image: true, faces: 2 }]);
    await app.open(projectPath(projectId));
    await openFinal(screen);
    await expect.poll(async () => (await finalTexts(browser))[0]?.endsWith(FACE_LOCK)).toBe(true);
    const on = (await finalTexts(browser))[0];
    await sectionLink(screen, /^Pengaturan\b/).tap();

    await screen.getByRole('switch', SWITCH).uncheck();
    await expect.poll(async () => (await api.project(projectId)).settings.faceLock, { timeout: 5000 }).toBe(false);
    await sectionLink(screen, /^Scene\b/).tap();
    await openFinal(screen);

    await expect.poll(async () => (await finalTexts(browser))[0]).toBe(on.slice(0, -(FACE_LOCK.length + 2)));
    const { items } = await api.preview(projectId, [panelId]);
    expect(items[0].composedPrompt).toBe((await finalTexts(browser))[0]);
    expect(items[0].composedPrompt).not.toContain('Face lock');
  });

  test.for([
    ['panel tanpa aset', [] as Asset[]],
    ['acuan hanya Prop bergambar', [{ kind: 'prop', image: true }] as Asset[]],
    ['Karakter tanpa gambar (hanya teks)', [{ kind: 'character', image: false }] as Asset[]],
  ] as [string, Asset[]][])('%s: Lihat prompt akhir dan rencana server tanpa paragraf kunci wajah', async ([, assets], { app, screen, browser }) => {
    const { api, projectId, panelId } = await lockProject(app.baseUrl, assets);
    await app.open(projectPath(projectId));

    await openFinal(screen);

    await expect.poll(async () => (await finalTexts(browser)).length).toBe(1);
    const { items } = await api.preview(projectId, [panelId]);
    expect((await finalTexts(browser))[0]).toBe(items[0].composedPrompt);
    expect(items[0].composedPrompt).not.toContain('Face lock');
  });

  test('isian faceLock selain true atau false ditolak 400 dengan pesannya', async ({ app }) => {
    const { api, projectId } = await lockProject(app.baseUrl, []);

    const bad = await api.attempt('PATCH', `/projects/${projectId}/settings`, { faceLock: 'ya' });

    expect(bad).toMatchObject({ status: 400, error: 'Isian "faceLock" harus true atau false.' });
    expect('faceLock' in (await api.project(projectId)).settings).toBe(false);
  });

  test('lembar Codex 3 varian dengan Karakter bergambar: prompt lembar diakhiri paragraf kunci wajah', async ({ app }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek kunci lembar'));
    const charId = await api.newAsset(projectId, { kind: 'character', name: 'Rani Lembar', description: 'Penari berkerudung biru.' });
    await upload(app.baseUrl, projectId, charId, 'images', 50);
    const sceneId = await api.newScene(projectId, { title: 'Scene Kunci Lembar' });
    const parentId = await api.newPanel(projectId, sceneId, { title: 'Induk kunci', prompt: 'Empat shot penari.', storyboardSheet: true, model: 'codex' });
    for (const n of [1, 2, 3, 4]) await api.newPanel(projectId, sceneId, { title: `Shot kunci ${n}`, prompt: `Shot ${n} penari.`, ...(n === 1 ? { assetIds: [charId] } : {}) }, parentId);

    const { items } = await api.preview(projectId, [parentId], { variants: 3 });

    expect(items[0].variants).toBe(3);
    expect(items[0].composedPrompt.endsWith(`\n\n${FACE_LOCK}`)).toBe(true);
  });

  test('varian berarahan 2 dan 3 membawa arahan di depan dan paragraf kunci wajah utuh di akhir, juga di dialog Gambar', async ({ app, screen, browser }) => {
    // Kelompok dibuat seed lewat startVariants dan nextVariant aplikasi dari prompt dasar yang diakhiri paragraf ini.
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.kunciVarian);
    const parent = await api.panelByTitle(projectId, 'Induk kunci varian');
    const prompts = Object.fromEntries(parent.images.map((image: any) => [image.variantOf.index, image.prompt as string]));
    await app.open(projectPath(projectId));
    await screen.getByRole('region', 'Varian lembar storyboard').getByRole('button', 'Varian 3 dari 3. Buka ukuran penuh.').tap();

    await screen.getByRole('dialog', 'Scene Kunci Varian / Induk kunci varian').getByText('Lihat prompt yang dikirim').tap();

    const sent = await browser.evaluate(() => document.querySelector('dialog[open] pre.plan-prompt')!.textContent);
    expect(prompts[1]).toBe(`${KEY_VARIANT_BASE_PROMPT}\n\n${FACE_LOCK}`);
    for (const index of [2, 3]) {
      expect(prompts[index].startsWith(`Alternate take ${index} of this image: `), `varian ${index} diawali arahan`).toBe(true);
      expect(prompts[index].endsWith(`${KEY_VARIANT_BASE_PROMPT}\n\n${FACE_LOCK}`), `varian ${index} diakhiri paragraf`).toBe(true);
    }
    expect(sent).toBe(prompts[3]);
  });
});

/**
 * Jawaban Topview tiruan di browser ini: tersambung, satu canvas, satu model gambar yang menerima reference_image, dan
 * Karakter proyek terpasang `ready` di canvas itu. Server tidak tahu apa-apa soal ini.
 */
async function fakeTopviewReady(browser: any, baseUrl: string, projectId: string) {
  await browser.route(`${baseUrl}/api/topview/status`, (route: any) => route.fulfill({ json: { connected: true, credit: null } }));
  await browser.route(`${baseUrl}/api/projects/${projectId}/models*`, (route: any) =>
    route.fulfill({
      json: {
        models: [
          {
            model: 'topview-tiruan',
            name: 'Topview tiruan',
            modelName: 'Topview tiruan',
            enums: { aspectRatio: ['16:9'] },
            tasks: { text_to_image: { roles: [] }, image_edit: { roles: [{ role: 'reference_image', max: 5 }] } },
          },
        ],
      },
    }),
  );
  await browser.route(`${baseUrl}/api/projects/${projectId}/video-models*`, (route: any) => route.fulfill({ json: { models: [], capabilityVersion: null } }));
  await browser.route(`${baseUrl}/api/projects/${projectId}`, async (route: any) => {
    if (route.request.method !== 'GET') return route.continue();
    const project = await (await route.fetch()).json();
    project.settings = { ...project.settings, canvasId: 'cv_tiruan', canvasName: 'Canvas tiruan', model: 'topview-tiruan' };
    project.assets = project.assets.map((asset: any, index: number) => ({
      ...asset,
      topview: { cv_tiruan: { nodeId: `node_${index}`, consistencyStatus: 'projected', shortCode: `ref${index + 1}`, primaryImageId: asset.activeImageId, faceNodeIds: [] } },
    }));
    await route.fulfill({ json: project });
  });
}

describe('kunci struktur wajah, panel Topview', { tags: ['smoke'] }, () => {
  test.for([
    ['menyala', true],
    ['mati', false],
  ] as [string, boolean][])('prompt Topview lewat 4000 karakter, kunci wajah %s: pesan batas menyebut sumbangan 448 karakter hanya saat menyala', async ([, lock], { app, screen, browser }) => {
    const prompt = 'Rani menari di bawah lampu sorot aula kantor. '.repeat(76).trim();
    const { api, projectId } = await lockProject(app.baseUrl, [{ kind: 'character', image: true }], { codex: false, prompt });
    if (!lock) await api.settings(projectId, { faceLock: false });
    await fakeTopviewReady(browser, app.baseUrl, projectId);

    await app.open(projectPath(projectId));
    await openFinal(screen);

    // Prompt dipilih supaya hanya paragraf kunci wajah yang membuatnya lewat batas: mati berarti kembali muat.
    await expect.poll(async () => (await finalTexts(browser)).length).toBe(1);
    const text = (await finalTexts(browser))[0] as string;
    expect(text.includes('Identity reference <<@ref1>>'), 'Karakter terkirim sebagai acuan Topview').toBe(true);
    const alert = assetRegion(screen).getByRole('alert');
    if (lock) {
      await expect(alert).toContainText(`batas Topview ${LIMIT}`);
      const message = (await alert.textContent()) as string;
      expect(text.endsWith(`\n\n${FACE_LOCK}`)).toBe(true);
      expect(text.length).toBeGreaterThan(LIMIT);
      expect(text.length - (FACE_LOCK.length + 2)).toBeLessThanOrEqual(LIMIT);
      expect(message.startsWith(`Prompt akhir ${text.length} karakter, batas Topview ${LIMIT}.`), message).toBe(true);
      expect(message.endsWith(LOCK_SENTENCE), message).toBe(true);
    } else {
      await expect(assetRegion(screen).getByText(`${text.length} / ${LIMIT}`)).toBeVisible();
      await expect(alert).toHaveCount(0);
      expect(text).not.toContain('Face lock');
      expect(text.length).toBeLessThanOrEqual(LIMIT);
      expect(text.length + FACE_LOCK.length + 2).toBeGreaterThan(LIMIT);
    }
  });
});
