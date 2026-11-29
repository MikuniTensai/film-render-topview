// Tinggi dan berat badan Karakter (docs/kontrak-aset.md bagian 11, installer 28 Nov 2026 22:29). Proyek dan aset dibuat
// lewat API per tes. Prompt dicek di dua tempat: "Lihat prompt akhir" di panel (salinan klien) dan rencana server untuk
// panel Codex (yang benar-benar dikirim; tanpa Topview dan tanpa menjalankan Codex).
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';

const HEIGHT = 'Tinggi badan (cm)';
const WEIGHT = 'Berat badan (kg)';

async function characterProject(baseUrl: string, label: string, asset: Record<string, unknown> = { kind: 'character', name: 'Siswandi' }) {
  const api = nitemovie(baseUrl);
  const projectId = await api.newProject(namaUnik(label));
  const assetId = await api.newAsset(projectId, { description: 'Man, navy suit.', ...asset });
  return { api, projectId, assetId };
}

describe('tinggi dan berat badan Karakter', { tags: ['smoke'] }, () => {
  test('isian tinggi dan berat Karakter tersimpan dan bertahan sesudah muat ulang', async ({ app, screen, browser }) => {
    const { api, projectId, assetId } = await characterProject(app.baseUrl, 'Proyek badan');
    await app.open(projectPath(projectId, 'aset'));

    await screen.getByLabel(HEIGHT).fill('178');
    await screen.getByLabel(WEIGHT).fill('80');
    await expect
      .poll(async () => {
        const asset = await api.asset(projectId, assetId);
        return [asset.heightCm, asset.weightKg];
      }, { timeout: 5000 })
      .toEqual([178, 80]);
    await browser.reload();

    await expect(screen.getByLabel(HEIGHT)).toHaveValue('178');
    await expect(screen.getByLabel(WEIGHT)).toHaveValue('80');
  });

  test.for([
    [HEIGHT, '251', WEIGHT, '70', 'heightCm', 'Isi bilangan bulat 50 sampai 250, atau kosongkan. Belum disimpan.'],
    [HEIGHT, '49', WEIGHT, '70', 'heightCm', 'Isi bilangan bulat 50 sampai 250, atau kosongkan. Belum disimpan.'],
    [WEIGHT, '19', HEIGHT, '170', 'weightKg', 'Isi bilangan bulat 20 sampai 250, atau kosongkan. Belum disimpan.'],
    [WEIGHT, '251', HEIGHT, '170', 'weightKg', 'Isi bilangan bulat 20 sampai 250, atau kosongkan. Belum disimpan.'],
  ])('%s %s tidak disimpan dan diberi keterangan', async ([field, bad, other, good, key, hint], { app, screen }) => {
    const { api, projectId, assetId } = await characterProject(app.baseUrl, 'Proyek badan batas');
    await app.open(projectPath(projectId, 'aset'));
    await screen.getByLabel(field).fill(bad);

    // Isian lain yang sah ikut simpan tertunda yang sama; begitu ia tersimpan, angka yang tidak sah sudah dilewati.
    await screen.getByLabel(other).fill(good);
    await expect.poll(async () => (await api.asset(projectId, assetId))[other === HEIGHT ? 'heightCm' : 'weightKg'], { timeout: 5000 }).toBe(Number(good));

    await expect(screen.getByLabel(field)).toHaveAttribute('aria-invalid', 'true');
    await expect(screen.getByText(hint)).toBeVisible();
    expect((await api.asset(projectId, assetId))[key] ?? null).toBeNull();
  });

  // Tulisan yang dimengerti Number() tetapi bukan digit saja (perbaikan Tia 29 Nov 2026, bodyValue di public/js/versi.js).
  // Diisi sekaligus seperti tempel: diketik satu per satu, "60." sudah tersimpan 60 pada ketikan "60", sesuai aturan.
  test.for([
    [HEIGHT, '1e2', 'heightCm', 170, WEIGHT, '75', 'weightKg', 'Isi bilangan bulat 50 sampai 250, atau kosongkan. Belum disimpan.'],
    [WEIGHT, '60.', 'weightKg', 70, HEIGHT, '175', 'heightCm', 'Isi bilangan bulat 20 sampai 250, atau kosongkan. Belum disimpan.'],
    [HEIGHT, '+60', 'heightCm', 170, WEIGHT, '75', 'weightKg', 'Isi bilangan bulat 50 sampai 250, atau kosongkan. Belum disimpan.'],
  ] as [string, string, string, number, string, string, string, string][])(
    '%s "%s" ditolak dengan keterangan merah dan nilai lama di server tetap',
    async ([field, bad, key, old, other, good, otherKey, hint], { app, screen, browser }) => {
      const { api, projectId, assetId } = await characterProject(app.baseUrl, 'Proyek badan tulisan', { kind: 'character', name: 'Siswandi', heightCm: 170, weightKg: 70 });
      await app.open(projectPath(projectId, 'aset'));
      await expect(screen.getByLabel(field)).toHaveValue(String(old));

      await screen.getByLabel(field).fill(bad);
      // Isian lain yang sah ikut simpan tertunda yang sama; begitu ia tersimpan, isian yang ditolak sudah dilewati.
      await screen.getByLabel(other).fill(good);
      await expect.poll(async () => (await api.asset(projectId, assetId))[otherKey], { timeout: 5000 }).toBe(Number(good));

      expect((await api.asset(projectId, assetId))[key], `${key} di server`).toBe(old);
      await expect(screen.getByLabel(field)).toHaveValue(bad);
      await expect(screen.getByLabel(field)).toHaveAttribute('aria-invalid', 'true');
      await expect(screen.getByText(hint)).toHaveAttribute('class', 'field-hint status-error');
      // Merah = warna --color-danger-text, dan berbeda dari keterangan isian lain yang sah.
      const colors = await browser.evaluate((text: string) => {
        const hints = [...document.querySelectorAll('.field-hint')];
        const hintNode = hints.find((node) => node.textContent?.trim() === text)!;
        const neutralNode = hints.find((node) => node.textContent?.trim().startsWith('Boleh kosong.'))!;
        const probe = document.createElement('span');
        probe.style.color = 'var(--color-danger-text)';
        document.body.append(probe);
        const danger = getComputedStyle(probe).color;
        probe.remove();
        return { hint: getComputedStyle(hintNode).color, neutral: getComputedStyle(neutralNode).color, danger };
      }, hint);
      expect(colors.hint).toBe(colors.danger);
      expect(colors.hint).not.toBe(colors.neutral);
    },
  );

  test('berat "060" tersimpan sebagai 60 dan tampil 60 sesudah muat ulang', async ({ app, screen, browser }) => {
    const { api, projectId, assetId } = await characterProject(app.baseUrl, 'Proyek badan nol', { kind: 'character', name: 'Siswandi', weightKg: 70 });
    await app.open(projectPath(projectId, 'aset'));
    await expect(screen.getByLabel(WEIGHT)).toHaveValue('70');

    await screen.getByLabel(WEIGHT).fill('060');

    await expect.poll(async () => (await api.asset(projectId, assetId)).weightKg, { timeout: 5000 }).toBe(60);
    await expect(screen.getByLabel(WEIGHT)).not.toHaveAttribute('aria-invalid', 'true');
    await expect(screen.getByText('Boleh kosong. 20 sampai 250.')).toBeVisible();
    await browser.reload();
    await expect(screen.getByLabel(WEIGHT)).toHaveValue('60');
  });

  test('isian tinggi dan berat tidak tampil di aset selain Karakter', async ({ app, screen }) => {
    const { projectId } = await characterProject(app.baseUrl, 'Proyek badan prop', { kind: 'prop', name: 'Kotak Uji' });

    await app.open(projectPath(projectId, 'aset'));

    await expect(screen.getByRole('heading', 'Kotak Uji')).toBeVisible();
    await expect(screen.getByLabel(HEIGHT)).toHaveCount(0);
    await expect(screen.getByLabel(WEIGHT)).toHaveCount(0);
  });

  test('rute aset menolak tinggi dan berat di luar batas atau di aset selain Karakter', async ({ app }) => {
    const { api, projectId, assetId } = await characterProject(app.baseUrl, 'Proyek badan rute');
    const patch = (body: Record<string, unknown>) => api.attempt('PATCH', `/projects/${projectId}/assets/${assetId}`, body);
    const height = 'Tinggi badan harus bilangan bulat 50 sampai 250 cm, atau kosong.';
    const weight = 'Berat badan harus bilangan bulat 20 sampai 250 kg, atau kosong.';

    const rejected = await Promise.all([{ heightCm: 49 }, { heightCm: 251 }, { heightCm: 170.5 }, { heightCm: '170' }, { weightKg: 19 }, { weightKg: 251 }].map(patch));
    const prop = await api.attempt('POST', `/projects/${projectId}/assets`, { kind: 'prop', name: 'Kotak', heightCm: 170 });
    const edges = await Promise.all([{ heightCm: 50, weightKg: 20 }, { heightCm: 250, weightKg: 250 }, { heightCm: null, weightKg: null }].map(patch));

    expect(rejected.map(({ status, error }) => [status, error])).toEqual([
      [400, height],
      [400, height],
      [400, height],
      [400, height],
      [400, weight],
      [400, weight],
    ]);
    expect([prop.status, prop.error]).toEqual([400, 'Tinggi dan berat badan hanya untuk aset Karakter.']);
    expect(edges.map(({ status }) => status)).toEqual([200, 200, 200]);
    const stored = await api.asset(projectId, assetId);
    expect([stored.heightCm ?? null, stored.weightKg ?? null]).toEqual([null, null]);
  });

  test('prompt panel memuat frasa tinggi-berat dan urutan tinggi di layar dan di rencana server', async ({ app, screen }) => {
    const api = nitemovie(app.baseUrl);
    const projectId = await api.newProject(namaUnik('Proyek badan prompt'));
    const siswandi = await api.newAsset(projectId, { kind: 'character', name: 'Siswandi', description: 'Man, navy suit.', heightCm: 178, weightKg: 80 });
    const yusuf = await api.newAsset(projectId, { kind: 'character', name: 'Yusuf', description: 'Man, grey suit.', heightCm: 170 });
    const sceneId = await api.newScene(projectId, { title: 'Scene Badan' });
    const panelId = await api.newPanel(projectId, sceneId, { title: 'Panel badan', prompt: `@{${siswandi}} menyapa @{${yusuf}}.`, model: 'codex' });
    const phrases = [
      'Siswandi: about 178 cm tall, about 80 kg.',
      'Yusuf: about 170 cm tall.',
      'Height order when they stand together: Siswandi is the tallest (178 cm), then Yusuf (170 cm).',
    ];
    await app.open(projectPath(projectId));

    await screen.getByRole('region', 'Aset di panel ini').getByText('Lihat prompt akhir').tap();

    const region = screen.getByRole('region', 'Aset di panel ini');
    for (const phrase of phrases) await expect(region.getByText(phrase, { exact: false })).toBeVisible();
    const { items } = await api.preview(projectId, [panelId]);
    for (const phrase of phrases) expect(items[0].composedPrompt).toContain(phrase);
  });
});
