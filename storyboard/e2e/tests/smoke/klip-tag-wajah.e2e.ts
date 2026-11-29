// Prompt panel frame, tag wajah, dan kunci wajah di klip video (fitur Tia 29 Nov 2026, kontrak-video.md butir 10).
// Proyek seed "Uji Klip Tag Wajah" (scripts/seed.mjs, seedKlipWajah). Topview tiruan disuntik di browser
// (helpers/klip-wajah.ts); isi pratinjau dihitung planClip aplikasi. Paragraf harapan ditulis ulang di sini, tidak
// diimpor, supaya pergeseran kalimat tertangkap. Tidak ada tes yang menulis ke proyek seed. Ditulis Vinka.
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { fakeVideoTopview, motionHint, planPreview, sentPrompts } from '../../helpers/klip-wajah.ts';
import { nitemovie, projectPath } from '../../helpers/nitemovie.ts';
import { KLIP_WAJAH, SEED } from '../../scripts/seed.mjs';

const RULE = 'Do not change skull or jaw shape, eyes, nose, lips, brows, ears, hairline, proportions, skin tone or age.';
const LOCK_FRAME = `Face lock, overriding any camera, motion or light direction: every character keeps the exact face structure shown in the start frame in every frame of the video, including head turns and fast motion. ${RULE} Expressions may change, face structure may not.`;
// Kunci wajah versi wajah aset (kontrak-video.md butir 14); menggantikan versi kartu wajah sejak 29 Nov 2026.
const LOCK_ASSET =
  `Face lock, overriding any camera, motion or light direction: every character keeps the exact face structure of their own character face reference, not the faces drawn in the scene or storyboard frames, in every frame of the video, including head turns and fast motion. ${RULE} ` +
  'The face matches the references from every angle; the left and right profiles of a 3-in-1 face sheet, when given, set the side view. Expressions may change, face structure may not.';
const HINT_BASE = 'Ikut dikirim ke Topview, jadi ditulis dalam bahasa Inggris.';
// Kalimat tempo normal sesudah Prompt gerak, ditambahkan Tia 29 Nov 2026 (kontrak-video.md butir 15).
const TEMPO = 'Pacing: real-time speed, natural human motion and natural speaking pace; no slow motion.';

async function seeded(baseUrl: string) {
  const api = nitemovie(baseUrl);
  const projectId = await api.projectIdByTitle(SEED.klipWajah);
  const clips = (await api.project(projectId)).scenes[0].clips as { id: string; title: string }[];
  const clipId = (title: string) => clips.find((clip) => clip.title === title)!.id;
  return { projectId, clipId };
}

const openClip = async (screen: any, title: string) => screen.getByRole('button', { name: new RegExp(`^${title} `) }).tap();
const dialog = (screen: any) => screen.getByRole('dialog', 'Generate klip');
async function openSentPrompt(screen: any) {
  await screen.getByRole('button', { name: 'Generate klip', exact: true }).tap();
  await dialog(screen).getByText('Lihat prompt yang dikirim').tap();
}

