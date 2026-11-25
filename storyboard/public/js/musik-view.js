// Tab Musik proyek MV (mockup 2026-11-25-musik v2, disetujui Ay no. 33; RENCANA-MUSIK MU9). Empat langkah: Lirik,
// Lagu, Waktu dan lip sync, Rakit MV. Putaran ini: Lirik dan Lagu. Waktu dan Rakit menunggu rute server MU7 dan MU8.
import { html, useEffect, useMemo, useRef, useState } from '/vendor/preact-htm.js';
import {
  activateTrack,
  attempt,
  deleteTrack,
  editLyrics,
  editMusicDraft,
  loadMusic,
  loadMusicModels,
  lockLyrics,
  lyricsFromScenes,
  musicFileUrl,
  notify,
  openDialog,
  projectHref,
  referenceOptions,
  refreshCompiled,
  saveLyrics,
  uploadTrack,
  useStore,
} from './store.js';
import { Icon } from './icons.js';
import { ModelPicker } from './komponen.js';
import { AssetThumb } from './aset-view.js';
import { pad2 } from './ui.js';
import {
  LINE_MAX,
  SEMUA,
  STEPS,
  characterLines,
  formatMs,
  isStale,
  lineSingers,
  lyricsCounts,
  lyricsProblem,
  peaks,
  plainLyrics,
  ribu,
  sameSingersAsPrevious,
  sectionMeta,
  singerNames,
  singersForSection,
  stepNotes,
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
  return html`<${BelumTersedia} head=${head} step=${step} />`;
}

