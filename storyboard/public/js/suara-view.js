// Suara acuan aset Karakter (mockup Musik v2 layar 6, docs/kontrak-musik.md bagian 8). Rekaman hanya bisa diunggah
// sesudah pernyataan izin pemilik suara dicentang; rekaman tidak pernah dikirim ke klon suara Topview.
import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import { attempt, deleteVoiceAudio, editVoiceDescription, getVoice, musicFileUrl, notify, setVoiceConsent, uploadVoiceAudio } from './store.js';
import { Icon } from './icons.js';
import { VOICE_DESCRIPTION_MAX, formatMs } from './musik.js';

const sizeText = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export function SuaraAcuan({ asset }) {
  const voice = asset.voice || { description: '', audio: null, consent: null };
  const [info, setInfo] = useState(null); // GET voice: consentText, fits, note
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const fileRef = useRef(null);
  const audioRef = useRef(null);
  const id = `suara-${asset.id}`;

  useEffect(() => {
    let live = true;
    getVoice(asset.id).then(
      (data) => live && setInfo(data),
      (err) => live && setError(err.message),
    );
    return () => {
      live = false;
    };
  }, [asset.id, voice.audio?.id]);

  const onFile = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await uploadVoiceAudio(asset.id, file);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };
  const toggle = () => {
    const audio = audioRef.current;
    if (!audio.paused) return audio.pause();
    audio.play().catch((err) => notify('error', `Rekaman tidak bisa diputar: ${err.message}`));
  };
  const fitWarnings = (info?.fits || []).filter((fit) => fit.problems.length);

  return html`
    <section class="suara-acuan" aria-labelledby=${id}>
      <div class="field-head">
        <h3 id=${id} class="field-label">Suara acuan</h3>
        <span class="field-hint">1 rekaman per karakter</span>
      </div>
      <p class="meta">
        Rekaman suara ${asset.name} bisa dipilih sebagai audio acuan saat membuat lagu. Satu lagu hanya memakai satu audio acuan, jadi
        rekaman ini tidak menjamin suara ${asset.name} terdengar di bagiannya.
      </p>
      <label class="choice">
        <input
          type="checkbox"
          checked=${Boolean(voice.consent)}
          disabled=${busy || !info}
          onChange=${(event) => attempt(() => setVoiceConsent(asset.id, event.target.checked))}
        />
        <span>${info?.consentText || 'Memuat pernyataan izin…'}</span>
      </label>
      ${voice.audio && !voice.consent
        ? html`<p class="ref-state"><${Icon} name="info" /><span>Izin dicabut: rekaman tetap tersimpan, tetapi tidak bisa dipilih sebagai audio acuan.</span></p>`
        : null}
      ${error ? html`<div class="message message-error" role="alert"><p class="message-title">Rekaman tidak tersimpan.</p><p>${error}</p></div>` : null}
      <input ref=${fileRef} type="file" accept="audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,.mp3,.wav,.m4a" class="visually-hidden" tabindex="-1" aria-hidden="true" onChange=${onFile} />
      ${busy
        ? html`<div class="run" role="status"><div class="run-line"><span class="run-title">Menyalin rekaman ke proyek…</span></div><div class="progress-line" aria-hidden="true"></div></div>`
        : voice.audio
          ? html`
              <div class="file-row file-row-2">
                <span>
                  <strong>${voice.audio.originalName || voice.audio.file}</strong>
                  <span class="meta numeric">${formatMs(Math.round(voice.audio.durationSec * 1000))} · ${sizeText(voice.audio.bytes)}</span>
                </span>
                <button type="button" class="button" onClick=${toggle}><${Icon} name=${playing ? 'pause' : 'play'} />${playing ? 'Jeda' : 'Putar'}</button>
              </div>
              <audio
                ref=${audioRef}
                preload="none"
                src=${musicFileUrl(voice.audio.file)}
                onPlay=${() => setPlaying(true)}
                onPause=${() => setPlaying(false)}
                onEnded=${() => setPlaying(false)}
              ></audio>
              <div class="button-row">
                <button type="button" class="button" disabled=${!voice.consent} onClick=${() => fileRef.current?.click()}>Ganti rekaman</button>
                <button type="button" class="button button-danger" onClick=${() => attempt(() => deleteVoiceAudio(asset.id))}><${Icon} name="trash" />Hapus rekaman</button>
              </div>
            `
          : html`
              <div class="upload-drop">
                <p class="prose">MP3, WAV, atau M4A, paling besar 20 MB. Panjang yang diterima tiap model dicek sesudah rekaman masuk.</p>
                <button type="button" class="button" disabled=${!voice.consent} aria-describedby=${voice.consent ? null : `${id}-izin`} onClick=${() => fileRef.current?.click()}>
                  Unggah rekaman suara
                </button>
                ${voice.consent ? null : html`<span id=${`${id}-izin`} class="field-hint">Centang pernyataan izin dulu.</span>`}
              </div>
            `}
      ${fitWarnings.map(
        (fit) => html`<p class="ref-state" key=${fit.submitModel}><${Icon} name="warning" /><span>${fit.displayName}: ${fit.problems.join(' ')}</span></p>`,
      )}
      ${voice.audio && info?.note ? html`<p class="meta">${info.note}</p>` : null}
      <div class="field">
        <div class="field-head">
          <label class="field-label" for=${`${id}-desk`}>Deskripsi suara</label>
          <span class="field-hint numeric">${voice.description.length} dari ${VOICE_DESCRIPTION_MAX}</span>
        </div>
        <input
          id=${`${id}-desk`}
          class="input"
          type="text"
          maxlength=${VOICE_DESCRIPTION_MAX}
          placeholder="Misalnya: suara rendah, lembut"
          value=${voice.description}
          aria-describedby=${`${id}-desk-hint`}
          onInput=${(event) => editVoiceDescription(asset.id, event.target.value)}
        />
        <span id=${`${id}-desk-hint`} class="field-hint">Ikut sebagai penanda di lirik yang dikirim. Tulis pendek: jenis suara, warna, cara menyanyi.</span>
      </div>
      <p class="ref-state"><${Icon} name="info" /><span>Rekaman suara orang sungguhan hanya dipakai dengan izin pemilik suaranya.</span></p>
    </section>
  `;
}