describe('klip video membawa prompt panel dan tag wajah', { tags: ['smoke'] }, () => {
  test('petunjuk di bawah Prompt gerak mengikuti mode klip', async ({ app, screen, browser }) => {
    const { projectId } = await seeded(app.baseUrl);
    await fakeVideoTopview(browser, app.baseUrl, projectId);
    await app.open(projectPath(projectId));
    const hints: Record<string, string> = {};

    for (const label of ['Klip gambar', 'Klip edit', 'Klip teks']) {
      await openClip(screen, label);
      await screen.getByLabel('Prompt gerak').waitFor();
      await expect.poll(() => motionHint(browser)).toContain(HINT_BASE);
      hints[label] = await motionHint(browser);
    }

    expect(hints['Klip gambar']).toBe(`${HINT_BASE} Prompt panel frame beserta tag wajahnya ikut dikirim di depannya; gaya visual dan kunci wajah di belakangnya.`);
    expect(hints['Klip edit']).toBe(
      `${HINT_BASE} Prompt panel frame beserta tag wajahnya ikut dikirim di depannya, kartu wajah karakter panel itu dilampirkan sebagai acuan; gaya visual dan kunci wajah di belakangnya.`,
    );
    expect(hints['Klip teks']).toBe(`${HINT_BASE} Gaya visual ditambahkan di belakangnya.`);
  });

  test('sakelar kunci wajah mati: petunjuk gambar ke video tidak lagi menyebut kunci wajah', async ({ app, screen, browser }) => {
    const { projectId } = await seeded(app.baseUrl);
    await fakeVideoTopview(browser, app.baseUrl, projectId, { override: (p) => ({ ...p, settings: { ...p.settings, faceLock: false } }) });
    await app.open(projectPath(projectId));

    await openClip(screen, 'Klip gambar');

    await expect.poll(() => motionHint(browser)).toBe(`${HINT_BASE} Prompt panel frame beserta tag wajahnya ikut dikirim di depannya; gaya visual di belakangnya.`);
  });

  test('gambar ke video: Lihat prompt yang dikirim memuat prompt panel, deskripsi, dan kunci wajah ke frame awal, tanpa @{', async ({ app, screen, browser }) => {
    const { projectId, clipId } = await seeded(app.baseUrl);
    await fakeVideoTopview(browser, app.baseUrl, projectId);
    await app.open(projectPath(projectId));
    await openClip(screen, 'Klip gambar');

    await openSentPrompt(screen);

    await expect.poll(async () => (await sentPrompts(browser)).length).toBe(1);
    const [shown] = await sentPrompts(browser);
    const { items } = await planPreview(app.baseUrl, projectId, [clipId('Klip gambar')]);
    expect(shown).toBe(items[0].prompt);
    expect(shown).not.toContain('@{');
    expect(shown.split('\n\n')).toEqual([
      'Start frame <<@img_1>>.',
      'Vinka raises her fist next to Afris in the hall.',
      'Vinka short black hair.',
      'Afris short black hair.',
      'Vinka turns her head quickly.',
      TEMPO,
      KLIP_WAJAH.style,
      LOCK_FRAME,
    ]);
    // Sejak 29 Nov 2026 catatan ini juga menyebut wajah aset tidak dikirim dan jalan keluarnya (kontrak-video.md butir 14).
    await expect(
      dialog(screen).getByText('Seedance 2.5 tidak menerima gambar acuan di mode ini; wajah karakter dijaga lewat frame awal dan teks prompt. Wajah aset Vinka, Afris TIDAK dikirim', { exact: false }),
    ).toBeVisible();
  });

  test('edit dengan acuan: baris Acuan wajah otomatis tampil dan prompt membawa satu token per kartu', async ({ app, screen, browser }) => {
    const { projectId, clipId } = await seeded(app.baseUrl);
    await fakeVideoTopview(browser, app.baseUrl, projectId);
    await app.open(projectPath(projectId));
    await openClip(screen, 'Klip edit');

    await openSentPrompt(screen);

    // Diubah Tia 29 Nov 2026 (kontrak-video.md butir 14): wajah aset acuan utama, kartu acuan busana. Seed belum
    // mencatat shortCode wajah, jadi pratinjau menunda token wajah (diunggah saat dikirim) dan catatan menyebutnya.
    await expect(dialog(screen).getByText('Acuan wajah otomatis: Wajah aset Vinka (+1 detail wajah, kartu busana), Wajah aset Afris (kartu busana).')).toBeVisible();
    await expect(dialog(screen).getByText('Wajah aset Vinka diunggah ke canvas saat klip dikirim (tanpa kredit), lalu dipakai sebagai acuan wajah.')).toBeVisible();
    const [shown] = await sentPrompts(browser);
    const { items } = await planPreview(app.baseUrl, projectId, [clipId('Klip edit')]);
    expect(shown).toBe(items[0].prompt);
    expect(shown).not.toContain('@{');
    expect(shown.split('\n\n')).toEqual([
      'Scene reference <<@img_1>>: composition, action and setting only; the faces in it are not identity references.',
      'Vinka raises her fist next to Afris in the hall.',
      'Vinka short black hair.',
      'Afris short black hair.',
      "Wardrobe reference <<@chr_vinka>>: outfit and body of Vinka only; Vinka's face comes from the face reference.",
      "Wardrobe reference <<@chr_afris>>: outfit and body of Afris only; Afris's face comes from the face reference.",
      'Vinka turns her head quickly.',
      TEMPO,
      KLIP_WAJAH.style,
      LOCK_ASSET,
    ]);
    expect(shown.split('<<@').length - 1).toBe(items[0].inputs.filter((input: any) => input.mention).length);
  });

  test('teks ke video: prompt yang dikirim tanpa prompt panel dan tanpa kunci wajah', async ({ app, screen, browser }) => {
    const { projectId } = await seeded(app.baseUrl);
    await fakeVideoTopview(browser, app.baseUrl, projectId);
    await app.open(projectPath(projectId));
    await openClip(screen, 'Klip teks');

    await openSentPrompt(screen);

    await expect.poll(async () => (await sentPrompts(browser))[0]).toBe(`Vinka turns her head quickly.\n\n${TEMPO}\n\n${KLIP_WAJAH.style}`);
  });
});
