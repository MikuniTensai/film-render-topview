// Survei Proyek baru empat langkah (mockup 2026-11-25-claude-survei-scene layar 1 sampai 6).
// Jawaban dipegang di sini, bukan di server: job Claude yang gagal atau dibatalkan tidak membuang isian form.
import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import { attempt, cancelJob, checkClaude, createProject, projectHref, startSurveyJob, useStore } from './store.js';
import { ClaudeError, DiffBoxes, RunBox, fieldLabels, statusError } from './claude-view.js';
import { pad2 } from './ui.js';

const VIDEO_TYPES = [
  ['mv', 'MV'],
  ['cinema-studio', 'Cinema Studio'],
  ['lainnya', 'Lainnya'],
];
const RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'];
const STEPS = ['Dasar', 'Bahan', 'Tampilan', 'Isi awal'];
const SOURCE_LIMIT = 8000;
const STYLE_LIMIT = 2000;

const RUN_TITLE = {
  fill: 'Claude sedang menulis cerita dan suasana dari bahanmu.',
  style: 'Claude sedang menyusun saran gaya visual.',
  scenes: 'Claude sedang menyusun daftar scene dari lirik dan jawabanmu.',
};
const CANCELLED = {
  fill: 'Penulisan dibatalkan. Jawaban survei tetap ada.',
  style: 'Penulisan dibatalkan. Jawaban survei tetap ada.',
  scenes: 'Penyusunan dibatalkan. Jawaban survei tetap ada; pilih isi awal lain atau tekan Susun ulang.',
};

function Steps({ step }) {
  return html`
    <ol class="steps" aria-label="Langkah survei">
      ${STEPS.map(
        (label, index) => html`
          <li key=${label} class="step" aria-current=${index === step ? 'step' : null}>
            <span class="slate numeric">${pad2(index + 1)}</span>${label}
            ${index < step ? html`<span class="visually-hidden">, sudah diisi</span>` : null}
          </li>
        `,
      )}
    </ol>
  `;
}

function ClaudeNote() {
  return html`<span class="source-note"><strong>Ditulis Claude, periksa dulu.</strong> Isian ini tadinya kosong.</span>`;
}

/** Saran Claude untuk isian yang sudah diisi Ay: tampil berdampingan, isian tidak berubah sampai Ay memilih. */
function Suggestion({ id, label, current, proposed, mono, onUse, onKeep }) {
  return html`
    <section class="diff-field" aria-labelledby=${id}>
      <div class="diff-field-head">
        <h3 id=${id} class="field-label">Saran Claude untuk ${label}</h3>
        <span class="diff-state">Isianmu tidak berubah sampai kamu memilih</span>
      </div>
      <${DiffBoxes} current=${current} proposed=${proposed} mono=${mono} labels=${['Isianmu sekarang', 'Saran Claude, periksa dulu']} />
      <div class="button-row">
        <button type="button" class="button" onClick=${onUse}>Pakai saran Claude</button>
        <button type="button" class="button" onClick=${onKeep}>Tetap pakai isianku</button>
      </div>
    </section>
  `;
}

function DraftScene({ scene, index, labels, onToggle }) {
  const number = pad2(index + 1);
  const firstLine = (scene.lyrics || scene.concept || scene.note).split('\n')[0];
  const value = (text, empty) => (text.trim() ? html`<dd>${text}</dd>` : html`<dd class="meta">${empty}</dd>`);
  return html`
    <li class="draft-row">
      <label class="choice">
        <input type="checkbox" checked=${scene.use} onChange=${(event) => onToggle(event.target.checked)} />
        <span class="visually-hidden">Pakai scene ${number} ${scene.title}</span>
      </label>
      <div class="draft-text">
        <span class="tree-line"><span class="tree-num">${number}</span><strong>${scene.title}</strong></span>
        ${firstLine ? html`<span class="meta">${firstLine}</span>` : null}
      </div>
      <details class="draft-details">
        <summary>Lihat isian scene ${number}</summary>
        <dl class="draft-fields">
          <div><dt>${labels.concept}</dt>${value(scene.concept, 'Kosong.')}</div>
          <div><dt>${labels.lyrics}</dt>${value(scene.lyrics, 'Kosong.')}</div>
          <div><dt>${labels.note}</dt>${value(scene.note, 'Kosong.')}</div>
          <div><dt>${labels.styleOverride}</dt>${scene.styleOverride.trim()
            ? html`<dd class="mono">${scene.styleOverride}</dd>`
            : html`<dd class="meta">Kosong, memakai gaya default.</dd>`}</div>
        </dl>
      </details>
    </li>
  `;
}

