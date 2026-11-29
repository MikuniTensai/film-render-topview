// Kelompok varian dari versi sebelum arahan variasi (perubahan Tia 29 Nov 2026): rekamannya tanpa `variantOf.directed`
// dan semua variannya berprompt sama, jadi ubinnya tidak boleh diberi label arahan yang tidak pernah dikirim.
// Data: seedRound7 di scripts/seed.mjs (Uji Varian Lama, dua varian selesai).
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

describe('varian lembar dari versi lama', { tags: ['rilis'] }, () => {
  test('kelompok tanpa arahan variasi tampil tanpa label arahan', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.projectIdByTitle(SEED.varianLama);

    await app.open(projectPath(projectId));

    const region = screen.getByRole('region', 'Varian lembar storyboard');
    await expect(region.getByRole('status')).toHaveText('2 varian: 2 selesai.');
    await expect(region.getByRole('listitem')).toHaveCount(2);
    await expect(region.getByText('Prompt apa adanya')).toHaveCount(0);
    await expect(region.getByText('Kamera dari sisi berlawanan')).toHaveCount(0);
  });
});
