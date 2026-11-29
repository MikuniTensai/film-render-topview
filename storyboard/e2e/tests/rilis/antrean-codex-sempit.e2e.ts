// Kalimat sisa job Codex (kontrak-antrean.md bagian 5) di layar 360 px, dengan keyboard, dan untuk pembaca layar.
// State antre disuntik ke jawaban GET proyek di browser, sama seperti tests/smoke/antrean-codex.e2e.ts. Ditulis Vinka.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';

type Json = Record<string, any>;
const T0 = Date.parse('2026-11-29T04:25:00.000Z');
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();
// Keadaan Ay sesudah 7 varian jadi (lihat tests/smoke/antrean-codex.e2e.ts).
const AY_LATER: Record<number, [number, 'running' | 'queued', number]> = { 1: [3, 'queued', 840], 2: [3, 'queued', 850], 3: [2, 'running', 600], 4: [2, 'queued', 720], 5: [2, 'queued', 780] };

async function ayProject(baseUrl: string, browser: any) {
  const api = nitemovie(baseUrl);
  const projectId = await api.newProject(namaUnik('Proyek antrean sempit'));
  const sceneId = await api.newScene(projectId, { title: 'Scene Antrean Sempit' });
  for (const n of [1, 2, 3, 4, 5]) {
    const parentId = await api.newPanel(projectId, sceneId, { title: `Lembar ${n}`, prompt: `Empat shot lembar ${n}.`, storyboardSheet: true, model: 'codex' });
    for (const k of [1, 2, 3, 4]) await api.newPanel(projectId, sceneId, { title: `L${n} sub ${k}`, prompt: `Shot ${k}.` }, parentId);
  }
  await browser.route(`${baseUrl}/api/projects/${projectId}`, async (route: any) => {
    const project = await (await route.fetch()).json();
    for (const scene of project.scenes) {
      for (const panel of scene.panels as Json[]) {
        const n = Number(/^Lembar (\d)$/.exec(panel.title)?.[1]);
        if (!AY_LATER[n]) continue;
        const [index, status, seconds] = AY_LATER[n];
        const batchId = `vb_uji_${n}`;
        panel.variants = { batchId, total: 6, done: Array.from({ length: index - 1 }, (_, i) => i + 1), failed: [] };
        panel.job = { engine: 'codex', status, queuedAt: at(seconds), modelName: 'Codex', storyboard: { frames: 4, subs: true }, variant: { batchId, index, total: 6, directed: true } };
      }
    }
    await route.fulfill({ json: project });
  });
  return projectId;
}

const dockButton = (screen: any) => screen.getByRole('button', { name: /^Antrean generate/ });

describe('antrean Codex di layar sempit, keyboard, dan pembaca layar', { tags: ['rilis'] }, () => {
  test('di 360 px pop up antrean, kalimat Codex, dan lencana 23 tidak meluber', async ({ app, screen, browser }) => {
    const projectId = await ayProject(app.baseUrl, browser);
    await browser.setViewport({ width: 360, height: 780 });
    await app.open(projectPath(projectId));

    await dockButton(screen).tap();
    await screen.getByTestId('antrean-codex').waitFor();

    const size = await browser.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const text = document.querySelector<HTMLElement>('[data-testid="antrean-codex"]')!;
      const badge = rect('.antrean-badge');
      const button = rect('.antrean-button');
      const panel = rect('.antrean-panel');
      return {
        page: document.documentElement.scrollWidth,
        screen: document.documentElement.clientWidth,
        textOverflow: text.scrollWidth - text.clientWidth,
        panelInside: panel.left >= 0 && panel.right <= window.innerWidth,
        badgeInside: badge.left >= 0 && badge.right <= window.innerWidth && badge.top >= 0,
        button: [Math.round(button.width), Math.round(button.height)],
      };
    });
    expect(size.page, 'lebar halaman').toBeLessThanOrEqual(size.screen);
    expect(size.textOverflow, 'kalimat Codex melebihi kotaknya').toBeLessThanOrEqual(0);
    expect(size.panelInside, 'pop up di dalam layar').toBe(true);
    expect(size.badgeInside, 'lencana di dalam layar').toBe(true);
    expect(size.button[0], 'lebar tombol antrean').toBeGreaterThanOrEqual(44);
    expect(size.button[1], 'tinggi tombol antrean').toBeGreaterThanOrEqual(44);
  });

  test('di 360 px kalimat giliran kelompok varian tidak meluber', async ({ app, screen, browser }) => {
    const projectId = await ayProject(app.baseUrl, browser);
    await browser.setViewport({ width: 360, height: 780 });
    await app.open(projectPath(projectId));

    await screen.getByTestId('varian-codex-giliran').waitFor();

    const size = await browser.evaluate(() => {
      const text = document.querySelector<HTMLElement>('[data-testid="varian-codex-giliran"]')!;
      const rect = text.getBoundingClientRect();
      return { page: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth, overflow: text.scrollWidth - text.clientWidth, right: rect.right };
    });
    expect(size.page, 'lebar halaman').toBeLessThanOrEqual(size.screen);
    expect(size.overflow, 'kalimat melebihi kotaknya').toBeLessThanOrEqual(0);
    expect(size.right, 'tepi kanan kalimat').toBeLessThanOrEqual(size.screen);
  });

  test('pop up dibuka dan ditutup dengan keyboard; kalimat Codex tidak menambah perhentian Tab dan fokus kembali ke tombol', async ({ app, screen, browser }) => {
    const projectId = await ayProject(app.baseUrl, browser);
    await app.open(projectPath(projectId));
    await dockButton(screen).focus();

    await browser.keyboard.press('Enter');
    await screen.getByTestId('antrean-codex').waitFor();
    const focusable = await browser.evaluate(() => {
      const text = document.querySelector<HTMLElement>('[data-testid="antrean-codex"]')!;
      return { tabIndex: text.tabIndex, focusableInside: text.querySelectorAll('a, button, [tabindex]').length };
    });
    await browser.keyboard.press('Escape');

    expect(focusable, 'kalimat Codex').toEqual({ tabIndex: -1, focusableInside: 0 });
    await expect(screen.getByTestId('antrean-codex')).toHaveCount(0);
    await expect(dockButton(screen)).toBeFocused();
  });

  test('kalimat Codex di pop up dan kelompok varian berada di luar wilayah live, dan pengumuman antrean tetap kosong saat dimuat', async ({ app, screen, browser }) => {
    const projectId = await ayProject(app.baseUrl, browser);
    await app.open(projectPath(projectId));
    await screen.getByTestId('varian-codex-giliran').waitFor();

    await dockButton(screen).tap();
    await screen.getByTestId('antrean-codex').waitFor();

    const live = await browser.evaluate(() => {
      const inLive = (id: string) => Boolean(document.querySelector(`[data-testid="${id}"]`)!.closest('[role="status"], [aria-live], [role="alert"], [role="log"]'));
      const announcer = document.querySelector('.antrean > p.visually-hidden[role="status"]');
      return { popup: inLive('antrean-codex'), group: inLive('varian-codex-giliran'), announcer: announcer?.textContent?.trim() ?? null };
    });
    expect(live).toEqual({ popup: false, group: false, announcer: '' });
  });
});
