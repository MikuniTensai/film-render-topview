import { html } from '/vendor/preact-htm.js';
import { deleteProject, imageUrl, loadProjects, openDialog, projectHref, useStore } from './store.js';
import { formatTime, pad2 } from './ui.js';
import { NewProjectSurvey } from './survey-view.js';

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
      <${NewProjectSurvey} templates=${templates} first=${!list.length} />
    </div>
  `;
}
