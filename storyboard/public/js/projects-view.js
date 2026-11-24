import { html, useState } from '/vendor/preact-htm.js';
import { attempt, createProject, deleteProject, imageUrl, loadProjects, openDialog, projectHref, useStore } from './store.js';
import { formatTime, pad2 } from './ui.js';

function projectFacts(project) {
  const parts = [`${project.sceneCount} scene`, `${project.panelCount} panel`, `${project.imageCount} gambar`];
  if (project.busyCount) parts.push(`${project.busyCount} sedang dibuat`);
  return parts.join(', ');
}

function ProjectRow({ project, index }) {
  const askDelete = () =>
    openDialog({
      type: 'confirm',
      title: `Hapus proyek "${project.title}"?`,
      body: `Proyek hilang dari daftar ini beserta ${project.sceneCount} scene dan ${project.imageCount} gambarnya. Foldernya dipindah ke data/trash-projects, jadi masih bisa dikembalikan secara manual. Canvas di Topview tidak ikut dihapus.`,
      confirmLabel: 'Hapus proyek',
      onConfirm: () => deleteProject(project.id),
    });

  return html`
    <li class="project-row">
      <a class="project-open" href=${projectHref('scene', project.id)}>
        <span class="project-cover">
          ${project.coverFile
            ? html`<img src=${imageUrl({ file: project.coverFile }, project.id)} alt="" loading="lazy" />`
            : html`<span class="slate">Belum ada gambar</span>`}
        </span>
        <span class="project-text">
          <span class="slate numeric">Proyek ${pad2(index + 1)}</span>
          <span class="project-title">${project.title}</span>
          <span class="meta numeric">${projectFacts(project)}</span>
          <span class="meta numeric">Diubah ${formatTime(project.updatedAt)}</span>
        </span>
      </a>
      <button type="button" class="button button-danger" disabled=${project.busyCount > 0} onClick=${askDelete}>
        Hapus
      </button>
    </li>
  `;
}

function NewProjectForm({ templates, first }) {
  const [title, setTitle] = useState('');
  const [template, setTemplate] = useState('kosong');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    const projectId = await attempt(() => createProject(title.trim(), template));
    setBusy(false);
    // Proyek baru langsung dibuka.
    if (projectId) window.location.hash = projectHref('scene', projectId);
  };

  return html`
    <form class="settings-section" onSubmit=${submit} aria-labelledby="new-project-title">
      <h2 id="new-project-title" class="section-title">${first ? 'Buat proyek pertama' : 'Proyek baru'}</h2>
      <div class="field-grid">
        <label class="field">
          <span class="field-label">Nama proyek</span>
          <input
            class="input"
            type="text"
            maxlength="120"
            required
            value=${title}
            onInput=${(event) => setTitle(event.target.value)}
          />
        </label>
        <label class="field">
          <span class="field-label">Isi awal</span>
          <select class="select" value=${template} onChange=${(event) => setTemplate(event.target.value)}>
            ${templates.map((item) => html`<option key=${item.id} value=${item.id}>${item.label}</option>`)}
          </select>
        </label>
      </div>
      <div class="button-row">
        <button type="submit" class="button" disabled=${busy || !title.trim()}>
          ${busy ? 'Membuat…' : 'Buat dan buka proyek'}
        </button>
      </div>
    </form>
  `;
}

export function ProjectsView() {
  const { projects } = useStore();

  if (projects.status === 'loading') {
    return html`
      <div class="projects">
        <section class="island"><p class="meta" role="status">Memuat daftar proyek…</p></section>
      </div>
    `;
  }
  if (projects.status === 'error') {
    return html`
      <div class="projects">
        <div class="message message-error" role="alert">
          <p class="message-title">Daftar proyek tidak bisa dimuat.</p>
          <p>${projects.error}</p>
          <div class="button-row job-actions">
            <button type="button" class="button" onClick=${() => loadProjects()}>Coba muat lagi</button>
          </div>
        </div>
      </div>
    `;
  }

  const { list, templates } = projects;
  return html`
    <div class="projects">
      <section class="settings-section" aria-labelledby="projects-title">
        <h1 id="projects-title" class="page-title">Proyek</h1>
        <p class="meta numeric">
          ${list.length
            ? `${list.length} proyek, yang terakhir diubah di atas. Pilih satu untuk dibuka.`
            : 'Tiap proyek punya scene, gambar, canvas Topview, dan pengaturannya sendiri.'}
        </p>
        ${list.length
          ? html`
              <ol class="project-list">
                ${list.map((project, index) => html`<${ProjectRow} key=${project.id} project=${project} index=${index} />`)}
              </ol>
            `
          : html`
              <div class="empty">
                <p class="prose">Belum ada proyek di komputer ini. Isi nama di bawah untuk membuat yang pertama.</p>
              </div>
            `}
      </section>
      <${NewProjectForm} templates=${templates} first=${!list.length} />
    </div>
  `;
}
