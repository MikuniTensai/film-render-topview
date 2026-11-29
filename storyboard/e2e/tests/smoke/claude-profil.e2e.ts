// Pengaturan, bagian Claude Code (kontrak-claude.md bagian 9). Home server uji berisi folder kosong .claude,
// .claude-uji-a, dan .claude-uji-b (scripts/launch.mjs), jadi daftar profil tidak pernah membaca home Ay.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { SEED } from '../../scripts/seed.mjs';

describe('profil Claude Code', { tags: ['smoke'] }, () => {
  test('daftar profil berisi folder profil dari home server', async ({ app, screen }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.bugbash);

    await app.open(projectPath(projectId, 'pengaturan'));

    const select = screen.getByRole('combobox', 'Profil Claude Code');
    await expect(select.getByRole('option')).toHaveText([/^Ikut lingkungan aplikasi/, '.claude', '.claude-uji-a', '.claude-uji-b']);
  });

  test('profil yang dipakai bertahan sesudah muat ulang', async ({ app, screen, browser }) => {
    const projectId = await nitemovie(app.baseUrl).projectIdByTitle(SEED.bugbash);
    await app.open(projectPath(projectId, 'pengaturan'));
    await screen.getByRole('combobox', 'Profil Claude Code').selectOption('.claude-uji-a');

    await screen.getByRole('button', 'Pakai profil ini').tap();
    await screen.getByText(/Dipakai sekarang: \.claude-uji-a\./).waitFor();
    await browser.reload();

    await expect(screen.getByRole('combobox', 'Profil Claude Code')).toHaveValue('.claude-uji-a');
    await expect(screen.getByText(/Dipakai sekarang: \.claude-uji-a\./)).toBeVisible();
  });
});
