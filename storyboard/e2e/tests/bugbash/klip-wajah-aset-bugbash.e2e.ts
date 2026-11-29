// Bug bash Vinka 29 Nov 2026: wajah aset sebagai acuan utama klip (kontrak-video.md butir 14). Fokus keyboard sesudah
// "Pakai acuan wajah aset", frame awal yang tetap ikut, dan mode bawaan klip baru saat daftar model terbaca atau gagal.
// Proyek seed "Uji Klip Tag Wajah" dengan Topview tiruan di browser (helpers/klip-wajah.ts). PATCH klip dijawab di
// browser; POST klip baru dicatat lalu dijawab di browser, jadi proyek seed tidak berubah.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { fakeVideoTopview } from '../../helpers/klip-wajah.ts';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

async function ready(app: any, screen: any, browser: any, { models = true } = {}) {
  const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.klipWajah);
  await fakeVideoTopview(browser, app.baseUrl, projectId);
  if (!models) {
    await browser.route(`${app.baseUrl}/api/projects/${projectId}/video-models*`, (route: any) =>
      route.fulfill({ status: 502, json: { error: 'Daftar model video belum bisa dibaca (uji).' } }),
    );
  }
  const patches: any[] = [];
  const created: any[] = [];
  await browser.route(`${app.baseUrl}/api/projects/${projectId}/clips/*`, async (route: any) => {
    if (route.request.method !== 'PATCH') return route.continue();
    patches.push(JSON.parse(route.request.postData || '{}'));
    await route.fulfill({ json: { clip: {} } });
  });
  await browser.route(`${app.baseUrl}/api/projects/${projectId}/scenes/*/clips`, async (route: any) => {
    if (route.request.method !== 'POST') return route.continue();
    created.push(JSON.parse(route.request.postData || '{}'));
    await route.fulfill({ status: 500, json: { error: 'Dicatat uji Vinka, tidak dibuat.' } });
  });
  await app.open(projectPath(projectId));
  return { patches, created };
}

const openClip = async (screen: any, title: string) => {
  await screen.getByRole('button', { name: new RegExp(`^${title} `) }).tap();
  await screen.getByLabel('Prompt gerak').waitFor();
};

describe('bug bash: wajah aset di klip', { tags: ['bugbash'] }, () => {
  // Repro BUG-W3: tombol ada di peringatan yang hilang begitu mode menjadi video_edit, jadi fokus jatuh ke <body>.
  // Tes ini gagal selama bug ada.
  test('KB1 "Pakai acuan wajah aset" dengan Enter: mode berganti dan fokus tidak jatuh ke body', async ({ app, screen, browser }) => {
    await ready(app, screen, browser);
    await openClip(screen, 'Klip gambar');
    await screen.getByRole('button', 'Pakai acuan wajah aset').focus();
    await browser.keyboard.press('Enter');
    await expect(screen.getByRole('radio', { name: /Edit dengan acuan/ })).toBeChecked();
    const focused = await browser.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      return el === document.body ? 'BODY' : (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 60);
    });
    expect(focused, 'elemen yang fokus sesudah tombol hilang').not.toBe('BODY');
  });

  test('KB2 "Pakai acuan wajah aset" tidak membuang frame awal: PATCH hanya mengganti mode dan parameter', async ({ app, screen, browser }) => {
    const { patches } = await ready(app, screen, browser);
    await openClip(screen, 'Klip gambar');
    await screen.getByRole('button', 'Pakai acuan wajah aset').tap();
    await browser.evaluate(async () => (await import('/js/store.js')).flushSaves());
    const patch = patches.at(-1);
    expect(patch.mode).toBe('video_edit');
    expect('startFrame' in patch && !patch.startFrame, JSON.stringify(patch)).toBe(false);
  });

  test('KB3 klip baru di scene berkarakter: mode video_edit bila daftar model terbaca', async ({ app, screen, browser }) => {
    const { created } = await ready(app, screen, browser);
    await openClip(screen, 'Klip gambar');
    await browser.locator('button:has-text("Tambah klip")').first().click();
    await expect.poll(() => created.length).toBeGreaterThan(0);
    expect(created.at(-1).mode).toBe('video_edit');
  });

  test('KB4 klip baru saat daftar model video gagal dibaca: tanpa mode, server memilih seperti biasa', async ({ app, screen, browser }) => {
    const { created } = await ready(app, screen, browser, { models: false });
    await openClip(screen, 'Klip gambar');
    await browser.locator('button:has-text("Tambah klip")').first().click();
    await expect.poll(() => created.length).toBeGreaterThan(0);
    expect('mode' in created.at(-1), JSON.stringify(created.at(-1))).toBe(false);
  });
});
