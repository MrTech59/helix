import { useState } from "react";
import type { Project } from "../types";

interface ProjectSidebarProps {
  projects: Project[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCreate: (name: string, description: string, workingDir: string) => void;
  onOpenAgents: () => void;
  onOpenBackends: () => void;
  activeBackendLabel: string;
}

export default function ProjectSidebar({
  projects,
  selectedId,
  onSelect,
  onCreate,
  onOpenAgents,
  onOpenBackends,
  activeBackendLabel,
}: ProjectSidebarProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [workingDir, setWorkingDir] = useState("");

  const submit = () => {
    if (!name.trim()) return;
    onCreate(name.trim(), description.trim(), workingDir.trim());
    setName("");
    setDescription("");
    setWorkingDir("");
    setIsCreating(false);
  };

  return (
    <aside className="w-64 h-full border-r border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 flex flex-col">
      <div className="p-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
        <h2 className="font-semibold text-lg">Helix</h2>
        <button
          onClick={() => setIsCreating(true)}
          className="text-sm px-3 py-1 rounded bg-blue-600 text-white hover:bg-blue-700"
        >
          + Project
        </button>
      </div>

      {isCreating && (
        <div className="p-4 border-b border-neutral-200 dark:border-neutral-800 space-y-2">
          <input
            className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
            placeholder="Project name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <input
            className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
            placeholder="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <input
            className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 font-mono text-xs"
            placeholder="Working directory (optional)"
            value={workingDir}
            onChange={(e) => setWorkingDir(e.target.value)}
          />
          <div className="flex gap-2">
            <button
              onClick={submit}
              className="flex-1 px-3 py-1 rounded bg-green-600 text-white hover:bg-green-700"
            >
              Create
            </button>
            <button
              onClick={() => setIsCreating(false)}
              className="flex-1 px-3 py-1 rounded bg-neutral-300 dark:bg-neutral-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-auto">
        {projects.length === 0 && (
          <p className="p-4 text-sm text-neutral-500">No projects yet.</p>
        )}
        {projects.map((project) => (
          <button
            key={project.id}
            onClick={() => onSelect(project.id)}
            className={`w-full text-left p-4 border-b border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 ${
              selectedId === project.id
                ? "bg-blue-50 dark:bg-blue-950 border-l-4 border-l-blue-600"
                : "border-l-4 border-l-transparent"
            }`}
          >
            <div className="font-medium truncate">{project.name}</div>
            {project.description && (
              <div className="text-xs text-neutral-500 truncate">
                {project.description}
              </div>
            )}
          </button>
        ))}
      </div>

      <div className="p-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
        <button
          onClick={onOpenBackends}
          className="w-full px-3 py-2 text-sm rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-between"
        >
          <span className="text-neutral-500 text-xs">Server:</span>
          <span className="font-medium truncate ml-2">{activeBackendLabel}</span>
        </button>
        <button
          onClick={onOpenAgents}
          className="w-full px-3 py-2 text-sm rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
        >
          ACP Agents
        </button>
      </div>
    </aside>
  );
}
