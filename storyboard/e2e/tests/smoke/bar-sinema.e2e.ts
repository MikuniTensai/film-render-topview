// Bar hitam sinema (docs/kontrak-bar-sinema.md, installer 28 Nov 2026 22:29). Setelan dan prompt memakai proyek baru
// lewat API. Potongan ber-bar memakai seed "Uji Bar Varian" (dua varian lembar PNG 2 x 2, sel 320 x 180, setelan bar
// bawaan), dan keterangan JPEG memakai seed "Uji Bar JPEG" (gambar disimpan lewat writePanelImage aplikasi).
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import pngjs from 'pngjs';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED, VARIANT_SUBS } from '../../scripts/seed.mjs';

const CHECKBOX = 'Tempel bar hitam atas dan bawah ke hasil generate';
const RATIO = 'Rasio bagian yang terlihat';
const panelSentence = (ratio: string, percent: string) =>
  `Compose for a ${ratio} cinema crop: the top and bottom ${percent}% of the image will be covered by black bars afterwards`;
const sheetSentence = (ratio: string, percent: string) =>
  `Compose every frame for a ${ratio} cinema crop: the top and bottom ${percent}% of each frame will be covered by black bars afterwards`;

/**
 * Proyek baru bermodel Codex dengan satu panel, supaya rencana server bisa dibaca tanpa Topview. Sejak 29 Nov 2026
 * "Lihat prompt akhir" tampil di semua panel. Aset di panel ini tetap dipertahankan: tes kalimat per rasio di bawah
 * menjaga keadaan ketiga PanelAssets (panel beraset), sedangkan proyek tanpa aset dan panel tanpa aset diuji di
 * prompt-akhir-tanpa-aset.e2e.ts.
 */
async function panelProject(baseUrl: string, settings: Record<string, unknown> = {}) {
  const api = nitemovie(baseUrl);
  const projectId = await api.newProject(namaUnik('Proyek bar'));
  if (Object.keys(settings).length) await api.settings(projectId, settings);
  const assetId = await api.newAsset(projectId, { kind: 'character', name: 'Penari Bar', description: 'Woman, red dress.' });
  const sceneId = await api.newScene(projectId, { title: 'Scene Bar' });
  const panelId = await api.newPanel(projectId, sceneId, { title: 'Panel bar', prompt: `@{${assetId}} berdiri di tengah panggung.`, model: 'codex' });
  return { api, projectId, sceneId, panelId };
}

/** Baris piksel yang seluruhnya hitam pekat, dari atas atau dari bawah, pada PNG yang disajikan server. */
function blackRows(bytes: Buffer) {
  const { width, height, data } = pngjs.PNG.sync.read(bytes);
  const black = (y: number) => {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      if (data[at] !== 0 || data[at + 1] !== 0 || data[at + 2] !== 0) return false;
    }
    return true;
  };
  let top = 0;
  while (top < height && black(top)) top += 1;
  let bottom = 0;
  while (bottom < height && black(height - 1 - bottom)) bottom += 1;
  return { width, height, top, bottom };
}

