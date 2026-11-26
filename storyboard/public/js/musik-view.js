// Tab Musik proyek MV (mockup 2026-11-25-musik v2, disetujui Ay no. 33; RENCANA-MUSIK MU9). Empat langkah: Lirik,
// Lagu, Waktu dan lip sync, Rakit MV. Lirik, Lagu, dan Waktu (tanda awal bagian, SL4) sudah ada; centang lip sync dan
// Rakit menunggu MU9 dan MU8.
import { html, useEffect, useMemo, useRef, useState } from '/vendor/preact-htm.js';
import {
  activateTrack,
  attempt,
  cancelJob,
  closeDialog,
  deleteTrack,
  editLyrics,
  editMusicDraft,
  editMusicTiming,
  loadMusic,
  loadMusicModels,
  lockLyrics,
  lyricsFromScenes,
  markJobSeen,
  musicFileUrl,
  musicLyricsJob,
  notify,
  openDialog,
  previewMusicGeneration,
  projectHref,
  referenceOptions,
  refreshCompiled,
  resumeMusicJob,
  saveLyrics,
  startMusicGeneration,
  startMusicLyricsJob,
  startMusicStyleJob,
  musicStyleJob,
  uploadTrack,
  useStore,
} from './store.js';
import { Icon } from './icons.js';
import { ModelPicker } from './komponen.js';
import { AssetThumb } from './aset-view.js';
import { ClaudeError, RunBox } from './claude-view.js';
import { Dialog, formatCredit, pad2 } from './ui.js';
import { CreditNotice } from './biaya-view.js';
import { api } from './api.js';
import {
  formatSpan,
  moveStart,
  nextTap,
  rangesFromStarts,
  sectionEstimates,
  startLimits,
  startsFromRanges,
  tap,
  timingUnits,
} from './scene-lagu.js';
import {
  BARS_MAX,
  LINE_MAX,
  SEMUA,
  STEPS,
  TEMPO_MAX,
  TEMPO_MIN,
  activeRange,
  characterLines,
  estimateTimes,
  formatMs,
  formatSec,
  isStale,
  lineSingers,
  lostNotice,
  lyricsCounts,
  lyricsProblem,
  peaks,
  plainLyrics,
  ribu,
  sameSingersAsPrevious,
  sectionExtras,
  sectionMeta,
  sectionsFromText,
  singerNames,
  singersForSection,
  stepNotes,
  styleText,
  addTags,
  TAG_MAX,
  TAGS_MAX,
  THEME_MAX,
  withLineSingers,
} from './musik.js';

const stepHref = (key) => `${projectHref('musik')}/${key}`;
const currentStep = (route) => (STEPS.some((item) => item.key === route.step) ? route.step : 'lirik');
const charactersOf = (project) => project.assets.filter((asset) => asset.kind === 'character');
const narrow = () => window.matchMedia('(max-width: 859px)').matches;

// ---------- Kolom kiri dan deretan langkah di HP ----------

export function MusikTree() {
  const { route, music } = useStore();
  const step = currentStep(route);
  const notes = music.data ? stepNotes(music.data) : null;
  return html`
    <nav class="island tree" aria-label="Langkah musik">
      <div class="list-head"><h2 class="label-caps">Musik</h2></div>
      <ol class="tree-list">
        ${STEPS.map(
          (item, index) => html`
            <li key=${item.key}>
              <a class="tree-row musik-row" href=${stepHref(item.key)} aria-current=${step === item.key ? 'true' : null}>
                <span class="tree-text">
                  <span class="tree-line">
                    <span class="tree-num" aria-hidden="true">${pad2(index + 1)}</span>
                    <span class="visually-hidden">Langkah ${index + 1}: </span>
                    <span class="tree-title">${item.long}</span>
                  </span>
                  ${notes ? html`<span class="meta numeric">${notes[item.key]}</span>` : null}
                </span>
              </a>
            </li>
          `,
        )}
      </ol>
    </nav>
  `;
}

function StepsHead({ step }) {
  const index = STEPS.findIndex((item) => item.key === step);
  return html`
    <ol class="steps musik-langkah urut-0" aria-label="Langkah musik">
      ${STEPS.map(
        (item, i) => html`
          <li key=${item.key}>
            <a class="step" href=${stepHref(item.key)} aria-current=${item.key === step ? 'step' : null} aria-label=${`Langkah ${i + 1}: ${item.long}`}>
              <span class="slate numeric" aria-hidden="true">${pad2(i + 1)}</span>${item.label}
            </a>
          </li>
        `,
      )}
    </ol>
    <h1 class="visually-hidden">Musik, langkah ${index + 1}: ${STEPS[index].long}</h1>
  `;
}

export function MusikView() {
  const { route, music } = useStore();
  const step = currentStep(route);
  const head = html`<${StepsHead} step=${step} />`;

  if (!music.data) {
    const body =
      music.status === 'error'
        ? html`
            <div class="message message-error urut-1" role="alert">
              <p class="message-title">Data musik proyek tidak bisa dibaca.</p>
              <p>${music.error}</p>
              <div class="button-row job-actions"><button type="button" class="button" onClick=${loadMusic}>Coba lagi</button></div>
            </div>
          `
        : html`<section class="island urut-1"><p class="meta" role="status">Memuat musik proyek…</p></section>`;
    return html`<div class="zones musik-zones musik-urut"><div class="zone-main musik-main">${head}${body}</div></div>`;
  }
  if (step === 'lirik') return html`<${LirikStep} head=${head} />`;
  if (step === 'lagu') return html`<${LaguStep} head=${head} />`;
  if (step === 'waktu') return html`<${WaktuStep} head=${head} />`;
  return html`<${BelumTersedia} head=${head} step=${step} />`;
}

// Langkah yang rute servernya belum ada (MU8): dijelaskan, tanpa tombol yang tidak bekerja.
function BelumTersedia({ head, step }) {
  const index = STEPS.findIndex((item) => item.key === step);
  const text = 'Merakit MV dari klip tiap scene dengan lagu aktif belum tersedia di versi aplikasi ini.';
  return html`
    <div class="zones musik-zones musik-urut">
      <div class="zone-main musik-main">
        ${head}
        <section class="island urut-1" aria-labelledby="musik-belum">
          <div class="island-head"><span class="slate">Langkah ${pad2(index + 1)}</span><h2 id="musik-belum" class="viewer-title">${STEPS[index].long}</h2></div>
          <div class="empty">
            <span class="slate">Belum tersedia</span>
            <p class="prose">${text} Lirik dan lagu yang disiapkan di langkah 01 dan 02 tetap tersimpan untuk langkah ini.</p>
            <a class="button" href=${stepHref('lagu')}>Buka langkah Lagu</a>
          </div>
        </section>
      </div>
    </div>
  `;
}

// ---------- Langkah 01: Lirik ----------

/**
 * Ketikan kotak Lirik utuh diurai terhadap lirik sekarang (kontrak 4.7). `lost`: bagian yang hilang dari ketikan dan
 * membawa hal yang tidak tertulis di teks. Selama `lost` berisi, ketikan itu ditahan dan tidak disimpan.
 */
function readTyped(text, sections, bars) {
  const { sections: next, removed } = sectionsFromText(text, sections);
  return { sections: next, lost: removed.filter((section) => sectionExtras(section, bars).length) };
}

function LirikStep({ head }) {
  const { project, music, compiled, musicModels } = useStore();
  const { lyrics: saved, tracks } = music.data;
  const bars = music.data.timing?.bars;
  // Ketikan kotak Lirik utuh selama kotak dipakai; null = kotak mengikuti lirik. Dipegang layar, bukan store: ketikan
  // yang ditahan hanya pratinjau di semua pulau langkah ini, dan hilang sendiri bila langkah ini ditinggalkan.
  const [text, setText] = useState(null);
  const typed = text === null ? null : readTyped(text, saved.sections, bars);
  const lyrics = typed ? { ...saved, sections: typed.sections } : saved;
  const lost = typed ? typed.lost : [];
  useEffect(() => {
    if (musicModels.status === 'idle') loadMusicModels();
    if (compiled.status === 'idle') refreshCompiled();
  }, []);
  return html`
    <div class="zones musik-zones musik-urut">
      <div class="zone-main musik-main">
        ${head}
        <${LirikPulau} project=${project} lyrics=${lyrics} utuh=${{ text, setText, lost, bars, saved: saved.sections }} />
      </div>
      <div class="zone-side musik-side">
        <${LirikStatus} lyrics=${lyrics} tracks=${tracks} compiled=${compiled} models=${musicModels} held=${lost.length > 0} />
        ${lyrics.sections.length ? html`<${PerkiraanWaktu} music=${typed ? { ...music.data, lyrics } : music.data} />` : null}
        <${PenyanyiSuara} project=${project} sections=${lyrics.sections} />
      </div>
    </div>
  `;
}

