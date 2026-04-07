import { useState } from "react";
import type { Project } from "../api";

type Props = {
  projects: Project[];
  selectedProjectId: number | null;
  onSelectProject: (projectId: number) => void;
  onCreateProject: (name: string) => Promise<void>;
  onDeleteProject: (projectId: number) => Promise<void>;
};

const BLUE = "#2b67f9";
const RED = "#f33844";

export default function ProjectPanel({
  projects,
  selectedProjectId,
  onSelectProject,
  onCreateProject,
  onDeleteProject
}: Props) {
  const [newProjectName, setNewProjectName] = useState("");
  const [loading, setLoading] = useState(false);
  const [deletingProjectId, setDeletingProjectId] = useState<number | null>(null);

  async function handleCreate() {
    const trimmed = newProjectName.trim();
    if (!trimmed) return;

    try {
      setLoading(true);
      await onCreateProject(trimmed);
      setNewProjectName("");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(project: Project) {
    const confirmed = window.confirm(`Usunac projekt "${project.name}"?`);
    if (!confirmed) return;

    try {
      setDeletingProjectId(project.id);
      await onDeleteProject(project.id);
    } finally {
      setDeletingProjectId(null);
    }
  }

  return (
    <div style={panelStyle}>
      <h2 style={titleStyle}>Projekty</h2>

      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <input
          value={newProjectName}
          onChange={(e) => setNewProjectName(e.target.value)}
          placeholder="Nazwa projektu"
          style={inputStyle}
        />
        <button onClick={handleCreate} disabled={loading} style={buttonStyle}>
          {loading ? "Tworzenie..." : "Dodaj"}
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {projects.map((project) => {
          const isActive = selectedProjectId === project.id;

          return (
            <div
              key={project.id}
              style={{
                ...projectButtonStyle,
                backgroundColor: isActive ? "rgba(43, 103, 249, 0.3)" : "#fdfcf9",
                border: isActive ? `1px solid ${BLUE}` : "1px solid #e6dccd",
                color: isActive ? "#173b96" : "#374151"
              }}
            >
              <button onClick={() => onSelectProject(project.id)} style={projectSelectButtonStyle}>
                {project.name}
              </button>

              <button
                onClick={() => handleDelete(project)}
                disabled={deletingProjectId === project.id}
                aria-label={`Usun projekt ${project.name}`}
                title="Usun projekt"
                style={deleteButtonStyle}
              >
                {deletingProjectId === project.id ? "..." : "x"}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const panelStyle = {
  background: "white",
  border: "1px solid #e8e1d6",
  borderRadius: 18,
  padding: 18,
  boxShadow: "0 10px 30px rgba(77, 63, 44, 0.05)"
};

const titleStyle = {
  marginTop: 0,
  marginBottom: 14,
  color: "#1f2937"
};

const inputStyle = {
  flex: 1,
  padding: "10px 12px",
  borderRadius: 10,
  border: "1px solid #ddd3c4",
  background: "#fdfcf9",
  color: "#1f2937"
};

const buttonStyle = {
  padding: "10px 14px",
  borderRadius: 10,
  border: "none",
  background: BLUE,
  color: "white",
  cursor: "pointer"
};

const projectButtonStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  borderRadius: 10,
  overflow: "hidden"
};

const projectSelectButtonStyle = {
  flex: 1,
  textAlign: "left" as const,
  padding: "12px",
  border: "none",
  background: "transparent",
  color: "inherit",
  cursor: "pointer"
};

const deleteButtonStyle = {
  width: 36,
  alignSelf: "stretch",
  border: "none",
  borderLeft: "1px solid rgba(31, 41, 55, 0.08)",
  background: "transparent",
  color: RED,
  cursor: "pointer",
  fontSize: 20,
  lineHeight: 1
};
