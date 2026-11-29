// Rekomendasi durasi, tempo, dan "Buat klip per sub" di editor klip dan dialog Generate klip (keluhan Ay 29 Nov 2026,
// kontrak-video.md butir 15). Proyek baru per tes (helpers/klip-claude.ts); Topview tiruan di browser, pratinjau dihitung
// planClip aplikasi (helpers/klip-wajah.ts). Server uji tanpa Topview tidak bisa membuat gambar panel, jadi lembar
// storyboard dan gambar sub disuntik ke GET proyek di browser, dan POST sub-clips dicatat lalu dijawab di browser; isi
// rute itu di server diuji test/klip-per-sub-api.test.mjs.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { clipProject, openClip } from '../../helpers/klip-claude.ts';
import { fakeVideoTopview, sentPrompts } from '../../helpers/klip-wajah.ts';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';

type Json = Record<string, any>;

const dialog = (screen: any) => screen.getByRole('dialog', 'Generate klip');
const flush = (browser: any) => browser.evaluate(async () => (await import('/js/store.js')).flushSaves());
const storedClip = async (baseUrl: string, projectId: string, clipId: string) =>
  (await nitemovie(baseUrl).project(projectId)).scenes.flatMap((scene: Json) => scene.clips).find((clip: Json) => clip.id === clipId);

/** Klip teks ke video berdurasi 30 detik untuk satu beat aksi (rekomendasi 4 detik). */
async function longClip(app: any, screen: any, browser: any) {
  const setup = await clipProject(app.baseUrl);
  await nitemovie(app.baseUrl).call('PATCH', `/projects/${setup.projectId}/clips/${setup.clipId}`, { params: { duration: 30 } });
  await fakeVideoTopview(browser, app.baseUrl, setup.projectId);
  await app.open(projectPath(setup.projectId));
  await openClip(screen, browser);
  return setup;
}

/**
 * Panel induk "Induk lembar" dengan dua sub berkarakter; GET proyek di browser melihat lembar storyboard aktif di induk
 * dan gambar di tiap sub. `sheetFrame`: klip memakai lembar itu sebagai frame awal Dari gambar panel.
 */
async function sheetProject(app: any, screen: any, browser: any, { sheetFrame = false } = {}) {
  const setup = await clipProject(app.baseUrl);
  const api = nitemovie(app.baseUrl);
  const parentId = await api.newPanel(setup.projectId, setup.sceneId, { title: 'Induk lembar' });
  const subIds = [
    await api.newPanel(setup.projectId, setup.sceneId, { title: 'Sub satu', prompt: `@{${setup.ids[0]}} waves.` }, parentId),
    await api.newPanel(setup.projectId, setup.sceneId, { title: 'Sub dua', prompt: 'The door opens.' }, parentId),
  ];
  const image = (id: string, extra: Json = {}) => ({ id, file: `${id}.png`, model: 'seedream-5.5', taskType: 'text_to_image', canvasId: 'canvas_uji_ksc', nodeId: `node_${id}`, parameters: {}, createdAt: '2026-11-29T00:00:00.000Z', ...extra });
  const override = (project: Json) => {
    for (const panel of project.scenes.flatMap((scene: Json) => scene.panels)) {
      if (panel.id === parentId) Object.assign(panel, { images: [image('img_e2e_sheet', { taskType: 'compose', storyboard: { panelIds: subIds, frames: 2, columns: 2, rows: 1, subs: true } })], activeImageId: 'img_e2e_sheet' });
      const index = subIds.indexOf(panel.id);
      if (index >= 0) Object.assign(panel, { images: [image(`img_e2e_s${index + 1}`)], activeImageId: `img_e2e_s${index + 1}` });
    }
    if (sheetFrame) {
      const clip = project.scenes.flatMap((scene: Json) => scene.clips).find((item: Json) => item.id === setup.clipId);
      Object.assign(clip, { mode: 'image_to_video', startFrame: { panelId: parentId, imageId: 'img_e2e_sheet' } });
    }
    return project;
  };
  await fakeVideoTopview(browser, app.baseUrl, setup.projectId, { override });
  const requests: Json[] = [];
  await browser.route(`${app.baseUrl}/api/projects/${setup.projectId}/scenes/*/sub-clips`, async (route: any) => {
    requests.push(JSON.parse(route.request.postData || '{}'));
    const project = override(await api.project(setup.projectId));
    const scene = project.scenes.find((item: Json) => item.id === setup.sceneId);
    const made = subIds.map((subId, index) => ({
      ...scene.clips[0],
      id: `vc_e2e00000000${index + 1}`,
      title: index ? 'Sub dua' : 'Sub satu',
      mode: 'image_to_video',
      tempo: 'normal',
      params: {},
      startFrame: { panelId: subId, imageId: `img_e2e_s${index + 1}` },
    }));
    scene.clips.push(...made);
    await route.fulfill({ json: { project, clipIds: made.map((clip) => clip.id), skipped: [] } });
  });
  await app.open(projectPath(setup.projectId));
  await openClip(screen, browser);
  return { ...setup, parentId, subIds, requests };
}

