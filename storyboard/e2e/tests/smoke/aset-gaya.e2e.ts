// Sebutan @ aset di Prompt visual, dan gaya visual yang benar-benar dipakai prompt panel.
// Titik sakit Ay (a): Gaya khusus scene diam-diam menggantikan Gaya visual proyek (composePrompt di server/plan.mjs).
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';

describe('aset dan gaya visual', { tags: ['smoke'] }, () => {
  test('memilih aset dari sebutan @ memasang aset itu ke panel', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek sebutan'));
    const assetId = await api.newAsset(projectId, { kind: 'character', name: 'Sinta Uji', description: 'Penari berkerudung hijau.' });
    const sceneId = await api.newScene(projectId, { title: 'Scene Sebutan' });
    await api.newPanel(projectId, sceneId, { title: 'Panel sebutan' });
    await app.open(projectPath(projectId));
    const prompt = screen.getByRole('combobox', 'Prompt visual');
    await prompt.pressSequentially('Penari @Sin');
    await screen.getByRole('option', { name: /Sinta Uji/ }).waitFor();

    await prompt.press('Enter');

    const assets = screen.getByRole('region', 'Aset di panel ini');
    await expect(assets.getByText('Disebut di prompt: @Sinta Uji')).toBeVisible();
    await expect.poll(async () => (await api.panelByTitle(projectId, 'Panel sebutan')).assetIds).toEqual([assetId]);
    await expect(prompt).toHaveValue(/Penari @Sinta Uji/);
  });

  test('prompt akhir panel memakai gaya khusus scene, bukan gaya visual proyek', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek gaya'), { stylePrompt: 'GAYA-PROYEK-UJI cat air pastel.' });
    const assetId = await api.newAsset(projectId, { kind: 'character', name: 'Tokoh Gaya', description: 'Penari bertopi.' });
    const sceneId = await api.newScene(projectId, { title: 'Scene Gaya', styleOverride: 'GAYA-SCENE-UJI film noir.' });
    await api.newPanel(projectId, sceneId, { title: 'Panel gaya', prompt: `@{${assetId}} berdiri di tangga.` });
    await app.open(projectPath(projectId));
    const assets = screen.getByRole('region', 'Aset di panel ini');

    await assets.getByText('Lihat prompt akhir').tap();

    await expect(assets.getByText(/GAYA-SCENE-UJI film noir\./)).toBeVisible();
    await expect(assets.getByText(/GAYA-PROYEK-UJI/)).toHaveCount(0);
  });
});
