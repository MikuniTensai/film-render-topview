// Prompt adegan klip dari "Sempurnakan dengan Claude" (permintaan Ay 29 Nov 2026, kontrak-claude.md 4.8): draf membawa
// Prompt adegan dan Prompt gerak; Pakai menyimpan keduanya dan menampilkan kotak "Prompt adegan klip"; "Kembali ke prompt
// panel" mengosongkannya. Claude dan Topview tiruan di browser; penyimpanan ke server uji sungguhan.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { clipProject, draft, fakeClaudeClip, finishJob, openClip } from '../../helpers/klip-claude.ts';
import { fakeVideoTopview, motionHint, sentPrompts } from '../../helpers/klip-wajah.ts';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';

const START = 'Sempurnakan dengan Claude';
const storedClip = async (baseUrl: string, projectId: string, clipId: string) =>
  (await nitemovie(baseUrl).project(projectId)).scenes.flatMap((scene: any) => scene.clips).find((clip: any) => clip.id === clipId);
const sceneBox = (browser: any) => browser.evaluate(() => (document.querySelector('textarea[id^="clip-scene-prompt-"]') as HTMLTextAreaElement)?.value ?? null);

async function drafted(app: any, screen: any, browser: any) {
  const setup = await clipProject(app.baseUrl);
  await fakeVideoTopview(browser, app.baseUrl, setup.projectId);
  const claude = await fakeClaudeClip(browser, app.baseUrl, setup.projectId);
  await app.open(projectPath(setup.projectId));
  await openClip(screen, browser);
  await screen.getByRole('button', START).tap();
  await screen.getByRole('button', 'Batalkan penulisan').waitFor();
  const made = draft(`@{${setup.ids[0]}} slowly turns toward the camera.`);
  const scenePrompt = `@{${setup.ids[0]}} stands in a bright hall, short black hair.`;
  await finishJob(browser, claude.last(), { ...made, result: { ...made.result, scenePrompt, basePrompt: `@{${setup.ids[0]}} turns.`, baseScenePrompt: '' } });
  await screen.getByRole('heading', 'Tulisan Claude, periksa dulu').waitFor();
  return { ...setup, scenePrompt };
}

describe('prompt adegan klip', { tags: ['smoke'] }, () => {
  test('tinjau menampilkan sebelum dan sesudah kedua isian; Pakai menyimpan keduanya dan memunculkan kotak Prompt adegan', async ({ app, screen, browser }) => {
    const { projectId, clipId, ids, scenePrompt } = await drafted(app, screen, browser);
    await expect(screen.getByText('Prompt adegan, tulisan Claude')).toBeVisible();
    await expect(screen.getByText('(kosong: prompt panel frame dan deskripsi karakter dipakai)')).toBeVisible();
    await expect(screen.getByText('Memakai draf mengganti Prompt adegan dan Prompt gerak sekaligus', { exact: false })).toBeVisible();

    await screen.getByRole('button', 'Pakai tulisan Claude').tap();

    await expect(screen.getByLabel('Prompt adegan klip')).toBeVisible();
    await expect.poll(() => sceneBox(browser)).toBe('@Vinka stands in a bright hall, short black hair.');
    await browser.evaluate(async () => (await import('/js/store.js')).flushSaves());
    const clip = await storedClip(app.baseUrl, projectId, clipId);
    expect(clip.scenePrompt).toBe(scenePrompt);
    expect(clip.prompt).toBe(`@{${ids[0]}} slowly turns toward the camera.`);
    await expect.poll(() => motionHint(browser)).toContain('Prompt adegan klip di atas dipakai menggantikan prompt panel frame dan deskripsi karakter');
    await screen.getByRole('button', { name: 'Generate klip', exact: true }).tap();
    await screen.getByRole('dialog', 'Generate klip').getByText('Lihat prompt yang dikirim').tap();
    const [shown] = await sentPrompts(browser);
    expect(shown.split('\n\n')[0]).toBe('Vinka stands in a bright hall, short black hair.');
  });

  test('tulisan kepanjangan: status percobaan kedua, lalu galat Tulisan Claude terlalu panjang dengan draf dan Pakai nonaktif', async ({ app, screen, browser }) => {
    const setup = await clipProject(app.baseUrl);
    await fakeVideoTopview(browser, app.baseUrl, setup.projectId);
    const claude = await fakeClaudeClip(browser, app.baseUrl, setup.projectId);
    await app.open(projectPath(setup.projectId));
    await openClip(screen, browser);
    await screen.getByRole('button', START).tap();
    await screen.getByRole('button', 'Batalkan penulisan').waitFor();

    await finishJob(browser, claude.last(), { status: 'running', attempt: 2 });
    await expect(screen.getByText('Claude menulis ulang lebih ringkas (percobaan kedua)')).toBeVisible();
    await finishJob(browser, claude.last(), {
      status: 'failed',
      error: {
        code: 'too-long',
        message: 'Tulisan Claude terlalu panjang.',
        detail: 'Dengan tulisan Claude, prompt akhir 4.222 karakter, lebih 222 dari batas Topview 4.000. Claude sudah diminta menulis ulang lebih ringkas sekali.',
        raw: null,
      },
      overflow: { scenePrompt: `@{${setup.ids[0]}} stands in a hall, long draft.`, prompt: `@{${setup.ids[0]}} turns.`, chars: 4222, limit: 4000 },
    });

    await expect(screen.getByText('Tulisan Claude terlalu panjang.')).toBeVisible();
    await expect(screen.getByText('Jawaban Claude tidak bisa dibaca.')).toHaveCount(0);
    await expect(screen.getByText('Pesan dari Claude Code: Dengan tulisan Claude, prompt akhir 4.222 karakter', { exact: false })).toBeVisible();
    await expect(screen.getByRole('button', 'Coba lagi')).toBeVisible();
    await expect(screen.getByRole('heading', 'Tulisan Claude yang terlalu panjang')).toBeVisible();
    await expect(screen.getByText('@Vinka stands in a hall, long draft.')).toBeVisible();
    await expect(screen.getByRole('button', 'Pakai tulisan Claude')).toBeDisabled();
    await expect(screen.getByText('Tidak bisa dipakai: prompt akhirnya 4.222 karakter, lebih 222 dari batas Topview 4.000.', { exact: false })).toBeVisible();
  });

  test('Kembali ke prompt panel: konfirmasi mengosongkan Prompt adegan, Prompt gerak tetap', async ({ app, screen, browser }) => {
    const { projectId, clipId, ids } = await drafted(app, screen, browser);
    await screen.getByRole('button', 'Pakai tulisan Claude').tap();
    await screen.getByLabel('Prompt adegan klip').waitFor();

    await screen.getByRole('button', 'Kembali ke prompt panel').tap();
    await screen.getByRole('dialog', 'Kembali ke prompt panel?').getByRole('button', 'Kosongkan prompt adegan').tap();

    await expect(screen.getByLabel('Prompt adegan klip')).toHaveCount(0);
    await browser.evaluate(async () => (await import('/js/store.js')).flushSaves());
    const clip = await storedClip(app.baseUrl, projectId, clipId);
    expect(clip.scenePrompt).toBe('');
    expect(clip.prompt).toBe(`@{${ids[0]}} slowly turns toward the camera.`);
  });
});
