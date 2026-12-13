import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronsUpDown, FolderKanban, Plus, Search } from 'lucide-react';
import type { Project } from '../shared/types.ts';

const SEARCH_THRESHOLD = 6;

function ProjectTile({ project, size = 'md' }: { project: Project | null; size?: 'sm' | 'md' }) {
  const dims = size === 'md' ? 'h-8 w-8 text-[11px]' : 'h-6 w-6 text-[10px]';
  return (
    <span
      aria-hidden="true"
      className={`${dims} inline-flex shrink-0 items-center justify-center rounded-md bg-slate-900 font-mono font-semibold tracking-tight text-white dark:bg-slate-100 dark:text-slate-900`}
    >
      {project ? project.key.slice(0, 2) : '?'}
    </span>
  );
}

export function ProjectSwitcher({
  projects,
  currentProject,
  onSelect,
  onCreate,
  onManage,
}: {
  projects: Project[];
  currentProject: Project | null;
  onSelect: (projectId: string) => void;
  onCreate: () => void;
  onManage: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const showSearch = projects.length > SEARCH_THRESHOLD;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.key.toLowerCase().includes(q) || p.name.toLowerCase().includes(q));
  }, [projects, query]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const current = projects.findIndex((p) => p.id === currentProject?.id);
    setActiveIndex(current >= 0 ? current : 0);
    requestAnimationFrame(() => (showSearch ? searchRef.current : listRef.current)?.focus());
    // Runs only when the popover opens.
  }, [open]);

  useEffect(() => {
    if (activeIndex >= filtered.length) setActiveIndex(Math.max(0, filtered.length - 1));
  }, [filtered.length, activeIndex]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  function close(refocus = true) {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }

  function choose(project: Project) {
    onSelect(project.id);
    close();
  }

  function onListKeyDown(e: React.KeyboardEvent) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActiveIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
        break;
      case 'Home':
        if (e.currentTarget === searchRef.current) return;
        e.preventDefault();
        setActiveIndex(0);
        break;
      case 'End':
        if (e.currentTarget === searchRef.current) return;
        e.preventDefault();
        setActiveIndex(Math.max(0, filtered.length - 1));
        break;
      case 'Enter': {
        e.preventDefault();
        const project = filtered[activeIndex];
        if (project) choose(project);
        break;
      }
      case 'Escape':
        e.preventDefault();
        close();
        break;
      case 'Tab':
        close(false);
        break;
    }
  }

  const activeOptionId = filtered[activeIndex] ? `${listId}-${filtered[activeIndex].id}` : undefined;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={currentProject ? `Project: ${currentProject.name}. Switch project` : 'Choose a project'}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={`group flex w-full items-center gap-2.5 rounded-lg border px-2 py-1.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
          open
            ? 'border-slate-300 bg-slate-50 dark:border-slate-600 dark:bg-slate-800'
            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800'
        }`}
      >
        <ProjectTile project={currentProject} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            {currentProject?.name ?? 'No project'}
          </span>
          <span className="block truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {currentProject ? currentProject.key : 'Create one to start'}
          </span>
        </span>
        <ChevronsUpDown
          className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300"
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg shadow-slate-900/10 dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/40">
          {showSearch && (
            <div className="flex items-center gap-2 border-b border-slate-200 px-2.5 py-2 dark:border-slate-800">
              <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={onListKeyDown}
                placeholder="Find a project…"
                aria-label="Find a project"
                aria-controls={listId}
                aria-activedescendant={activeOptionId}
                className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
              />
            </div>
          )}

          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-label="Projects"
            aria-activedescendant={activeOptionId}
            onKeyDown={onListKeyDown}
            className="max-h-72 overflow-y-auto p-1 focus:outline-none"
          >
            {filtered.length === 0 && (
              <li className="px-2.5 py-3 text-center text-xs text-slate-500 dark:text-slate-400">
                {projects.length === 0 ? 'No projects yet' : 'No matching projects'}
              </li>
            )}
            {filtered.map((project, index) => {
              const selected = project.id === currentProject?.id;
              const active = index === activeIndex;
              return (
                <li
                  key={project.id}
                  id={`${listId}-${project.id}`}
                  data-index={index}
                  role="option"
                  aria-selected={selected}
                  onPointerMove={() => setActiveIndex(index)}
                  onClick={() => choose(project)}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 ${
                    active ? 'bg-slate-100 dark:bg-slate-800' : ''
                  }`}
                >
                  <ProjectTile project={project} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-slate-800 dark:text-slate-200">{project.name}</span>
                    <span className="block truncate font-mono text-[10px] leading-tight text-slate-500 dark:text-slate-400">
                      {project.key}
                    </span>
                  </span>
                  <Check
                    className={`h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400 ${selected ? '' : 'invisible'}`}
                    aria-hidden="true"
                  />
                </li>
              );
            })}
          </ul>

          <div className="border-t border-slate-200 p-1 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                close(false);
                onCreate();
              }}
              className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Plus className="h-4 w-4 text-slate-500" aria-hidden="true" />
              New project
            </button>
            <button
              type="button"
              onClick={() => {
                close(false);
                onManage();
              }}
              className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <FolderKanban className="h-4 w-4 text-slate-500" aria-hidden="true" />
              Manage projects
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