describe('bar hitam sinema', { tags: ['smoke'] }, () => {
  test('proyek tanpa isian bar tampil tercentang 2.39:1 di Pengaturan tanpa menulis isian', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek bar bawaan'));

    await app.open(projectPath(projectId, 'pengaturan'));

    await expect(screen.getByRole('checkbox', CHECKBOX)).toBeChecked();
    await expect(screen.getByRole('combobox', RATIO)).toHaveValue('2.39:1');
    await expect(screen.getByTestId('bar-hint')).toContainText('masing-masing 12,8% tinggi gambar');
    const { settings } = await api.project(projectId);
    expect(Object.keys(settings).filter((key) => key.startsWith('cinema'))).toEqual([]);
  });

  test('rasio bar yang diganti bertahan sesudah muat ulang', async ({ app, screen, browser }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek bar rasio'));
    await app.open(projectPath(projectId, 'pengaturan'));

    await screen.getByRole('combobox', RATIO).selectOption('2:1');
    await expect.poll(async () => (await api.project(projectId)).settings.cinemaBarsRatio, { timeout: 5000 }).toBe('2:1');
    await browser.reload();

    await expect(screen.getByRole('combobox', RATIO)).toHaveValue('2:1');
    await expect(screen.getByTestId('bar-hint')).toContainText('masing-masing 5,6% tinggi gambar');
  });

  test('centang bar yang dimatikan bertahan sesudah muat ulang', async ({ app, screen, browser }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek bar mati'));
    await app.open(projectPath(projectId, 'pengaturan'));

    await screen.getByRole('checkbox', CHECKBOX).uncheck();
    await expect.poll(async () => (await api.project(projectId)).settings.cinemaBars, { timeout: 5000 }).toBe(false);
    await browser.reload();

    await expect(screen.getByRole('checkbox', CHECKBOX)).toBeChecked({ checked: false });
    await expect(screen.getByRole('combobox', RATIO)).toBeDisabled();
    await expect(screen.getByTestId('bar-hint')).toHaveText('Hasil generate disimpan apa adanya, tanpa bar.');
  });

  test.for([
    ['2.39:1', '12.8'],
    ['2:1', '5.6'],
    ['1.85:1', '2'],
  ])('prompt panel memuat kalimat komposisi %s dengan bar %s%% di layar dan di rencana server', async ([ratio, percent], { app, screen }) => {
    const { api, projectId, panelId } = await panelProject(app.baseUrl, { cinemaBarsRatio: ratio });
    await app.open(projectPath(projectId));

    await screen.getByRole('region', 'Aset di panel ini').getByText('Lihat prompt akhir').tap();

    await expect(screen.getByRole('region', 'Aset di panel ini').getByText(panelSentence(ratio, percent), { exact: false })).toBeVisible();
    const { items } = await api.preview(projectId, [panelId]);
    expect(items[0].composedPrompt).toContain(`${panelSentence(ratio, percent)}, so keep every face`);
    expect(items[0].cinema).toEqual({ ratio, percent: Number(percent) });
  });

  test('prompt lembar dari sub adegan memuat kalimat komposisi tiap frame', async ({ app }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek bar lembar'));
    const sceneId = await api.newScene(projectId, { title: 'Scene Bar Lembar' });
    const parentId = await api.newPanel(projectId, sceneId, { title: 'Induk bar', prompt: 'Tiga shot.', storyboardSheet: true, model: 'codex' });
    for (const n of [1, 2, 3]) await api.newPanel(projectId, sceneId, { title: `Shot bar ${n}`, prompt: `Shot ${n} penari.` }, parentId);

    const { items } = await api.preview(projectId, [parentId]);

    expect(items[0].composedPrompt).toContain(sheetSentence('2.39:1', '12.8'));
    expect(items[0].composedPrompt).not.toContain('Compose for a');
  });

  test('centang mati: prompt panel tanpa kalimat bar', async ({ app }) => {
    const { api, projectId, panelId } = await panelProject(app.baseUrl, { cinemaBars: false });

    const { items } = await api.preview(projectId, [panelId]);

    expect(items[0].composedPrompt).not.toContain('cinema crop');
    expect(items[0].cinema).toBeUndefined();
  });

  test('Pakai lembar ini pada varian PNG membuat potongan sub ber-bar hitam atas dan bawah', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.barVarian);
    await app.open(projectPath(projectId));
    await screen.getByRole('region', 'Varian lembar storyboard').getByRole('listitem').filter({ hasText: 'Varian 1 dari 2' }).getByRole('button', 'Pakai lembar ini').tap();
    await screen.getByRole('status').filter({ hasText: 'Varian 1 dipakai' }).waitFor();

    await screen.getByRole('navigation', 'Daftar scene').getByRole('button', { name: new RegExp(VARIANT_SUBS[0]) }).tap();

    await expect(screen.getByText(/· bar sinema 2\.39:1$/)).toBeVisible();
    const sub = await api.panelByTitle(projectId, VARIANT_SUBS[0]);
    const crop = sub.images.find((image) => image.id === sub.activeImageId)!;
    expect(crop.cinemaBars).toEqual({ ratio: '2.39:1', top: 23, bottom: 23 });
    const boxed = blackRows((await api.imageFile(projectId, crop.file)).bytes!);
    // 320 x 180, pita 2.39:1 setinggi 134 px: 23 baris hitam di atas dan di bawah (12,8%), baris pita tidak hitam.
    expect(boxed).toEqual({ width: 320, height: 180, top: 23, bottom: 23 });
    const original = blackRows((await api.imageFile(projectId, crop.unboxedFile!)).bytes!);
    expect(original).toEqual({ width: 320, height: 180, top: 0, bottom: 0 });
  });

  test('JPEG yang tidak bisa diberi bar disimpan apa adanya dengan keterangan di layar', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.barJpeg);

    await app.open(projectPath(projectId));

    await expect(
      screen.getByText('Bar sinema 2.39:1 belum menempel di berkas ini. Berkas JPG tidak bisa diolah di server (hanya PNG). Gambarnya disimpan apa adanya.'),
    ).toBeVisible();
    await expect(screen.getByText(/· bar sinema 2\.39:1 belum menempel di berkas ini$/)).toBeVisible();
    const panel = await api.panelByTitle(projectId, 'Panel JPEG');
    const image = panel.images[0];
    expect(image.cinemaBars).toEqual({ ratio: '2.39:1', skipped: 'Berkas JPG tidak bisa diolah di server (hanya PNG).' });
    expect(image.unboxedFile).toBeUndefined();
    const { bytes } = await api.imageFile(projectId, image.file);
    expect([...bytes!.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  });
});
