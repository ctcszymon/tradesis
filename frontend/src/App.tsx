import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  getCurrentUser,
  createProject,
  deleteProject,
  getProjects,
  loginUser,
  logoutUser,
  setStoredAuthToken,
  getStatementSummary,
  getTrades,
  uploadStatement,
  type AuthUser,
  type Project,
  type StatementSummary,
  type StatementFormat,
  type Trade
} from "./api";
import ProjectPanel from "./components/ProjectPanel";
import UploadStatement from "./components/UploadStatement";
import BreakEvenConfig from "./components/BreakEvenConfig";
import DeepAIAssistantPanel from "./components/DeepAIAssistantPanel";
import TradesTable from "./components/TradesTable";
import EquityCurveCard from "./components/EquityCurveCard";
import FTMOChallengeSimulatorCard from "./components/FTMOChallengeSimulatorCard";
import HoldPositionSimulationCard from "./components/HoldPositionSimulationCard";
import MaximumProfitSimulationCard from "./components/MaximumProfitSimulationCard";
import LowerMidSectionPlaceholders from "./components/LowerMidSectionPlaceholders";
import MidSectionPlaceholders from "./components/MidSectionPlaceholders";
import PositionInsightsRow from "./components/PositionInsightsRow";
import PreparedSlotsRow from "./components/PreparedSlotsRow";
import StatsCards from "./components/stats/StatsCards";
import manticoreLogo from "./logo_manticore.jpg";

type AppSectionId = "workspace" | "stats" | "insights" | "equity" | "max_profit" | "hold" | "prop";

type SectionMetric = {
  label: string;
  value: string;
};

type SectionDefinition = {
  id: AppSectionId;
  title: string;
  shortTitle: string;
  description: string;
  icon: ReactNode;
  eyebrow: string;
};

const BRAND_RED = "#bc140d";
const BRAND_RED_DARK = "#8e120d";
const BRAND_SLATE = "#667b89";
const BRAND_SLATE_DARK = "#4d6473";
const BRAND_CREAM = "#f4e6dc";
const BRAND_PEACH = "#e9bead";
const BRAND_DARK = BRAND_RED_DARK;
const BRAND_TEXT = "#2b3640";
const BRAND_MUTED = "#6d7a82";
const PANEL_BG = "linear-gradient(180deg, #f8eee7 0%, #f1dfd3 100%)";
const CARD_BORDER = "#dfc1b2";
const ACTIVE_TINT = "rgba(188, 20, 13, 0.18)";

