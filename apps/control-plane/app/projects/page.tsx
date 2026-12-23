// app/projects/page.tsx
import { controlPlaneService } from '../../src/application/runtime';
import { requirePageSession } from '../../src/auth/page-session';
import { EmptyState } from '../../src/ui/components';
import { AddProjectLink } from '../../src/ui/add-project-link';
import { PageToolbar } from '../../src/ui/page-toolbar';
import { ProjectsTable } from '../../src/ui/projects-table';
import { loadUserTimeZone } from '../../src/ui/user-time-zone';

export const dynamic = 'force-dynamic';

export default async function ProjectsPage() {
  const session = await requirePageSession();
  const [projects, timeZone] = await Promise.all([
    controlPlaneService().listProjects(),
    loadUserTimeZone(session.login),
  ]);
  const projectCount = projects.length;
  const projectCountLabel =
    projectCount === 1 ? '1 project' : `${projectCount} projects`;

  return (
    <div className="page-stack">
      <PageToolbar
        action={
          <div className="project-toolbar-actions">
            <span className="project-count">{projectCountLabel}</span>
            <AddProjectLink />
          </div>
        }
        description="Manage your projects and track their progress."
        title="Projects"
        titleId="projects-title"
      />
      {projects.length === 0 ? (
        <EmptyState title="No projects yet">
          Start from scratch or import an existing Git repository.
        </EmptyState>
      ) : (
        <ProjectsTable projects={projects} timeZone={timeZone} />
      )}
    </div>
  );
}
