// Tulisan Claude di proyek yang dibuka: status di Daftar scene, dialog "Tulis isi scene dengan Claude",
// dan layar tinjau draf (mockup 2026-11-25-claude-survei-scene layar 7 sampai 9). API: storyboard/docs/kontrak-claude.md.
// Tombol Claude sengaja abu biasa: kuning dan kata "Generate" berarti pesanan berbayar ke Topview.
import { html, useEffect, useState } from '/vendor/preact-htm.js';
import { api } from './api.js';
import {
  applyAssetDraft,
  applyDrafts,
  assetDescriptionJob,
  attempt,
  cancelJob,
  checkClaude,
  closeDialog,
  closeReview,
  findScene,
  getState,
  markJobSeen,
  notify,
  openDialog,
  openReview,
  reloadProject,
  startAssetDescriptionJob,
  startSceneJob,
  useStore,
} from './store.js';
import { Dialog, Elapsed, pad2 } from './ui.js';
import { wordDiff } from './word-diff.js';

export const FIELD_ORDER = ['title', 'concept', 'lyrics', 'note', 'styleOverride'];
const DEFAULT_FIELDS = ['concept', 'note', 'styleOverride'];
const NON_MV = ['cinema-studio', 'lainnya'];

// Keputusan Ay no. 17: untuk Cinema Studio dan Lainnya lirik boleh berupa dialog dan boleh kosong.
export const lyricsLabel = (videoType) => (NON_MV.includes(videoType) ? 'Lirik atau dialog' : 'Lirik bagian ini');

export function fieldLabels(videoType) {
  return {
    title: 'Judul scene',
    concept: 'Konsep',
    lyrics: lyricsLabel(videoType),
    note: 'Catatan adegan',
    styleOverride: 'Gaya visual khusus scene ini',
  };
}

function shortLabel(field, videoType) {
  if (field === 'lyrics') return NON_MV.includes(videoType) ? 'lirik atau dialog' : 'lirik';
  return { title: 'judul', concept: 'konsep', note: 'catatan adegan', styleOverride: 'gaya visual khusus' }[field];
}

function listText(items) {
  return items.length < 2 ? items[0] || '' : `${items.slice(0, -1).join(', ')} dan ${items.at(-1)}`;
}

function sceneName(sceneId) {
  const scene = findScene(sceneId);
  if (!scene) return 'yang sudah dihapus';
  return `${pad2(getState().project.scenes.indexOf(scene) + 1)} ${scene.title || 'Tanpa judul'}`;
}

// ---------- Galat ----------

export const TAIL = {
  survey: 'Jawaban survei tetap ada dan kamu bisa lanjut mengisi sendiri.',
  scene: 'Isian scene tidak berubah.',
  asset: 'Deskripsi aset tidak berubah.',
  busana: 'Isian busana tidak berubah.',
  lirik: 'Lirik tidak berubah.',
  style: 'Style, Tema, dan Tag tidak berubah.',
  panel: 'Judul panel dan Prompt visual tidak berubah.',
  klip: 'Prompt gerak tidak berubah.',
  adegan: 'Panel scene ini tidak berubah.',
  tandai: 'Instruksi tidak berubah.',
};

export function errorTitle(error, timeoutMs = 180000) {
  switch (error?.code) {
    case 'not-installed':
      return 'Claude Code tidak ditemukan di komputer ini.';
    case 'not-logged-in':
      return 'Claude Code belum login.';
    case 'timeout':
      return `Claude belum selesai setelah ${Math.round(timeoutMs / 60000)} menit.`;
    case 'usage-limit':
      return 'Batas pemakaian Claude sudah tercapai.';
    case 'invalid-output':
      return 'Jawaban Claude tidak bisa dibaca.';
    case 'too-long':
      return 'Tulisan Claude terlalu panjang.';
    case 'unreachable':
      return 'Status Claude Code tidak bisa diperiksa.';
    default:
      return error?.message || 'Claude gagal menulis.';
  }
}

/** Status GET /api/claude/status yang tidak "ready", dalam bentuk galat job supaya tampil dengan copy yang sama. */
export function statusError(status) {
  if (!status || status.state === 'ready') return null;
  const message = status.state === 'failed' ? 'Claude Code tidak bisa dipakai sekarang.' : null;
  return { code: status.state, message, detail: status.detail || null, raw: null };
}

const BODY = {
  'not-installed': 'Aplikasi mencari perintah claude dan tidak menemukannya. Pasang Claude Code, lalu tekan Cek lagi.',
  'not-logged-in':
    'Buka terminal, jalankan claude dengan profil yang dipakai aplikasi ini, lalu selesaikan login. Setelah itu tekan Coba lagi. Profil yang dipakai bisa dilihat dan diganti di bawah.',
  timeout: 'Penulisan dihentikan supaya aplikasi tidak menunggu tanpa batas.',
  // Copy usage-limit belum dari Uci (catatan antislop di bukti P5/P6).
  'usage-limit':
    'Langganan Claude di profil yang sedang dipakai kena batas pemakaian. Aplikasi berhenti dan tidak mencoba ulang sendiri, supaya jatah untuk pekerjaan lain tidak ikut habis. Coba lagi setelah batasnya pulih, atau ganti profil Claude Code di bawah lalu coba lagi.',
  'invalid-output': 'Claude menjawab, tapi bentuknya bukan isian yang dikenali aplikasi, jadi tidak ada yang dipakai.',
  'too-long': 'Claude menjawab, tapi prompt akhirnya tetap lebih panjang dari batas Topview walau sudah diminta menulis ulang lebih ringkas. Aplikasi tidak memotongnya diam-diam. Coba lagi, atau salin tulisannya di bawah dan sunting sendiri.',
};