describe('durasi dan tempo klip', { tags: ['smoke'] }, () => {
  test('editor: rekomendasi durasi tampil dengan peringatan, Pakai rekomendasi menyimpan 4 detik', async ({ app, screen, browser }) => {
    const { projectId, clipId } = await longClip(app, screen, browser);
    const advice = screen.getByTestId('rekomendasi-durasi');
    await expect(advice).toContainText('Rekomendasi: 4 detik (1 beat aksi).');
    await expect(advice).toContainText('Durasi 30 detik akan terasa lambat.');

    await screen.getByRole('button', { name: 'Pakai rekomendasi', exact: true }).tap();

    await expect(screen.getByRole('button', { name: 'Pakai rekomendasi', exact: true })).toHaveCount(0);
    await expect(screen.getByTestId('rekomendasi-durasi')).not.toContainText('terasa lambat');
    await flush(browser);
    expect((await storedClip(app.baseUrl, projectId, clipId)).params.duration).toBe(4);
  });

  test('dialog Generate klip: durasi dibanding rekomendasi, Pakai rekomendasi untuk semua klip menyimpan dan memuat ulang', async ({ app, screen, browser }) => {
    const { projectId, clipId } = await longClip(app, screen, browser);
    await screen.getByRole('button', { name: 'Generate klip', exact: true }).tap();
    const row = dialog(screen).getByTestId('durasi-vs-rekomendasi');
    await expect(row).toContainText('Durasi 30 detik');
    await expect(row).toContainText('rekomendasi 4 detik (1 beat aksi)');
    await expect(dialog(screen).getByText('Durasi ini akan terasa lambat.')).toBeVisible();

    await dialog(screen).getByRole('button', 'Pakai rekomendasi untuk semua klip').tap();

    await expect(dialog(screen).getByTestId('durasi-vs-rekomendasi')).toContainText('Durasi 4 detik');
    await expect(dialog(screen).getByText('Durasi ini akan terasa lambat.')).toHaveCount(0);
    expect((await storedClip(app.baseUrl, projectId, clipId)).params.duration).toBe(4);
  });

  test('editor: Tempo Lambat tersimpan dan prompt yang dikirim membawa slow motion disengaja', async ({ app, screen, browser }) => {
    const { projectId, clipId } = await longClip(app, screen, browser);
    await expect(screen.getByRole('radio', { name: /^Normal/ })).toBeChecked();

    await screen.getByRole('radio', { name: /^Lambat/ }).tap();

    await expect(screen.getByRole('radio', { name: /^Lambat/ })).toBeChecked();
    await flush(browser);
    expect((await storedClip(app.baseUrl, projectId, clipId)).tempo).toBe('lambat');
    await screen.getByRole('button', { name: 'Generate klip', exact: true }).tap();
    await dialog(screen).getByText('Lihat prompt yang dikirim').tap();
    const [shown] = await sentPrompts(browser);
    expect(shown.split('\n\n')).toContain('Deliberate slow motion.');
    expect(shown).not.toContain('no slow motion');
  });

  test('lembar sebagai frame awal: editor menahan klip dan Buat klip per sub mengirim panel lembar', async ({ app, screen, browser }) => {
    const { parentId, requests } = await sheetProject(app, screen, browser, { sheetFrame: true });
    await expect(screen.getByText('Lembar storyboard tidak bisa jadi frame awal.')).toBeVisible();

    await screen.getByRole('button', { name: 'Buat klip per sub', exact: true }).tap();

    await expect(screen.getByText('2 klip dibuat, satu per sub adegan.', { exact: false })).toBeVisible();
    expect(requests).toEqual([{ panelId: parentId, faceMode: true }]);
  });

  test('daftar klip scene: tombol Buat klip per sub untuk panel berlembar membuka klip sub pertama', async ({ app, screen, browser }) => {
    const { parentId, requests } = await sheetProject(app, screen, browser);

    // Label memakai kode panel, bukan judul, supaya tidak bentrok dengan tombol panel bernama sama di daftar scene.
    await screen.getByRole('button', 'Buat klip per sub: Panel 01').tap();

    await expect(screen.getByText('Klip lama scene ini tetap ada', { exact: false })).toBeVisible();
    await expect(screen.getByLabel('Judul klip')).toHaveValue('Sub satu');
    expect(requests).toEqual([{ panelId: parentId, faceMode: true }]);
  });
});