// R5 butir 1: draf dari lirik scene dilihat dulu, baru disimpan bila Ay memakainya. Mengisi sisi per bagian selama
// lirik kosong; `draft` dipegang LirikPulau karena tombol Claude disembunyikan selagi draf scene ditinjau.
function LirikKosong({ draft, setDraft }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const take = async () => {
    setBusy(true);
    setError(null);
    try {
      setDraft(await lyricsFromScenes());
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };
  const use = async () => {
    setBusy(true);
    try {
      await saveLyrics(draft);
      setDraft(null);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return html`
    ${error ? html`<p class="message message-error" role="alert">${error}</p>` : null}
    ${draft === null
      ? html`
          <div class="empty">
            <span class="slate">Lirik masih kosong</span>
            <p class="prose">
              Lirik lagu ditulis per bagian, satu bagian untuk satu scene, dan tiap baris punya penyanyi. Tempel atau ketik
              lirik di kotak Lirik utuh, atau mulai dari lirik yang sudah ada di tab Scene: aplikasi menyusunnya jadi draf
              yang kamu periksa dulu sebelum disimpan.
            </p>
            <button type="button" class="button" disabled=${busy} onClick=${take}>${busy ? 'Menyusun draf…' : 'Ambil dari lirik scene'}</button>
          </div>
        `
      : draft.length
        ? html`
            <p class="prose">
              Draf dari ${draft.length} scene yang berlirik. Penyanyi tiap baris masih kosong dan diisi sesudah lirik disimpan.
              Lirik scene di tab Scene tidak diubah.
            </p>
            <pre class="plan-prompt lirik-kirim" tabindex="0" aria-label="Draf lirik dari scene">${plainLyrics(draft)}</pre>
            <div class="button-row">
              <button type="button" class="button" disabled=${busy} onClick=${() => setDraft(null)}>Batal</button>
              <button type="button" class="button" disabled=${busy} onClick=${use}>Simpan sebagai lirik lagu</button>
            </div>
          `
        : html`
            <div class="empty">
              <span class="slate">Belum ada lirik scene</span>
              <p class="prose">Belum ada scene yang isian liriknya terisi. Tulis lirik bagian di tab Scene dulu, lalu kembali ke sini.</p>
              <a class="button" href=${projectHref('scene')}>Buka tab Scene</a>
            </div>
          `}
  `;
}

// Kotak "Lirik utuh" (keputusan Ay no. 45, kontrak 4.7): seluruh lirik sebagai satu teks yang selalu sama dengan
// isian per bagian, supaya mudah disalin keluar dan ditempel masuk. `lyrics` adalah yang tampil (ketikan yang sudah
// diurai), `saved` bagian lirik di store.
function LirikUtuh({ lyrics, text, setText, lost, bars, saved }) {
  const locked = Boolean(lyrics.lockedAt);
  const hold = lost.length > 0;
  const box = useRef(null);
  const problem = lyricsProblem(lyrics.sections);
  // Lirik dikunci dari tempat lain selagi kotak dipakai: ketikan dilepas, kotak menampilkan lirik terkunci.
  useEffect(() => {
    if (locked) setText(null);
  }, [locked]);

  // Isi kotak selama dipakai adalah ketikan apa adanya, bukan turunan lirik: balasan simpan dan event server boleh
  // mengganti lirik di store tanpa menulis ulang kotak dan memindahkan kursor.
  const onInput = (value) => {
    setText(value);
    const next = readTyped(value, saved, bars);
    if (!next.lost.length) editLyrics(next.sections, lyricsProblem(next.sections));
  };
  const release = () => {
    setText(null);
    box.current.focus();
  };
  const keep = () => {
    editLyrics(lyrics.sections, problem);
    release();
  };

  return html`
    <div class="lirik-utuh">
      <label class="field-label" for="lirik-utuh">Lirik utuh</label>
      <textarea
        ref=${box}
        id="lirik-utuh"
        class="textarea lirik-utuh-teks"
        autocomplete="off"
        spellcheck="false"
        readonly=${locked}
        value=${text ?? plainLyrics(saved)}
        placeholder=${'[Verse 1]\nBaris pertama\nBaris kedua'}
        aria-invalid=${problem ? 'true' : null}
        aria-describedby=${problem ? 'lirik-utuh-galat lirik-utuh-ket' : 'lirik-utuh-ket'}
        onInput=${(event) => onInput(event.target.value)}
        onBlur=${() => hold || setText(null)}
      ></textarea>
      ${hold
        ? html`
            <div class="message" role="alert">
              <p>${lostNotice(lost, bars)} Perubahan dari teks ini belum disimpan.</p>
              <div class="button-row job-actions">
                <button type="button" class="button" onClick=${release}>Urungkan</button>
                <button type="button" class="button button-danger" onClick=${keep}>Simpan tanpa bagian itu</button>
              </div>
            </div>
          `
        : null}
      ${problem
        ? html`
            <span id="lirik-utuh-galat" class="field-hint status-error">
              ${problem.si === null ? '' : `Bagian ${problem.si + 1}${problem.li === null ? '' : `, baris ${problem.li + 1}`}: `}${problem.text}
            </span>
          `
        : null}
      <span id="lirik-utuh-ket" class="field-hint">
        ${locked
          ? 'Lirik terkunci, jadi teks ini hanya bisa dibaca dan disalin.'
          : 'Seluruh lirik sebagai satu teks, untuk disalin atau ditempel. Judul bagian ditulis dalam kurung siku di baris sendiri, misalnya [Verse 1]. Penyanyi diatur di daftar per bagian.'}
      </span>
    </div>
  `;
}

function LirikPulau({ project, lyrics, utuh }) {
  const { music } = useStore();
  const times = estimateTimes({ ...music.data, lyrics });
  const characters = charactersOf(project);
  const locked = Boolean(lyrics.lockedAt);
  const { sections } = lyrics;
  const empty = !sections.length && !locked;
  const held = utuh.lost.length > 0;
  const [sceneDraft, setSceneDraft] = useState(null);
  const [openLine, setOpenLine] = useState(null); // "si-li"
  const [focusId, setFocusId] = useState(null);
  // Di HP hanya bagian pertama terbuka (mockup v2, uji alur 360); nilainya dipakai saat details pertama digambar saja.
  const startOpen = useMemo(() => (narrow() ? 0 : Infinity), []);
  const problem = lyricsProblem(sections);

  useEffect(() => {
    if (focusId) document.getElementById(focusId)?.focus();
    setFocusId(null);
  }, [focusId]);
  // Draf scene yang sedang ditinjau tidak berlaku lagi begitu lirik terisi dari jalan lain (kotak Lirik utuh, Claude).
  useEffect(() => {
    if (!empty) setSceneDraft(null);
  }, [empty]);

  const change = (si, section) => {
    const next = sections.map((item, i) => (i === si ? section : item));
    editLyrics(next, lyricsProblem(next));
  };
  const setLine = (si, li, patch) => {
    const section = sections[si];
    change(si, { ...section, lines: section.lines.map((line, j) => (j === li ? { ...line, ...patch } : line)) });
  };
  const toggleSinger = (si, li, value, checked) => {
    const section = sections[si];
    const current = lineSingers(section, section.lines[li]).filter((id) => id !== SEMUA || value === SEMUA);
    const ids = value === SEMUA ? (checked ? [SEMUA] : []) : checked ? [...current.filter((id) => id !== SEMUA), value] : current.filter((id) => id !== value);
    change(si, withLineSingers(section, li, ids));
  };
  const addLine = (si, li) => {
    const section = sections[si];
    const lines = [...section.lines];
    lines.splice(li + 1, 0, { text: '', singers: null });
    change(si, { ...section, lines });
    setOpenLine(null);
    setFocusId(`lirik-${si}-${li + 1}`);
  };
  const removeLine = (si, li) => {
    const section = sections[si];
    change(si, { ...section, lines: section.lines.filter((_, j) => j !== li) });
    setOpenLine(null);
    setFocusId(`lirik-${si}-${Math.max(0, li - 1)}`);
  };

  const perBagian = () =>
    html`
      <h3 class="field-label">Per bagian dan penyanyi</h3>
      <p class="meta">
        ${locked
          ? 'Ini lirik yang dipakai membuat lagu dan menentukan siapa menyanyi di tiap scene. Buka kuncinya di Status lirik bila perlu menyunting.'
          : 'Satu bagian lirik untuk satu scene. Tiap baris punya penyanyi: tekan nama penyanyi di barisnya untuk menggantinya, menambah baris, atau menghapusnya.'}
      </p>
      <div class="lirik-bagian-list">
        ${sections.map(
          (section, si) => html`
            <details key=${section.id || `baru-${si}`} class="lirik-bagian" open=${si <= startOpen}>
              <summary class="lirik-bagian-kepala">
                <span class="tree-num" aria-hidden="true">${pad2(si + 1)}</span>
                <span class="visually-hidden">Bagian ${si + 1}: </span>
                <span class="lirik-bagian-judul">${section.label}</span>
                <span class="meta numeric">${sectionMeta(section, characters)}</span>
                <span class="meta numeric lirik-waktu-kepala">
                  ${times.rows[si] ? `perkiraan ${formatSec(times.rows[si].startSec)}–${formatSec(times.rows[si].endSec)}` : null}
                </span>
              </summary>
              ${section.lines.length
                ? html`
                    <ol class=${locked ? 'lirik-daftar is-kunci' : 'lirik-daftar'}>
                      ${section.lines.map((line, li) =>
                        locked
                          ? html`<${BarisKunci} key=${line.id || li} section=${section} line=${line} li=${li} characters=${characters} />`
                          : html`<${BarisSunting}
                              key=${line.id || `baru-${li}`}
                              section=${section}
                              line=${line}
                              si=${si}
                              li=${li}
                              characters=${characters}
                              open=${openLine === `${si}-${li}`}
                              problem=${problem && problem.si === si && problem.li === li ? problem.text : null}
                              onOpen=${() => setOpenLine(openLine === `${si}-${li}` ? null : `${si}-${li}`)}
                              onText=${(text) => setLine(si, li, { text })}
                              onSinger=${(value, checked) => toggleSinger(si, li, value, checked)}
                              onAll=${() => change(si, singersForSection(section, li))}
                              onAdd=${() => addLine(si, li)}
                              onRemove=${() => removeLine(si, li)}
                            />`,
                      )}
                    </ol>
                  `
                : html`<p class="meta">Bagian ini tanpa baris (instrumental).</p>`}
            </details>
          `,
        )}
      </div>
    `;

  return html`
    <section class="island urut-1 lirik-pulau" aria-labelledby="lirik-judul">
      <div class="island-head">
        <span class="slate">Langkah 01</span>
        <h2 id="lirik-judul" class="viewer-title">Lirik lagu</h2>
        <span class="meta">${locked ? 'Terkunci, baca saja' : empty ? 'Masih kosong' : 'Draf, bisa disunting'}</span>
      </div>
      ${empty && sceneDraft !== null ? null : html`<${LirikClaude} locked=${locked} sections=${sections} held=${held} />`}
      <div class="lirik-dua">
        <${LirikUtuh} lyrics=${lyrics} text=${utuh.text} setText=${utuh.setText} lost=${utuh.lost} bars=${utuh.bars} saved=${utuh.saved} />
        <div class="lirik-sisi" inert=${held}>
          ${empty ? html`<${LirikKosong} draft=${sceneDraft} setDraft=${setSceneDraft} />` : perBagian()}
        </div>
      </div>
    </section>
  `;
}

function BarisKunci({ section, line, li, characters }) {
  const names = singerNames(lineSingers(section, line), characters) || 'Belum dipilih';
  const repeat = sameSingersAsPrevious(section, li);
  return html`
    <li class="lirik-baris">
      <span class=${repeat ? 'lirik-siapa-teks is-ulang' : 'lirik-siapa-teks'}>${repeat ? html`<span class="visually-hidden">${names}</span>` : names}</span>
      <span class="lirik-teks">${line.text}</span>
    </li>
  `;
}

function BarisSunting({ section, line, si, li, characters, open, problem, onOpen, onText, onSinger, onAll, onAdd, onRemove }) {
  const who = lineSingers(section, line);
  const names = singerNames(who, characters) || 'Belum dipilih';
  const semua = who.includes(SEMUA);
  const id = `lirik-${si}-${li}`;
  const box = (value, label) => html`
    <label class="choice" key=${value}>
      <input
        type="checkbox"
        checked=${value === SEMUA ? semua : !semua && who.includes(value)}
        disabled=${value !== SEMUA && semua}
        onChange=${(event) => onSinger(value, event.target.checked)}
      />${label}
    </label>
  `;
  return html`
    <li class="lirik-baris">
      <button
        type="button"
        class="button lirik-siapa"
        aria-expanded=${open ? 'true' : 'false'}
        aria-controls=${open ? `${id}-p` : null}
        aria-label=${`Penyanyi baris ${li + 1} ${section.label}: ${names}`}
        onClick=${onOpen}
      >
        ${who.length ? null : html`<${Icon} name="warning" />`}<span class="lirik-siapa-nama">${names}</span><${Icon} name="caret-down" className="icon-caret" />
      </button>
      <input
        id=${id}
        class="input"
        type="text"
        maxlength=${LINE_MAX}
        autocomplete="off"
        value=${line.text}
        aria-label=${`Baris ${li + 1} ${section.label}`}
        aria-invalid=${problem ? 'true' : null}
        aria-describedby=${problem ? `${id}-galat` : null}
        onInput=${(event) => onText(event.target.value)}
      />
      ${problem ? html`<span id=${`${id}-galat`} class="field-hint status-error lirik-catatan">${problem}</span>` : null}
      ${open
        ? html`
            <div class="lirik-pilih" id=${`${id}-p`} role="group" aria-labelledby=${`${id}-pl`}>
              <span class="field-label" id=${`${id}-pl`}>Penyanyi baris ini</span>
              <div class="choice-row">${box(SEMUA, 'Semua')}${characters.map((asset) => box(asset.id, asset.name))}</div>
              <span class="field-hint">
                ${characters.length
                  ? `Boleh lebih dari satu. "Semua" berarti ${characters.length === 1 ? 'satu-satunya karakter' : `${characters.length} karakter`} menyanyi bersama.`
                  : 'Belum ada aset Karakter. Tambahkan di tab Aset supaya penyanyi bisa dipilih.'}
              </span>
              <div class="button-row">
                <button type="button" class="button" onClick=${onAll}>Pakai untuk semua baris ${section.label}</button>
                <button type="button" class="button" onClick=${onAdd}>Tambah baris di bawah</button>
                <button type="button" class="button button-danger" disabled=${section.lines.length < 2} onClick=${onRemove}>
                  <${Icon} name="trash" />Hapus baris ini
                </button>
              </div>
            </div>
          `
        : null}
    </li>
  `;
}

function LirikStatus({ lyrics, tracks, compiled, models, held }) {
  const [askUnlock, setAskUnlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [focusId, setFocusId] = useState(null);
  const locked = Boolean(lyrics.lockedAt);
  // Tombol lawannya baru ada sesudah layar digambar ulang dengan status kunci yang baru.
  useEffect(() => {
    if (!focusId) return;
    document.getElementById(focusId)?.focus();
    setFocusId(null);
  }, [focusId, locked]);
  const counts = lyricsCounts(lyrics.sections);
  const sent = compiled.data?.chars ?? null;
  const list = models.status === 'ready' ? models.list.filter((model) => Number.isFinite(model.limits.lyrics)) : [];
  const fits = list.filter((model) => sent !== null && sent <= model.limits.lyrics);
  const overAll = list.length > 0 && sent !== null && !fits.length;
  const stale = tracks.filter((track) => isStale(track, lyrics));
  const problem = lyricsProblem(lyrics.sections);

  const run = async (locking) => {
    setBusy(true);
    setAskUnlock(false);
    const done = await attempt(() => lockLyrics(locking).then(() => true));
    setBusy(false);
    if (done) setFocusId(locking ? 'lirik-buka' : 'lirik-kunci');
  };
  const unlock = () => (tracks.length ? setAskUnlock(true) : run(false));

  let actions;
  if (askUnlock) {
    actions = html`
      <div class="message notice" role="alert">
        <p>Sudah ada lagu yang dibuat dari lirik ini. Membuka kunci tidak mengubah lagunya; bila liriknya kamu ubah lalu kunci lagi, lagu itu ditandai usang.</p>
        <div class="button-row">
          <button type="button" class="button" disabled=${busy} onClick=${() => run(false)}>Buka kunci</button>
          <button type="button" class="button" onClick=${() => setAskUnlock(false)}>Biarkan terkunci</button>
        </div>
      </div>
    `;
  } else if (locked) {
    actions = html`<div class="button-row"><button id="lirik-buka" type="button" class="button lebar-hp" disabled=${busy} onClick=${unlock}>Buka kunci untuk menyunting</button></div>`;
  } else {
    const why = held
      ? 'Putuskan dulu perubahan di kotak Lirik utuh.'
      : !counts.lines
        ? 'Isi lirik dulu.'
        : problem
          ? 'Perbaiki lirik yang belum tersimpan dulu.'
          : overAll
            ? 'Lirik melebihi batas semua model.'
            : '';
    actions = html`
      <div class="button-row">
        <button id="lirik-kunci" type="button" class="button lebar-hp" disabled=${busy || Boolean(why)} onClick=${() => run(true)}>Kunci lirik</button>
        ${why ? html`<span class="field-hint">${why}</span>` : null}
      </div>
    `;
  }

  return html`
    <section class="island urut-2" aria-labelledby="lirik-status">
      <div class="island-head"><h2 id="lirik-status" class="label-caps">Status lirik</h2><span class="meta">${locked ? 'Terkunci' : 'Draf'}</span></div>
      <ul class="dur-list">
        <li><span class="meta">Bagian dan baris</span><span class="numeric">${counts.parts} bagian, ${counts.lines} baris</span></li>
        <li><span class="meta">Lirik saja</span><span class="numeric">${ribu(counts.plain)} karakter</span></li>
        <li>
          <span class="meta">Yang dikirim${compiled.data?.singerMarkers ? ', dengan penanda penyanyi' : ''}</span>
          <span class="numeric">${sent === null ? (compiled.status === 'error' ? 'Tidak terbaca' : 'Menghitung…') : `${ribu(sent)} karakter`}</span>
        </li>
        ${list.map(
          (model) => html`
            <li key=${model.submitModel}>
              <span class="meta">Batas ${model.displayName}</span>
              <span class="numeric">
                ${sent === null ? '' : `${ribu(sent)} dari `}${ribu(model.limits.lyrics)}
                ${sent !== null && sent > model.limits.lyrics
                  ? html`<br /><span class="ref-state is-error"><${Icon} name="x-circle" /><span>Lebih ${ribu(sent - model.limits.lyrics)} karakter</span></span>`
                  : null}
              </span>
            </li>
          `,
        )}
      </ul>
      <p class="meta">
        ${models.status === 'ready'
          ? 'Batas lirik tiap model dibaca dari Topview. Yang dihitung adalah teks yang dikirim, termasuk penanda bagian.'
          : models.status === 'loading'
            ? 'Membaca batas lirik tiap model dari Topview…'
            : models.status === 'disconnected'
              ? 'Topview belum terhubung, jadi batas lirik tiap model belum terbaca.'
              : `Batas lirik model tidak terbaca: ${models.error || 'galat tidak dikenal'}.`}
      </p>
      ${counts.noSinger
        ? html`<p class="ref-state"><${Icon} name="warning" /><span>${counts.noSinger} baris belum punya penyanyi (${counts.noSingerLabels.join(', ')}). Baris itu tidak bisa dipakai untuk lip sync.</span></p>`
        : null}
      ${overAll
        ? html`<p class="ref-state is-error"><${Icon} name="x-circle" /><span>Lirik yang dikirim melebihi batas semua model. Pendekkan lirik, atau matikan penanda penyanyi di langkah Lagu.</span></p>`
        : list.length && fits.length < list.length && sent !== null
          ? html`<p class="ref-state"><${Icon} name="warning" /><span>Hanya muat di ${fits.map((model) => model.displayName).join(', ')}.</span></p>`
          : null}
      ${stale.length
        ? html`<p class="ref-state"><${Icon} name="warning" /><span>${stale.length} versi lagu dibuat dari lirik sebelum diubah dan ditandai usang di langkah Lagu.</span></p>`
        : null}
      ${actions}
      <p class="meta">
        ${locked
          ? 'Langkah Lagu memakai lirik ini apa adanya.'
          : 'Lagu baru bisa dibuat sesudah lirik dikunci, supaya kata-kata di lagu, penyanyi tiap baris, dan lip sync memakai teks yang sama. Kunci bisa dibuka lagi.'}
      </p>
    </section>
  `;
}

function PenyanyiSuara({ project, sections }) {
  const characters = charactersOf(project);
  return html`
    <section class="island urut-4" aria-labelledby="lirik-penyanyi">
      <h2 id="lirik-penyanyi" class="label-caps">Penyanyi dan suara acuan</h2>
      ${characters.length
        ? html`
            <ul class="penyanyi-list">
              ${characters.map(
                (asset) => html`
                  <li key=${asset.id} class="penyanyi-baris">
                    <${AssetThumb} asset=${asset} />
                    <span class="penyanyi-nama">
                      ${asset.name}
                      <span class="meta numeric">${characterLines(sections, asset.id)}</span>
                      <span class="meta">Rekaman suara: ${asset.voice?.audio ? (asset.voice.consent ? 'ada' : 'ada, izin dicabut') : 'belum ada'}</span>
                      <span class="meta">Deskripsi suara: ${asset.voice?.description || 'belum diisi'}</span>
                    </span>
                  </li>
                `,
              )}
            </ul>
          `
        : html`<p class="meta">Belum ada aset Karakter. Penyanyi lirik dipilih dari Karakter di tab Aset.</p>`}
      <p class="meta">
        Penyanyi adalah karakter dari tab Aset. Rekaman dan deskripsi suara tiap karakter diisi di detail asetnya; deskripsi itulah
        yang ikut sebagai penanda di lirik yang dikirim.
      </p>
      <a class="link-target" href=${projectHref('aset')}>Buka tab Aset</a>
    </section>
  `;
}

// ---------- Tulis lirik dengan Claude (mockup v2 layar 1, keadaan 2n sampai 2p) ----------

/** Teks satu bagian untuk perbandingan: "Penyanyi: baris" per baris. */
function sectionText(section, characters) {
  if (!section.lines.length) return '(tanpa baris, instrumental)';
  return section.lines.map((line) => `${singerNames(lineSingers(section, line), characters) || 'Belum dipilih'}: ${line.text}`).join('\n');
}

/**
 * Tombol, status, dan tinjauan draf seluruh lirik. Draf hanya ada di job; lirik tersimpan berubah lewat
 * "Ganti dengan tulisan Claude" (PUT music/lyrics, yang menolak lirik terkunci dengan 409).
 */
function LirikClaude({ locked, sections, held }) {
  const { project, claudeSeen } = useStore();
  const job = musicLyricsJob(project.id);
  const characters = charactersOf(project);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const act = async (work) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(err);
    }
    setBusy(false);
  };
  const start = () =>
    act(async () => {
      if (job) markJobSeen(job.id);
      await startMusicLyricsJob(instruction.trim());
    });
  const close = () => markJobSeen(job.id);
  const use = () =>
    act(async () => {
      await saveLyrics(job.result.sections);
      markJobSeen(job.id);
      notify('info', 'Lirik diganti tulisan Claude. Periksa penyanyinya, lalu kunci lirik bila sudah pas.');
    });

  const problemBlock = !problem
    ? null
    : problem.code === 'busy'
      ? html`
          <div class="message" role="alert">
            <p>Claude masih mengerjakan permintaan lain. Tunggu sampai selesai, atau batalkan permintaan itu.</p>
            <div class="button-row job-actions">
              <button type="button" class="button" onClick=${() => act(() => cancelJob(problem.data?.jobId))}>Batalkan permintaan itu</button>
            </div>
          </div>
        `
      : html`<p class="message message-error" role="alert">${problem.message}</p>`;

  if (job?.status === 'running') {
    return html`
      <div class="lirik-claude">
        <${RunBox} title="Claude sedang menulis lirik" since=${job.startedAt}>
          <p class="meta">Lirik yang sekarang tidak berubah selama Claude menulis. Batas waktu ${Math.round(job.timeoutMs / 60000)} menit.</p>
        <//>
        <div class="button-row">
          <button type="button" class="button" disabled=${busy} onClick=${() => act(() => cancelJob(job.id))}>
            ${busy ? 'Membatalkan…' : 'Batalkan penulisan'}
          </button>
        </div>
        ${problemBlock}
      </div>
    `;
  }

  if (job && !claudeSeen[job.id] && job.status === 'done') {
    const drafted = job.result.sections;
    const unpaired = sections.filter((section) => !drafted.some((item) => item.id && item.id === section.id));
    const lineCount = drafted.reduce((sum, section) => sum + section.lines.length, 0);
    return html`
      <section class="lirik-claude" aria-labelledby="lirik-claude-judul">
        <h3 id="lirik-claude-judul" class="field-label">Tulisan Claude, periksa dulu</h3>
        <p class="meta numeric">${drafted.length} bagian, ${lineCount} baris. Penyanyi adalah usulan Claude.</p>
        ${drafted.map((item, i) => {
          const now = item.id ? sections.find((section) => section.id === item.id) : null;
          return html`
            <div class="diff-cols" key=${item.id || `baru-${i}`}>
              <div class="diff-box">
                <span class="diff-box-label">${now ? `${now.label}, sekarang` : `${item.label}, belum ada di lirik sekarang`}</span>
                <p class="diff-text">${now ? sectionText(now, characters) : '(bagian baru)'}</p>
              </div>
              <div class="diff-box">
                <span class="diff-box-label">${item.label}, tulisan Claude</span>
                <p class="diff-text">${sectionText(item, characters)}</p>
              </div>
            </div>
          `;
        })}
        ${unpaired.length
          ? html`<p class="ref-state"><${Icon} name="warning" /><span>Tidak ada di tulisan Claude: ${unpaired.map((section) => section.label).join(', ')}. Bagian ini hilang bila draf dipakai.</span></p>`
          : null}
        <p class="meta">
          ${locked
            ? 'Lirik sedang terkunci. Buka kunci di Status lirik dulu untuk memakai draf ini.'
            : held
              ? 'Putuskan dulu perubahan di kotak Lirik utuh untuk memakai draf ini.'
              : sections.length
              ? 'Menerapkan mengganti seluruh lirik dan penyanyinya. Aplikasi tidak menyimpan teks lamanya.'
              : 'Lirik masih kosong sampai kamu memakai draf ini.'}
        </p>
        ${problemBlock}
        <div class="button-row">
          <button type="button" class="button" disabled=${busy} onClick=${close}>Buang draf</button>
          <button type="button" class="button" disabled=${busy || locked || held} onClick=${use}>
            ${busy ? 'Menyimpan…' : 'Ganti dengan tulisan Claude'}
          </button>
        </div>
      </section>
    `;
  }

  const finished =
    job && !claudeSeen[job.id] && (job.status === 'failed' || job.status === 'cancelled')
      ? job.status === 'cancelled'
        ? html`<p class="message" role="status">Penulisan dibatalkan. Lirik tidak berubah.</p>`
        : html`<${ClaudeError} error=${job.error} context="lirik" timeoutMs=${job.timeoutMs} onRetry=${locked ? null : start}>
            <button type="button" class="button" onClick=${close}>Tutup</button>
          <//>`
      : null;

  return html`
    <div class="lirik-claude">
      ${finished}
      <label class="field">
        <span class="field-label">Arahan untuk Claude (boleh kosong)</span>
        <textarea
          class="textarea"
          rows="2"
          maxlength="1000"
          disabled=${locked}
          value=${instruction}
          placeholder="Misalnya: chorus lebih pendek, Kay dapat baris di Verse 2"
          onInput=${(event) => setInstruction(event.target.value)}
        ></textarea>
      </label>
      <div class="button-row">
        <button type="button" class="button" disabled=${busy || locked} onClick=${start}>${busy ? 'Memulai…' : 'Tulis lirik dengan Claude'}</button>
      </div>
      <p class="meta">
        ${locked
          ? 'Lirik terkunci, jadi Claude tidak bisa menulis ulang. Buka kunci di Status lirik dulu.'
          : 'Claude menulis dari brief proyek, isian tiap scene, dan lirik sekarang, lengkap dengan usulan penyanyi per baris. Hasilnya draf yang kamu tinjau dulu, dan tidak memotong kredit Topview.'}
      </p>
      ${problemBlock}
    </div>
  `;
}

// ---------- Perkiraan waktu per bagian (kontrak bagian 12) ----------

const wholeIn = (text, min, max) => /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max;
const decimal = (value) => value.toFixed(2).replace('.', ',');

function PerkiraanWaktu({ music }) {
  const times = estimateTimes(music);
  const [tempoText, setTempoText] = useState(music.timing?.tempo ? String(music.timing.tempo) : '');
  const [barText, setBarText] = useState({}); // id bagian -> teks yang belum sah, supaya tetap tampil
  const tempoBad = tempoText.trim() !== '' && !wholeIn(tempoText.trim(), TEMPO_MIN, TEMPO_MAX);
  const hasTrack = Boolean(music.activeTrackId);

  const onTempo = (value) => {
    setTempoText(value);
    const text = value.trim();
    if (!text) editMusicTiming({ tempo: null });
    else if (wholeIn(text, TEMPO_MIN, TEMPO_MAX)) editMusicTiming({ tempo: Number(text) });
  };
  const onBars = (id, value) => {
    const text = value.trim();
    if (text && !wholeIn(text, 1, BARS_MAX)) return setBarText((prev) => ({ ...prev, [id]: value }));
    setBarText(({ [id]: _, ...rest }) => rest);
    editMusicTiming({ bars: { [id]: text ? Number(text) : null } });
  };
  const tempoHint = tempoBad
    ? `Tempo bilangan bulat ${TEMPO_MIN} sampai ${TEMPO_MAX}. Sampai isiannya benar, perkiraan memakai ${times.bpm} BPM.`
    : {
        isian: `Perkiraan memakai ${times.bpm} BPM dari isian ini.`,
        style: `Kosong, jadi dipakai ${times.bpm} BPM yang tertulis di style lagu (langkah Lagu).`,
        bawaan: `Kosong dan style lagu tidak menyebut BPM, jadi dipakai bawaan ${times.bpm} BPM (tempo konsep lagu).`,
      }[times.source];

  return html`
    <section class="island urut-3" aria-labelledby="lirik-waktu">
      <div class="island-head">
        <h2 id="lirik-waktu" class="label-caps">Perkiraan waktu</h2>
        <span class="meta numeric">Total ${formatSec(times.totalSec)}</span>
      </div>
      <p class="meta">
        Perkiraan dari tempo dan jumlah bar, untuk acuan saat membuat lagu (misalnya di Suno). Bukan waktu lagu sebenarnya.
        ${hasTrack ? ' Waktu di lagu aktif mengikuti rentang scene.' : ''}
      </p>
      <label class="field">
        <span class="field-label">Tempo (BPM)</span>
        <input
          class="input waktu-tempo"
          type="text"
          inputmode="numeric"
          autocomplete="off"
          maxlength="3"
          value=${tempoText}
          placeholder=${String(times.bpm)}
          aria-invalid=${tempoBad ? 'true' : null}
          aria-describedby="waktu-tempo-hint"
          onInput=${(event) => onTempo(event.target.value)}
        />
        <span id="waktu-tempo-hint" class=${tempoBad ? 'field-hint status-error' : 'field-hint'}>${tempoHint}</span>
      </label>
      <ol class="waktu-list">
        ${times.rows.map((row, i) => {
          const section = music.lyrics.sections[i];
          const range = activeRange(music, section);
          const id = `waktu-bar-${i}`;
          const bad = row.id ? barText[row.id] !== undefined : false;
          return html`
            <li class="waktu-baris" key=${row.id || `baru-${i}`}>
              <span class="waktu-label">
                ${row.label}
                <span class="meta">${row.custom ? `diubah, bawaan ${row.defaultBars} bar` : 'bar bawaan'}</span>
              </span>
              <input
                id=${id}
                class="input waktu-bar numeric"
                type="text"
                inputmode="numeric"
                autocomplete="off"
                maxlength="3"
                disabled=${!row.id}
                value=${row.id ? barText[row.id] ?? (row.custom ? String(row.bars) : '') : ''}
                placeholder=${String(row.defaultBars)}
                aria-label=${`Jumlah bar ${row.label}`}
                aria-invalid=${bad ? 'true' : null}
                aria-describedby=${bad ? `${id}-galat` : null}
                onInput=${(event) => onBars(row.id, event.target.value)}
              />
              <span class="numeric waktu-rentang">${formatSec(row.startSec)}–${formatSec(row.endSec)}</span>
              ${range ? html`<span class="meta numeric waktu-catatan">Lagu aktif: ${formatMs(range.startMs)}–${formatMs(range.endMs)} (rentang scene)</span>` : null}
              ${bad ? html`<span id=${`${id}-galat`} class="field-hint status-error waktu-catatan">Bar bilangan bulat 1 sampai ${BARS_MAX}. Kosongkan untuk bawaan.</span>` : null}
              ${row.id ? null : html`<span class="meta waktu-catatan">Bagian baru, bar bisa diubah sesudah tersimpan.</span>`}
            </li>
          `;
        })}
      </ol>
      <p class="numeric waktu-total">${times.totalBars} bar, ${formatSec(times.totalSec)} di ${times.bpm} BPM</p>
      <details class="prompt-details">
        <summary>Cara menghitung</summary>
        <ul class="meta waktu-aturan">
          <li>Birama 4/4: satu bar 4 ketukan, jadi di ${times.bpm} BPM satu bar ${decimal(times.barSec)} detik.</li>
          <li>Tiap baris paling sedikit 1 bar, dan tiap 8 suku kata menambah 1 bar (satu suku kata per setengah ketukan). Chant pendek 1 bar, baris panjang 2 bar.</li>
          <li>Intro ditambah 4 bar musik pembuka, Outro ditambah 4 bar penutup. Dance Break, Break, Instrumental, dan Interlude paling sedikit 16 bar. Bagian tanpa baris 8 bar.</li>
          <li>Tiap bagian dibulatkan ke atas ke kelipatan 4 bar, karena frasa lagu pop berkelompok 4 bar.</li>
          <li>Bagian yang diulang (Chorus 2, Final Chorus) dihitung sendiri-sendiri, berurutan sampai bagian terakhir.</li>
          <li>Isi kotak bar untuk mengganti angka bawaan, kosongkan untuk kembali ke bawaan.</li>
        </ul>
      </details>
    </section>
  `;
}

// ---------- Langkah 03: Waktu (SL4, docs/kontrak-scene-lagu.md bagian 7) ----------
// Ay mengetuk awal tiap bagian sambil mendengar lagu aktif, lalu menggeser batasnya. Hanya yang ditandai yang disimpan
// (keputusan 41); perkiraan tampil sebagai pembanding. Centang lip sync per karakter belum di sini (MU9).

// Tanda yang belum disimpan bertahan saat langkah ditinggalkan, per lagu dan per susunan scene.
const waktuDrafts = new Map(); // id lagu -> { key, starts }

const isTyping = (target) => target?.closest?.('textarea, select, [contenteditable="true"]') || (target?.matches?.('input') && target.type !== 'range');

function WaktuStep({ head }) {
  const { project, music } = useStore();
  const { tracks, activeTrackId, lyrics } = music.data;
  const track = tracks.find((item) => item.id === activeTrackId) || null;
  const units = useMemo(() => timingUnits(project.scenes, lyrics.sections), [project.scenes, lyrics.sections]);
  const missing = lyrics.sections.length - units.length;

  if (!track) {
    return html`
      <div class="zones musik-zones musik-urut">
        <div class="zone-main musik-main">
          ${head}
          <section class="island urut-1" aria-labelledby="waktu-kosong">
            <div class="island-head"><span class="slate">Langkah 03</span><h2 id="waktu-kosong" class="viewer-title">Waktu tiap scene</h2></div>
            <div class="empty">
              <span class="slate">Menunggu lagu aktif</span>
              <p class="prose">
                Waktu tiap scene ditandai sambil mendengar lagu aktif. Generate atau unggah lagu di langkah Lagu, lalu jadikan
                lagu aktif. Sampai saat itu Daftar scene memakai perkiraan dari tempo dan jumlah bar.
              </p>
              <a class="button" href=${stepHref('lagu')}>Buka langkah Lagu</a>
            </div>
          </section>
        </div>
      </div>
    `;
  }
  return html`<${WaktuTandai}
    key=${`${track.id}:${units.map((unit) => unit.scene.id).join()}`}
    head=${head}
    projectId=${project.id}
    track=${track}
    units=${units}
    missing=${missing}
    music=${music.data}
  />`;
}

function WaktuTandai({ head, projectId, track, units, missing, music }) {
  const durationMs = Math.round(track.durationSec * 1000);
  const key = units.map((unit) => unit.scene.id).join();
  const saved = useMemo(() => startsFromRanges(units, track.ranges), [track.ranges]);
  const [starts, setStartsState] = useState(() => {
    const draft = waktuDrafts.get(track.id);
    return draft?.key === key ? draft.starts : saved;
  });
  // Draf ditulis langsung, bukan lewat efek: pindah langkah tepat sesudah mengetuk tidak boleh menghilangkan ketukan itu.
  const setStarts = (next) => {
    waktuDrafts.set(track.id, { key, starts: next });
    setStartsState(next);
  };
  const [say, setSay] = useState('');
  const [saving, setSaving] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const audioRef = useRef(null);
  const stopAt = useRef(null);
  const tapRef = useRef(null);
  const estimates = sectionEstimates(music);
  const cursor = nextTap(starts);
  const savedRanges = rangesFromStarts(units, saved, durationMs);
  const wanted = rangesFromStarts(units, starts, durationMs);
  const dirty = JSON.stringify(wanted) !== JSON.stringify(savedRanges);
  const marked = starts.filter((value) => value !== null).length;

  useEffect(() => {
    if (!dirty) waktuDrafts.delete(track.id);
  }, [dirty]);

  useEffect(() => {
    const audio = audioRef.current;
    const tick = () => {
      setPos(audio.currentTime);
      if (stopAt.current !== null && audio.currentTime >= stopAt.current) {
        stopAt.current = null;
        audio.pause();
      }
    };
    const stop = () => setPlaying(false);
    const go = () => setPlaying(true);
    audio.addEventListener('timeupdate', tick);
    audio.addEventListener('seeked', tick);
    audio.addEventListener('pause', stop);
    audio.addEventListener('play', go);
    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', tick);
      audio.removeEventListener('seeked', tick);
      audio.removeEventListener('pause', stop);
      audio.removeEventListener('play', go);
    };
  }, []);

  const play = (fromSec = null, untilSec = null) => {
    const audio = audioRef.current;
    if (fromSec !== null) audio.currentTime = fromSec;
    stopAt.current = untilSec;
    audio.play().catch((err) => notify('error', `Lagu tidak bisa diputar: ${err.message}`));
  };
  const toggle = () => (audioRef.current.paused ? play() : audioRef.current.pause());
  const seek = (seconds) => {
    audioRef.current.currentTime = seconds;
    setPos(seconds);
  };

  // Posisi dibaca langsung dari elemen audio, bukan dari state, supaya ketukan tidak tertinggal satu timeupdate.
  const tapAt = (index) => {
    const ms = audioRef.current.currentTime * 1000;
    const result = tap(starts, index, ms, durationMs);
    if (result.error) {
      setSay(result.error);
      return;
    }
    setStarts(result.starts);
    const following = nextTap(result.starts);
    setSay(`${units[index].section.label} mulai ${formatMs(ms)}.${following < units.length ? ` Berikutnya: ${units[following].section.label}.` : ' Semua bagian sudah ditandai. Simpan waktu bila sudah pas.'}`);
  };
  const tapNext = () => tapAt(cursor);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key.toLowerCase() !== 't' || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (isTyping(event.target) || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      tapRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  tapRef.current = tapNext;

  const restart = () => {
    setStarts(units.map(() => null));
    setSay(`Tanda dikosongkan. Ketuk saat ${units[0].section.label} mulai.`);
    play(0);
  };
  const reset = () => {
    setStarts(saved);
    setSay('Kembali ke waktu yang tersimpan.');
  };
  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/api/projects/${projectId}/music/tracks/${track.id}/ranges`, wanted);
      waktuDrafts.delete(track.id);
      await loadMusic();
      setSay('Waktu tersimpan. Daftar scene sekarang memakai waktu yang ditandai.');
    } catch (err) {
      notify('error', `Waktu belum tersimpan: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const total = formatMs(durationMs);
  const next = units[cursor];
  return html`
    <div class="zones musik-zones musik-urut">
      <audio ref=${audioRef} preload="auto" src=${musicFileUrl(track.file)}></audio>
      <div class="zone-main musik-main">
        ${head}
        <section class="island urut-1" aria-labelledby="waktu-tandai">
          <div class="island-head">
            <span class="slate">Lagu aktif</span>
            <h2 id="waktu-tandai" class="viewer-title">${track.title}</h2>
            <span class="meta numeric">${marked} dari ${units.length} bagian ditandai</span>
          </div>
          ${isStale(track, music.lyrics)
            ? html`<p class="ref-state"><${Icon} name="warning" /><span>Lagu ini dibuat dari lirik sebelum diubah. Bagian di lagu bisa tidak sama dengan bagian lirik sekarang.</span></p>`
            : null}
          ${missing
            ? html`<div class="message notice" role="status">
                <p>${missing} bagian lirik belum punya scene, jadi belum bisa ditandai.</p>
                <button type="button" class="button" onClick=${() => openDialog({ type: 'scene-arrange' })}>Susun scene dari lirik</button>
              </div>`
            : null}
          ${units.length
            ? html`
                <div class="pemutar">
                  <${Wave}
                    file=${track.file}
                    position=${track.durationSec ? pos / track.durationSec : 0}
                    onSeek=${(ratio) => seek(ratio * track.durationSec)}
                    marks=${starts.filter((value) => value !== null).map((value) => value / durationMs)}
                  />
                  <div class="pemutar-baris">
                    <button type="button" class="button" onClick=${toggle}><${Icon} name=${playing ? 'pause' : 'play'} />${playing ? 'Jeda' : 'Putar'}</button>
                    <input
                      class="range"
                      type="range"
                      min="0"
                      max=${track.durationSec}
                      step="0.1"
                      value=${pos}
                      aria-label="Posisi putar"
                      aria-valuetext=${`${formatMs(pos * 1000)} dari ${total}`}
                      onInput=${(event) => seek(Number(event.target.value))}
                    />
                    <span class="pemutar-waktu">${formatMs(pos * 1000)} / ${total}</span>
                  </div>
                </div>
                <div class="waktu-ketuk">
                  <button type="button" class="button button-ketuk" disabled=${!next} onClick=${tapNext} aria-keyshortcuts="T">
                    ${next ? `Tandai awal ${next.section.label}` : 'Semua bagian sudah ditandai'}
                  </button>
                  <p class="meta">
                    Putar lagu, lalu ketuk tombol ini atau tekan T tepat saat tiap bagian mulai, berurutan dari ${units[0].section.label}.
                    Bagian berakhir di awal bagian berikutnya; bagian terakhir berakhir di akhir lagu.
                  </p>
                  <p class="waktu-kata" role="status" aria-live="polite">${say}</p>
                </div>
                <div class="button-row">
                  <button type="button" class="button" disabled=${saving || !dirty} onClick=${save}>${saving ? 'Menyimpan…' : 'Simpan waktu'}</button>
                  <button type="button" class="button" disabled=${saving || !dirty} onClick=${reset}>Batalkan perubahan</button>
                  <button type="button" class="button" disabled=${saving} onClick=${restart}>Tandai ulang dari awal</button>
                </div>
                <p class="meta">${dirty ? 'Ada tanda yang belum disimpan.' : 'Semua tanda sudah tersimpan.'}</p>
              `
            : html`<p class="prose">Belum ada scene dari lirik. Susun scene dulu, lalu tandai waktunya di sini.</p>`}
        </section>
        ${units.length
          ? html`
              <section class="island urut-2" aria-labelledby="waktu-scene">
                <div class="island-head"><h2 id="waktu-scene" class="label-caps">Waktu tiap scene</h2></div>
                <ol class="waktu-tanda-list">
                  ${units.map(({ section, scene }, i) => {
                    const start = starts[i];
                    const end = i === units.length - 1 ? durationMs : starts[i + 1];
                    const estimate = estimates.get(section.id);
                    const limits = startLimits(starts, i, durationMs);
                    const id = `waktu-awal-${i}`;
                    return html`
                      <li class="waktu-tanda" key=${scene.id} aria-current=${i === cursor ? 'step' : null}>
                        <div class="waktu-tanda-kepala">
                          <span class="tree-num" aria-hidden="true">${pad2(i + 1)}</span>
                          <strong>${section.label}</strong>
                          <span class="meta numeric">
                            ${start === null
                              ? 'belum ditandai'
                              : end === null || end === undefined
                                ? `${formatMs(start)} - ? (bagian berikutnya belum ditandai)`
                                : `${formatMs(start)} - ${formatMs(end)}`}
                          </span>
                          ${estimate ? html`<span class="meta numeric">perkiraan ${formatSpan(estimate)}</span>` : null}
                        </div>
                        ${start === null
                          ? null
                          : html`
                              <label class="visually-hidden" for=${id}>Awal ${section.label}</label>
                              <input
                                id=${id}
                                class="range"
                                type="range"
                                min=${limits.min / 1000}
                                max=${limits.max / 1000}
                                step="0.1"
                                value=${start / 1000}
                                aria-valuetext=${formatMs(start)}
                                onInput=${(event) => setStarts(moveStart(starts, i, Number(event.target.value) * 1000, durationMs))}
                              />
                            `}
                        <div class="button-row">
                          <button type="button" class="button" disabled=${start === null || end === null || end === undefined} onClick=${() => play(start / 1000, end / 1000)}>
                            <${Icon} name="play" />Putar ${section.label}
                          </button>
                          <button type="button" class="button" onClick=${() => tapAt(i)}>Tandai di posisi putar</button>
                        </div>
                      </li>
                    `;
                  })}
                </ol>
              </section>
            `
          : null}
      </div>
    </div>
  `;
}

// ---------- Langkah 02: Lagu ----------

const waveCache = new Map(); // berkas -> Promise<number[] | null>

/** Puncak gelombang dari berkas lagu lokal. null bila browser tidak bisa membaca audionya. */
function loadWave(file) {
  if (!waveCache.has(file)) {
    const job = fetch(musicFileUrl(file))
      .then((response) => response.arrayBuffer())
      .then((bytes) => new AudioContext().decodeAudioData(bytes))
      .then((audio) => peaks(audio.getChannelData(0), 192))
      .catch(() => null);
    waveCache.set(file, job);
  }
  return waveCache.get(file);
}

/** `marks`: posisi batas bagian (0..1) yang digambar di atas gelombang, langkah Waktu. */
function Wave({ file, position, onSeek, marks = [] }) {
  const [bars, setBars] = useState(undefined);
  useEffect(() => {
    let live = true;
    setBars(undefined);
    loadWave(file).then((value) => live && setBars(value));
    return () => {
      live = false;
    };
  }, [file]);
  const seek = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    onSeek(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)));
  };
  const path = bars ? bars.map((value, i) => `M${i * 2},${20 - Math.max(0.5, value * 19)}h1.4v${Math.max(1, value * 38)}h-1.4z`).join('') : '';
  return html`
    <div class="pita-gel" aria-hidden="true" onClick=${seek}>
      ${bars ? html`<svg viewBox=${`0 0 ${bars.length * 2} 40`} preserveAspectRatio="none" focusable="false"><path d=${path} /></svg>` : null}
      ${marks.map((ratio, i) => html`<span key=${i} class="pita-batas" style=${`left:${(ratio * 100).toFixed(3)}%`}></span>`)}
      <span class="pita-kepala" style=${`left:${(position * 100).toFixed(3)}%`}></span>
    </div>
  `;
}

