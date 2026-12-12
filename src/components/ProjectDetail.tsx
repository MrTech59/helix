import { useEffect, useState } from "react";
import type { Project, Session, Skill } from "../types";
import {
  createSession,
  createSkill,
  deleteProject,
  deleteSession,
  deleteSkill,
  listSessionsForProject,
  listSkillsForProject,
  updateProject,
  updateSkill,
} from "../api";

interface ProjectDetailProps {
  project: Project;
  onProjectUpdated: (p: Project) => void;
  onProjectDeleted: (id: string) => void;
  onSessionSelected: (id: string) => void;
}

export default function ProjectDetail({
  project,
  onProjectUpdated,
  onProjectDeleted,
  onSessionSelected,
}: ProjectDetailProps) {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [instructions, setInstructions] = useState(project.instructions);
  const [workingDir, setWorkingDir] = useState(project.working_dir);
  const [isEditingProject, setIsEditingProject] = useState(false);
  const [projectError, setProjectError] = useState<string | null>(null);

  // Skill form
  const [skillName, setSkillName] = useState("");
  const [skillContent, setSkillContent] = useState("");
  const [editingSkill, setEditingSkill] = useState<Skill | null>(null);

  useEffect(() => {
    setName(project.name);
    setDescription(project.description);
    setInstructions(project.instructions);
    setWorkingDir(project.working_dir);
    setIsEditingProject(false);
    setProjectError(null);
    loadSkills();
    loadSessions();
  }, [project.id]);

  const loadSkills = async () => {
    const data = await listSkillsForProject(project.id);
    setSkills(data);
  };

  const loadSessions = async () => {
    const data = await listSessionsForProject(project.id);
    setSessions(data);
  };

  const saveProject = async () => {
    if (!name.trim()) {
      setProjectError("Project name cannot be empty.");
      return;
    }
    setProjectError(null);
    try {
      const updated = await updateProject(
        project.id,
        name.trim(),
        description.trim(),
        instructions,
        workingDir.trim(),
      );
      onProjectUpdated(updated);
      setIsEditingProject(false);
    } catch (err) {
      setProjectError(String(err));
    }
  };

  const cancelEditProject = () => {
    setName(project.name);
    setDescription(project.description);
    setInstructions(project.instructions);
    setWorkingDir(project.working_dir);
    setProjectError(null);
    setIsEditingProject(false);
  };

  const saveSkill = async () => {
    if (!skillName.trim() || !skillContent.trim()) return;
    if (editingSkill) {
      await updateSkill(editingSkill.id, skillName, skillContent);
    } else {
      await createSkill(project.id, skillName, skillContent);
    }
    setSkillName("");
    setSkillContent("");
    setEditingSkill(null);
    await loadSkills();
  };

  const removeSkill = async (id: string) => {
    await deleteSkill(id);
    await loadSkills();
  };

  const startNewSession = async () => {
    try {
      const session = await createSession(project.id, "New chat");
      await loadSessions();
      onSessionSelected(session.id);
    } catch (err) {
      console.error("Failed to create session:", err);
      alert("Failed to create session: " + String(err));
    }
  };

  const removeSession = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    await deleteSession(id);
    await loadSessions();
  };

  const removeProject = async () => {
    if (!confirm("Delete this project and all its sessions?")) return;
    await deleteProject(project.id);
    onProjectDeleted(project.id);
  };

  return (
    <div className="flex-1 h-full overflow-auto p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        {isEditingProject ? (
          <div className="p-4 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Edit project</h2>
            </div>
            {projectError && (
              <div className="p-2 text-sm rounded bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-100">
                {projectError}
              </div>
            )}
            <div>
              <label className="block text-sm font-medium mb-1">
                Project name
              </label>
              <input
                className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Project name"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                Description
              </label>
              <input
                className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Project description"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                Working directory
              </label>
              <input
                className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 font-mono text-sm"
                value={workingDir}
                onChange={(e) => setWorkingDir(e.target.value)}
                placeholder="C:\path\to\workspace"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                Instructions
              </label>
              <textarea
                className="w-full h-32 px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Instructions applied to every chat in this project..."
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={saveProject}
                className="px-4 py-1.5 rounded bg-blue-600 text-white hover:bg-blue-700"
              >
                Save
              </button>
              <button
                onClick={cancelEditProject}
                className="px-4 py-1.5 rounded bg-neutral-300 dark:bg-neutral-700"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 space-y-1">
                <h1 className="text-2xl font-bold">{project.name}</h1>
                {project.description && (
                  <p className="text-sm text-neutral-500">
                    {project.description}
                  </p>
                )}
                <p className="text-xs text-neutral-500">
                  Working directory:{" "}
                  {project.working_dir ? (
                    <span className="font-mono text-neutral-700 dark:text-neutral-300">
                      {project.working_dir}
                    </span>
                  ) : (
                    <span>Not set (defaults to app directory)</span>
                  )}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setIsEditingProject(true)}
                  className="px-3 py-1 text-sm rounded border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  Edit
                </button>
                <button
                  onClick={removeProject}
                  className="px-3 py-1 text-sm rounded bg-red-100 text-red-700 hover:bg-red-200 dark:bg-red-900 dark:text-red-100"
                >
                  Delete
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-sm font-medium">
                  Instructions
                </label>
                <button
                  onClick={() => setIsEditingProject(true)}
                  className="text-xs text-blue-600 hover:underline"
                >
                  Edit
                </button>
              </div>
              <div className="p-3 rounded border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 text-sm whitespace-pre-wrap">
                {project.instructions ? (
                  project.instructions
                ) : (
                  <span className="text-neutral-500">No instructions set.</span>
                )}
              </div>
            </div>
          </>
        )}

        <div>
          <h3 className="font-semibold mb-2">Skills</h3>
          <div className="space-y-2 mb-4">
            {skills.map((skill) => (
              <div
                key={skill.id}
                className="p-3 rounded border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium">{skill.name}</span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        setEditingSkill(skill);
                        setSkillName(skill.name);
                        setSkillContent(skill.content);
                      }}
                      className="text-xs text-blue-600 hover:underline"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => removeSkill(skill.id)}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap">
                  {skill.content}
                </p>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <input
              className="w-full px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
              placeholder={editingSkill ? "Edit skill name" : "New skill name"}
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
            />
            <textarea
              className="w-full h-24 px-3 py-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800"
              placeholder="Skill content / prompt fragment"
              value={skillContent}
              onChange={(e) => setSkillContent(e.target.value)}
            />
            <div className="flex gap-2">
              <button
                onClick={saveSkill}
                className="px-3 py-1 rounded bg-blue-600 text-white hover:bg-blue-700"
              >
                {editingSkill ? "Update skill" : "Add skill"}
              </button>
              {editingSkill && (
                <button
                  onClick={() => {
                    setEditingSkill(null);
                    setSkillName("");
                    setSkillContent("");
                  }}
                  className="px-3 py-1 rounded bg-neutral-300 dark:bg-neutral-700"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-semibold">Sessions</h3>
            <button
              onClick={startNewSession}
              className="px-3 py-1 rounded bg-green-600 text-white hover:bg-green-700"
            >
              + New chat
            </button>
          </div>
          {sessions.length === 0 && (
            <p className="text-sm text-neutral-500">No chats yet.</p>
          )}
          <div className="space-y-2">
            {sessions.map((session) => (
              <button
                key={session.id}
                onClick={() => onSessionSelected(session.id)}
                className="w-full flex items-center justify-between p-3 rounded border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-neutral-50 dark:hover:bg-neutral-800"
              >
                <span className="font-medium">{session.title}</span>
                <div className="flex items-center gap-3">
                  {session.agent_connection_id && (
                    <span className="text-xs px-2 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-100">
                      ACP
                    </span>
                  )}
                  <button
                    onClick={(e) => removeSession(e, session.id)}
                    className="text-xs text-red-600 hover:underline"
                  >
                    Delete
                  </button>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