/** Satu kotak galat untuk survei dan scene. `children`: tombol tambahan di samping Coba lagi. */
export function ClaudeError({ error, context, timeoutMs, onRetry, onCheck, children }) {
  const code = error.code;
  const body = [BODY[code], TAIL[context]].filter(Boolean).join(' ');
  const checkFirst = code === 'not-installed' || code === 'unreachable';
  const again = checkFirst ? onCheck || onRetry : onRetry || onCheck;
  // Detail status yang tidak terjangkau adalah pesan aplikasi ini sendiri, bukan pesan Claude Code.
  const detail =
    code === 'unreachable'
      ? html`<p class="meta">${error.detail}</p>`
      : error.detail
        ? html`<p class="meta">Pesan dari Claude Code: ${error.detail}</p>`
        : null;
  return html`
    <div class="message message-error" role="alert">
      <p class="message-title">${errorTitle(error, timeoutMs)}</p>
      <p>${body}</p>
      ${detail}
      ${error.raw
        ? html`<details class="prompt-details">
            <summary>Lihat jawaban mentah Claude</summary>
            <pre class="plan-prompt">${error.raw}</pre>
          </details>`
        : null}
      ${code === 'usage-limit' || code === 'not-logged-in'
        ? html`<details class="prompt-details">
            <summary>Ganti profil Claude Code</summary>
            <${ClaudeProfile} />
          </details>`
        : null}
      ${again || children
        ? html`<div class="button-row job-actions">
            ${again ? html`<button type="button" class="button" onClick=${again}>${checkFirst ? 'Cek lagi' : 'Coba lagi'}</button>` : null}
            ${children}
          </div>`
        : null}
    </div>
  `;
}

// ---------- Profil Claude Code (docs/kontrak-claude.md bagian 9) ----------

const PROFILE_NAMING = 'Profil dikenali dari folder .claude dan .claude-nama di folder pengguna.';
const PROFILE_PROBLEM = {
  'not-logged-in': 'Profil ini belum login di Claude Code. Pilih profil lain, atau login ke profil ini dari terminal.',
};

/**
 * Pemilih profil Claude Code untuk seluruh aplikasi, dengan status login profil yang sedang dipakai.
 * Tampil di Pengaturan dan di kotak galat batas pemakaian atau belum login.
 */
export function ClaudeProfile() {
  const { claude } = useStore();
  const [data, setData] = useState(null); // jawaban GET /api/claude/profile
  const [pick, setPick] = useState(null); // pilihan di daftar yang belum diterapkan
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const load = async () => {
    setError(null);
    try {
      setData(await api.get('/api/claude/profile'));
    } catch (err) {
      setError(err.message);
    }
  };
  useEffect(() => {
    load();
    const { status, checking } = getState().claude;
    if (!status && !checking) checkClaude();
  }, []);

  if (!data) {
    return html`
      <div class="claude-profile">
        ${error
          ? html`
              <p class="meta status-error" role="alert">Daftar profil Claude Code tidak bisa dimuat: ${error}</p>
              <div class="button-row">
                <button type="button" class="button" onClick=${load}>Muat ulang</button>
              </div>
            `
          : html`<p class="meta" role="status">Memuat daftar profil Claude Code…</p>`}
      </div>
    `;
  }

  const { profiles, selected, inherited } = data;
  const value = pick ?? selected ?? '';
  const using = `Dipakai sekarang: ${selected ?? (inherited ? `lingkungan aplikasi (${inherited})` : 'lingkungan aplikasi')}.`;
  const problem = statusError(claude.status);

  // Berganti akun hanya lewat tombol, bukan saat daftar digeser dengan panah atau roda mouse.
  const apply = async () => {
    setSaving(true);
    setError(null);
    try {
      setData(await api.put('/api/claude/profile', { profile: value || null }));
      setPick(null);
      await checkClaude();
    } catch (err) {
      setError(err.message);
    }
    setSaving(false);
  };

  return html`
    <div class="claude-profile">
      ${profiles.length > 1 || selected
        ? html`
            <div class="inline-form">
              <label class="field">
                <span class="field-label">Profil Claude Code</span>
                <select class="select" value=${value} onChange=${(event) => setPick(event.target.value)}>
                  <option value="">${inherited ? `Ikut lingkungan aplikasi (sekarang ${inherited})` : 'Ikut lingkungan aplikasi'}</option>
                  ${selected && !profiles.includes(selected)
                    ? html`<option value=${selected}>${selected} (foldernya tidak ada)</option>`
                    : null}
                  ${profiles.map((id) => html`<option key=${id} value=${id}>${id}</option>`)}
                </select>
              </label>
              <button type="button" class="button" disabled=${saving || value === (selected ?? '')} onClick=${apply}>
                ${saving ? 'Mengganti…' : 'Pakai profil ini'}
              </button>
            </div>
            <p class="field-hint">Berlaku untuk semua proyek. ${PROFILE_NAMING}</p>
          `
        : html`<p class="meta">
            ${profiles.length
              ? `Hanya ada satu profil Claude Code di komputer ini (${profiles[0]}), jadi belum ada yang bisa diganti. ${PROFILE_NAMING}`
              : `Folder profil Claude Code belum ada di komputer ini. ${PROFILE_NAMING}`}
          </p>`}
      ${error ? html`<p class="meta status-error" role="alert">Profil tidak berganti: ${error}</p>` : null}
      ${claude.checking || !claude.status
        ? html`<p class="meta" role="status">Memeriksa login Claude Code…</p>`
        : problem
          ? html`<p class="meta status-error" role="alert">
              ${[using, PROFILE_PROBLEM[problem.code] || errorTitle(problem), problem.detail].filter(Boolean).join(' ')}
            </p>`
          : html`<p class="meta" role="status">${using} Sudah login dan siap dipakai.</p>`}
    </div>
  `;
}