function LaguStep({ head }) {
  const { project, music } = useStore();
  const { tracks, activeTrackId, lyrics } = music.data;
  const audioRef = useRef(null);
  const [viewId, setViewId] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const viewed = tracks.find((track) => track.id === viewId) || tracks.find((track) => track.id === activeTrackId) || null;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;
    const tick = () => setPos(audio.currentTime);
    const stop = () => setPlaying(false);
    audio.addEventListener('timeupdate', tick);
    audio.addEventListener('pause', stop);
    audio.addEventListener('ended', stop);
    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', tick);
      audio.removeEventListener('pause', stop);
      audio.removeEventListener('ended', stop);
    };
  }, []);

  const toggle = (track) => {
    const audio = audioRef.current;
    if (viewed?.id !== track.id || !audio.src.endsWith(track.file)) {
      audio.src = musicFileUrl(track.file);
      setViewId(track.id);
      setPos(0);
    } else if (!audio.paused) {
      audio.pause();
      return;
    }
    audio.play().then(
      () => setPlaying(true),
      (err) => notify('error', `Lagu tidak bisa diputar: ${err.message}`),
    );
  };
  const seek = (track, seconds) => {
    const audio = audioRef.current;
    if (!audio.src.endsWith(track.file)) audio.src = musicFileUrl(track.file);
    audio.currentTime = seconds;
    setPos(seconds);
  };
  const playingId = playing ? viewed?.id : null;

  return html`
    <div class="zones musik-zones musik-urut">
      <audio ref=${audioRef} preload="none"></audio>
      <div class="zone-main musik-main">
        ${head}
        <${LaguAktif} tracks=${tracks} activeTrackId=${activeTrackId} lyrics=${lyrics} viewed=${viewed} playing=${playingId === viewed?.id} pos=${pos} onToggle=${toggle} onSeek=${seek} />
        <${DrafLagu} project=${project} music=${music.data} />
      </div>
      <div class="zone-side musik-side">
        <${VersiLagu} tracks=${tracks} activeTrackId=${activeTrackId} lyrics=${lyrics} playingId=${playingId} onToggle=${toggle} />
        <${UnggahLagu} />
      </div>
    </div>
  `;
}

