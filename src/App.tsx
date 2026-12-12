import { useEffect, useState } from "react";
import { createProject, getSession, listProjects } from "./api";
import type { Project, Session } from "./types";
import AgentConnectionPanel from "./components/AgentConnectionPanel";
import ProjectDetail from "./components/ProjectDetail";
import ProjectSidebar from "./components/ProjectSidebar";
import SessionView from "./components/SessionView";

function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );
  const [showAgents, setShowAgents] = useState(false);

  useEffect(() => {
    loadProjects();
  }, []);

  const loadProjects = async () => {
    const data = await listProjects();
    setProjects(data);
  };

  const handleCreateProject = async (
    name: string,
    description: string,
    workingDir: string,
  ) => {
    const project = await createProject(name, description, "", workingDir);
    await loadProjects();
    setSelectedProjectId(project.id);
    setSelectedSessionId(null);
  };

  const handleProjectUpdated = (updated: Project) => {
    setProjects((prev) =>
      prev.map((p) => (p.id === updated.id ? updated : p)),
    );
  };

  const handleProjectDeleted = (id: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (selectedProjectId === id) {
      setSelectedProjectId(null);
      setSelectedSessionId(null);
    }
  };

  const selectedProject = projects.find((p) => p.id === selectedProjectId);

  if (selectedSessionId) {
    return (
      <SessionViewLoader
        id={selectedSessionId}
        onBack={() => setSelectedSessionId(null)}
      />
    );
  }

  return (
    <div className="flex h-screen w-screen bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100">
      <ProjectSidebar
        projects={projects}
        selectedId={selectedProjectId}
        onSelect={(id) => {
          setSelectedProjectId(id);
          setSelectedSessionId(null);
        }}
        onCreate={handleCreateProject}
        onOpenAgents={() => setShowAgents(true)}
      />

      {selectedProject ? (
        <ProjectDetail
          project={selectedProject}
          onProjectUpdated={handleProjectUpdated}
          onProjectDeleted={handleProjectDeleted}
          onSessionSelected={(id) => setSelectedSessionId(id)}
        />
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center p-8">
          <h1 className="text-4xl font-bold mb-2">Helix</h1>
          <p className="text-lg text-neutral-500 mb-8 text-center max-w-md">
            Create a project to start chatting with an ACP agent. Add skills and
            instructions to shape every session.
          </p>
          <button
            onClick={() => setShowAgents(true)}
            className="px-4 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            Configure ACP agents
          </button>
        </div>
      )}

      {showAgents && (
        <AgentConnectionPanel onClose={() => setShowAgents(false)} />
      )}
    </div>
  );
}

function SessionViewLoader({
  id,
  onBack,
}: {
  id: string;
  onBack: () => void;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSession(id)
      .then(setSession)
      .catch((err) => setError(String(err)));
  }, [id]);

  if (error) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8">
        <p className="text-red-600 mb-4">Error loading session: {error}</p>
        <button
          onClick={onBack}
          className="px-4 py-2 rounded bg-neutral-200 dark:bg-neutral-800"
        >
          Back
        </button>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex-1 flex items-center justify-center">
        Loading session…
      </div>
    );
  }

  return <SessionView session={session} onBack={onBack} />;
}

export default App;