const SECTIONS: SectionDefinition[] = [
  {
    id: "workspace",
    title: "Panel Operacyjny",
    shortTitle: "Operacje",
    description: "Upload, konfiguracja, AI i pozycje.",
    eyebrow: "Workspace",
    icon: <SidebarIcon kind="workspace" />,
  },
  {
    id: "stats",
    title: "Panel Statystyk",
    shortTitle: "Statystyki",
    description: "KPI i przeglad wyniku.",
    eyebrow: "Trade Analytics",
    icon: <SidebarIcon kind="stats" />,
  },
  {
    id: "insights",
    title: "Insights Strategii",
    shortTitle: "Insights",
    description: "Mocne strony i obszary do poprawy.",
    eyebrow: "Insights",
    icon: <SidebarIcon kind="stats" />,
  },
  {
    id: "equity",
    title: "Krzywa Rachunku i Zachowanie",
    shortTitle: "Equity",
    description: "Equity curve i zachowanie.",
    eyebrow: "Behavior",
    icon: <SidebarIcon kind="equity" />,
  },
  {
    id: "max_profit",
    title: "Symulator Max Profitu",
    shortTitle: "Max Profit",
    description: "Max favorable i giveback.",
    eyebrow: "Simulation",
    icon: <SidebarIcon kind="simulation" />,
  },
  {
    id: "hold",
    title: "Hold Position Simulation",
    shortTitle: "Hold",
    description: "Czy po zamknieciu bylby TP lub SL.",
    eyebrow: "Hold",
    icon: <SidebarIcon kind="hold" />,
  },
  {
    id: "prop",
    title: "PROP Challenge Simulator",
    shortTitle: "PROP",
    description: "Challenge i Monte Carlo.",
    eyebrow: "Challenge",
    icon: <SidebarIcon kind="prop" />,
  },
];

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [statementSummary, setStatementSummary] = useState<StatementSummary | null>(null);
  const [message, setMessage] = useState("");
  const [breakEvenThreshold, setBreakEvenThreshold] = useState(2);
  const [maxAverageRiskReward, setMaxAverageRiskReward] = useState(25);
  const [activeSection, setActiveSection] = useState<AppSectionId>("workspace");
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [statsTradeRange, setStatsTradeRange] = useState<{ start: number; end: number } | null>(null);

  const selectedProject = projects.find((project) => project.id === selectedProjectId) ?? null;
  const activeSectionDefinition = SECTIONS.find((section) => section.id === activeSection) ?? SECTIONS[0];
  const orderedTrades = useMemo(
    () =>
      [...trades].sort((a, b) => {
        const aTime = new Date(a.close_time ?? a.open_time ?? 0).getTime();
        const bTime = new Date(b.close_time ?? b.open_time ?? 0).getTime();
        return aTime - bTime;
      }),
    [trades],
  );
  const statsFilteredTrades = useMemo(() => {
    if (!statsTradeRange) return orderedTrades;
    return orderedTrades.slice(statsTradeRange.start, statsTradeRange.end + 1);
  }, [orderedTrades, statsTradeRange]);

  async function loadProjects() {
    const data = await getProjects();
    setProjects(data);

    if (data.length === 0) {
      setSelectedProjectId(null);
      return;
    }

    const hasSelectedProject = data.some((project) => project.id === selectedProjectId);
    if (!hasSelectedProject) {
      setSelectedProjectId(data[0].id);
    }
  }

  async function loadTrades(projectId: number) {
    const data = await getTrades(projectId);
    setTrades(data);
  }

  async function loadStatementSummary(projectId: number) {
    const data = await getStatementSummary(projectId);
    setStatementSummary(data);
  }

  async function handleCreateProject(name: string) {
    const created = await createProject(name);
    await loadProjects();
    setSelectedProjectId(created.id);
    setMessage(`Utworzono projekt: ${created.name}`);
  }

  async function handleDeleteProject(projectId: number) {
    const deletedProject = projects.find((project) => project.id === projectId) ?? null;
    const result = await deleteProject(projectId);
    const remainingProjects = projects.filter((project) => project.id !== projectId);

    setProjects(remainingProjects);

    if (selectedProjectId === projectId) {
      setSelectedProjectId(remainingProjects[0]?.id ?? null);
    }

    setMessage(result.message || `Usunieto projekt: ${deletedProject?.name ?? projectId}`);
  }

  async function handleUpload(file: File, statementFormat: StatementFormat) {
    if (!selectedProjectId) return;

    const result = await uploadStatement(selectedProjectId, file, statementFormat);
    setMessage(`${result.message} Dodano ${result.inserted_count} transakcji.`);
    await loadTrades(selectedProjectId);
    await loadStatementSummary(selectedProjectId);
  }

  useEffect(() => {
    getCurrentUser()
      .then((user) => {
        setCurrentUser(user);
        return loadProjects();
      })
      .catch(() => {
        setStoredAuthToken(null);
        setCurrentUser(null);
      })
      .finally(() => setAuthReady(true));
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setProjects([]);
      setSelectedProjectId(null);
      setTrades([]);
      setStatementSummary(null);
      return;
    }
    if (selectedProjectId !== null) {
      loadTrades(selectedProjectId).catch(() => {
        setMessage("Nie udalo sie pobrac transakcji.");
      });
      loadStatementSummary(selectedProjectId).catch(() => {
        setStatementSummary(null);
      });
    } else {
      setTrades([]);
      setStatementSummary(null);
    }
  }, [currentUser, selectedProjectId]);

  useEffect(() => {
    setStatsTradeRange(null);
  }, [selectedProjectId, trades.length]);

  async function handleAuthSuccess(email: string, password: string) {
    const session = await loginUser(email, password);
    setStoredAuthToken(session.token);
    setCurrentUser(session.user);
    setMessage(`Zalogowano jako ${session.user.email}`);
    await loadProjects();
  }

  async function handleLogout() {
    try {
      await logoutUser();
    } catch {
      // ignore
    }
    setStoredAuthToken(null);
    setCurrentUser(null);
    setProjects([]);
    setSelectedProjectId(null);
    setTrades([]);
    setStatementSummary(null);
    setMessage("Wylogowano.");
  }

  const sectionMetrics = useMemo(() => {
    const metricsBySection: Record<AppSectionId, SectionMetric[]> = {
      workspace: [
        { label: "Aktywny projekt", value: selectedProject?.name ?? "Brak" },
        { label: "Pozycje", value: String(trades.length) },
        { label: "Break even", value: `+/- ${breakEvenThreshold.toFixed(1)} USD` },
      ],
      stats: [
        { label: "Pozycje w statystykach", value: String(statsFilteredTrades.length) },
        { label: "Zakres BE", value: `+/- ${breakEvenThreshold.toFixed(1)}` },
        { label: "Max avg R:R", value: `1:${maxAverageRiskReward.toFixed(1)}` },
      ],
      insights: [
        { label: "Pozycje w analizie", value: String(trades.length) },
        { label: "Najlepsze / najslabsze", value: "Dzien / rynek / sesja / trade" },
        { label: "Zakres BE", value: `+/- ${breakEvenThreshold.toFixed(1)}` },
      ],
      equity: [
        { label: "Pozycje", value: String(trades.length) },
        { label: "Trading days", value: String(new Set(trades.map((trade) => (trade.open_time ?? "").slice(0, 10)).filter(Boolean)).size) },
        { label: "Tryb analizy", value: "Behavior" },
      ],
      max_profit: [
        { label: "Aktywny rynek", value: "Wybierany w module" },
        { label: "Wejscie M1", value: "MT5 CSV/TXT" },
        { label: "TradingView", value: "Pine export" },
      ],
      hold: [
        { label: "Aktywny rynek", value: "Wybierany w module" },
        { label: "Wejscie M1", value: "MT5 CSV/TXT" },
        { label: "Logika", value: "TP / SL / Neither" },
      ],
      prop: [
        { label: "Tryb", value: "Statement / reczny" },
        { label: "Model", value: "Monte Carlo" },
        { label: "Symulacja", value: "Challenge" },
      ],
    };

    return metricsBySection[activeSection];
  }, [activeSection, breakEvenThreshold, maxAverageRiskReward, selectedProject?.name, statsFilteredTrades.length, trades]);

  if (!authReady) {
    return <div style={authLoadingStyle}>Ladowanie sesji...</div>;
  }

  if (!currentUser) {
    return <AuthScreen onSubmit={handleAuthSuccess} />;
  }

  return (
    <div style={appShellStyle}>
      <style>
        {`
          @keyframes deepviewPanelEnter {
            from {
              opacity: 0;
              transform: translateY(10px);
            }
            to {
              opacity: 1;
              transform: translateY(0);
            }
          }
        `}
      </style>

      <aside
        style={{
          ...sidebarStyle,
          width: sidebarExpanded ? 286 : 92,
          gap: sidebarExpanded ? 18 : 12,
          padding: sidebarExpanded ? "16px 12px" : "12px 10px",
        }}
        onMouseEnter={() => setSidebarExpanded(true)}
        onMouseLeave={() => setSidebarExpanded(false)}
      >
        <div style={{ ...sidebarHeaderStyle, minHeight: sidebarExpanded ? 64 : 52, gap: sidebarExpanded ? 12 : 0 }}>
          <div style={brandBadgeStyle}>
            <img src={manticoreLogo} alt="Manticore logo" style={brandLogoStyle} />
          </div>
          <div
            style={{
              ...sidebarHeaderContentStyle,
              opacity: sidebarExpanded ? 1 : 0,
              transform: sidebarExpanded ? "translateX(0)" : "translateX(-8px)",
            }}
          >
            <div style={sidebarEyebrowStyle}>Manticore investments</div>
            <div style={sidebarTitleStyle}>Manticore</div>
            <div style={sidebarSubtitleStyle}>
              Analiza statementu, symulatory i AI asystent w jednym panelu.
            </div>
          </div>
        </div>

      <div
        style={{
          ...navListStyle,
          gap: sidebarExpanded ? 8 : 2,
          paddingTop: 0,
        }}
      >
          {SECTIONS.map((section) => {
            const isActive = section.id === activeSection;

            return (
              <button
                key={section.id}
                type="button"
                onClick={() => setActiveSection(section.id)}
                style={{
                  ...navItemStyle,
                  justifyContent: sidebarExpanded ? "flex-start" : "center",
                  alignItems: "center",
                  minHeight: sidebarExpanded ? 74 : 42,
                  padding: sidebarExpanded ? 10 : 4,
                  borderRadius: sidebarExpanded ? 18 : 16,
                  background: isActive ? "linear-gradient(180deg, rgba(255,248,244,0.18), rgba(255,248,244,0.12))" : "transparent",
                  borderColor: isActive ? "rgba(255,255,255,0.12)" : "transparent",
                  boxShadow: isActive ? "0 12px 26px rgba(8, 14, 27, 0.22)" : "none",
                }}
                title={sidebarExpanded ? undefined : `${section.shortTitle} — ${section.description}`}
              >
                <div
                  style={{
                    ...navIconWrapStyle,
                    width: sidebarExpanded ? 42 : 30,
                    height: sidebarExpanded ? 42 : 30,
                    borderRadius: sidebarExpanded ? 14 : 12,
                    background: isActive ? ACTIVE_TINT : "rgba(255,255,255,0.08)",
                    color: isActive ? "#ffffff" : "rgba(255, 240, 232, 0.82)",
                  }}
                >
                  {section.icon}
                </div>

                <div
                  style={{
                    ...navTextWrapStyle,
                    opacity: sidebarExpanded ? 1 : 0,
                    width: sidebarExpanded ? "auto" : 0,
                    transform: sidebarExpanded ? "translateX(0)" : "translateX(-6px)",
                  }}
                >
                  <div style={{ ...navTitleStyle, color: isActive ? "#ffffff" : "rgba(255, 246, 242, 0.92)" }}>{section.shortTitle}</div>
                  <div style={navDescriptionStyle}>{section.description}</div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      <main style={contentShellStyle}>
        {message ? (
          <div style={messageBarStyle}>
            {message}
          </div>
        ) : null}

        <div style={heroGridStyle}>
          <div style={heroCardStyle}>
            <div style={heroEyebrowStyle}>{activeSectionDefinition.eyebrow}</div>
            <div style={heroTitleStyle}>{activeSectionDefinition.title}</div>
            <div style={heroDescriptionStyle}>{activeSectionDefinition.description}</div>
          </div>

          <div style={heroMetricsColumnStyle}>
            {sectionMetrics.map((metric) => (
              <div key={metric.label} style={heroMetricCardStyle}>
                <div style={heroMetricLabelStyle}>{metric.label}</div>
                <div style={heroMetricValueStyle}>{metric.value}</div>
              </div>
            ))}
            <div style={heroMetricCardStyle}>
              <div style={heroMetricLabelStyle}>Konto</div>
              <div style={{ ...heroMetricValueStyle, fontSize: 18 }}>{currentUser.email}</div>
              <button type="button" onClick={handleLogout} style={logoutButtonStyle}>Wyloguj</button>
            </div>
          </div>
        </div>

        <div key={activeSection} style={sectionContentStyle}>
        {renderSectionContent({
            activeSection,
            projects,
            selectedProjectId,
            selectedProject,
            trades,
            orderedTrades,
            statsFilteredTrades,
            statsTradeRange,
            statementSummary,
            breakEvenThreshold,
            maxAverageRiskReward,
            onSelectProject: setSelectedProjectId,
            onCreateProject: handleCreateProject,
            onDeleteProject: handleDeleteProject,
            onUpload: handleUpload,
            onBreakEvenChange: setBreakEvenThreshold,
            onMaxAverageRiskRewardChange: setMaxAverageRiskReward,
            onStatsTradeRangeChange: setStatsTradeRange,
          })}
        </div>
      </main>
    </div>
  );
}

function renderSectionContent({
  activeSection,
  projects,
  selectedProjectId,
  selectedProject,
  trades,
  orderedTrades,
  statsFilteredTrades,
  statsTradeRange,
  statementSummary,
  breakEvenThreshold,
  maxAverageRiskReward,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onUpload,
  onBreakEvenChange,
  onMaxAverageRiskRewardChange,
  onStatsTradeRangeChange,
}: {
  activeSection: AppSectionId;
  projects: Project[];
  selectedProjectId: number | null;
  selectedProject: Project | null;
  trades: Trade[];
  orderedTrades: Trade[];
  statsFilteredTrades: Trade[];
  statsTradeRange: { start: number; end: number } | null;
  statementSummary: StatementSummary | null;
  breakEvenThreshold: number;
  maxAverageRiskReward: number;
  onSelectProject: (projectId: number) => void;
  onCreateProject: (name: string) => Promise<void>;
  onDeleteProject: (projectId: number) => Promise<void>;
  onUpload: (file: File, statementFormat: StatementFormat) => Promise<void>;
  onBreakEvenChange: (value: number) => void;
  onMaxAverageRiskRewardChange: (value: number) => void;
  onStatsTradeRangeChange: (range: { start: number; end: number } | null) => void;
}) {
  switch (activeSection) {
    case "workspace":
      return (
        <div style={workspaceGridStyle}>
          <div style={workspaceLeftColumnStyle}>
            <ProjectPanel
              projects={projects}
              selectedProjectId={selectedProjectId}
              onSelectProject={onSelectProject}
              onCreateProject={onCreateProject}
              onDeleteProject={onDeleteProject}
            />
            <UploadStatement selectedProjectId={selectedProjectId} onUpload={onUpload} />
            <BreakEvenConfig
              breakEvenThreshold={breakEvenThreshold}
              maxAverageRiskReward={maxAverageRiskReward}
              onBreakEvenChange={onBreakEvenChange}
              onMaxAverageRiskRewardChange={onMaxAverageRiskRewardChange}
            />
          </div>

          <div style={workspaceRightColumnStyle}>
            <DeepAIAssistantPanel
              projectName={selectedProject?.name ?? null}
              trades={trades}
              breakEvenThreshold={breakEvenThreshold}
              maxAverageRiskReward={maxAverageRiskReward}
            />
            <TradesTable trades={trades} breakEvenThreshold={breakEvenThreshold} />
          </div>
        </div>
      );

    case "stats":
      return (
        <div style={sectionStackStyle}>
          <StatsCards
            projectId={selectedProjectId}
            trades={orderedTrades}
            analysisTrades={statsFilteredTrades}
            breakEvenThreshold={breakEvenThreshold}
            statementSummary={statementSummary}
            selectedRange={statsTradeRange}
            onRangeChange={onStatsTradeRangeChange}
            mode="overview"
          />
          <PreparedSlotsRow
            trades={statsFilteredTrades}
            breakEvenThreshold={breakEvenThreshold}
            maxAverageRiskReward={maxAverageRiskReward}
          />
        </div>
      );

    case "insights":
      return (
        <div style={sectionStackStyle}>
          <StatsCards
            projectId={selectedProjectId}
            trades={orderedTrades}
            breakEvenThreshold={breakEvenThreshold}
            statementSummary={statementSummary}
            mode="insights"
          />
        </div>
      );

    case "equity":
      return (
        <div style={sectionStackStyle}>
          <EquityCurveCard trades={trades} />
          <PositionInsightsRow trades={trades} />
          <MidSectionPlaceholders trades={trades} breakEvenThreshold={breakEvenThreshold} />
          <LowerMidSectionPlaceholders trades={trades} breakEvenThreshold={breakEvenThreshold} />
        </div>
      );

    case "max_profit":
      return (
        <div style={sectionStackStyle}>
          <MaximumProfitSimulationCard selectedProjectId={selectedProjectId} trades={trades} />
        </div>
      );

    case "hold":
      return (
        <div style={sectionStackStyle}>
          <HoldPositionSimulationCard selectedProjectId={selectedProjectId} trades={trades} />
        </div>
      );

    case "prop":
      return (
        <div style={sectionStackStyle}>
          <FTMOChallengeSimulatorCard trades={trades} breakEvenThreshold={breakEvenThreshold} />
        </div>
      );

    default:
      return null;
  }
}

function SidebarIcon({
  kind,
  size = 20,
  stroke = "currentColor",
}: {
  kind: "workspace" | "stats" | "equity" | "simulation" | "hold" | "prop";
  size?: number;
  stroke?: string;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke,
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  if (kind === "workspace") {
    return (
      <svg {...common}>
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M8 9h8M8 15h6" />
      </svg>
    );
  }

  if (kind === "stats") {
    return (
      <svg {...common}>
        <path d="M5 19V9M12 19V5M19 19v-8" />
      </svg>
    );
  }

  if (kind === "equity") {
    return (
      <svg {...common}>
        <path d="M4 16c3 0 3-8 6-8s3 6 5 6 2-3 5-3" />
        <path d="M4 20h16" />
      </svg>
    );
  }

  if (kind === "simulation") {
    return (
      <svg {...common}>
        <path d="M5 17l4-6 4 3 6-7" />
        <path d="M5 5v14h14" />
      </svg>
    );
  }

  if (kind === "hold") {
    return (
      <svg {...common}>
        <path d="M6 12h12" />
        <path d="M12 6v12" />
        <path d="M7 7l10 10" />
      </svg>
    );
  }

  return (
    <svg {...common}>
      <path d="M12 3l7 4v5c0 4.5-2.6 7.5-7 9-4.4-1.5-7-4.5-7-9V7l7-4Z" />
      <path d="M9.5 12.5 11 14l3.5-4" />
    </svg>
  );
}

function AuthScreen({
  onSubmit,
}: {
  onSubmit: (email: string, password: string) => Promise<void>;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      await onSubmit(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udalo sie zalogowac.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={authShellStyle}>
      <div style={authCardStyle}>
        <div style={authBrandWrapStyle}>
          <div style={brandBadgeStyle}>
            <img src={manticoreLogo} alt="Manticore logo" style={brandLogoStyle} />
          </div>
          <div>
            <div style={heroEyebrowStyle}>Manticore investments</div>
            <div style={{ ...heroTitleStyle, fontSize: 40, marginBottom: 8 }}>Manticore</div>
            <div style={authSubtitleStyle}>Zaloguj sie, aby uzyskac dostep do projektow, statementow i wszystkich narzedzi analitycznych.</div>
          </div>
        </div>
        <form onSubmit={handleSubmit} style={authFormStyle}>
          <label style={authFieldStyle}>
            <span style={authLabelStyle}>Login / email</span>
            <input type="text" value={email} onChange={(e) => setEmail(e.target.value)} required style={authInputStyle} />
          </label>
          <label style={authFieldStyle}>
            <span style={authLabelStyle}>Haslo</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required style={authInputStyle} />
          </label>
          {error ? <div style={authErrorStyle}>{error}</div> : null}
          <button type="submit" disabled={loading} style={authSubmitStyle}>
            {loading ? "Przetwarzanie..." : "Zaloguj sie"}
          </button>
          <div style={authHintStyle}>
            Konta startowe sa przygotowane po stronie aplikacji.
          </div>
        </form>
      </div>
    </div>
  );
}

const appShellStyle = {
  minHeight: "100vh",
  display: "grid",
  gridTemplateColumns: "auto 1fr",
  background: PANEL_BG,
  color: BRAND_TEXT,
  fontFamily: '"Inter", "Segoe UI Variable", "Segoe UI", sans-serif',
};

const sidebarStyle = {
  position: "sticky" as const,
  top: 0,
  height: "100vh",
  padding: "16px 12px",
  background: `linear-gradient(180deg, ${BRAND_SLATE_DARK} 0%, #5c7280 50%, ${BRAND_SLATE} 100%)`,
  borderRight: "1px solid rgba(255,255,255,0.07)",
  display: "flex",
  flexDirection: "column" as const,
  gap: 18,
  transition: "width 280ms ease, box-shadow 280ms ease, background 280ms ease",
  overflow: "hidden",
  boxSizing: "border-box" as const,
  boxShadow: "18px 0 38px rgba(9, 16, 31, 0.18)",
};

const sidebarHeaderStyle = {
  display: "flex",
  alignItems: "flex-start",
  gap: 12,
  minHeight: 64,
};

const brandBadgeStyle = {
  width: 48,
  height: 48,
  borderRadius: 16,
  display: "grid",
  placeItems: "center",
  background: "rgba(255,255,255,0.14)",
  flexShrink: 0,
  boxShadow: "0 16px 34px rgba(77, 63, 44, 0.16)",
  overflow: "hidden" as const,
  border: "1px solid rgba(255,255,255,0.18)",
};

const brandLogoStyle = {
  width: "100%",
  height: "100%",
  objectFit: "cover" as const,
};

const sidebarHeaderContentStyle = {
  transition: "opacity 200ms ease, transform 200ms ease",
  minWidth: 0,
};

const sidebarEyebrowStyle = {
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: "0.18em",
  textTransform: "uppercase" as const,
  color: "rgba(255, 240, 232, 0.68)",
  marginBottom: 6,
};

const sidebarTitleStyle = {
  fontSize: 24,
  fontWeight: 700,
  color: "#fff8f4",
  marginBottom: 4,
  whiteSpace: "nowrap" as const,
};

const sidebarSubtitleStyle = {
  fontSize: 12,
  lineHeight: 1.45,
  color: "rgba(255, 235, 226, 0.78)",
};

const navListStyle = {
  display: "grid",
  gap: 8,
  alignContent: "start",
  flex: 1,
};

const navItemStyle = {
  width: "100%",
  minHeight: 74,
  border: "1px solid transparent",
  borderRadius: 18,
  padding: 10,
  display: "flex",
  alignItems: "center",
  gap: 12,
  cursor: "pointer",
  textAlign: "left" as const,
  transition: "all 240ms ease",
  background: "transparent",
  boxSizing: "border-box" as const,
};

const navIconWrapStyle = {
  width: 42,
  height: 42,
  borderRadius: 14,
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  transition: "all 220ms ease",
};

const navTextWrapStyle = {
  overflow: "hidden",
  transition: "opacity 180ms ease, width 180ms ease, transform 180ms ease",
  alignSelf: "center",
};

const navTitleStyle = {
  fontSize: 15,
  fontWeight: 700,
  marginBottom: 4,
  whiteSpace: "nowrap" as const,
};

const navDescriptionStyle = {
  fontSize: 12,
  lineHeight: 1.35,
  color: "rgba(255, 232, 224, 0.70)",
};

const contentShellStyle = {
  padding: 22,
  display: "flex",
  flexDirection: "column" as const,
  gap: 18,
  minWidth: 0,
};

const messageBarStyle = {
  padding: "12px 14px",
  borderRadius: 16,
  background: "rgba(255,255,255,0.92)",
  border: `1px solid ${CARD_BORDER}`,
  color: "#4b5563",
  boxShadow: "0 12px 26px rgba(77, 63, 44, 0.06)",
};

const heroGridStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) 260px",
  gap: 16,
  alignItems: "stretch",
};

const heroCardStyle = {
  borderRadius: 28,
  padding: "28px 30px",
  background: `radial-gradient(circle at top right, rgba(188, 20, 13, 0.10), rgba(255,255,255,0.97) 38%, ${BRAND_CREAM} 100%)`,
  border: `1px solid ${CARD_BORDER}`,
  boxShadow: "0 18px 42px rgba(77, 63, 44, 0.07)",
  minHeight: 200,
  display: "flex",
  flexDirection: "column" as const,
  justifyContent: "center",
};

const heroEyebrowStyle = {
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: "0.18em",
  textTransform: "uppercase" as const,
  color: BRAND_SLATE,
  marginBottom: 12,
};

const heroTitleStyle = {
  fontSize: 56,
  fontWeight: 700,
  lineHeight: 1.02,
  color: BRAND_DARK,
  marginBottom: 14,
  letterSpacing: "-0.04em",
};

const heroDescriptionStyle = {
  maxWidth: 760,
  fontSize: 15,
  lineHeight: 1.7,
  color: BRAND_MUTED,
};

const heroMetricsColumnStyle = {
  display: "grid",
  gap: 14,
  alignContent: "stretch",
};

const heroMetricCardStyle = {
  borderRadius: 22,
  padding: "18px 20px",
  background: `linear-gradient(180deg, rgba(255,255,255,0.96), ${BRAND_CREAM})`,
  border: `1px solid ${CARD_BORDER}`,
  boxShadow: "0 12px 28px rgba(77, 63, 44, 0.06)",
  display: "grid",
  gap: 8,
};

const heroMetricLabelStyle = {
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: "0.14em",
  textTransform: "uppercase" as const,
  color: BRAND_RED,
};

const heroMetricValueStyle = {
  fontSize: 24,
  fontWeight: 700,
  lineHeight: 1.1,
  color: BRAND_DARK,
};

const sectionContentStyle = {
  animation: "deepviewPanelEnter 240ms ease",
  minWidth: 0,
};

const sectionStackStyle = {
  display: "flex",
  flexDirection: "column" as const,
  gap: 16,
};

const workspaceGridStyle = {
  display: "grid",
  gridTemplateColumns: "320px minmax(0, 1fr)",
  gap: 16,
  alignItems: "start",
};

const workspaceLeftColumnStyle = {
  display: "flex",
  flexDirection: "column" as const,
  gap: 16,
};

const workspaceRightColumnStyle = {
  display: "flex",
  flexDirection: "column" as const,
  gap: 16,
  minWidth: 0,
};

const authLoadingStyle = {
  minHeight: "100vh",
  display: "grid",
  placeItems: "center",
  background: PANEL_BG,
  color: BRAND_DARK,
  fontSize: 18,
  fontWeight: 700,
};

const authShellStyle = {
  minHeight: "100vh",
  display: "grid",
  placeItems: "center",
  padding: 24,
  background: PANEL_BG,
};

const authCardStyle = {
  width: "min(960px, 100%)",
  display: "grid",
  gridTemplateColumns: "minmax(0, 1.1fr) minmax(320px, 420px)",
  gap: 24,
  borderRadius: 32,
  padding: 28,
  background: "linear-gradient(180deg, rgba(255,255,255,0.97), rgba(244,230,220,0.96))",
  border: `1px solid ${CARD_BORDER}`,
  boxShadow: "0 22px 54px rgba(77, 63, 44, 0.10)",
};

const authBrandWrapStyle = {
  display: "grid",
  alignContent: "start",
  gap: 18,
};

const authSubtitleStyle = {
  maxWidth: 420,
  fontSize: 15,
  lineHeight: 1.7,
  color: BRAND_MUTED,
};

const authFormStyle = {
  display: "grid",
  alignContent: "start",
  gap: 16,
  padding: 22,
  borderRadius: 24,
  background: "rgba(255,255,255,0.86)",
  border: "1px solid rgba(221, 210, 196, 0.92)",
};

const authFieldStyle = { display: "grid", gap: 8 };
const authLabelStyle = { fontSize: 12, fontWeight: 700, color: "#64748b" };
const authInputStyle = {
  width: "100%",
  border: "1px solid rgba(15, 23, 42, 0.10)",
  borderRadius: 14,
  padding: "12px 14px",
  fontSize: 14,
  color: "#0f172a",
  background: "rgba(255,255,255,0.96)",
  boxSizing: "border-box" as const,
};
const authErrorStyle = { padding: "10px 12px", borderRadius: 12, background: "rgba(243, 56, 68, 0.10)", border: "1px solid rgba(243, 56, 68, 0.18)", color: "#bc140d", fontSize: 13, fontWeight: 700 };
const authSubmitStyle = { border: "none", borderRadius: 16, padding: "13px 16px", background: BRAND_RED, color: "#fff", fontSize: 14, fontWeight: 700, cursor: "pointer" };
const authHintStyle = { fontSize: 12, lineHeight: 1.6, color: "#64748b" };
const logoutButtonStyle = { marginTop: 10, border: "1px solid rgba(15, 23, 42, 0.10)", borderRadius: 999, padding: "8px 12px", background: "rgba(255,255,255,0.94)", color: "#334155", fontSize: 12, fontWeight: 700, cursor: "pointer" };
