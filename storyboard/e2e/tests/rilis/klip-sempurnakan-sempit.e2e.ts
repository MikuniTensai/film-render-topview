// "Sempurnakan dengan Claude" di editor klip pada layar 360 px dan dengan keyboard (kontrak-claude.md 4.8). Claude dan
// Topview tiruan di browser (helpers/klip-claude.ts, klip-wajah.ts). Fokus sesudah Pakai/Buang ada di bug bash
// (BUG-KSC-2). Ditulis Vinka.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { clipProject, draft, fakeClaudeClip, finishJob, openClip, storedPrompt } from '../../helpers/klip-claude.ts';
import { fakeVideoTopview } from '../../helpers/klip-wajah.ts';
import { projectPath } from '../../helpers/nitemovie.ts';

const START = 'Sempurnakan dengan Claude';
const LONG = 'slowly turns her head toward the camera while the light shifts from cold blue to warm amber, static medium shot locked off, she breathes once, blinks, and ends with a small smile looking straight into the lens.';

async function ready(app: any, screen: any, browser: any) {
  const setup = await clipProject(app.baseUrl);
  await fakeVideoTopview(browser, app.baseUrl, setup.projectId);
  const claude = await fakeClaudeClip(browser, app.baseUrl, setup.projectId);
  await app.open(projectPath(setup.projectId));
  await openClip(screen, browser);
  return { ...setup, claude };
}

const ring = (browser: any) =>
  browser.evaluate(() => {
    const node = document.activeElement as HTMLElement;
    const style = getComputedStyle(node);
    return { text: node.textContent?.trim(), focusVisible: node.matches(':focus-visible'), outline: `${style.outlineStyle} ${style.outlineWidth}` };
  });

const heights = (browser: any, labels: string[]) =>
  browser.evaluate(
    (names: string[]) =>
      Object.fromEntries(names.map((name) => [name, Math.round([...document.querySelectorAll('button')].find((node) => node.textContent!.trim() === name)?.getBoundingClientRect().height ?? -1)])),
    labels,
  );

describe('sempurnakan klip di layar sempit dan keyboard', { tags: ['rilis'] }, () => {
  test('360 px: memuat dan tinjau draf tidak meluber, tombol setinggi minimal 44 px', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 360, height: 780 });
    const { claude, ids } = await ready(app, screen, browser);
    const idle = await heights(browser, [START]);
    await screen.getByRole('button', START).tap();
    await screen.getByRole('button', 'Batalkan penulisan').waitFor();
    const running = await heights(browser, ['Batalkan penulisan']);

    await finishJob(browser, claude.last(), draft(`@{${ids[0]}} ${LONG}`, ['Catatan Claude: Periksa sudut wajah di detik terakhir, profil penuh berisiko tanpa detail wajah.']));

    await screen.getByRole('heading', 'Tulisan Claude, periksa dulu').waitFor();
    const layout = await browser.evaluate(() => {
      const width = window.innerWidth;
      const boxes = [...document.querySelectorAll('.diff-box')].map((node) => node.getBoundingClientRect());
      const section = document.querySelector('section.lirik-claude')!;
      return {
        page: document.documentElement.scrollWidth,
        screen: document.documentElement.clientWidth,
        boxesInside: boxes.length === 2 && boxes.every((box) => box.left >= 0 && box.right <= width),
        sectionOverflow: section.scrollWidth - section.clientWidth,
      };
    });
    const review = await heights(browser, ['Buang draf', 'Pakai tulisan Claude', 'Tulis ulang dengan Claude']);
    expect(layout.page, 'lebar halaman').toBeLessThanOrEqual(layout.screen);
    expect(layout.boxesInside, 'kotak sebelum/sesudah di dalam layar').toBe(true);
    expect(layout.sectionOverflow, 'bagian tinjau meluber').toBeLessThanOrEqual(0);
    for (const [name, height] of Object.entries({ ...idle, ...running, ...review })) expect(height, `tinggi tombol ${name}`).toBeGreaterThanOrEqual(44);
  });

  test('Tab dari Prompt gerak sampai ke tombol Claude dengan cincin fokus, Enter memulai', async ({ app, screen, browser }) => {
    const { claude, clipId } = await ready(app, screen, browser);
    await screen.getByLabel('Prompt gerak').focus();

    await browser.keyboard.press('Tab');
    const first = await ring(browser);
    await browser.keyboard.press('Enter');

    await expect(screen.getByRole('button', 'Batalkan penulisan')).toBeVisible();
    expect(first).toEqual({ text: START, focusVisible: true, outline: 'solid 2px' });
    expect(claude.calls).toEqual([{ clipId }]);
  });

  test('tinjau draf dengan keyboard: Tab sampai Pakai tulisan Claude, Enter menyimpan', async ({ app, screen, browser }) => {
    const { claude, ids, projectId, clipId } = await ready(app, screen, browser);
    await screen.getByRole('button', START).tap();
    await screen.getByRole('button', 'Batalkan penulisan').waitFor();
    await finishJob(browser, claude.last(), draft(`@{${ids[0]}} ${LONG}`));
    await screen.getByRole('button', 'Buang draf').focus();

    await browser.keyboard.press('Tab');
    const onUse = await ring(browser);
    await browser.keyboard.press('Enter');

    await expect.poll(() => storedPrompt(app.baseUrl, projectId, clipId)).toBe(`@{${ids[0]}} ${LONG}`);
    expect(onUse).toEqual({ text: 'Pakai tulisan Claude', focusVisible: true, outline: 'solid 2px' });
  });
});
