import { useMemo } from 'react';
import { ArrowRight, FolderKanban, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Project, Sprint, Task, VelocitySnapshot } from '../shared/types.ts';
import { isDelivered } from '../shared/workflow.ts';

interface ProjectsViewProps {
  projects: Project[];
  sprints: Sprint[];
  tasks: Task[];
  velocityByProject: Record<string, VelocitySnapshot>;
  selectedProjectId: string | null;
  onOpenProject: (projectId: string) => void;
  onCreateProject: () => void;
  onEditProject: (project: Project) => void;
  onDeleteProject: (project: Project) => void;
}

export function ProjectsView({
  projects,
  sprints,
  tasks,
  velocityByProject,
  selectedProjectId,
  onOpenProject,
  onCreateProject,
  onEditProject,
  onDeleteProject,
}: ProjectsViewProps) {
  const stats = useMemo(() => {
    const byProject = new Map<string, { open: number; done: number; queued: number; activeSprint: Sprint | null; sprintCount: number }>();
    for (const project of projects) {
      const projectSprints = sprints.filter((s) => s.projectId === project.id);
      const projectTasks = tasks.filter((t) => t.projectId === project.id && t.type !== 'epic');
      byProject.set(project.id, {
        open: projectTasks.filter((t) => !isDelivered(t.status)).length,
        done: projectTasks.filter((t) => isDelivered(t.status)).length,
        queued: projectTasks.filter((t) => t.pipelineState === 'queued' && !isDelivered(t.status)).length,
        activeSprint: projectSprints.find((s) => s.status === 'active') ?? null,
        sprintCount: projectSprints.length,
      });
    }
    return byProject;
  }, [projects, sprints, tasks]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Projects</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Each project has its own backlog, sprints, issue keys and velocity. Team members and agent API tokens are shared.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateProject}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          New Project
        </button>
      </div>

      {projects.length === 0 ? (
        <div className="flex flex-col items-center rounded-lg border border-dashed border-slate-300 bg-white px-6 py-16 text-center dark:border-slate-700 dark:bg-slate-900">
          <FolderKanban className="h-8 w-8 text-slate-400" aria-hidden="true" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">No projects yet</h2>
          <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
            Create a project to start a backlog, plan sprints and queue work for agent CLIs.
          </p>
          <button
            type="button"
            onClick={onCreateProject}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Create Project
          </button>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((project) => {
            const s = stats.get(project.id);
            const velocity = velocityByProject[project.id];
            const selected = project.id === selectedProjectId;
            return (
              <li
                key={project.id}
                className={`flex flex-col rounded-lg border bg-white p-5 dark:bg-slate-900 ${
                  selected ? 'border-blue-500 ring-1 ring-blue-500' : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {project.key}
                    </span>
                    <h2 className="mt-2 truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                      {project.name}
                    </h2>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      onClick={() => onEditProject(project)}
                      aria-label={`Edit ${project.name}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProject(project)}
                      aria-label={`Delete ${project.name}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-xs text-slate-500 dark:text-slate-400">
                  {project.description || 'No description.'}
                </p>

                <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Open</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {s?.open ?? 0}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Queued</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {s?.queued ?? 0}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Avg velocity</dt>
                    <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {velocity?.averageVelocity ?? 0} pts
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {s?.activeSprint ? `Active: ${s.activeSprint.name}` : `${s?.sprintCount ?? 0} sprints, none active`}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenProject(project.id)}
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
                  >
                    Open board
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
