import { useEffect, useState } from "react";
import { createProject, getSession, listProjects } from "./api";
import {
  getActiveBackendId,
  getActiveRemoteBackend,
  isTauriEnv,
  pairRemoteBackend,
} from "./backend";
import type { Project, Session } from "./types";
import AgentConnectionPanel from "./components/AgentConnectionPanel";
import BackendSwitcherPanel from "./components/BackendSwitcherPanel";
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
  const [showBackends, setShowBackends] = useState(false);
  const [activeBackendId, setActiveBackendState] = useState<string>(() =>
    getActiveBackendId(),
  );

  // Web pairing state when running in a browser with no paired remote backend
  const [pairCode, setPairCode] = useState("");
  const [pairDeviceName, setPairDeviceName] = useState("Mobile / Web Browser");
  const [pairError, setPairError] = useState<string | null>(null);
  const [isPairing, setIsPairing] = useState(false);

  const needsWebPairing = !isTauriEnv() && !getActiveRemoteBackend();

  useEffect(() => {
    if (!needsWebPairing) {
      loadProjects();
    } else {
      setProjects([]);
    }
  }, [activeBackendId, needsWebPairing]);

  const loadProjects = async () => {
    try {
      const data = await listProjects();
      setProjects(data);
    } catch (err) {
      console.error("Failed to load projects:", err);
      setProjects([]);
    }
  };

  const handleWebPair = async (e: React.FormEvent) => {
    e.preventDefault();
    setPairError(null);
    if (!pairCode.trim()) {
      setPairError("Pairing code is required.");
      return;
    }
    setIsPairing(true);
    try {
      await pairRemoteBackend(
        window.location.origin,
        pairCode,
        pairDeviceName,
      );
      setPairCode("");
      setActiveBackendState(getActiveBackendId());
    } catch (err) {
      setPairError(String(err));
    } finally {
      setIsPairing(false);
    }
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
  const activeRemote = getActiveRemoteBackend();
  const activeBackendLabel = activeRemote ? activeRemote.name : "Local";

  if (needsWebPairing) {
    return (
      <div className="min-h-screen w-screen flex items-center justify-center bg-neutral-50 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 p-4">
        <form
          onSubmit={handleWebPair}
          className="w-full max-w-md bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-lg p-6 space-y-4"
        >
          <h1 className="text-2xl font-bold">Pair with Helix Server</h1>
          <p className="text-sm text-neutral-500">
            Enter the one-time pairing code printed by{" "}
            <code className="font-mono">helix-server</code> to lock this
            browser to a device token.
          </p>
          {pairError && (
            <div className="p-2.5 text-sm rounded bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-100">
              {pairError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">
              Pairing code
            </label>
            <input
              className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 font-mono uppercase"
              placeholder="XXXX-XXXX"
              value={pairCode}
              onChange={(e) => setPairCode(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Device name
            </label>
            <input
              className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
              value={pairDeviceName}
              onChange={(e) => setPairDeviceName(e.target.value)}
            />
          </div>
          <button
            type="submit"
            disabled={isPairing}
            className="w-full py-2 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {isPairing ? "Pairing…" : "Pair This Device"}
          </button>
        </form>
      </div>
    );
  }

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
        onOpenBackends={() => setShowBackends(true)}
        activeBackendLabel={activeBackendLabel}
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

      {showBackends && (
        <BackendSwitcherPanel
          onClose={() => setShowBackends(false)}
          onBackendChanged={() => {
            setSelectedProjectId(null);
            setSelectedSessionId(null);
            setActiveBackendState(getActiveBackendId());
          }}
        />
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