function trackFacts(track, lyrics) {
  return {
    sumber: track.source === 'unggah' ? 'Unggahan' : `Topview${track.request?.modelName ? `, ${track.request.modelName}` : ''}`,
    panjang: formatMs(Math.round(track.durationSec * 1000)),
    lirik: isStale(track, lyrics)
      ? 'Usang: dibuat dari lirik sebelum diubah'
      : track.source === 'unggah'
        ? 'Tidak dicek: aplikasi tidak membaca kata-kata dari berkas unggahan'
        : 'Dibuat dari lirik terkunci yang sekarang',
    biaya: track.source === 'unggah' ? 'Tanpa kredit' : `Perkiraan ${track.estimate ?? '?'} kredit`,
  };
}

function LaguAktif({ tracks, activeTrackId, lyrics, viewed, playing, pos, onToggle, onSeek }) {
  const active = tracks.find((track) => track.id === activeTrackId) || null;
  const isActive = Boolean(viewed && active && viewed.id === active.id);
  let body;
  if (viewed) {
    const facts = trackFacts(viewed, lyrics);
    const total = formatMs(Math.round(viewed.durationSec * 1000));
    body = html`
      <div class="pemutar">
        <${Wave} file=${viewed.file} position=${viewed.durationSec ? pos / viewed.durationSec : 0} onSeek=${(ratio) => onSeek(viewed, ratio * viewed.durationSec)} />
        <div class="pemutar-baris">
          <button type="button" class="button" onClick=${() => onToggle(viewed)}>
            <${Icon} name=${playing ? 'pause' : 'play'} />${playing ? 'Jeda' : 'Putar'}
          </button>
          <input
            class="range"
            type="range"
            min="0"
            max=${viewed.durationSec}
            step="0.1"
            value=${pos}
            aria-label="Posisi putar"
            aria-valuetext=${`${formatMs(pos * 1000)} dari ${total}`}
            onInput=${(event) => onSeek(viewed, Number(event.target.value))}
          />
          <span class="pemutar-waktu">${formatMs(pos * 1000)} / ${total}</span>
        </div>
      </div>
      ${isActive
        ? null
        : html`
            <div class="message notice" role="status">
              <p>${active ? `Ini bukan lagu aktif. Lagu aktif sekarang: ${active.title}.` : 'Proyek belum punya lagu aktif.'}</p>
              <button type="button" class="button" onClick=${() => attempt(() => activateTrack(viewed.id))}><${Icon} name="push-pin" />Jadikan lagu aktif</button>
            </div>
          `}
      ${isStale(viewed, lyrics)
        ? html`<p class="ref-state"><${Icon} name="warning" /><span>Versi ini usang: liriknya diubah sesudah lagu dibuat, jadi kata-kata di lagu tidak lagi sama dengan lirik terkunci. Lip sync yang memakai versi ini bisa tidak cocok.</span></p>`
        : null}
      <dl class="facts">
        <div class="fact"><dt>Sumber</dt><dd>${facts.sumber}</dd></div>
        <div class="fact"><dt>Panjang</dt><dd class="numeric">${facts.panjang}</dd></div>
        <div class="fact"><dt>Lirik</dt><dd>${facts.lirik}</dd></div>
        <div class="fact"><dt>Biaya</dt><dd>${facts.biaya}</dd></div>
      </dl>
    `;
  } else if (tracks.length) {
    body = html`<p class="ref-state"><${Icon} name="info" /><span>Belum ada lagu aktif. Pilih "Jadikan lagu aktif" pada salah satu versi di daftar Versi lagu.</span></p>`;
  } else {
    body = html`
      <div class="empty">
        <span class="slate">Belum ada lagu</span>
        <p class="prose">
          ${lyrics.lockedAt
            ? 'Liriknya sudah terkunci. Generate lagu dari Draf lagu, atau unggah lagu yang sudah jadi; waktu tiap scene dan lip sync nanti diukur dari lagu aktif.'
            : 'Lagu dibuat sesudah lirik dikunci di langkah 01. Lagu yang sudah jadi di luar aplikasi tetap bisa diunggah sekarang.'}
        </p>
        <a class="button" href="#musik-unggah" onClick=${(event) => {
          event.preventDefault();
          document.getElementById('musik-unggah-tombol')?.focus();
        }}>Unggah lagu sendiri</a>
      </div>
    `;
  }
  return html`
    <section class="island urut-1" aria-labelledby="lagu-aktif">
      <div class="island-head">
        <span class="slate">${!viewed || isActive ? 'Lagu aktif' : 'Sedang didengar'}</span>
        <h2 id="lagu-aktif" class="viewer-title">${viewed ? viewed.title : 'Belum ada'}</h2>
      </div>
      ${body}
    </section>
  `;
}