export function NewProjectSurvey({ templates, first }) {
  const { claude, claudeJobs } = useStore();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({
    title: '',
    videoType: 'mv',
    videoTypeLabel: '',
    source: '',
    story: '',
    sceneCount: '',
    aspectRatio: '16:9',
    stylePrompt: '',
  });
  const [byClaude, setByClaude] = useState({}); // isian -> true bila isinya tulisan Claude yang belum disunting Ay
  const [suggest, setSuggest] = useState({}); // isian -> saran Claude yang belum dipilih
  const [jobIds, setJobIds] = useState({}); // fill | style | scenes -> id job terakhir
  const [problems, setProblems] = useState({}); // fill | style | scenes -> { kind: 'busy', jobId } | { kind: 'error', message }
  const [template, setTemplate] = useState(templates[0]?.id || 'kosong');
  const [drafts, setDrafts] = useState(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);
  const headRef = useRef(null);
  const handled = useRef(new Set());
  const firstRender = useRef(true);

  useEffect(() => {
    checkClaude();
  }, []);

  // Fokus pindah ke judul survei tiap ganti langkah, supaya pengguna keyboard mulai dari atas langkah baru.
  useEffect(() => {
    if (firstRender.current) firstRender.current = false;
    else headRef.current?.focus();
  }, [step]);

  // Hasil job yang selesai dipakai sekali. Isian yang sudah ada isinya tidak ditimpa: hasilnya menjadi saran.
  useEffect(() => {
    for (const [kind, id] of Object.entries(jobIds)) {
      const job = claudeJobs[id];
      if (job?.status !== 'done' || handled.current.has(id)) continue;
      handled.current.add(id);
      if (kind === 'scenes') {
        setDrafts(job.result.scenes.map((scene) => ({ ...scene, use: true })));
        continue;
      }
      const field = kind === 'fill' ? 'story' : 'stylePrompt';
      const text = job.result[field];
      if (answers[field].trim()) {
        setSuggest((old) => ({ ...old, [field]: text }));
      } else {
        setAnswers((old) => ({ ...old, [field]: text }));
        setByClaude((old) => ({ ...old, [field]: true }));
      }
    }
  });

  const set = (field) => (event) => {
    setAnswers({ ...answers, [field]: event.target.value });
    setByClaude({ ...byClaude, [field]: false });
  };
  const clearClaude = (field) => {
    setAnswers({ ...answers, [field]: '' });
    setByClaude({ ...byClaude, [field]: false });
  };
  const resolveSuggestion = (field, use) => {
    if (use) {
      setAnswers({ ...answers, [field]: suggest[field] });
      setByClaude({ ...byClaude, [field]: false });
    }
    setSuggest({ ...suggest, [field]: undefined });
  };

  const payload = () => ({
    title: answers.title.trim(),
    videoType: answers.videoType,
    videoTypeLabel: answers.videoType === 'lainnya' ? answers.videoTypeLabel.trim() : '',
    source: answers.source,
    story: answers.story,
    sceneCount: answers.sceneCount === '' ? null : Number(answers.sceneCount),
    aspectRatio: answers.aspectRatio,
    stylePrompt: answers.stylePrompt,
  });

  const start = async (kind) => {
    setProblems({ ...problems, [kind]: null });
    try {
      const job = await startSurveyJob(kind, payload());
      setJobIds((old) => ({ ...old, [kind]: job.id }));
    } catch (err) {
      const problem = err.code === 'busy' ? { kind: 'busy', jobId: err.data?.jobId } : { kind: 'error', message: err.message };
      setProblems((old) => ({ ...old, [kind]: problem }));
    }
  };

  const jobOf = (kind) => claudeJobs[jobIds[kind]] || null;
  const blocked = statusError(claude.status);
  const hasMaterial = Boolean(answers.source.trim() || answers.story.trim());
  const labels = fieldLabels(answers.videoType);

  /** Kotak proses, galat, atau batal untuk satu jenis bantuan Claude; `idle` tampil bila tidak ada yang berjalan. */
  const task = (kind, idle) => {
    const job = jobOf(kind);
    if (job?.status === 'running') {
      return html`
        <${RunBox} title=${RUN_TITLE[kind]} since=${job.startedAt}>
          <p class="meta">Biasanya butuh puluhan detik. Jawaban survei tidak hilang bila dibatalkan.</p>
          <div class="button-row">
            <button type="button" class="button" onClick=${() => attempt(() => cancelJob(job.id))}>Batalkan</button>
          </div>
        <//>
      `;
    }
    const problem = problems[kind];
    if (job?.status === 'failed') {
      return html`<${ClaudeError}
        error=${job.error}
        context="survey"
        timeoutMs=${job.timeoutMs}
        onRetry=${() => start(kind)}
        onCheck=${async () => {
          // Galat job ditutup; bila Claude Code masih belum siap, kotak status yang tampil menggantikannya.
          await checkClaude();
          setJobIds((old) => ({ ...old, [kind]: undefined }));
        }}
      />`;
    }
    return html`
      ${job?.status === 'cancelled' ? html`<p class="message" role="status">${CANCELLED[kind]}</p>` : null}
      ${problem?.kind === 'busy'
        ? html`
            <div class="message" role="alert">
              <p>Claude masih mengerjakan permintaan lain. Tunggu sampai selesai, atau batalkan permintaan itu.</p>
              <div class="button-row job-actions">
                <button
                  type="button"
                  class="button"
                  onClick=${() => attempt(async () => {
                    await cancelJob(problem.jobId);
                    setProblems((old) => ({ ...old, [kind]: null }));
                  })}
                >
                  Batalkan permintaan itu
                </button>
              </div>
            </div>
          `
        : null}
      ${problem?.kind === 'error' ? html`<p class="message message-error" role="alert">${problem.message}</p>` : null}
      ${blocked ? html`<${ClaudeError} error=${blocked} context="survey" onCheck=${checkClaude} />` : idle}
    `;
  };

  const assist = (label, note, onClick, disabled = false) => html`
    <div class="assist">
      <button type="button" class="button" disabled=${disabled} onClick=${onClick}>${label}</button>
      <p class="meta">${note}</p>
    </div>
  `;

  const pickTemplate = (id) => {
    setTemplate(id);
    const running = jobOf('scenes')?.status === 'running';
    if (id === 'claude' && !drafts && !running && hasMaterial && !blocked) start('scenes');
  };

  const usedDrafts = drafts ? drafts.filter((scene) => scene.use) : [];
  const scenesRunning = jobOf('scenes')?.status === 'running';
  const canCreate = template !== 'claude' || (usedDrafts.length > 0 && !scenesRunning);

  const create = async () => {
    setCreating(true);
    setCreateError(null);
    const { title, aspectRatio, stylePrompt, ...brief } = payload();
    const settings = { aspectRatio };
    // Gaya kosong tidak dikirim untuk template Great To Grow, supaya gaya bawaan template tetap ada (kontrak 4.3).
    if (stylePrompt.trim() || template !== 'great-to-grow') settings.stylePrompt = stylePrompt;
    const body = { title, template, brief, settings };
    if (template === 'claude') body.scenes = usedDrafts.map(({ use, ...scene }) => scene);
    try {
      const projectId = await createProject(body);
      window.location.hash = projectHref('scene', projectId);
    } catch (err) {
      setCreateError(err.message);
      setCreating(false);
    }
  };

  const submit = (event) => {
    event.preventDefault();
    if (step < STEPS.length - 1) setStep(step + 1);
    else if (canCreate) create();
  };

  const templateOptions = [
    ...templates.filter((item) => item.id !== 'claude'),
    { id: 'claude', label: 'Disusun Claude dari jawaban survei' },
  ];

  return html`
    <form class="island survey" onSubmit=${submit} aria-labelledby="survey-title">
      <div class="survey-head">
        <h2 id="survey-title" class="section-title" tabindex="-1" ref=${headRef}>
          ${first ? 'Buat proyek pertama' : 'Proyek baru'}
        </h2>
        <p class="meta">
          Langkah ${step + 1} dari ${STEPS.length}. Claude bisa membantu mengisi, tapi semua jawaban tetap bisa kamu ubah
          sebelum proyek dibuat.
        </p>
      </div>
      <${Steps} step=${step} />

      ${step === 0
        ? html`
            <div class="survey-body">
              <label class="field">
                <span class="field-label">Nama proyek</span>
                <input class="input" type="text" maxlength="120" required value=${answers.title} onInput=${set('title')} />
              </label>
              <fieldset class="choice-group">
                <legend class="field-label">Video ini untuk apa?</legend>
                <div class="choice-row">
                  ${VIDEO_TYPES.map(
                    ([id, label]) => html`
                      <label key=${id} class="choice">
                        <input
                          type="radio"
                          name="survey-type"
                          checked=${answers.videoType === id}
                          onChange=${() => setAnswers({ ...answers, videoType: id })}
                        />
                        ${label}
                      </label>
                    `,
                  )}
                </div>
                ${answers.videoType === 'lainnya'
                  ? html`<label class="field choice-other">
                      <span class="field-label">Sebutkan jenis videonya</span>
                      <input
                        class="input"
                        type="text"
                        maxlength="60"
                        required
                        placeholder="Misalnya video profil"
                        value=${answers.videoTypeLabel}
                        onInput=${set('videoTypeLabel')}
                      />
                    </label>`
                  : null}
                <span class="field-hint">Claude memakai jawaban ini sebagai konteks saat menulis scene.</span>
              </fieldset>
            </div>
          `
        : null}

      ${step === 1
        ? html`
            <div class="survey-body">
              <div class="field">
                <div class="field-head">
                  <label class="field-label" for="survey-source">Lirik atau naskah</label>
                  <span class="field-hint numeric">${answers.source.length} / ${SOURCE_LIMIT}</span>
                </div>
                <textarea
                  id="survey-source"
                  class="textarea"
                  rows="8"
                  maxlength=${SOURCE_LIMIT}
                  value=${answers.source}
                  onInput=${set('source')}
                ></textarea>
                <span class="field-hint">Tempel teks lengkapnya. Di langkah 4 Claude memecahnya menjadi scene.</span>
              </div>
              <div class="field">
                <div class="field-head">
                  <label class="field-label" for="survey-story">Cerita dan suasana yang diinginkan</label>
                  ${byClaude.story ? html`<${ClaudeNote} />` : null}
                </div>
                <textarea
                  id="survey-story"
                  class="textarea"
                  rows="4"
                  maxlength="2000"
                  value=${answers.story}
                  onInput=${set('story')}
                ></textarea>
                ${byClaude.story
                  ? html`<div class="button-row">
                      <button type="button" class="button button-quiet" onClick=${() => clearClaude('story')}>
                        Kosongkan lagi
                      </button>
                    </div>`
                  : null}
              </div>
              ${suggest.story
                ? html`<${Suggestion}
                    id="survey-story-saran"
                    label="Cerita dan suasana"
                    current=${answers.story}
                    proposed=${suggest.story}
                    onUse=${() => resolveSuggestion('story', true)}
                    onKeep=${() => resolveSuggestion('story', false)}
                  />`
                : null}
              <label class="field">
                <span class="field-label">Perkiraan jumlah scene</span>
                <input
                  class="input numeric survey-count"
                  type="number"
                  min="1"
                  max="30"
                  step="1"
                  value=${answers.sceneCount}
                  onInput=${set('sceneCount')}
                />
                <span class="field-hint">Kosongkan bila Claude yang menentukan dari lirik.</span>
              </label>
              ${answers.story.trim() && !jobOf('fill')
                ? null
                : task(
                    'fill',
                    answers.story.trim()
                      ? null
                      : assist(
                          'Isi yang masih kosong dengan Claude',
                          answers.source.trim()
                            ? 'Hanya isian kosong yang diisi. Yang sudah kamu tulis tidak diubah.'
                            : 'Tempel lirik atau naskah dulu supaya Claude punya bahan.',
                          () => start('fill'),
                          !answers.source.trim(),
                        ),
                  )}
            </div>
          `
        : null}

      ${step === 2
        ? html`
            <div class="survey-body">
              <label class="field">
                <span class="field-label">Rasio gambar default</span>
                <select class="select survey-ratio" value=${answers.aspectRatio} onChange=${set('aspectRatio')}>
                  ${RATIOS.map((ratio) => html`<option key=${ratio} value=${ratio}>${ratio}</option>`)}
                </select>
              </label>
              <div class="field">
                <div class="field-head">
                  <label class="field-label" for="survey-style">Gaya visual default</label>
                  ${byClaude.stylePrompt
                    ? html`<${ClaudeNote} />`
                    : html`<span class="field-hint numeric">${answers.stylePrompt.length} / ${STYLE_LIMIT}</span>`}
                </div>
                <textarea
                  id="survey-style"
                  class="textarea textarea-prompt"
                  rows="3"
                  maxlength=${STYLE_LIMIT}
                  value=${answers.stylePrompt}
                  onInput=${set('stylePrompt')}
                ></textarea>
                <span class="field-hint">Ditambahkan di belakang setiap prompt panel, jadi ditulis dalam bahasa Inggris.</span>
                ${byClaude.stylePrompt
                  ? html`<div class="button-row">
                      <button type="button" class="button button-quiet" onClick=${() => clearClaude('stylePrompt')}>
                        Kosongkan lagi
                      </button>
                    </div>`
                  : null}
              </div>
              ${suggest.stylePrompt
                ? html`<${Suggestion}
                    id="survey-style-saran"
                    label="Gaya visual default"
                    current=${answers.stylePrompt}
                    proposed=${suggest.stylePrompt}
                    mono=${true}
                    onUse=${() => resolveSuggestion('stylePrompt', true)}
                    onKeep=${() => resolveSuggestion('stylePrompt', false)}
                  />`
                : null}
              ${task(
                'style',
                assist(
                  'Minta saran gaya dari Claude',
                  hasMaterial
                    ? 'Claude membaca lirik dan cerita di langkah 2.'
                    : 'Isi lirik, naskah, atau cerita di langkah 2 dulu supaya Claude punya bahan.',
                  () => start('style'),
                  !hasMaterial,
                ),
              )}
            </div>
          `
        : null}

      ${step === 3
        ? html`
            <div class="survey-body">
              <fieldset class="choice-group">
                <legend class="field-label">Isi awal</legend>
                ${templateOptions.map(
                  (item) => html`
                    <label key=${item.id} class="choice">
                      <input
                        type="radio"
                        name="survey-template"
                        checked=${template === item.id}
                        disabled=${item.id === 'claude' && !hasMaterial}
                        onChange=${() => pickTemplate(item.id)}
                      />
                      ${item.label}
                    </label>
                  `,
                )}
                ${hasMaterial
                  ? null
                  : html`<span class="field-hint">
                      Untuk daftar scene dari Claude, isi lirik, naskah, atau cerita di langkah 2 dulu.
                    </span>`}
              </fieldset>
              ${template === 'claude' && drafts && !scenesRunning
                ? html`
                    <div class="field-head">
                      <h3 class="field-label">Daftar scene awal</h3>
                      <span class="source-note"
                        ><strong>Ditulis Claude, periksa dulu.</strong> Hapus centang scene yang tidak dipakai.</span
                      >
                    </div>
                    <ol class="draft-list">
                      ${drafts.map(
                        (scene, index) => html`
                          <${DraftScene}
                            key=${index}
                            scene=${scene}
                            index=${index}
                            labels=${labels}
                            onToggle=${(use) => setDrafts(drafts.map((item, i) => (i === index ? { ...item, use } : item)))}
                          />
                        `,
                      )}
                    </ol>
                  `
                : null}
              ${template === 'claude'
                ? task(
                    'scenes',
                    assist(
                      drafts || jobOf('scenes') ? 'Susun ulang' : 'Susun daftar scene dengan Claude',
                      drafts
                        ? 'Susun ulang mengganti daftar ini dengan draf baru dari Claude. Panel dan prompt gambar belum dibuat; isi di tab Scene setelah proyek dibuka.'
                        : 'Panel dan prompt gambar belum dibuat; isi di tab Scene setelah proyek dibuka.',
                      () => start('scenes'),
                      !hasMaterial,
                    ),
                  )
                : null}
            </div>
          `
        : null}

      ${createError ? html`<p class="message message-error" role="alert">${createError}</p>` : null}
      <div class="survey-foot">
        ${step > 0
          ? html`<button type="button" class="button button-quiet" onClick=${() => setStep(step - 1)}>Kembali</button>`
          : null}
        <div class="button-row">
          ${step === 3 && template === 'claude' && drafts && !scenesRunning
            ? html`<span class="meta numeric">${usedDrafts.length} dari ${drafts.length} scene dipakai</span>`
            : null}
          <button type="submit" class="button" disabled=${step === 3 && (creating || !canCreate)}>
            ${step < 3 ? 'Lanjut' : creating ? 'Membuat…' : 'Buat dan buka proyek'}
          </button>
        </div>
      </div>
    </form>
  `;
}
