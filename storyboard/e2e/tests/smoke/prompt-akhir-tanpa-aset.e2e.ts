// "Lihat prompt akhir" di panel tanpa aset (perbaikan Tia 29 Nov 2026, FinalPrompt di public/js/aset-view.js). Dua
// keadaan PanelAssets tanpa aset: proyek yang belum punya aset sama sekali, dan proyek beraset yang panelnya tidak memilih
// satu pun. Proyek dibuat lewat API per tes. Panel Topview tidak punya rencana server di lab ini (Topview sengaja tidak
// terhubung), jadi isinya dibandingkan dengan susunan kontrak (prompt panel, kalimat bar sinema, gaya visual); panel
// Codex juga dibandingkan dengan composedPrompt dari generate/preview.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { namaUnik, nitemovie, projectPath } from '../../helpers/nitemovie.ts';

const PROMPT = 'Penari melompat di bawah lampu sorot.';
const STYLE = 'Gaya uji cat air pastel.';
// Deskripsi aset yang tidak dipilih panel: tidak boleh ikut ke prompt akhir.
const UNPICKED = 'Kotak krom berkilau, aset tidak dipilih.';
// Bawaan bar sinema 2.39:1 pada proyek 16:9 (docs/kontrak-bar-sinema.md bagian 3).
const SENTENCE =
  'Compose for a 2.39:1 cinema crop: the top and bottom 12.8% of the image will be covered by black bars afterwards, so keep every face, eye line, hand action and key prop inside the central horizontal band, and fill the whole image with the scene without drawing the bars.';
// Panjang di bawah batas 3500 prompt panel, tetapi bersama gaya visual lewat 4000 karakter dengan atau tanpa kalimat bar.
const LONG_PROMPT = 'Penari melompat di bawah lampu sorot. '.repeat(89).trim();
const LONG_STYLE = 'Gaya uji panjang. '.repeat(40).trim();
const LIMIT = 4000;
const CHECKBOX = 'Tempel bar hitam atas dan bawah ke hasil generate';

const STATES = {
  'proyek tanpa aset': 'Proyek ini belum punya aset. Buat karakter, prop, atau lokasi di tab Aset, lalu pilih di sini.',
  'panel tanpa aset': 'Belum ada aset untuk panel ini. Panel tetap bisa di-generate dari prompt saja.',
} as const;
type State = keyof typeof STATES;

const compose = (...parts: string[]) => parts.filter(Boolean).join('\n\n');

async function bareProject(baseUrl: string, state: State, panel: { prompt?: string; codex?: boolean } = {}, settings: Record<string, unknown> = {}) {
  const api = nitemovie(baseUrl);
  const projectId = await api.newProject(namaUnik('Proyek prompt akhir'), { stylePrompt: STYLE });
  // Rute buat proyek tidak menerima cinemaBars; setelan selain bawaan lewat rute pengaturan.
  if (Object.keys(settings).length) await api.settings(projectId, settings);
  if (state === 'panel tanpa aset') await api.newAsset(projectId, { kind: 'prop', name: 'Kotak Tak Dipilih', description: UNPICKED });
  const sceneId = await api.newScene(projectId, { title: 'Scene Prompt Akhir' });
  const panelId = await api.newPanel(projectId, sceneId, {
    title: 'Panel prompt akhir',
    prompt: panel.prompt ?? PROMPT,
    ...(panel.codex ? { model: 'codex' } : {}),
  });
  return { api, projectId, panelId };
}

/** Isi `<pre>` "Lihat prompt akhir" apa adanya (textContent, baris kosong antarbagian tetap ada). */
const finalTexts = (browser: { evaluate: (fn: () => string[]) => Promise<string[]> }) =>
  browser.evaluate(() => [...document.querySelectorAll('section.panel-assets pre.plan-prompt')].map((node) => node.textContent || ''));