function DrafLagu({ project, music }) {
  const { compiled, musicModels } = useStore();
  const { draft, lyrics } = music;
  useEffect(() => {
    if (musicModels.status === 'idle') loadMusicModels();
    if (compiled.status === 'idle') refreshCompiled();
  }, []);
  if (!lyrics.lockedAt) {
    return html`
      <section class="island urut-3" aria-labelledby="lagu-draf">
        <h2 id="lagu-draf" class="label-caps">Draf lagu</h2>
        <div class="empty">
          <span class="slate">Menunggu langkah 01</span>
          <p class="prose">
            Lagu dibuat dari lirik yang sudah dikunci, supaya kata-kata di lagu, penyanyi tiap baris, dan lip sync memakai teks yang
            sama. Lirik proyek ini masih draf.
          </p>
          <a class="button" href=${stepHref('lirik')}>Buka langkah Lirik</a>
        </div>
        ${music.job && music.job.status !== 'failed' ? html`<${LaguGenerate} job=${music.job} />` : null}
      </section>
    `;
  }
  const model = musicModels.list.find((item) => item.submitModel === draft.model) || null;
  const sent = compiled.data?.chars ?? null;
  const lyricMax = model?.limits.lyrics ?? null;
  const styleMax = model?.limits.styles ?? null;
  const styleSent = styleText(draft).length;
  const list =musicModels.list.map((item) => ({ ...item, model: item.submitModel }));
  return html`
    <section class="island scene-fields urut-3" aria-labelledby="lagu-draf">
      <h2 id="lagu-draf" class="label-caps">Draf lagu</h2>
      <${MusicModelField} models=${musicModels} list=${list} value=${draft.model} />
      <div class="field">
        <div class="field-head">
          <span class="field-label" id="lagu-kirim">Lirik yang dikirim</span>
          <span class=${sent !== null && lyricMax !== null && sent > lyricMax ? 'field-hint numeric status-error' : 'field-hint numeric'}>
            ${sent === null ? '' : lyricMax !== null ? `${ribu(sent)} dari ${ribu(lyricMax)}` : `${ribu(sent)} karakter`}
          </span>
        </div>
        ${compiled.status === 'error'
          ? html`<p class="message message-error" role="alert">Lirik yang dikirim tidak bisa disusun: ${compiled.error}</p>`
          : html`<pre class="plan-prompt lirik-kirim" tabindex="0" role="group" aria-labelledby="lagu-kirim">${compiled.data?.text ?? 'Menyusun…'}</pre>`}
        ${sent !== null && lyricMax !== null && sent > lyricMax
          ? html`<p class="ref-state is-error"><${Icon} name="x-circle" /><span>Lebih ${ribu(sent - lyricMax)} karakter dari batas ${model.displayName}. Pilih model lain, matikan penanda penyanyi, atau pendekkan lirik di langkah Lirik.</span></p>`
          : null}
        <label class="choice">
          <input type="checkbox" checked=${draft.singerMarkers} onChange=${(event) => editMusicDraft({ singerMarkers: event.target.checked })} />
          Sertakan penanda penyanyi dan deskripsi suara
        </label>
        ${(compiled.data?.notes || []).map((note) => html`<p class="meta" key=${note}>${note}</p>`)}
        <span class="field-hint">
          Diambil dari lirik terkunci dan tidak disunting di sini. Penanda memberi tahu model seperti apa suara di tiap bagian dan
          di baris yang penyanyinya berganti (deskripsi suara dari aset Karakter, paling panjang 120 karakter per penanda); bagian
          "semua" ditandai semua bernyanyi bersama. Nama karakter tidak pernah dikirim. Apakah model mengikutinya belum diuji; bila
          penandanya malah ikut dinyanyikan, matikan.
        </span>
        <a class="link-target" href=${stepHref('lirik')}>Ubah lirik di langkah 01</a>
      </div>
      <div class="field">
        <div class="field-head">
          <label class="field-label" for="lagu-style">Style</label>
          <span class=${styleMax !== null && styleSent > styleMax ? 'field-hint numeric status-error' : 'field-hint numeric'}>
            ${styleMax !== null ? `${ribu(styleSent)} dari ${ribu(styleMax)}` : `${ribu(styleSent)} karakter`}
          </span>
        </div>
        <textarea
          id="lagu-style"
          class="textarea textarea-prompt"
          rows="3"
          maxlength="4000"
          spellcheck="false"
          aria-describedby="lagu-style-hint"
          value=${draft.styles}
          onInput=${(event) => editMusicDraft({ styles: event.target.value })}
        ></textarea>
        <span id="lagu-style-hint" class="field-hint">
          Genre, tempo, jenis vokal, suasana.${musicModels.status === 'ready' && musicModels.list.some((item) => item.limits.styles)
            ? ` Batasnya mengikuti model: ${musicModels.list.filter((item) => item.limits.styles).map((item) => `${item.displayName} ${ribu(item.limits.styles)}`).join(', ')} karakter.`
            : ''} Angka di atas menghitung Style beserta Tema dan Tag, karena ketiganya dikirim sebagai satu teks style.
        </span>
      </div>
      <div class="field">
        <label class="field-label" for="lagu-tema">Tema</label>
        <input
          id="lagu-tema"
          class="input"
          type="text"
          maxlength=${THEME_MAX}
          autocomplete="off"
          aria-describedby="lagu-tema-hint"
          value=${draft.theme ?? ''}
          onInput=${(event) => editMusicDraft({ theme: event.target.value })}
        />
        <span id="lagu-tema-hint" class="field-hint">Pesan lagu dalam satu atau dua kalimat. Dikirim sebagai baris "Theme:" di bawah Style.</span>
      </div>
      <${TagField} tags=${draft.tags ?? []} />
      <${StyleClaude} draft=${draft} styleMax=${styleMax} />
      <fieldset class="choice-group">
        <legend class="field-label">Pilihan</legend>
        <label class="choice">
          <input type="checkbox" checked=${draft.instrumental} onChange=${(event) => editMusicDraft({ instrumental: event.target.checked })} />Instrumental, tanpa vokal
        </label>
        <label class="choice">
          <input type="checkbox" checked=${draft.enhancePrompt} onChange=${(event) => editMusicDraft({ enhancePrompt: event.target.checked })} />Biarkan Topview memperbaiki prompt
        </label>
        <span class="field-hint">
          Instrumental cocok untuk draf atau musik latar; lip sync butuh lagu dengan vokal. "Memperbaiki prompt" adalah pilihan
          enhancePrompt di Topview. Apa yang diubahnya belum dicek, jadi bawaannya mati.
        </span>
      </fieldset>
      <${AudioAcuan} project=${project} draft=${draft} models=${musicModels} />
      <${LaguGenerate} job=${music.job} />
    </section>
  `;
}

