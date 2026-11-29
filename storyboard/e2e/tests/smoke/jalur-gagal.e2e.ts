// Jalur gagal yang pasti terjadi di PC tanpa Codex, tanpa Claude Code, dan tanpa koneksi Topview: pesannya harus
// jelas, tombol kirim tertahan, dan layar tidak macet. Server uji sengaja tidak punya ketiganya (scripts/launch.mjs).
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';

async function panelProject(baseUrl: string, label: string, panel: Record<string, unknown>) {
  const api = nitemovie(baseUrl);
  const projectId = await api.newProject(namaUnik(label));
  const sceneId = await api.newScene(projectId, { title: 'Scene Gagal' });
  await api.newPanel(projectId, sceneId, panel);
  return projectId;
}

describe('jalur gagal tanpa Codex, Claude, dan Topview', { tags: ['smoke'] }, () => {
  test('Generate panel Codex tanpa Codex terpasang menahan kirim dengan alasannya', async ({ app, screen }) => {
    const projectId = await panelProject(app.baseUrl, 'Proyek Codex', { title: 'Panel Codex', prompt: 'Penari di atap.', model: 'codex' });
    await app.open(projectPath(projectId));

    await screen.getByRole('button', 'Generate gambar').tap();

    const dialog = screen.getByRole('dialog', 'Generate gambar');
    await expect(dialog.getByText('Dilewati: Codex CLI tidak ditemukan di PC ini. Pasang Codex CLI, atau pilih model Topview.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^Generate\s+gambar$/ })).toBeDisabled();
  });

  test('Generate panel Topview saat Topview belum terhubung menawarkan Buka Pengaturan', async ({ app, screen }) => {
    const projectId = await panelProject(app.baseUrl, 'Proyek Topview', { title: 'Panel Topview', prompt: 'Penari di taman.' });
    await app.open(projectPath(projectId));

    await screen.getByRole('button', 'Generate gambar').tap();

    const dialog = screen.getByRole('dialog', 'Generate gambar');
    await expect(dialog.getByRole('alert')).toHaveText('Topview belum terhubung. Hubungkan dulu di tab Pengaturan.');
    await expect(dialog.getByRole('link', 'Buka Pengaturan')).toBeVisible();
  });

  test('Sempurnakan dengan Claude tanpa Claude Code menjelaskan penyebabnya', async ({ app, screen }) => {
    const projectId = await panelProject(app.baseUrl, 'Proyek Claude', { title: 'Panel Claude', prompt: 'Penari menunduk.' });
    await app.open(projectPath(projectId));

    await screen.getByRole('button', 'Sempurnakan dengan Claude').tap();

    const alert = screen.getByRole('alert').filter({ hasText: 'Claude Code tidak ditemukan di komputer ini.' });
    await expect(alert).toContainText('Judul panel dan Prompt visual tidak berubah.');
    await expect(screen.getByRole('button', 'Sempurnakan dengan Claude')).toBeEnabled();
  });

  test('Hubungkan Topview ke server yang tidak menjawab memberi pesan galat dan tombol pulih', async ({ app, screen }) => {
    const projectId = await panelProject(app.baseUrl, 'Proyek Hubungkan', { title: 'Panel Hubungkan' });
    await app.open(projectPath(projectId, 'pengaturan'));

    await screen.getByRole('button', 'Hubungkan Topview').tap();

    await expect(screen.getByRole('alert').filter({ hasText: 'Tidak bisa memulai login Topview' })).toBeVisible();
    await expect(screen.getByRole('button', 'Hubungkan Topview')).toBeEnabled();
  });
});