describe('prompt akhir di panel tanpa aset', { tags: ['smoke'] }, () => {
  test.for([
    ['proyek tanpa aset', 'Topview'],
    ['proyek tanpa aset', 'Codex'],
    ['panel tanpa aset', 'Topview'],
    ['panel tanpa aset', 'Codex'],
  ] as [State, string][])('%s, %s: Lihat prompt akhir memuat prompt panel, kalimat bar sinema, dan gaya visual', async ([state, engine], { app, screen, browser }) => {
    const codex = engine === 'Codex';
    const { api, projectId, panelId } = await bareProject(app.baseUrl, state, { codex });
    const expected = compose(PROMPT, SENTENCE, STYLE);
    await app.open(projectPath(projectId));
    const region = screen.getByRole('region', 'Aset di panel ini');
    await region.getByText(STATES[state]).waitFor();

    await region.getByText('Lihat prompt akhir').tap();

    await expect(region.getByRole('group')).toHaveAttribute('open');
    await expect.poll(() => finalTexts(browser)).toEqual([expected]);
    await expect(region.getByText(`${expected.length} / ${LIMIT}`)).toHaveAttribute('class', 'field-hint numeric');
    await expect(region.getByRole('alert')).toHaveCount(0);
    if (codex) {
      const { items } = await api.preview(projectId, [panelId]);
      expect(items[0].composedPrompt).toBe(expected);
    }
  });

  test.for(Object.keys(STATES) as State[])('%s: kalimat bar sinema hilang dari Lihat prompt akhir sesudah centang bar dimatikan', async (state, { app, screen, browser }) => {
    const { api, projectId } = await bareProject(app.baseUrl, state);
    await app.open(projectPath(projectId));
    await screen.getByRole('region', 'Aset di panel ini').getByText('Lihat prompt akhir').tap();
    await expect.poll(() => finalTexts(browser)).toEqual([compose(PROMPT, SENTENCE, STYLE)]);
    await screen.getByRole('navigation', 'Bagian proyek').getByRole('link', { name: /^Pengaturan\b/ }).tap();

    await screen.getByRole('checkbox', CHECKBOX).uncheck();
    await expect.poll(async () => (await api.project(projectId)).settings.cinemaBars, { timeout: 5000 }).toBe(false);
    await screen.getByRole('navigation', 'Bagian proyek').getByRole('link', { name: /^Scene\b/ }).tap();
    await screen.getByRole('region', 'Aset di panel ini').getByText('Lihat prompt akhir').tap();

    const expected = compose(PROMPT, STYLE);
    await expect.poll(() => finalTexts(browser)).toEqual([expected]);
    await expect(screen.getByRole('region', 'Aset di panel ini').getByText(`${expected.length} / ${LIMIT}`)).toBeVisible();
  });

  test.for([
    ['nyala', true],
    ['mati', false],
  ] as [string, boolean][])('panel Topview tanpa aset lewat 4000 karakter, bar %s: pesan batas tidak menyebut aset', async ([, bars], { app, screen, browser }) => {
    const { projectId } = await bareProject(app.baseUrl, 'panel tanpa aset', { prompt: LONG_PROMPT }, { stylePrompt: LONG_STYLE, cinemaBars: bars });
    const expected = compose(LONG_PROMPT, bars ? SENTENCE : '', LONG_STYLE);
    const message =
      `Prompt akhir ${expected.length} karakter, batas Topview ${LIMIT}. Pendekkan prompt panel atau gaya visual.` +
      (bars ? ` Kalimat bar sinema menyumbang ${SENTENCE.length + 2} karakter; centangnya ada di Pengaturan.` : '');

    await app.open(projectPath(projectId));

    const region = screen.getByRole('region', 'Aset di panel ini');
    await expect(region.getByRole('alert')).toHaveText(message);
    expect(await region.getByRole('alert').textContent()).not.toMatch(/aset/i);
    await expect(region.getByText(`${expected.length} / ${LIMIT}`)).toHaveAttribute('class', 'field-hint numeric status-error');
    await expect.poll(() => finalTexts(browser)).toEqual([expected]);
    expect(expected.length).toBeGreaterThan(LIMIT);
  });

  test('panel Codex tanpa aset lewat 4000 karakter: tanpa pesan batas dan hitungan tidak bertanda galat', async ({ app, screen, browser }) => {
    const { api, projectId, panelId } = await bareProject(app.baseUrl, 'panel tanpa aset', { prompt: LONG_PROMPT, codex: true }, { stylePrompt: LONG_STYLE });
    const expected = compose(LONG_PROMPT, SENTENCE, LONG_STYLE);

    await app.open(projectPath(projectId));

    const region = screen.getByRole('region', 'Aset di panel ini');
    await expect(region.getByText(`${expected.length} / ${LIMIT}`)).toHaveAttribute('class', 'field-hint numeric');
    await expect(region.getByRole('alert')).toHaveCount(0);
    await expect.poll(() => finalTexts(browser)).toEqual([expected]);
    const { items } = await api.preview(projectId, [panelId]);
    expect(items[0].composedPrompt).toBe(expected);
    expect(items[0].problems.filter((problem: string) => problem.includes('batas Topview'))).toEqual([]);
    expect(expected.length).toBeGreaterThan(LIMIT);
  });
});