/** Tag lagu: Enter atau koma menambah, ketikan yang belum ditambah ikut masuk saat fokus pindah. */
function TagField({ tags }) {
  const [typed, setTyped] = useState('');
  const input = useRef(null);
  const full = tags.length >= TAGS_MAX;
  const commit = () => {
    const next = addTags(tags, typed).slice(0, TAGS_MAX);
    setTyped('');
    if (next.length !== tags.length) editMusicDraft({ tags: next });
  };
  const remove = (tag) => {
    editMusicDraft({ tags: tags.filter((item) => item !== tag) });
    // Tombol hapus hilang bersama tagnya; fokus dipindah supaya tidak jatuh ke body.
    input.current?.focus();
  };
  return html`
    <div class="field">
      <div class="field-head">
        <label class="field-label" for="lagu-tag">Tag</label>
        <span class="field-hint numeric">${tags.length} dari ${TAGS_MAX}</span>
      </div>
      ${tags.length
        ? html`<ul class="lagu-tag-list" aria-label="Tag terpasang">
            ${tags.map(
              (tag) => html`
                <li class="lagu-tag" key=${tag}>
                  <span class="lagu-tag-teks">${tag}</span>
                  <button type="button" class="icon-button" aria-label=${`Hapus tag ${tag}`} title="Hapus tag" onClick=${() => remove(tag)}>
                    <${Icon} name="x-circle" />
                  </button>
                </li>
              `,
            )}
          </ul>`
        : null}
      <input
        id="lagu-tag"
        ref=${input}
        class="input"
        type="text"
        maxlength=${TAG_MAX}
        autocomplete="off"
        disabled=${full}
        aria-describedby="lagu-tag-hint"
        value=${typed}
        onInput=${(event) => setTyped(event.target.value)}
        onKeyDown=${(event) => {
          if ((event.key !== 'Enter' && event.key !== ',') || event.isComposing) return;
          event.preventDefault();
          commit();
        }}
        onBlur=${commit}
      />
      <span id="lagu-tag-hint" class="field-hint">
        ${full ? `Sudah ${TAGS_MAX} tag. Hapus satu untuk menambah.` : 'Kata kunci pendek, tekan Enter atau koma untuk menambah.'} Dikirim sebagai baris "Tags:" di bawah Tema.
      </span>
    </div>
  `;
}

const orDash = (text) => (text && text.trim() ? text : '(kosong)');

/**
 * Isi Style, Tema, dan Tag dengan Claude (kontrak 4.9), pola LirikClaude: draf hanya di job, Ay melihat sebelum dan
 * sesudah, lalu "Pakai" menyimpan lewat PATCH music/draft. Arahan tetap bisa diubah untuk menulis ulang.
 */
