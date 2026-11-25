// Isian Prompt visual dengan sebutan @aset. Mockup: mockup/2026-11-25-mention-wajah/mockup-v1.html layar 1 dan 2
// (SETUJU, Ay no. 26). Textarea asli tetap dipakai (undo, IME, pembaca layar); sebutan ditandai lapisan cermin di
// belakangnya, dan cermin itu juga yang menentukan tinggi isian supaya textarea tidak pernah bergulir sendiri.
import { html, useEffect, useRef, useState } from '/vendor/preact-htm.js';
import { editPanel, modelForPanel, notify, projectAssets, projectHref, useStore } from './store.js';
import { ASSET_KINDS, PANEL_ASSETS_MAX, faceImagesOf, panelMentions, refState } from './aset.js';
import { matchAssets, mentionQuery, shiftMentions, syncAssetIds, toDisplay, toStored } from './mention.js';
import { AssetThumb, RefLine, refContext } from './aset-view.js';

/** Mengganti teks terpilih lewat perintah edit browser supaya Ctrl+Z bawaan tetap jalan; cadangannya setRangeText. */
function replaceSelection(el, text) {
  el.focus();
  const done = text ? document.execCommand('insertText', false, text) : document.execCommand('delete');
  if (!done) {
    el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

function Highlight({ name, query }) {
  const at = query ? name.toLowerCase().indexOf(query.trim().toLowerCase()) : -1;
  if (at < 0 || !query.trim()) return name;
  const end = at + query.trim().length;
  return html`${name.slice(0, at)}<span class="mention-hit">${name.slice(at, end)}</span>${name.slice(end)}`;
}

/** Cermin isian: teks transparan, sebutan diberi blok. `probe`: posisi @ yang sedang diketik, untuk letak daftar. */
function Mirror({ text, mentions, refs, probe, probeRef, mirrorRef }) {
  const parts = [];
  let last = 0;
  const plain = (from, to) => {
    if (probe !== null && probe >= from && probe < to) {
      parts.push(text.slice(from, probe), html`<span class="caret-probe" ref=${probeRef}></span>`, text.slice(probe, to));
    } else parts.push(text.slice(from, to));
  };
  for (const mention of [...mentions].sort((a, b) => a.start - b.start)) {
    plain(last, mention.start);
    parts.push(html`<mark class=${refs.has(mention.id) ? '' : 'is-text-only'}>${text.slice(mention.start, mention.end)}</mark>`);
    last = mention.end;
  }
  plain(last, text.length + 1);
  return html`<div ref=${mirrorRef} class="textarea textarea-prompt mention-mirror" aria-hidden="true">${parts}${'\n'}</div>`;
}

export function MentionPrompt({ project, panel, id, limit }) {
  const state = useStore();
  const assets = projectAssets();
  const inputRef = useRef(null);
  const mirrorRef = useRef(null);
  const probeRef = useRef(null);
  const popRef = useRef(null);
  // `live` memegang isi terbaru di antara dua render (perintah edit memicu input secara sinkron).
  const live = useRef(null);
  if (!live.current) live.current = toDisplay(panel.prompt, assets);
  const [, setVersion] = useState(0);
  const sent = useRef(panel.prompt);
  const inserting = useRef(null);
  const dismissedAt = useRef(null);
  const [pop, setPop] = useState(null); // { start, query, active }
  const names = assets.map((asset) => `${asset.id}:${asset.name}`).join('|');
  const listId = `${id}-daftar`;

  const setLive = (next) => {
    live.current = next;
    setVersion((n) => n + 1);
  };

  // Prompt berubah dari luar (aset dilepas, aset dihapus, proyek dimuat ulang) atau nama aset berganti.
  useEffect(() => {
    const external = panel.prompt !== sent.current;
    if (!external && document.activeElement === inputRef.current) return;
    sent.current = panel.prompt;
    setLive(toDisplay(panel.prompt, projectAssets()));
  }, [panel.prompt, names]);

  const { text, mentions } = live.current;
  const stored = toStored(text, mentions);
  const model = modelForPanel(panel);
  const refs = panelMentions(project, panel, model);
  const inPanel = new Set(panel.assetIds || []);
  const full = inPanel.size >= PANEL_ASSETS_MAX;
  const enabled = (asset) => !full || inPanel.has(asset.id);
  const list = pop ? matchAssets(assets, pop.query, ASSET_KINDS) : [];

  const commit = (nextText, nextMentions) => {
    const nextStored = toStored(nextText, nextMentions);
    setLive({ text: nextText, mentions: nextMentions });
    if (nextStored === panel.prompt) return;
    sent.current = nextStored;
    panel.assetIds = syncAssetIds(panel.assetIds, panel.prompt, nextStored);
    editPanel(panel.id, { prompt: nextStored });
  };

  const updatePop = (value, caret, current) => {
    const query = mentionQuery(value, caret, current);
    if (!query || query.start === dismissedAt.current) {
      if (!query) dismissedAt.current = null;
      setPop(null);
      return;
    }
    const found = matchAssets(projectAssets(), query.query, ASSET_KINDS);
    // Teks berspasi tanpa aset yang cocok adalah kalimat biasa, bukan sebutan.
    if (!found.length && /\s/.test(query.query)) {
      setPop(null);
      return;
    }
    setPop((prev) => {
      const keep = prev && prev.start === query.start && found.some((asset) => asset.id === prev.active && enabled(asset));
      return { ...query, active: keep ? prev.active : found.find(enabled)?.id || null };
    });
  };

  const onInput = (event) => {
    const el = event.currentTarget;
    const before = live.current;
    let next = shiftMentions(before.mentions, before.text, el.value);
    if (inserting.current) {
      next = [...next, inserting.current];
      inserting.current = null;
    }
    if (toStored(el.value, next).length > limit) {
      // Batas berlaku untuk prompt tersimpan (token 18 karakter), jadi maxlength textarea tidak bisa dipakai.
      const caret = Math.max(0, el.selectionStart - (el.value.length - before.text.length));
      el.value = before.text;
      el.setSelectionRange(caret, caret);
      return;
    }
    commit(el.value, next);
    updatePop(el.value, el.selectionStart, next);
  };

  const choose = (asset) => {
    const el = inputRef.current;
    if (!el || !pop || !enabled(asset)) return;
    const label = `@${asset.name}`;
    const caret = el.selectionStart;
    const space = /\s/.test(el.value[caret] || '') ? '' : ' ';
    el.setSelectionRange(pop.start, caret);
    inserting.current = { start: pop.start, end: pop.start + label.length, id: asset.id };
    setPop(null);
    replaceSelection(el, label + space);
  };

  const remove = (mention) => {
    const el = inputRef.current;
    const asset = assets.find((item) => item.id === mention.id);
    const label = text.slice(mention.start, mention.end);
    el.setSelectionRange(mention.start, mention.end);
    replaceSelection(el, '');
    if (!asset || live.current.mentions.some((item) => item.id === mention.id)) return;
    notify('info', `Sebutan ${label} dihapus, ${asset.name} dilepas dari panel ini.`, {
      label: 'Urungkan',
      run: () => {
        const target = inputRef.current;
        if (!target) return;
        const at = Math.min(mention.start, target.value.length);
        target.focus();
        target.setSelectionRange(at, at);
        inserting.current = { start: at, end: at + label.length, id: mention.id };
        replaceSelection(target, label);
      },
    });
  };

  const onKeyDown = (event) => {
    if (event.isComposing) return;
    const el = event.currentTarget;
    if (pop) {
      const options = list.filter(enabled);
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && options.length) {
        event.preventDefault();
        const index = options.findIndex((asset) => asset.id === pop.active);
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const next = options[(index + step + options.length) % options.length];
        setPop({ ...pop, active: next.id });
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && pop.active) {
        event.preventDefault();
        choose(assets.find((asset) => asset.id === pop.active));
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        dismissedAt.current = pop.start;
        setPop(null);
        return;
      }
    }
    if (el.selectionStart !== el.selectionEnd) return;
    const caret = el.selectionStart;
    // Sebutan dihapus utuh, bukan per huruf, supaya tidak tersisa "@Kunci kro" yang bukan sebutan lagi.
    const hit =
      event.key === 'Backspace'
        ? mentions.find((mention) => mention.end === caret)
        : event.key === 'Delete'
          ? mentions.find((mention) => mention.start === caret)
          : null;
    if (hit) {
      event.preventDefault();
      remove(hit);
    }
  };

  const onCaret = (event) => {
    const el = event.currentTarget;
    if (event.type === 'keyup' && ['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab'].includes(event.key) && pop) return;
    updatePop(el.value, el.selectionStart, live.current.mentions);
  };

  // Daftar di layar lebar diletakkan di bawah @ yang sedang diketik; di HP selebar isian (CSS).
  useEffect(() => {
    const probe = probeRef.current;
    const popEl = popRef.current;
    if (!probe || !popEl || !pop) return;
    const field = popEl.parentElement;
    const x = Math.max(0, Math.min(probe.offsetLeft, field.clientWidth - popEl.offsetWidth));
    const lineHeight = parseFloat(getComputedStyle(mirrorRef.current).lineHeight) || 24;
    popEl.style.setProperty('--pop-x', `${x}px`);
    popEl.style.setProperty('--pop-y', `${probe.offsetTop + lineHeight + 4}px`);
  });

  const active = pop?.active ? `${listId}-${pop.active}` : undefined;

  const option = (asset) => {
    const already = inPanel.has(asset.id);
    const disabled = !enabled(asset);
    const ref = refState(asset, refContext(state, asset));
    const faces = faceImagesOf(asset).length;
    return html`
      <div
        key=${asset.id}
        id=${`${listId}-${asset.id}`}
        class="mention-opt"
        role="option"
        aria-selected=${pop.active === asset.id ? 'true' : 'false'}
        aria-disabled=${disabled ? 'true' : null}
        onMouseDown=${(event) => event.preventDefault()}
        onClick=${() => choose(asset)}
      >
        <${AssetThumb} asset=${asset} />
        <span class="panel-asset-text">
          <span class="panel-asset-name mention-name"><span><${Highlight} name=${asset.name} query=${pop.query} /></span></span>
          ${already ? html`<span class="meta">Sudah di panel ini</span>` : null}
          ${ref.tone === 'ready' ? null : html`<${RefLine} state=${ref} />`}
          ${faces && ref.tone === 'ready' ? html`<span class="meta numeric">Gambar utama dan ${faces} detail wajah ikut jadi acuan</span>` : null}
          ${disabled ? html`<span class="meta">Lepas satu aset dari panel dulu</span>` : null}
        </span>
      </div>
    `;
  };

  const popup = () => {
    const head = html`
      <div class="mention-query">
        <code>@${pop.query}</code>
        <span class="meta" role="status">
          ${!assets.length ? 'Proyek ini belum punya aset' : list.length ? `${list.length} aset cocok` : 'Tidak ada aset yang cocok'}
        </span>
      </div>
    `;
    if (!assets.length || !list.length) {
      return html`
        ${head}
        <div class="mention-empty">
          <p class="meta">
            ${assets.length
              ? `Tidak ada aset bernama "${pop.query}". Teks yang sudah diketik tetap jadi teks biasa.`
              : 'Sebutan @ memakai aset proyek. Buat karakter, prop, atau lokasi di tab Aset, lalu ketik @ lagi.'}
          </p>
          <a class="button" href=${projectHref('aset')} onMouseDown=${(event) => event.preventDefault()}>
            ${assets.length ? 'Tambah aset di tab Aset' : 'Buka tab Aset'}
          </a>
        </div>
      `;
    }
    return html`
      ${head}
      ${full
        ? html`<${RefLine}
            state=${{ tone: 'info', short: `Panel ini sudah memakai ${PANEL_ASSETS_MAX} aset, batas aplikasi. Aset yang sudah ada di panel tetap bisa disebut lagi.` }}
          />`
        : null}
      <div id=${listId} role="listbox" aria-label="Aset proyek" class="mention-groups">
        ${ASSET_KINDS.map(({ kind, label }) => {
          const items = list.filter((asset) => asset.kind === kind);
          if (!items.length) return null;
          return html`
            <div key=${kind} class="mention-group" role="group" aria-labelledby=${`${listId}-g-${kind}`}>
              <p id=${`${listId}-g-${kind}`} class="label-caps mention-group-head">${label}</p>
              ${items.map(option)}
            </div>
          `;
        })}
      </div>
      <p class="meta mention-foot"><span class="kbd">↑ ↓</span> pilih · <span class="kbd">Enter</span> sisipkan · <span class="kbd">Esc</span> tutup, teks tetap</p>
    `;
  };

  return html`
    <div class="field">
      <div class="field-head">
        <label class="field-label" for=${id}>Prompt visual</label>
        <span class=${stored.length > limit ? 'field-hint numeric status-error' : 'field-hint numeric'}>${stored.length} / ${limit}</span>
      </div>
      <div class="mention-field">
        <${Mirror} text=${text} mentions=${mentions} refs=${refs} probe=${pop ? pop.start : null} probeRef=${probeRef} mirrorRef=${mirrorRef} />
        <textarea
          ref=${inputRef}
          id=${id}
          class="textarea textarea-prompt mention-input"
          rows="7"
          value=${text}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded=${pop ? 'true' : 'false'}
          aria-controls=${listId}
          aria-activedescendant=${active}
          aria-describedby=${`${id}-hint`}
          onInput=${onInput}
          onKeyDown=${onKeyDown}
          onKeyUp=${onCaret}
          onClick=${onCaret}
          onBlur=${() => setPop(null)}
        ></textarea>
        <div ref=${popRef} class="mention-pop" hidden=${!pop}>${pop ? popup() : null}</div>
      </div>
      <span id=${`${id}-hint`} class="field-hint">
        Ketik @ untuk menyebut aset. Aset yang disebut otomatis jadi acuan panel ini; hapus sebutannya untuk melepas.
        Deskripsi aset dan gaya visual ditambahkan otomatis di belakang prompt ini.
      </span>
    </div>
  `;
}