// Langkah yang rute servernya belum ada (MU7, MU8): dijelaskan, tanpa tombol yang tidak bekerja.
function BelumTersedia({ head, step }) {
  const index = STEPS.findIndex((item) => item.key === step);
  const text =
    step === 'waktu'
      ? 'Menandai rentang tiap scene di lagu aktif dan mencentang lip sync per karakter belum tersedia di versi aplikasi ini.'
      : 'Merakit MV dari klip tiap scene dengan lagu aktif belum tersedia di versi aplikasi ini.';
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

function LirikStep({ head }) {
  const { project, music, compiled, musicModels } = useStore();
  const { lyrics, tracks } = music.data;
  useEffect(() => {
    if (musicModels.status === 'idle') loadMusicModels();
    if (compiled.status === 'idle') refreshCompiled();
  }, []);
  return html`
    <div class="zones musik-zones musik-urut">
      <div class="zone-main musik-main">
        ${head}
        ${lyrics.sections.length || lyrics.lockedAt
          ? html`<${LirikPulau} project=${project} lyrics=${lyrics} />`
          : html`<${LirikKosong} />`}
      </div>
      <div class="zone-side musik-side">
        <${LirikStatus} lyrics=${lyrics} tracks=${tracks} compiled=${compiled} models=${musicModels} />
        <${PenyanyiSuara} project=${project} sections=${lyrics.sections} />
      </div>
    </div>
  `;
}

// R5 butir 1: draf dari lirik scene dilihat dulu, baru disimpan bila Ay memakainya.
function LirikKosong() {
  const [draft, setDraft] = useState(null);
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
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return html`
    <section class="island urut-1" aria-labelledby="lirik-kosong">
      <div class="island-head"><span class="slate">Langkah 01</span><h2 id="lirik-kosong" class="viewer-title">Lirik lagu</h2></div>
      ${error ? html`<p class="message message-error" role="alert">${error}</p>` : null}
      ${draft === null
        ? html`
            <div class="empty">
              <span class="slate">Lirik masih kosong</span>
              <p class="prose">
                Lirik lagu ditulis per bagian, satu bagian untuk satu scene, dan tiap baris punya penyanyi. Mulailah dari lirik
                yang sudah ada di tab Scene: aplikasi menyusunnya jadi draf yang kamu periksa dulu sebelum disimpan.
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
    </section>
  `;
}

function LirikPulau({ project, lyrics }) {
  const characters = charactersOf(project);
  const locked = Boolean(lyrics.lockedAt);
  const { sections } = lyrics;
  const [openLine, setOpenLine] = useState(null); // "si-li"
  const [focusId, setFocusId] = useState(null);
  // Di HP hanya bagian pertama terbuka (mockup v2, uji alur 360); nilainya dipakai saat details pertama digambar saja.
  const startOpen = useMemo(() => (narrow() ? 0 : Infinity), []);
  const problem = lyricsProblem(sections);

  useEffect(() => {
    if (focusId) document.getElementById(focusId)?.focus();
    setFocusId(null);
  }, [focusId]);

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

  return html`
    <section class="island urut-1" aria-labelledby="lirik-judul">
      <div class="island-head">
        <span class="slate">Langkah 01</span>
        <h2 id="lirik-judul" class="viewer-title">Lirik lagu</h2>
        <span class="meta">${locked ? 'Terkunci, baca saja' : 'Draf, bisa disunting'}</span>
      </div>
      <p class="meta">
        ${locked
          ? 'Ini lirik yang dipakai membuat lagu dan menentukan siapa menyanyi di tiap scene. Buka kuncinya di Status lirik bila perlu menyunting.'
          : 'Satu bagian lirik untuk satu scene. Tiap baris punya penyanyi: tekan nama di kiri baris untuk menggantinya, menambah baris, atau menghapusnya.'}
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

function LirikStatus({ lyrics, tracks, compiled, models }) {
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
    const why = !counts.lines ? 'Isi lirik dulu.' : problem ? 'Perbaiki baris yang belum tersimpan dulu.' : overAll ? 'Lirik melebihi batas semua model.' : '';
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
    <section class="island urut-3" aria-labelledby="lirik-penyanyi">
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

function Wave({ file, position, onSeek }) {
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
            ? 'Liriknya sudah terkunci. Unggah lagu yang sudah jadi; waktu tiap scene dan lip sync nanti diukur dari lagu aktif.'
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
      </section>
    `;
  }
  const model = musicModels.list.find((item) => item.submitModel === draft.model) || null;
  const sent = compiled.data?.chars ?? null;
  const lyricMax = model?.limits.lyrics ?? null;
  const styleMax = model?.limits.styles ?? null;
  const list = musicModels.list.map((item) => ({ ...item, model: item.submitModel }));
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
        <span class="field-hint">
          Diambil dari lirik terkunci dan tidak disunting di sini. Penanda memberi tahu model seperti apa suara di tiap bagian (deskripsi
          suara dari aset Karakter). Apakah model mengikutinya belum diuji; bila penandanya malah ikut dinyanyikan, matikan.
        </span>
        <a class="link-target" href=${stepHref('lirik')}>Ubah lirik di langkah 01</a>
      </div>
      <div class="field">
        <div class="field-head">
          <label class="field-label" for="lagu-style">Style</label>
          <span class=${styleMax !== null && draft.styles.length > styleMax ? 'field-hint numeric status-error' : 'field-hint numeric'}>
            ${styleMax !== null ? `${ribu(draft.styles.length)} dari ${ribu(styleMax)}` : `${ribu(draft.styles.length)} karakter`}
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
            : ''}
        </span>
      </div>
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
      <p class="ref-state"><${Icon} name="info" /><span>Generate lagu dari aplikasi belum tersedia di versi ini. Lagu yang sudah jadi bisa diunggah di bagian Unggah lagu sendiri.</span></p>
    </section>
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

// Satu lagu hanya menerima satu audio acuan (maxAudios 1), jadi pilihannya radio. sendable masih false (s0-musik.md 2).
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
              ${options.sendable ? null : html`<p class="ref-state"><${Icon} name="info" /><span>${options.note}</span></p>`}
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
      <p class="meta">Versi baru tidak menggantikan lagu aktif sampai kamu memilihnya.</p>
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
