// Centang "Suara bawaan model" di editor klip tersimpan ke server dan terlihat di pratinjau Generate klip, beserta
// paragraf Audio di prompt yang dikirim (laporan Ay 29 Nov 2026, kontrak-video.md butir 12). Proyek baru per tes
// (helpers/klip-claude.ts); Topview tiruan di browser, pratinjau dihitung planClip aplikasi (helpers/klip-wajah.ts).
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { clipProject, openClip } from '../../helpers/klip-claude.ts';
import { fakeVideoTopview, sentPrompts } from '../../helpers/klip-wajah.ts';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';

const dialog = (screen: any) => screen.getByRole('dialog', 'Generate klip');
const storedParams = async (baseUrl: string, projectId: string, clipId: string) =>
  (await nitemovie(baseUrl).project(projectId)).scenes.flatMap((scene: any) => scene.clips).find((clip: any) => clip.id === clipId).params;

describe('suara bawaan klip', { tags: ['smoke'] }, () => {
  test('centang Suara bawaan model: tersimpan, pratinjau menyebut nyala, prompt membawa paragraf Audio', async ({ app, screen, browser }) => {
    const { projectId, sceneId, clipId } = await clipProject(app.baseUrl);
    await nitemovie(app.baseUrl).call('PATCH', `/projects/${projectId}/scenes/${sceneId}`, { lyrics: 'Kita tumbuh\nbersama' });
    await fakeVideoTopview(browser, app.baseUrl, projectId);
    await app.open(projectPath(projectId));
    await openClip(screen, browser);
    const box = screen.getByLabel('Suara bawaan model');
    await expect(box).not.toBeChecked();

    await box.tap();

    await expect(box).toBeChecked();
    await browser.evaluate(async () => (await import('/js/store.js')).flushSaves());
    expect((await storedParams(app.baseUrl, projectId, clipId)).nativeAudio).toBe(true);
    await screen.getByRole('button', { name: 'Generate klip', exact: true }).tap();
    await expect(dialog(screen).getByText('suara bawaan nyala', { exact: false })).toBeVisible();
    await dialog(screen).getByText('Lihat prompt yang dikirim').tap();
    const [shown] = await sentPrompts(browser);
    expect(shown.split('\n\n')).toContain('Audio: native sound on. Scene lyrics or dialogue: Kita tumbuh / bersama Ambient sound matches the scene.');
  });

  test('centang dilepas: pratinjau menyebut mati dan prompt tanpa paragraf Audio', async ({ app, screen, browser }) => {
    const { projectId, clipId } = await clipProject(app.baseUrl);
    await nitemovie(app.baseUrl).call('PATCH', `/projects/${projectId}/clips/${clipId}`, { params: { nativeAudio: true } });
    await fakeVideoTopview(browser, app.baseUrl, projectId);
    await app.open(projectPath(projectId));
    await openClip(screen, browser);
    const box = screen.getByLabel('Suara bawaan model');
    await expect(box).toBeChecked();

    await box.tap();

    await browser.evaluate(async () => (await import('/js/store.js')).flushSaves());
    expect((await storedParams(app.baseUrl, projectId, clipId)).nativeAudio).toBe(false);
    await screen.getByRole('button', { name: 'Generate klip', exact: true }).tap();
    await expect(dialog(screen).getByText('suara bawaan mati', { exact: false })).toBeVisible();
    await dialog(screen).getByText('Lihat prompt yang dikirim').tap();
    const [shown] = await sentPrompts(browser);
    expect(shown).not.toContain('Audio:');
  });
});