/** Proses lama tanpa persen: `claude -p` tidak memberi kemajuan, jadi yang tampil hanya waktu berjalan. */
export function RunBox({ title, since, children }) {
  return html`
    <div class="run">
      <p class="run-line">
        <span class="run-title" role="status">${title}</span>
        <span class="meta numeric">Berjalan <${Elapsed} since=${since} /></span>
      </p>
      <div class="progress-line" aria-hidden="true"></div>
      ${children}
    </div>
  `;
}

function Marked({ parts, marked, tag }) {
  return parts.map((part) => {
    if (!part.mark || !marked) return `${part.word}${part.space}`;
    return html`${tag === 'del' ? html`<del>${part.word}</del>` : html`<ins>${part.word}</ins>`}${part.space}`;
  });
}

/** Dua kotak berdampingan. Beda tidak hanya lewat warna: coret untuk yang hilang, garis bawah untuk yang baru. */
export function DiffBoxes({ current, proposed, mono = false, labels }) {
  const diff = wordDiff(current, proposed);
  const textClass = mono ? 'diff-text mono' : 'diff-text';
  return html`
    <div class="diff-cols">
      <div class="diff-box">
        <span class="diff-box-label">${labels[0]}</span>
        <p class=${textClass}><${Marked} parts=${diff.before} marked=${diff.marked} tag="del" /></p>
      </div>
      <div class="diff-box">
        <span class="diff-box-label">${labels[1]}</span>
        <p class=${textClass}><${Marked} parts=${diff.after} marked=${diff.marked} tag="ins" /></p>
      </div>
    </div>
    <p class="meta">
      ${diff.marked
        ? 'Kata dicoret tidak ada di tulisan Claude. Kata bergaris bawah tambahan dari Claude.'
        : 'Hampir seluruh teks berbeda, jadi beda per kata tidak ditandai.'}
    </p>
  `;
}

// ---------- Status di Daftar scene dan isian scene ----------

/** Job tulis scene terakhir milik proyek yang dibuka. */
function useSceneJob() {
  const { claudeJobs, sceneJobId, project } = useStore();
  const job = claudeJobs[sceneJobId];
  return job && job.projectId === project?.id ? job : null;
}

const finishedCount = (job) => job.items.filter((item) => !['queued', 'running'].includes(item.status)).length;

/** Status penulisan, galat, dan draf siap: di atas Daftar scene, dan di HP di bawah pilihan scene. */
export function ClaudeStatus() {
  const { project, claudeSeen } = useStore();
  const job = useSceneJob();
  const running = job?.status === 'running';
  const draftCount = project.scenes.filter((scene) => scene.draft).length;
  const failedItems = job ? job.items.filter((item) => item.status === 'failed').length : 0;
  const showFailure = job && !running && !claudeSeen[job.id] && (job.status === 'failed' || failedItems > 0);

  return html`
    ${running
      ? html`
          <div class="tree-run">
            <p class="run-line">
              <span class="run-title" role="status">Claude menulis ${job.items.length} scene</span>
              <span class="meta numeric">Berjalan <${Elapsed} since=${job.startedAt} /></span>
            </p>
            <div class="progress-line" aria-hidden="true"></div>
            ${job.items.length > 1
              ? html`<p class="meta numeric">${finishedCount(job)} dari ${job.items.length} scene selesai</p>`
              : null}
            <button type="button" class="button" onClick=${() => attempt(() => cancelJob(job.id))}>Batalkan penulisan</button>
          </div>
        `
      : null}
    ${showFailure
      ? html`
          <div class="tree-run" role="alert">
            <p class="message-title status-error">
              ${job.status === 'failed'
                ? `Penulisan gagal: ${errorTitle(job.error, job.timeoutMs)}`
                : `Claude gagal menulis ${failedItems} scene.`}
            </p>
            <button
              type="button"
              class="button"
              onClick=${() => openDialog({ type: 'claude-write', sceneId: null, showJob: true })}
            >
              Lihat penjelasan
            </button>
          </div>
        `
      : null}
    ${draftCount && !running
      ? html`
          <div class="tree-run">
            <p class="run-title" role="status">Draf Claude siap untuk ${draftCount} scene</p>
            <p class="meta">Isian scene belum berubah sampai kamu memilih di layar tinjau.</p>
            <button type="button" class="button" onClick=${() => openReview(null)}>Tinjau draf</button>
          </div>
        `
      : null}
  `;
}

/** Tombol pembuka dialog; hilang selama Claude menulis karena status dan Batalkan sudah tampil di atasnya. */
export function ClaudeStart({ className }) {
  const { project } = useStore();
  const job = useSceneJob();
  if (job?.status === 'running') return null;
  return html`
    <div class=${className}>
      <button
        type="button"
        class="button"
        disabled=${!project.scenes.length}
        onClick=${() => openDialog({ type: 'claude-write', sceneId: null })}
      >
        Tulis isi scene dengan Claude
      </button>
    </div>
  `;
}

