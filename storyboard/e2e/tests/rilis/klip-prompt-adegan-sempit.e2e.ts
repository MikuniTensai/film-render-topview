// Kotak "Prompt adegan klip" di layar 360 px dan dengan keyboard (kontrak-claude.md 4.8). Klip disiapkan lewat API
// dengan Prompt adegan terisi; Topview tiruan di browser.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { clipProject, openClip } from '../../helpers/klip-claude.ts';
import { fakeVideoTopview } from '../../helpers/klip-wajah.ts';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';

const LONG = 'stands in a bright hall under cold blue light, short black hair, white jacket, then walks two steps toward the camera while the light turns warm amber, ';

async function ready(app: any, screen: any, browser: any) {
  const setup = await clipProject(app.baseUrl);
  await nitemovie(app.baseUrl).call('PATCH', `/projects/${setup.projectId}/clips/${setup.clipId}`, { scenePrompt: `@{${setup.ids[0]}} ${LONG.repeat(4)}` });
  await fakeVideoTopview(browser, app.baseUrl, setup.projectId);
  await app.open(projectPath(setup.projectId));
  await openClip(screen, browser);
  await screen.getByLabel('Prompt adegan klip').waitFor();
  return setup;
}

describe('prompt adegan klip di layar sempit dan keyboard', { tags: ['rilis'] }, () => {
  test('360 px: kotak Prompt adegan tidak meluber, tombol Kembali setinggi minimal 44 px', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 360, height: 780 });
    await ready(app, screen, browser);
    const layout = await browser.evaluate(() => {
      const box = document.querySelector('textarea[id^="clip-scene-prompt-"]')!.getBoundingClientRect();
      const back = [...document.querySelectorAll('button')].find((node) => node.textContent!.trim() === 'Kembali ke prompt panel')!.getBoundingClientRect();
      return { page: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth, inside: box.left >= 0 && box.right <= window.innerWidth, back: Math.round(back.height) };
    });
    expect(layout.page).toBeLessThanOrEqual(layout.screen);
    expect(layout.inside).toBe(true);
    expect(layout.back).toBeGreaterThanOrEqual(44);
  });

  test('Tab dari Prompt adegan ke Kembali ke prompt panel dengan cincin fokus, Enter membuka konfirmasi, Batal tidak mengubah', async ({ app, screen, browser }) => {
    const { projectId, clipId } = await ready(app, screen, browser);
    await screen.getByLabel('Prompt adegan klip').focus();

    await browser.keyboard.press('Tab');
    const ring = await browser.evaluate(() => {
      const node = document.activeElement as HTMLElement;
      return { text: node.textContent?.trim(), focusVisible: node.matches(':focus-visible') };
    });
    await browser.keyboard.press('Enter');

    expect(ring).toEqual({ text: 'Kembali ke prompt panel', focusVisible: true });
    const dialog = screen.getByRole('dialog', 'Kembali ke prompt panel?');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', 'Batal').tap();
    const clip = (await nitemovie(app.baseUrl).project(projectId)).scenes.flatMap((scene: any) => scene.clips).find((item: any) => item.id === clipId);
    expect(clip.scenePrompt.length).toBeGreaterThan(0);
    await expect(screen.getByLabel('Prompt adegan klip')).toBeVisible();
  });
});
