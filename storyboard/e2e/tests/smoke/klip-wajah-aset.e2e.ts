// Peringatan "wajah aset tidak dikirim" dan tombol "Pakai acuan wajah aset" di editor klip (permintaan Ay 29 Nov 2026,
// kontrak-video.md butir 14). Proyek seed "Uji Klip Tag Wajah" (scripts/seed.mjs) dengan Topview tiruan di browser
// (helpers/klip-wajah.ts). PATCH klip dijawab di browser supaya proyek seed tidak berubah.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { fakeVideoTopview } from '../../helpers/klip-wajah.ts';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

const openClip = async (screen: any, title: string) => screen.getByRole('button', { name: new RegExp(`^${title} `) }).tap();

async function ready(app: any, screen: any, browser: any, title: string) {
  const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.klipWajah);
  await fakeVideoTopview(browser, app.baseUrl, projectId);
  const patches: any[] = [];
  await browser.route(`${app.baseUrl}/api/projects/${projectId}/clips/*`, async (route: any) => {
    if (route.request.method !== 'PATCH') return route.continue();
    patches.push(JSON.parse(route.request.postData || '{}'));
    await route.fulfill({ json: { clip: {} } });
  });
  await app.open(projectPath(projectId));
  await openClip(screen, title);
  await screen.getByLabel('Prompt gerak').waitFor();
  return { patches };
}

describe('acuan wajah aset di editor klip', { tags: ['smoke'] }, () => {
  test('gambar ke video berkarakter: peringatan tegas, tombol mengganti mode ke Edit dengan acuan', async ({ app, screen, browser }) => {
    const { patches } = await ready(app, screen, browser, 'Klip gambar');
    const note = screen.getByTestId('peringatan-wajah-aset');
    await expect(note).toBeVisible();
    await expect(note.getByText('Wajah aset karakter tidak dikirim di mode ini.')).toBeVisible();

    await screen.getByRole('button', 'Pakai acuan wajah aset').tap();

    await expect(screen.getByRole('radio', { name: /Edit dengan acuan/ })).toBeChecked();
    await expect(screen.getByTestId('peringatan-wajah-aset')).toHaveCount(0);
    await browser.evaluate(async () => (await import('/js/store.js')).flushSaves());
    expect(patches.at(-1).mode).toBe('video_edit');
  });

  test('edit dengan acuan dan teks ke video: tanpa peringatan wajah aset', async ({ app, screen, browser }) => {
    await ready(app, screen, browser, 'Klip edit');
    await expect(screen.getByTestId('peringatan-wajah-aset')).toHaveCount(0);
    await openClip(screen, 'Klip teks');
    await screen.getByLabel('Prompt gerak').waitFor();
    await expect(screen.getByTestId('peringatan-wajah-aset')).toHaveCount(0);
  });
});
