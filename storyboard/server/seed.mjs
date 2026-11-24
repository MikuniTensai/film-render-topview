// Isi awal proyek, disalin dari "Konsep Great To Grow.txt" (bagian 4, 6, dan 8).
// Catatan adegan dan lirik memakai teks konsep apa adanya. Prompt panel adalah
// terjemahan catatan adegan ke bahasa Inggris dan masih draf: sunting di aplikasi.

// Frasa "exactly five women visible" sengaja tidak ada di gaya default, sesuai
// catatan konsep: frasa itu dihapus untuk shot solo atau berdua. Panel grup
// menuliskannya sendiri di prompt masing-masing.
export const DEFAULT_STYLE =
  'Cinematic ultra-realistic live-action K-pop music video still. ' +
  'Massive transforming architectural soundstage made of pearl-white walls, ' +
  'brushed-chrome pillars, glass panels, and reflective floors. ' +
  'Luxury high-fashion monochrome outfits in white, black and grey with chrome accents. ' +
  'Dramatic studio lighting, major-label Korean MV production quality. ' +
  'No text, no captions, no logos, no watermark.';

const SCENES = [
  {
    section: 'Intro',
    lyrics: 'B! P! A! (hey!)\nB! P! A! (hey!)\nGreat to grow, great to grow\nLevel up, let\'s go!',
    note: 'Koridor, kamera rendah mengikuti lima member berjalan ke arah kamera. Tiap "B! P! A!" dipotong ke close-up.',
    panels: [
      {
        title: 'Koridor',
        prompt:
          'Low-angle tracking shot down a sleek pearl-white corridor. Five women of a K-pop girl group walk side by side toward the camera with confident expressions. Exactly five women visible.',
      },
    ],
  },
  {
    section: 'Verse 1',
    lyrics: 'Pagi datang, ikat sepatu\nAngka kemarin sudah berlalu\nHari ini kita mulai baru\nSatu, dua, tiga, maju',
    note: 'Panel kaca bergeser. M2 dan M4 tampil bergantian di antara pilar krom.',
    panels: [
      {
        title: 'Pilar krom',
        prompt:
          'Tall glass panels slide apart between brushed-chrome pillars. Two women of the group stand between the pillars, one in sharp focus in the foreground, the other further back behind the glass. Medium shot at eye level.',
      },
    ],
  },
  {
    section: 'Pre-Chorus',
    lyrics: 'Bukan soal siapa paling cepat\nAsal tiap hari naik setingkat\nPegang key-nya, buka box-nya\nLihat isinya, kita bisa',
    note: 'M1 memegang kunci krom, M5 berdiri di depan kotak putih. Kotak terbuka dan cahaya keluar tepat saat chorus masuk.',
    panels: [
      {
        title: 'Kunci dan kotak',
        prompt:
          'One woman holds a chrome key in her raised hand. A second woman stands in front of a white box on a pedestal. The lid of the box is opening and bright light spills out of it. Medium-wide shot.',
      },
    ],
  },
  {
    section: 'Chorus',
    lyrics:
      'Great to grow, great to grow\nTumbuh bareng, jangan slow\nLevel up, level up\nNaik lagi, belum cukup\nB P A, angkat tangan\nKanan, kiri, ke depan\nGreat to grow, great to grow\nHari ini kita go',
    note: 'Ruang utama dengan cincin lantai menyala, diambil dari atas. Lima member membentuk segi lima.',
    panels: [
      {
        title: 'Segi lima dari atas',
        prompt:
          'Top-down bird\'s-eye view of the main hall. A glowing circular ring on the reflective floor. Five women stand in a pentagon formation inside the ring, arms raised. Symmetrical composition. Exactly five women visible.',
      },
    ],
  },
  {
    section: 'Post-Chorus',
    lyrics:
      'Hero! (hero!) Key! (key!) Box! (box!)\nLevel up, level up, non-stop\nHero! (hero!) Key! (key!) Box! (box!)\nB P A, to the top',
    note: 'Potongan cepat tiga pose: Hero, Key, Box, satu pose per ketukan.',
    panels: [
      {
        title: 'Pose Hero',
        prompt:
          'One woman in a hero pose: hands on her hips, chest open, chin up, confident look into the camera. Medium shot, centered.',
      },
      {
        title: 'Pose Key',
        prompt:
          'One woman extends one arm toward the camera and twists her wrist as if turning a key, holding a chrome key. Medium close-up, the hand and key in sharp focus.',
      },
      {
        title: 'Pose Box',
        prompt:
          'One woman draws the outline of a square box in the air with both hands, fingers pointed. Medium shot, centered.',
      },
    ],
  },
  {
    section: 'Verse 2',
    lyrics:
      'Hero itu bukan soal jubah\nTapi yang tetap datang walau lelah\nJatuh sekali, bangun dua kali\nTeman tertinggal, kita tunggu di sini\n\nTiap pintu pasti ada key-nya\nTiap box pasti ada isinya\nJangan cuma lihat dari luar\nBuka bareng-bareng, biar kita belajar',
    note: 'Dinding bergeser membentuk ruang baru. M3 rap sambil berjalan, kamera mengikuti dari samping.',
    panels: [
      {
        title: 'Rap sambil berjalan',
        prompt:
          'Pearl-white walls slide apart to form a new room. One woman raps while walking, one hand gesturing. Side-on tracking shot in profile, the moving walls blurred behind her.',
      },
    ],
  },
  {
    section: 'Bridge',
    lyrics: 'Kalau hari terasa berat\nTarik napas, kita istirahat\nBesok mulai lagi dari sini\nTumbuh itu tidak sendiri',
    note: 'Lampu meredup jadi satu sorot, gerak lambat, close-up wajah.',
    panels: [
      {
        title: 'Satu sorot',
        prompt:
          'The lights are dimmed to a single spotlight. Close-up of one woman\'s face, calm and emotional, eyes half closed, the rest of the stage in darkness. Slow-motion feel.',
      },
    ],
  },
  {
    section: 'Dance Break',
    lyrics:
      'Tepuk dua kali (clap, clap)\nLompat sekali (hey!)\nPutar badan, lalu ulangi\nB! P! A!\nTepuk dua kali (clap, clap)\nLompat sekali (hey!)\nPutar badan, lalu ulangi\nB! P! A!',
    note: 'Shot lebar simetris. Cincin lantai berdenyut mengikuti tepukan.',
    panels: [
      {
        title: 'Tepuk serempak',
        prompt:
          'Symmetrical wide shot. Five women clap in synchronized choreography, hands meeting at chest height. The glowing floor ring beneath them pulses brightly. Exactly five women visible.',
      },
    ],
  },
  {
    section: 'Final Chorus',
    lyrics:
      'Great to grow, great to grow\nTumbuh bareng, jangan slow\nLevel up, level up\nNaik lagi, belum cukup\nB P A, angkat tangan\nKanan, kiri, ke depan\nGreat to grow, great to grow\nSama-sama kita go',
    note: 'Semua dinding terbuka dan cahaya penuh. Kamera turun dari atas ke sudut rendah.',
    panels: [
      {
        title: 'Cahaya penuh',
        prompt:
          'All walls of the soundstage are open and the hall is flooded with bright light. Low-angle shot looking up at five women dancing with arms raised. Exactly five women visible.',
      },
    ],
  },
  {
    section: 'Outro',
    lyrics: 'Hero! (hero!) Key! (key!) Box! (box!)\nGreat to grow, level up\nB P A, semua hero',
    note: 'Pose akhir di tengah cincin, gambar berhenti.',
    panels: [
      {
        title: 'Pose akhir',
        prompt:
          'Final pose: five women hold a strong group pose at the center of the glowing floor ring, frozen frame. Wide shot. Exactly five women visible.',
      },
    ],
  },
];

/** Isi awal "Konsep Great To Grow": gaya visual dan 10 scene. */
export function buildGreatToGrowContent(newId) {
  return {
    stylePrompt: DEFAULT_STYLE,
    scenes: SCENES.map((s) => ({
      id: newId('sc'),
      title: s.section,
      lyrics: s.lyrics,
      note: s.note,
      styleOverride: '',
      panels: s.panels.map((p) => ({
        id: newId('pn'),
        title: p.title,
        prompt: p.prompt,
        aspectRatio: null,
        images: [],
        activeImageId: null,
        job: null,
      })),
    })),
  };
}