function StyleClaude({ draft, styleMax }) {
  const { project, claudeSeen } = useStore();
  const job = musicStyleJob(project.id);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const act = async (work) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(err);
    }
    setBusy(false);
  };
  const start = () =>
    act(async () => {
      if (job) markJobSeen(job.id);
      await startMusicStyleJob(instruction.trim());
    });
  const close = () => markJobSeen(job.id);
  const use = () => {
    const { styles, theme, tags } = job.result;
    editMusicDraft({ styles, theme, tags });
    markJobSeen(job.id);
    notify('info', 'Style, Tema, dan Tag diganti tulisan Claude.');
  };

  const problemBlock = !problem
    ? null
    : problem.code === 'busy'
      ? html`
          <div class="message" role="alert">
            <p>Claude masih mengerjakan permintaan lain. Tunggu sampai selesai, atau batalkan permintaan itu.</p>
            <div class="button-row job-actions">
              <button type="button" class="button" onClick=${() => act(() => cancelJob(problem.data?.jobId))}>Batalkan permintaan itu</button>
            </div>
          </div>
        `
      : html`<p class="message message-error" role="alert">${problem.message}</p>`;

  if (job?.status === 'running') {
    return html`
      <div class="lirik-claude">
        <${RunBox} title="Claude sedang menulis Style, Tema, dan Tag" since=${job.startedAt}>
          <p class="meta">Isian sekarang tidak berubah selama Claude menulis. Batas waktu ${Math.round(job.timeoutMs / 60000)} menit.</p>
        <//>
        <div class="button-row">
          <button type="button" class="button" disabled=${busy} onClick=${() => act(() => cancelJob(job.id))}>
            ${busy ? 'Membatalkan…' : 'Batalkan penulisan'}
          </button>
        </div>
        ${problemBlock}
      </div>
    `;
  }

  const fresh = job && !claudeSeen[job.id] ? job : null;
  const drafted = fresh?.status === 'done' ? fresh.result : null;
  const over = drafted && styleMax !== null && drafted.chars > styleMax;
  const review = drafted
    ? html`
        <section class="lirik-claude" aria-labelledby="style-claude-judul">
          <h3 id="style-claude-judul" class="field-label">Tulisan Claude, periksa dulu</h3>
          <p class="meta numeric">
            Teks style gabungan ${ribu(drafted.chars)} karakter, batas ${ribu(drafted.limit)}${drafted.modelName ? ` (${drafted.modelName})` : ''}.
          </p>
          ${[
            ['Style', draft.styles, drafted.styles],
            ['Tema', draft.theme ?? '', drafted.theme],
            ['Tag', (draft.tags ?? []).join(', '), drafted.tags.join(', ')],
          ].map(
            ([label, now, next]) => html`
              <div class="diff-cols" key=${label}>
                <div class="diff-box">
                  <span class="diff-box-label">${label}, sekarang</span>
                  <p class="diff-text">${orDash(now)}</p>
                </div>
                <div class="diff-box">
                  <span class="diff-box-label">${label}, tulisan Claude</span>
                  <p class="diff-text">${orDash(next)}</p>
                </div>
              </div>
            `,
          )}
          ${drafted.notes.map((note) => html`<p class="ref-state" key=${note}><${Icon} name="warning" /><span>${note}</span></p>`)}
          ${over
            ? html`<p class="ref-state is-error"><${Icon} name="x-circle" /><span>Model yang dipilih sekarang menerima ${ribu(styleMax)} karakter, jadi draf ini lebih ${ribu(drafted.chars - styleMax)}. Tulis ulang supaya muat, atau pendekkan sesudah dipakai.</span></p>`
            : null}
          <p class="meta">Memakai draf mengganti ketiga isian sekaligus. Aplikasi tidak menyimpan teks lamanya.</p>
          <div class="button-row">
            <button type="button" class="button" disabled=${busy} onClick=${close}>Buang draf</button>
            <button type="button" class="button" disabled=${busy} onClick=${use}>Pakai tulisan Claude</button>
          </div>
        </section>
      `
    : null;

  const finished =
    fresh && (fresh.status === 'failed' || fresh.status === 'cancelled')
      ? fresh.status === 'cancelled'
        ? html`<p class="message" role="status">Penulisan dibatalkan. Style, Tema, dan Tag tidak berubah.</p>`
        : html`<${ClaudeError} error=${fresh.error} context="style" timeoutMs=${fresh.timeoutMs} onRetry=${start}>
            <button type="button" class="button" onClick=${close}>Tutup</button>
          <//>`
      : null;

  return html`
    <div class="lirik-claude">
      ${review}
      ${finished}
      <label class="field">
        <span class="field-label">Arahan untuk Claude (boleh kosong)</span>
        <textarea
          class="textarea"
          rows="2"
          maxlength="1000"
          value=${instruction}
          placeholder="Misalnya: tempo lebih cepat untuk senam pagi, chorus lebih megah"
          onInput=${(event) => setInstruction(event.target.value)}
        ></textarea>
      </label>
      <div class="button-row">
        <button type="button" class="button" disabled=${busy} onClick=${start}>
          ${busy ? 'Memulai…' : drafted ? 'Tulis ulang dengan Claude' : 'Isi Style, Tema, Tag dengan Claude'}
        </button>
      </div>
      <p class="meta">
        Claude menulis dari lirik terkunci, deskripsi suara Karakter, brief proyek, dan isian sekarang, dengan batas style model
        terpilih. Hasilnya draf yang kamu tinjau dulu, dan tidak memotong kredit Topview.
      </p>
      ${problemBlock}
    </div>
  `;
}

// ---------- Generate lagu (RENCANA-MUSIK MU4, kontrak 4.8) ----------

const SEDANG = {
  upload: 'Mengunggah suara acuan ke Topview…',
  submit: 'Memesan lagu ke Topview…',
  running: 'Topview sedang membuat lagu.',
  downloading: 'Menyalin lagu ke proyek…',
};

function failTitle(job) {
  if (/subscribe/i.test(job.error)) return 'Akun Topview belum berlangganan paket.';
  return {
    upload: 'Suara acuan gagal diunggah. Lagu belum dipesan.',
    submit: 'Pesanan lagu tidak diterima.',
    generate: 'Topview gagal membuat lagu.',
    poll: 'Status lagu belum terbaca.',
    download: 'Lagu belum tersalin ke proyek.',
  }[job.stage] || 'Generate lagu gagal.';
}

/** Tombol generate dan status pesanan lagu satu proyek (satu job per proyek). */
function LaguGenerate({ job }) {
  if (job && job.status !== 'failed') {
    const title = job.status === 'submitting' ? SEDANG[job.stage] || SEDANG.submit : SEDANG[job.status] || SEDANG.running;
    return html`
      <div class="run" role="status" data-testid="lagu-job">
        <div class="run-line"><span class="run-title">${title}</span><span class="meta">${job.modelName}</span></div>
        <div class="progress-line" aria-hidden="true"></div>
        <p class="meta">
          ${job.status === 'running'
            ? 'Status dicek berkala; layar ini boleh ditinggal. Hasilnya masuk ke Versi lagu.'
            : 'Biarkan aplikasi tetap terbuka sampai pesanan terkirim.'}
        </p>
      </div>
    `;
  }
  const resumable = job && job.taskId && ['poll', 'download'].includes(job.stage);
  const subscribe = job && /subscribe/i.test(job.error);
  return html`
    ${job
      ? html`
          <div class="message message-error" role="alert" data-testid="lagu-gagal">
            <p class="message-title">${failTitle(job)}</p>
            ${subscribe
              ? html`<p>Topview menolak pesanan tanpa memotong kredit. Generate dari aplikasi bisa dipakai sesudah akun Topview ini berlangganan paket di topview.ai.</p>`
              : null}
            <p>Pesan: ${job.error}</p>
            ${resumable
              ? html`<div class="button-row"><button type="button" class="button" onClick=${() => attempt(resumeMusicJob)}>Cek lagi</button></div>
                  <p class="meta">Melanjutkan pesanan yang sama tanpa kredit baru.</p>`
              : null}
          </div>
        `
      : null}
    <div class="field">
      <div class="button-row">
        <button type="button" class="button button-generate" onClick=${() => openDialog({ type: 'music-generate' })}>Generate lagu…</button>
      </div>
      <span class="field-hint">Pratinjau isi kiriman dan perkiraan biaya tampil dulu. Kredit baru terpotong sesudah kamu konfirmasi.</span>
    </div>
  `;
}

/**
 * Konfirmasi sebelum kredit terpakai (pola GenerateDialog dan VideoGenerateDialog). Rencana dihitung server dari draf
 * tersimpan, jadi yang tampil sama dengan yang dikirim; Generate membawa planSha rencana itu.
 */
export function MusicGenerateDialog() {
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    // Rencana lama dibuang dulu supaya Generate tidak mengirim pilihan yang belum dihitung ulang.
    setPlan(null);
    previewMusicGeneration()
      .then((data) => !cancelled && setPlan(data))
      .catch((err) => !cancelled && setError(err));
    return () => {
      cancelled = true;
    };
  }, [round]);

  const chooseVoice = (assetId) => {
    editMusicDraft({ reference: assetId ? { kind: 'karakter', assetId } : null });
    setRound((n) => n + 1);
  };
  const send = async () => {
    setSending(true);
    try {
      await startMusicGeneration(plan.planSha);
      closeDialog();
    } catch (err) {
      setError(err);
      setSending(false);
      // Rencana yang berubah ikut di jawaban 409: tampilkan supaya Ay melihat isi baru sebelum menekan lagi.
      if (err.code === 'plan-changed' && err.data?.plan) setPlan(err.data.plan);
    }
  };

  const ready = Boolean(plan && !plan.problems.length);
  const chosen = plan?.reference?.assetId ?? null;
  const footer = html`
    <button type="button" class="button" onClick=${closeDialog}>Batal</button>
    ${error?.code === 'NOT_CONNECTED'
      ? html`<a class="button" href=${projectHref('pengaturan')} onClick=${closeDialog}>Buka Pengaturan</a>`
      : html`<button type="button" class="button button-generate" disabled=${!ready || sending} onClick=${send}>
          ${sending ? 'Mengirim…' : ready ? `Generate lagu, ${formatCredit(plan.estimate)} kredit` : 'Generate lagu'}
        </button>`}
  `;
  const lyricsOver = plan && plan.lyricsLimit !== null && plan.chars > plan.lyricsLimit;

  return html`
    <${Dialog} title="Generate lagu" onClose=${closeDialog} footer=${footer}>
      ${error ? html`<p class="message message-error" role="alert">${error.message}</p>` : null}
      ${!plan && !error ? html`<p class="meta" role="status">Menyusun kiriman dan menghitung biaya di Topview…</p>` : null}
      ${plan
        ? html`
            <p class="prose">Lagu dibuat di Topview lalu disalin ke Versi lagu. Kredit terpotong begitu lagu dipesan dan tidak bisa dibatalkan.</p>
            <dl class="facts">
              <div class="fact"><dt>Model</dt><dd>${plan.modelName || 'Belum dipilih'}</dd></div>
              <div class="fact">
                <dt>Style</dt>
                <dd>${plan.fields.styles ? html`<pre class="plan-prompt" data-testid="dialog-style">${plan.fields.styles}</pre>` : 'Kosong'}</dd>
              </div>
              <div class="fact">
                <dt>Pilihan</dt>
                <dd>${[plan.fields.instrumental ? 'Instrumental' : 'Dengan vokal', plan.fields.enhancePrompt ? 'Topview memperbaiki prompt' : null].filter(Boolean).join(', ')}</dd>
              </div>
            </dl>
            <fieldset class="frame-group">
              <legend class="field-label">Suara acuan</legend>
              <div class="choice-group">
                <label class="choice"><input type="radio" name="dialog-suara" checked=${!chosen} disabled=${sending} onChange=${() => chooseVoice(null)} />Tanpa suara acuan</label>
                ${plan.voiceOptions.map(
                  (item) => html`
                    <label class="choice" key=${item.assetId}>
                      <input type="radio" name="dialog-suara" checked=${chosen === item.assetId} disabled=${sending} onChange=${() => chooseVoice(item.assetId)} />
                      <span>
                        Suara ${item.name}<span class="meta numeric"> ${formatMs(Math.round(item.durationSec * 1000))}</span>
                        ${item.problems.map((problem) => html`<span class="ref-state" key=${problem}><${Icon} name="warning" /><span>${problem}</span></span>`)}
                      </span>
                    </label>
                  `,
                )}
              </div>
              <p class="meta">
                Satu lagu hanya menerima satu suara acuan, jadi pilih paling banyak satu Karakter. Rekamannya diunggah ke Topview saat
                Generate ditekan.${plan.voiceMissing.length ? ` Belum punya rekaman suara berizin: ${plan.voiceMissing.join(', ')}.` : ''}
              </p>
            </fieldset>
            <div class="field">
              <div class="field-head">
                <span class="field-label" id="dialog-lirik">Lirik yang dikirim</span>
                ${plan.fields.lyrics !== undefined
                  ? html`<span class=${lyricsOver ? 'field-hint numeric status-error' : 'field-hint numeric'}>
                      ${plan.lyricsLimit !== null ? `${ribu(plan.chars)} dari ${ribu(plan.lyricsLimit)}` : `${ribu(plan.chars)} karakter`}
                    </span>`
                  : null}
              </div>
              ${plan.fields.lyrics !== undefined
                ? html`<pre class="plan-prompt lirik-kirim" tabindex="0" role="group" aria-labelledby="dialog-lirik" data-testid="dialog-lirik">${plan.fields.lyrics}</pre>`
                : html`<p class="meta">Tidak ada: lagu instrumental.</p>`}
              <span class="field-hint">Teks ini persis yang dikirim. Nama karakter tidak pernah ikut; penanda dalam kurung siku berisi deskripsi suara.</span>
            </div>
            ${plan.notes.map((note) => html`<p class="meta" key=${note}>${note}</p>`)}
            ${plan.problems.length
              ? html`
                  <div class="message message-error" role="alert" data-testid="dialog-masalah">
                    <p class="message-title">Belum bisa dikirim</p>
                    ${plan.problems.map((problem) => html`<p key=${problem}>${problem}</p>`)}
                  </div>
                `
              : null}
            ${plan.costEstimate ? html`<${CreditNotice} items=${[plan]} total=${plan.estimate} balance=${plan.balance} />` : null}
            <div class="totals">
              <div class="totals-row"><span>Perkiraan biaya 1 lagu</span><strong>${formatCredit(plan.estimate)} kredit</strong></div>
              <div class="totals-row"><span>Saldo sekarang</span><strong>${formatCredit(plan.balance)} kredit</strong></div>
              ${plan.estimate !== null
                ? html`<div class="totals-row"><span>Perkiraan sisa</span><strong>${formatCredit(plan.balance - plan.estimate)} kredit</strong></div>`
                : null}
            </div>
          `
        : null}
    <//>
  `;
}