/** Bagian Claude di isian satu scene. */
export function SceneClaude({ scene }) {
  const job = useSceneJob();
  if (job?.status === 'running') {
    const noteId = `scene-claude-${scene.id}`;
    return html`
      <div class="scene-claude">
        <button type="button" class="button" disabled aria-describedby=${noteId}>Tulis scene ini dengan Claude</button>
        <p id=${noteId} class="meta">
          Claude sedang menulis ${job.items.length} scene. Tunggu selesai atau batalkan dari Daftar scene.
        </p>
      </div>
    `;
  }
  if (scene.draft) {
    const count = Object.keys(scene.draft.fields).length;
    return html`
      <div class="scene-claude">
        <p class="meta pending-note">Ada ${count} isian tulisan Claude untuk scene ini yang belum ditinjau.</p>
        <button type="button" class="button" onClick=${() => openReview([scene.id])}>Tinjau draf scene ini</button>
      </div>
    `;
  }
  return html`
    <div class="scene-claude">
      <button type="button" class="button" onClick=${() => openDialog({ type: 'claude-write', sceneId: scene.id })}>
        Tulis scene ini dengan Claude
      </button>
    </div>
  `;
}

// ---------- Dialog Tulis isi scene ----------

export function ClaudeWriteDialog({ sceneId, showJob }) {
  const { project, claude, selectedSceneId } = useStore();
  const job = useSceneJob();
  const videoType = project.brief?.videoType;
  const labels = fieldLabels(videoType);
  const scenes = project.scenes;
  // Dari Daftar scene: pilihan "saja" memakai scene yang sedang dipilih.
  const one = findScene(sceneId) || findScene(selectedSceneId);

  const [scope, setScope] = useState(sceneId && one ? 'one' : 'all');
  const [fields, setFields] = useState(DEFAULT_FIELDS);
  const [instruction, setInstruction] = useState('');
  const [shownId, setShownId] = useState(showJob ? job?.id || null : null);
  const [lastRequest, setLastRequest] = useState(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState(null);

  const running = job?.status === 'running';
  const showing = job && (running || job.id === shownId) ? job : null;

  // Dialog yang dibuka saat Claude menulis tetap mengikuti job itu sampai selesai.
  useEffect(() => {
    if (running && shownId !== job.id) setShownId(job.id);
  }, [running, job?.id]);

  useEffect(() => {
    if (!showing) checkClaude();
  }, []);

  const close = () => {
    if (showing && !running) markJobSeen(showing.id);
    closeDialog();
  };
  const backToSettings = () => {
    if (showing) markJobSeen(showing.id);
    setShownId(null);
    setProblem(null);
  };

  const submit = async (request, replaceDrafts = false) => {
    setSending(true);
    setProblem(null);
    try {
      const started = await startSceneJob({ ...request, replaceDrafts });
      if (showing) markJobSeen(showing.id);
      setLastRequest(request);
      setShownId(started.id);
    } catch (err) {
      if (err.code === 'draft-exists') setProblem({ kind: 'draft-exists', sceneIds: err.data?.sceneIds || [], request });
      else if (err.code === 'busy') setProblem({ kind: 'busy', jobId: err.data?.jobId });
      else setProblem({ kind: 'error', message: err.message });
    }
    setSending(false);
  };

  const formRequest = () => ({
    sceneIds: scope === 'one' && one ? [one.id] : scenes.map((scene) => scene.id),
    fields: FIELD_ORDER.filter((field) => fields.includes(field)),
    instruction: instruction.trim(),
  });
  // Dibuka dari "Lihat penjelasan" tidak punya permintaan terakhir, jadi permintaan dibangun ulang dari snapshot job.
  const retryRequest = () =>
    lastRequest || {
      sceneIds: showing.items.map((item) => item.sceneId).filter((id) => findScene(id)),
      fields: showing.fields,
      instruction: showing.instruction || '',
    };

  const problemBlock = problem
    ? html`
        ${problem.kind === 'draft-exists'
          ? html`
              <div class="message" role="alert">
                <p class="message-title">
                  ${problem.sceneIds.length} scene masih punya draf Claude yang belum ditinjau:
                  ${listText(problem.sceneIds.map(sceneName))}.
                </p>
                <p>Menulis lagi mengganti draf itu. Isian scene tetap tidak berubah.</p>
                <div class="button-row job-actions">
                  <button type="button" class="button" onClick=${() => openReview(problem.sceneIds)}>Tinjau draf dulu</button>
                  <button type="button" class="button" disabled=${sending} onClick=${() => submit(problem.request, true)}>
                    Ganti draf lama
                  </button>
                </div>
              </div>
            `
          : null}
        ${problem.kind === 'busy'
          ? html`
              <div class="message" role="alert">
                <p>Claude masih mengerjakan permintaan lain. Tunggu sampai selesai, atau batalkan permintaan itu.</p>
                <div class="button-row job-actions">
                  <button
                    type="button"
                    class="button"
                    onClick=${() => attempt(async () => {
                      await cancelJob(problem.jobId);
                      setProblem(null);
                    })}
                  >
                    Batalkan permintaan itu
                  </button>
                </div>
              </div>
            `
          : null}
        ${problem.kind === 'error' ? html`<p class="message message-error" role="alert">${problem.message}</p>` : null}
      `
    : null;

  let body;
  let footer;

  if (showing && running) {
    const what = listText(showing.fields.map((field) => shortLabel(field, videoType)));
    const count = showing.items.length;
    const title =
      count === 1
        ? `Claude sedang menulis ${what} untuk scene ${sceneName(showing.items[0].sceneId)}.`
        : `Claude sedang menulis ${what} untuk ${count} scene.`;
    body = html`
      <${RunBox} title=${title} since=${showing.startedAt}>
        ${count > 1 ? html`<p class="meta numeric">${finishedCount(showing)} dari ${count} scene selesai</p>` : null}
      <//>
      <p class="prose meta">
        Biasanya butuh puluhan detik, lebih lama untuk banyak scene. Dialog ini boleh ditutup: penulisan tetap berjalan dan
        statusnya tampil di atas Daftar scene.
      </p>
    `;
    footer = html`
      <button type="button" class="button" disabled=${sending} onClick=${async () => {
        setSending(true);
        await attempt(() => cancelJob(showing.id));
        setSending(false);
      }}>
        ${sending ? 'Membatalkan…' : 'Batalkan penulisan'}
      </button>
      <button type="button" class="button" onClick=${closeDialog}>Tutup, biarkan berjalan</button>
    `;
  } else if (showing) {
    const done = showing.items.filter((item) => item.status === 'done');
    const failedItems = showing.items.filter((item) => item.status === 'failed');
    const stuck = failedItems.find((item) => findScene(item.sceneId));
    const review = () => {
      markJobSeen(showing.id);
      openReview(null);
    };
    const keptNote =
      done.length && showing.status !== 'done'
        ? html`<p class="meta">Draf ${done.length} scene yang selesai sebelumnya tetap ada dan bisa ditinjau.</p>`
        : null;
    body = html`
      ${showing.status === 'done' && done.length
        ? html`<p class="message" role="status">
            Draf Claude siap untuk ${done.length} scene. Isian scene belum berubah sampai kamu memilih di layar tinjau.
          </p>`
        : null}
      ${showing.status === 'done'
        ? failedItems.map(
            (item) => html`
              <div key=${item.sceneId} class="message message-error" role="alert">
                <p class="message-title">Scene ${sceneName(item.sceneId)}: ${errorTitle(item.error, showing.timeoutMs)}</p>
                ${item.error?.raw
                  ? html`<details class="prompt-details">
                      <summary>Lihat jawaban mentah Claude</summary>
                      <pre class="plan-prompt">${item.error.raw}</pre>
                    </details>`
                  : null}
              </div>
            `,
          )
        : null}
      ${showing.status === 'failed'
        ? html`
            <${ClaudeError}
              error=${showing.error}
              context="scene"
              timeoutMs=${showing.timeoutMs}
              onRetry=${() => submit(retryRequest())}
              onCheck=${() => {
                backToSettings();
                checkClaude();
              }}
            >
              ${showing.error?.code === 'timeout' && stuck && showing.items.length > 1
                ? html`<button type="button" class="button" onClick=${() => submit({ ...retryRequest(), sceneIds: [stuck.sceneId] })}>
                    Tulis scene ${pad2(scenes.indexOf(findScene(stuck.sceneId)) + 1)} saja
                  </button>`
                : null}
            <//>
          `
        : null}
      ${showing.status === 'cancelled'
        ? html`<p class="message" role="status">Penulisan dibatalkan. Isian scene tidak berubah.</p>`
        : null}
      ${keptNote} ${problemBlock}
    `;
    footer = html`
      <button type="button" class="button" onClick=${close}>Tutup</button>
      ${showing.status === 'cancelled'
        ? html`<button type="button" class="button" onClick=${backToSettings}>Tulis lagi</button>`
        : null}
      ${done.length ? html`<button type="button" class="button" onClick=${review}>Tinjau draf</button>` : null}
    `;
  } else {
    const blocked = statusError(claude.status);
    const ready = claude.status?.state === 'ready';
    const request = formRequest();
    body = html`
      ${!claude.status && claude.checking
        ? html`<p class="meta" role="status">Memeriksa Claude Code di komputer ini…</p>`
        : null}
      ${blocked
        ? html`<${ClaudeError} error=${blocked} context="scene" onCheck=${checkClaude} />`
        : html`
            <fieldset class="choice-group">
              <legend class="field-label">Scene yang ditulis</legend>
              ${one
                ? html`<label class="choice">
                    <input type="radio" name="cw-scope" checked=${scope === 'one'} onChange=${() => setScope('one')} />
                    Scene ${pad2(scenes.indexOf(one) + 1)} ${one.title || 'Tanpa judul'} saja
                  </label>`
                : null}
              <label class="choice">
                <input type="radio" name="cw-scope" checked=${scope === 'all'} onChange=${() => setScope('all')} />
                Semua ${scenes.length} scene
              </label>
              ${request.sceneIds.length > 1
                ? html`<span class="field-hint numeric">
                    Claude dipanggil sekali per scene, berurutan: ${request.sceneIds.length} panggilan.
                  </span>`
                : null}
            </fieldset>
            <fieldset class="choice-group">
              <legend class="field-label">Isian yang ditulis</legend>
              ${FIELD_ORDER.map(
                (field) => html`
                  <label key=${field} class="choice">
                    <input
                      type="checkbox"
                      checked=${fields.includes(field)}
                      onChange=${(event) =>
                        setFields(event.target.checked ? [...fields, field] : fields.filter((item) => item !== field))}
                    />
                    ${labels[field]}
                  </label>
                `,
              )}
              <span class="field-hint">
                ${NON_MV.includes(videoType)
                  ? 'Lirik atau dialog boleh kosong. Centang hanya bila ingin Claude mengusulkannya.'
                  : 'Lirik biasanya diambil dari lagu. Centang hanya bila liriknya belum ada.'}
              </span>
              ${fields.length ? null : html`<span class="field-hint">Centang minimal satu isian.</span>`}
            </fieldset>
            <label class="field">
              <span class="field-label">Arahan tambahan (boleh kosong)</span>
              <textarea
                class="textarea"
                rows="3"
                maxlength="1000"
                placeholder="Misalnya: lebih banyak close-up, hindari adegan di luar ruangan"
                value=${instruction}
                onInput=${(event) => setInstruction(event.target.value)}
              ></textarea>
            </label>
            <p class="prose meta">
              ${project.brief
                ? 'Claude membaca jawaban survei, gaya visual default, dan isian semua scene.'
                : 'Claude membaca gaya visual default dan isian semua scene.'}
              Gambar tidak dikirim. Penulisan memakai Claude Code yang sudah login di komputer ini dan tidak memotong kredit
              Topview.
            </p>
            <p class="prose">Hasilnya masuk ke layar tinjau dulu. Isian scene tidak berubah sebelum kamu memilih.</p>
          `}
      ${problemBlock}
    `;
    footer = html`
      <button type="button" class="button button-quiet" onClick=${close}>Batal</button>
      ${blocked
        ? null
        : html`<button
            type="button"
            class="button"
            disabled=${!ready || sending || !request.fields.length}
            onClick=${() => submit(request)}
          >
            ${sending ? 'Memulai…' : 'Mulai menulis'}
          </button>`}
    `;
  }

  return html`
    <${Dialog} title="Tulis isi scene dengan Claude" onClose=${close} footer=${footer}>${body}<//>
  `;
}

// ---------- Tinjau draf ----------

function kindOf(current, proposed) {
  if (!current.trim()) return 'empty';
  return current.trim() === proposed.trim() ? 'same' : 'diff';
}

function countText(fields) {
  const counts = { diff: 0, empty: 0, same: 0 };
  for (const item of fields) counts[item.kind] += 1;
  return [
    counts.diff && `${counts.diff} isian berbeda`,
    counts.empty && `${counts.empty} isian kosong`,
    counts.same && `${counts.same} isian sama`,
  ]
    .filter(Boolean)
    .join(', ');
}

function ReviewField({ item, label, onPick }) {
  const id = `rv-${item.key}`;
  const mono = item.field === 'styleOverride';
  const textClass = mono ? 'diff-text mono' : 'diff-text';
  if (item.kind === 'same') return html`<p class="meta diff-field">${label} sama dengan isian sekarang.</p>`;
  return html`
    <section class="diff-field" aria-labelledby=${id}>
      <div class="diff-field-head">
        <h3 id=${id} class="field-label">${label}</h3>
        <span class="diff-state">${item.kind === 'empty' ? 'Isian sekarang kosong' : 'Berbeda dari isian sekarang'}</span>
      </div>
      ${item.kind === 'empty'
        ? html`
            <div class="diff-box">
              <span class="diff-box-label">Tulisan Claude</span>
              <p class=${textClass}>${item.proposed}</p>
            </div>
            <label class="choice">
              <input type="checkbox" checked=${item.use} onChange=${(event) => onPick(event.target.checked)} />
              Isi dengan tulisan Claude
            </label>
          `
        : html`
            <${DiffBoxes} current=${item.current} proposed=${item.proposed} mono=${mono} labels=${['Sekarang', 'Tulisan Claude']} />
            <fieldset class="pick">
              <legend class="visually-hidden">Pilih isi ${label}</legend>
              <label class="choice">
                <input type="radio" name=${id} checked=${!item.use} onChange=${() => onPick(false)} />
                Tetap pakai yang sekarang
              </label>
              <label class="choice">
                <input type="radio" name=${id} checked=${item.use} onChange=${() => onPick(true)} />
                Pakai tulisan Claude
              </label>
            </fieldset>
          `}
    </section>
  `;
}

/** Ubah galat 409 terapkan draf menjadi kalimat, lalu muat ulang proyek supaya layar memakai teks terbaru. */
async function explainApplyError(err) {
  if (err.code === 'draft-conflict') {
    const labels = fieldLabels(getState().project.brief?.videoType);
    const where = (err.data?.conflicts || []).map((item) => `scene ${sceneName(item.sceneId)} (${labels[item.field]})`);
    await reloadProject();
    return `Ada isian yang berubah sejak kamu melihatnya: ${listText(where)}. Periksa lagi, lalu terapkan.`;
  }
  if (err.code === 'draft-stale') {
    const where = (err.data?.sceneIds || []).map(sceneName);
    await reloadProject();
    return `Draf untuk scene ${listText(where)} sudah berganti. Layar ini sekarang menampilkan draf terbaru.`;
  }
  return err.message;
}

export function ReviewView() {
  const { project, review } = useStore();
  const [choice, setChoice] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const labels = fieldLabels(project.brief?.videoType);

  const scenes = project.scenes.filter((scene) => scene.draft && (!review.sceneIds || review.sceneIds.includes(scene.id)));

  if (!scenes.length) {
    return html`
      <div class="review-col">
        <h1 class="visually-hidden">Tinjau draf</h1>
        <div class="empty">
          <p class="prose">Tidak ada draf Claude yang menunggu tinjauan.</p>
          <button type="button" class="button" onClick=${closeReview}>Kembali ke scene</button>
        </div>
      </div>
    `;
  }

  const rows = scenes.map((scene) => ({
    scene,
    fields: FIELD_ORDER.filter((field) => field in scene.draft.fields).map((field) => {
      const current = scene[field] ?? '';
      const proposed = scene.draft.fields[field];
      const kind = kindOf(current, proposed);
      // Kunci memuat id draf: draf baru untuk scene yang sama mulai lagi dari pilihan bawaan.
      const key = `${scene.draft.id}-${field}`;
      // Bawaan: isian kosong diisi, isian berisi tetap (mockup layar 9).
      const use = kind === 'same' ? false : (choice[key] ?? kind === 'empty');
      return { field, current, proposed, kind, key, use };
    }),
  }));
  const chosen = rows.flatMap((row) => row.fields.filter((item) => item.use));
  const fillCount = chosen.filter((item) => item.kind === 'empty').length;
  const replaced = rows.flatMap((row) =>
    row.fields.filter((item) => item.use && item.kind === 'diff').map((item) => ({ scene: row.scene, item })),
  );
  const requested = FIELD_ORDER.filter((field) => scenes.some((scene) => scene.draft.requested?.includes(field)));

  const items = (discard) =>
    rows.map(({ scene, fields }) => {
      const picked = discard ? [] : fields.filter((item) => item.use);
      return {
        sceneId: scene.id,
        draftId: scene.draft.id,
        fields: picked.map((item) => item.field),
        shown: Object.fromEntries(picked.filter((item) => item.kind === 'diff').map((item) => [item.field, item.current])),
      };
    });

  // Dilempar ulang sebagai kalimat supaya ConfirmDialog bisa menampilkannya.
  const send = async (discard) => {
    try {
      await applyDrafts(items(discard));
    } catch (err) {
      throw new Error(await explainApplyError(err));
    }
    closeReview();
    notify(
      'info',
      discard
        ? `Draf Claude untuk ${rows.length} scene dibuang. Isian scene tidak berubah.`
        : `Tulisan Claude dipakai di ${chosen.length} isian.`,
    );
  };

  const applyChosen = async () => {
    if (replaced.length) {
      openDialog({
        type: 'confirm',
        title: `Ganti ${replaced.length} isian yang sudah ada?`,
        body: `Teks yang sekarang ada di ${listText(
          replaced.map(({ scene, item }) => `scene ${sceneName(scene.id)} (${labels[item.field]})`),
        )} diganti tulisan Claude. Aplikasi tidak menyimpan teks lamanya.`,
        confirmLabel: 'Ganti dan terapkan',
        onConfirm: () => send(false),
      });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await send(false);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const askDiscard = () =>
    openDialog({
      type: 'confirm',
      title: `Buang draf Claude untuk ${rows.length} scene?`,
      body: 'Tulisan Claude yang belum diterapkan hilang. Isian scene tidak berubah.',
      confirmLabel: 'Buang draf',
      onConfirm: () => send(true),
    });

  return html`
    <div class="review-col">
      <section class="island review-head" aria-labelledby="rv-title">
        <h1 id="rv-title" class="section-title">Tinjau tulisan Claude</h1>
        <p class="prose">
          <strong>Ditulis Claude, periksa dulu.</strong> Isian yang sudah ada tetap dipakai kecuali kamu memilih tulisan
          Claude. Isian yang masih kosong sudah dicentang untuk diisi; hapus centangnya bila tidak mau.
        </p>
        <p class="meta numeric">
          Diminta: ${listText(requested.map((field) => shortLabel(field, project.brief?.videoType)))} untuk ${scenes.length} scene.
        </p>
        <div class="button-row">
          <button type="button" class="button button-quiet" onClick=${closeReview}>Kembali ke scene</button>
        </div>
      </section>
      ${rows.map(({ scene, fields }) => {
        const headId = `rs-${scene.id}`;
        const missing = scene.draft.requested?.filter((field) => !(field in scene.draft.fields)) || [];
        return html`
          <section key=${scene.id} class="island review-scene" aria-labelledby=${headId}>
            <div class="review-scene-head">
              <span class="slate numeric">Scene ${pad2(project.scenes.indexOf(scene) + 1)}</span>
              <h2 id=${headId} class="viewer-title">${scene.title || 'Tanpa judul'}</h2>
              <span class="meta">${countText(fields)}</span>
            </div>
            ${fields.map(
              (item) => html`
                <${ReviewField}
                  key=${item.key}
                  item=${item}
                  label=${labels[item.field]}
                  onPick=${(use) => setChoice({ ...choice, [item.key]: use })}
                />
              `,
            )}
            ${missing.length
              ? html`<p class="meta">Claude tidak mengusulkan isi untuk ${listText(missing.map((field) => labels[field]))}.</p>`
              : null}
          </section>
        `;
      })}
      <div class="review-bar">
        <p class="meta numeric">
          Pilihan untuk ${rows.length} scene: ${fillCount} isian kosong akan diisi, ${replaced.length} isian diganti.
        </p>
        ${error ? html`<p class="message message-error" role="alert">${error}</p>` : null}
        <div class="button-row">
          <button type="button" class="button" disabled=${busy} onClick=${askDiscard}>Buang draf</button>
          <button type="button" class="button" disabled=${busy || !chosen.length} onClick=${applyChosen}>
            ${busy ? 'Menerapkan…' : 'Terapkan pilihan'}
          </button>
        </div>
      </div>
    </div>
  `;
}

// ---------- Deskripsi aset (docs/kontrak-aset.md bagian 5.2) ----------

function seeingText(main, faces) {
  const parts = [main && 'gambar utama', faces && `${faces} detail wajah`].filter(Boolean);
  return parts.length
    ? `Claude melihat ${listText(parts)} aset ini, lalu menulis hanya ciri yang terlihat.`
    : 'Tanpa gambar, Claude menebak dari konteks proyek.';
}

/** Tombol, status, dan tinjauan draf di bawah isian Deskripsi untuk prompt. Deskripsi berubah hanya lewat Terapkan. */
export function AssetClaude({ asset }) {
  const { claudeSeen } = useStore();
  const job = assetDescriptionJob(asset.id);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const running = job?.status === 'running';
  const hasMain = asset.images.some((image) => image.id === asset.activeImageId);
  const faces = asset.kind === 'character' ? asset.faceImages?.length || 0 : 0;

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
      await startAssetDescriptionJob(asset.id);
    });
  const apply = (discard) =>
    act(async () => {
      try {
        await applyAssetDraft(asset.id, asset.draft.id, discard);
      } catch (err) {
        if (err.code !== 'draft-conflict' && err.code !== 'draft-stale') throw err;
        await reloadProject();
        throw new Error(
          err.code === 'draft-conflict'
            ? 'Deskripsi berubah sejak perbandingan ini tampil. Periksa lagi, lalu terapkan.'
            : 'Draf ini sudah berganti. Yang tampil sekarang draf terbaru.',
        );
      }
      notify('info', discard ? 'Draf Claude dibuang. Deskripsi tidak berubah.' : 'Deskripsi diganti tulisan Claude.');
    });

  const problemBlock = problem
    ? problem.code === 'busy'
      ? html`
          <div class="message" role="alert">
            <p>Claude masih mengerjakan permintaan lain. Tunggu sampai selesai, atau batalkan permintaan itu.</p>
            <div class="button-row job-actions">
              <button type="button" class="button" onClick=${() => act(() => cancelJob(problem.data?.jobId))}>
                Batalkan permintaan itu
              </button>
            </div>
          </div>
        `
      : html`<p class="message message-error" role="alert">${problem.message}</p>`
    : null;

  if (running) {
    return html`
      <div class="asset-claude">
        <${RunBox} title="Claude sedang menulis deskripsi" since=${job.startedAt}>
          <p class="meta">${job.imageCount ? `Claude melihat ${job.imageCount} gambar aset ini.` : seeingText(false, 0)}</p>
        <//>
        <button type="button" class="button" disabled=${busy} onClick=${() => act(() => cancelJob(job.id))}>
          ${busy ? 'Membatalkan…' : 'Batalkan penulisan'}
        </button>
        ${problemBlock}
      </div>
    `;
  }

  if (asset.draft) {
    const current = asset.description;
    const proposed = asset.draft.fields.description;
    const headId = `aset-draf-${asset.id}`;
    const filled = Boolean(current.trim());
    return html`
      <section class="asset-claude" aria-labelledby=${headId}>
        <h3 id=${headId} class="field-label">Tulisan Claude, periksa dulu</h3>
        ${filled
          ? html`<${DiffBoxes} current=${current} proposed=${proposed} labels=${['Sekarang', 'Tulisan Claude']} />`
          : html`
              <div class="diff-box">
                <span class="diff-box-label">Tulisan Claude</span>
                <p class="diff-text">${proposed}</p>
              </div>
            `}
        <p class="meta">
          ${filled
            ? 'Terapkan mengganti deskripsi yang sekarang. Aplikasi tidak menyimpan teks lamanya.'
            : 'Deskripsi masih kosong sampai kamu menerapkan tulisan ini.'}
        </p>
        ${problemBlock}
        <div class="button-row">
          <button type="button" class="button" disabled=${busy} onClick=${() => apply(true)}>Buang draf</button>
          <button type="button" class="button" disabled=${busy} onClick=${() => apply(false)}>
            ${busy ? 'Menerapkan…' : filled ? 'Ganti dengan tulisan Claude' : 'Terapkan'}
          </button>
        </div>
      </section>
    `;
  }

  if (job && !claudeSeen[job.id] && (job.status === 'failed' || job.status === 'cancelled')) {
    const close = html`<button type="button" class="button" onClick=${() => markJobSeen(job.id)}>Tutup</button>`;
    return html`
      <div class="asset-claude">
        ${job.status === 'cancelled'
          ? html`
              <p class="message" role="status">Penulisan dibatalkan. Deskripsi aset tidak berubah.</p>
              <div class="button-row">${close}</div>
            `
          : html`<${ClaudeError} error=${job.error} context="asset" timeoutMs=${job.timeoutMs} onRetry=${start}>${close}<//>`}
        ${problemBlock}
      </div>
    `;
  }

  return html`
    <div class="asset-claude">
      <button type="button" class="button" disabled=${busy} onClick=${start}>
        ${busy ? 'Memulai…' : 'Tulis deskripsi dengan Claude'}
      </button>
      <p class="meta">
        ${seeingText(hasMain, faces)} Hasilnya draf yang kamu tinjau dulu, dan tidak memotong kredit Topview.
      </p>
      ${problemBlock}
    </div>
  `;
}