function MusicModelField({ models, list, value }) {
  const pinned = useMemo(() => [value], [models.status]); // beku, lihat ModelPicker
  if (models.status === 'error') {
    return html`
      <div class="message message-error" role="alert">
        <p class="message-title">Daftar model musik tidak bisa dibaca dari Topview.</p>
        <p>${models.error}</p>
        <div class="button-row"><button type="button" class="button" onClick=${() => loadMusicModels({ refresh: true })}>Coba lagi</button></div>
        <p class="meta">Isi draf tidak hilang.</p>
      </div>
    `;
  }
  if (models.status === 'disconnected') {
    return html`
      <div class="field">
        <span class="field-label">Model musik</span>
        <p class="field-hint">Topview belum terhubung. Hubungkan di Pengaturan untuk memilih model; lagu yang sudah jadi tetap bisa diunggah tanpa Topview.</p>
        <a class="link-target" href=${projectHref('pengaturan')}>Buka Pengaturan</a>
      </div>
    `;
  }
  if (models.status !== 'ready') {
    return html`<div class="field"><span class="field-label">Model musik</span><p class="field-hint" role="status">Memuat daftar model dari Topview…</p></div>`;
  }
  const note = (item) => (Number.isFinite(item.limits.lyrics) ? `lirik sampai ${ribu(item.limits.lyrics)} karakter` : 'batas lirik tidak terbaca');
  return html`
    <div class="field">
      <label class="field-label" for="lagu-model">Model musik</label>
      <${ModelPicker}
        id="lagu-model"
        value=${value || ''}
        list=${list}
        pinned=${pinned}
        isPreferred=${() => false}
        note=${note}
        onChange=${(next) => editMusicDraft({ model: next })}
        describedBy="lagu-model-hint"
      />
      <span id="lagu-model-hint" class="field-hint">
        ${list.length} model musik dari Topview. ${value ? '' : 'Belum dipilih: pilih sendiri sekali, aplikasi tidak memilihkan.'}
      </span>
    </div>
  `;
}

// Satu lagu hanya menerima satu audio acuan (maxAudios 1), jadi pilihannya radio. Yang dikirim hanya suara Karakter
// berizin (item.sendable); unggahan belum (kontrak 6).
function AudioAcuan({ project, draft, models }) {
  const [options, setOptions] = useState(null);
  const [error, setError] = useState(null);
  const voices = charactersOf(project).map((asset) => `${asset.id}:${Boolean(asset.voice?.audio)}:${Boolean(asset.voice?.consent)}`).join(',');
  useEffect(() => {
    let live = true;
    referenceOptions().then(
      (data) => live && (setOptions(data), setError(null)),
      (err) => live && setError(err.message),
    );
    return () => {
      live = false;
    };
  }, [voices, models.status]);
  const chosen = draft.reference ? `${draft.reference.kind}:${draft.reference.referenceId ?? draft.reference.assetId}` : 'none';
  const choose = (item) =>
    editMusicDraft({ reference: !item ? null : item.kind === 'unggah' ? { kind: 'unggah', referenceId: item.id } : { kind: 'karakter', assetId: item.id } });
  const without = charactersOf(project).filter((asset) => !asset.voice?.audio || !asset.voice?.consent);
  return html`
    <fieldset class="frame-group">
      <legend class="field-label">Audio acuan</legend>
      <p class="meta">
        Satu lagu hanya menerima satu audio acuan. Lima suara berbeda dalam satu lagu tidak bisa dipilih lewat acuan: yang membedakan
        penyanyi hanyalah penanda di lirik. Topview juga belum menjelaskan apakah audio acuan dipakai sebagai warna suara atau sebagai
        gaya musik.
      </p>
      ${error
        ? html`<p class="message message-error" role="alert">Pilihan audio acuan tidak terbaca: ${error}</p>`
        : !options
          ? html`<p class="meta" role="status">Membaca pilihan audio acuan…</p>`
          : html`
              <div class="choice-group">
                <label class="choice"><input type="radio" name="lagu-acuan" checked=${chosen === 'none'} onChange=${() => choose(null)} />Tanpa audio acuan</label>
                ${options.items.map(
                  (item) => html`
                    <label class="choice" key=${`${item.kind}:${item.id}`}>
                      <input type="radio" name="lagu-acuan" checked=${chosen === `${item.kind}:${item.id}`} onChange=${() => choose(item)} />
                      <span>
                        ${item.kind === 'karakter' ? `Suara acuan ${item.name}` : item.name}
                        <span class="meta numeric"> ${formatMs(Math.round(item.durationSec * 1000))}</span>
                        ${item.sendable ? null : html`<span class="meta"> Belum bisa dikirim dari aplikasi.</span>`}
                        ${item.fits.filter((fit) => fit.problems.length).map(
                          (fit) => html`<span class="ref-state" key=${fit.submitModel}><${Icon} name="warning" /><span>${fit.displayName}: ${fit.problems.join(' ')}</span></span>`,
                        )}
                      </span>
                    </label>
                  `,
                )}
              </div>
              ${without.length
                ? html`<p class="meta">Belum punya rekaman suara berizin: ${without.map((asset) => asset.name).join(', ')}. Rekaman ditambahkan di detail aset Karakter.</p>`
                : null}
              <p class="ref-state"><${Icon} name="info" /><span>${options.note}</span></p>
            `}
    </fieldset>
  `;
}

function VersiLagu({ tracks, activeTrackId, lyrics, playingId, onToggle }) {
  const askDelete = (track) =>
    openDialog({
      type: 'confirm',
      title: `Hapus "${track.title}"?`,
      body: `Berkas lagu dipindah ke folder trash proyek.${track.id === activeTrackId ? ' Ini lagu aktif: sesudah dihapus proyek tidak punya lagu aktif sampai kamu memilih versi lain.' : ''}`,
      confirmLabel: 'Hapus versi',
      onConfirm: () => attempt(() => deleteTrack(track.id)),
    });
  return html`
    <section class="island urut-2" aria-labelledby="lagu-versi">
      <div class="island-head"><h2 id="lagu-versi" class="label-caps">Versi lagu</h2><span class="meta numeric">${tracks.length} versi</span></div>
      ${tracks.length
        ? html`
            <ul class="versi-list">
              ${tracks.map((track) => {
                const facts = trackFacts(track, lyrics);
                const active = track.id === activeTrackId;
                const playing = playingId === track.id;
                return html`
                  <li key=${track.id} class="versi" aria-current=${active ? 'true' : null}>
                    <div class="versi-kepala"><span class="versi-judul">${track.title}</span>${active ? html`<span class="versi-aktif">Lagu aktif</span>` : null}</div>
                    <span class="meta">${facts.sumber}</span>
                    <span class="meta numeric">Panjang ${facts.panjang}</span>
                    <span class="meta">${facts.biaya}</span>
                    ${isStale(track, lyrics) ? html`<span class="ref-state"><${Icon} name="warning" /><span>Usang: dibuat dari lirik sebelum diubah.</span></span>` : null}
                    <div class="button-row">
                      <button type="button" class="button" aria-label=${`${playing ? 'Jeda' : 'Putar'} ${track.title}`} onClick=${() => onToggle(track)}>
                        <${Icon} name=${playing ? 'pause' : 'play'} />${playing ? 'Jeda' : 'Putar'}
                      </button>
                      ${active
                        ? null
                        : html`<button type="button" class="button" aria-label=${`Jadikan ${track.title} lagu aktif`} onClick=${() => attempt(() => activateTrack(track.id))}>
                            <${Icon} name="push-pin" />Jadikan lagu aktif
                          </button>`}
                      <button type="button" class="button button-danger" aria-label=${`Hapus ${track.title}`} onClick=${() => askDelete(track)}>
                        <${Icon} name="trash" />Hapus
                      </button>
                    </div>
                  </li>
                `;
              })}
            </ul>
          `
        : html`<p class="meta">Belum ada versi. Tiap lagu yang diunggah muncul di sini, lalu satu dipilih jadi lagu aktif.</p>`}
      <p class="meta">Versi baru tidak menggantikan lagu aktif sampai kamu memilihnya. Hasil generate menjadi lagu aktif hanya bila proyek belum punya lagu aktif.</p>
    </section>
  `;
}

function UnggahLagu() {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const onFile = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await uploadTrack(file);
    } catch (err) {
      setError(err);
    }
    setBusy(false);
    document.getElementById('musik-unggah-tombol')?.focus();
  };
  const title = error?.status === 415 ? 'Berkas ini tidak bisa dipakai sebagai lagu.' : error?.status === 413 ? 'Berkas lagu terlalu besar.' : 'Lagu gagal diunggah.';
  return html`
    <section class="island urut-4" id="musik-unggah" aria-labelledby="lagu-unggah">
      <h2 id="lagu-unggah" class="label-caps">Unggah lagu sendiri</h2>
      <input ref=${fileRef} type="file" accept="audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,.mp3,.wav,.m4a" class="visually-hidden" tabindex="-1" aria-hidden="true" onChange=${onFile} />
      ${error
        ? html`<div class="message message-error" role="alert"><p class="message-title">${title}</p><p>${error.message}</p></div>`
        : null}
      ${busy
        ? html`
            <div class="run" role="status">
              <div class="run-line"><span class="run-title">Menyalin berkas ke proyek…</span></div>
              <div class="progress-line" aria-hidden="true"></div>
              <p class="meta">Panjang lagu dibaca dari berkasnya sesudah tersalin.</p>
            </div>
          `
        : html`
            <div class="upload-drop">
              <p class="prose">
                Lagu yang dibuat di luar aplikasi masuk sebagai versi lagu. MP3, WAV, atau M4A, paling besar 100 MB. Tanpa kredit. Supaya
                lip sync cocok, nyanyiannya harus memakai lirik yang sama dengan langkah 01.
              </p>
              <button id="musik-unggah-tombol" type="button" class="button" onClick=${() => fileRef.current?.click()}>Pilih berkas lagu</button>
            </div>
          `}
    </section>
  `;
}
