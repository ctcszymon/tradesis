const API_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const AUTH_STORAGE_KEY = "manticore_auth_token";

export type StatementFormat = "mt4" | "mt5";

export type AuthUser = {
  id: number;
  email: string;
  created_at: string;
};

export type AuthSession = {
  token: string;
  user: AuthUser;
};

export type Project = {
  id: number;
  name: string;
  created_at: string;
};

export type Trade = {
  id: number;
  project_id: number;
  ticket: string;
  open_time?: string | null;
  close_time?: string | null;
  symbol?: string | null;
  side?: string | null;
  size?: number | null;
  open_price?: number | null;
  close_price?: number | null;
  sl?: number | null;
  tp?: number | null;
  commission?: number | null;
  taxes?: number | null;
  swap?: number | null;
  profit?: number | null;
  net_result?: number | null;
  duration_minutes?: number | null;
  weekday?: string | null;
  open_hour?: number | null;
  close_hour?: number | null;
  comment?: string | null;
  close_reason?: string | null;
};

export type StatementSummary = {
  id: number;
  project_id: number;
  account_number?: string | null;
  account_name?: string | null;
  currency?: string | null;
  leverage?: string | null;
  statement_generated_at?: string | null;
  deposit_withdrawal?: number | null;
  credit_facility?: number | null;
  closed_trade_pl?: number | null;
  floating_pl?: number | null;
  margin?: number | null;
  balance?: number | null;
  equity?: number | null;
  free_margin?: number | null;
  gross_profit?: number | null;
  gross_loss?: number | null;
  total_net_profit?: number | null;
  profit_factor?: number | null;
  expected_payoff?: number | null;
  absolute_drawdown?: number | null;
  maximal_drawdown_value?: number | null;
  maximal_drawdown_pct?: number | null;
  relative_drawdown_pct?: number | null;
  relative_drawdown_value?: number | null;
  total_trades?: number | null;
};

export type BalanceOperation = {
  id: number;
  project_id: number;
  ticket: string;
  time?: string | null;
  operation_type?: string | null;
  description?: string | null;
  amount?: number | null;
};

export type MaximumProfitSimulationSummary = {
  market: string;
  positions_count: number;
  covered_positions_count?: number | null;
  missing_positions_count?: number | null;
  m1_start?: string | null;
  m1_end?: string | null;
  real_result?: number | null;
  simulated_result?: number | null;
  simulated_75_result?: number | null;
  simulated_50_result?: number | null;
  extra_potential_full?: number | null;
  extra_potential_75?: number | null;
  extra_potential_50?: number | null;
  ever_in_profit_count: number;
  lost_from_peak_count: number;
  avg_giveback?: number | null;
  biggest_giveback?: number | null;
};

export type MaximumProfitSimulationEquityPoint = {
  label?: string | null;
  real_equity: number;
  simulated_equity: number;
  simulated_75_equity: number;
  simulated_50_equity: number;
};

export type MaximumProfitSimulationTradeRow = {
  ticket: string;
  symbol_root?: string | null;
  side?: string | null;
  open_time?: string | null;
  close_time?: string | null;
  entry_price?: number | null;
  exit_price?: number | null;
  volume?: number | null;
  final_result?: number | null;
  max_favorable_price?: number | null;
  max_favorable_move?: number | null;
  max_profit_simulated?: number | null;
  giveback_value?: number | null;
  was_ever_in_profit: boolean;
  capture_ratio?: number | null;
  simulated_result?: number | null;
};

export type MaximumProfitSimulation = {
  summary: MaximumProfitSimulationSummary;
  equity_points: MaximumProfitSimulationEquityPoint[];
  trade_rows: MaximumProfitSimulationTradeRow[];
};

export type HoldPositionSimulationSummary = {
  market: string;
  positions_count: number;
  eligible_positions_count: number;
  covered_positions_count: number;
  missing_positions_count: number;
  m1_start?: string | null;
  m1_end?: string | null;
  usd_per_1_price_move_per_1_lot?: number | null;
  tp_hit_count: number;
  sl_hit_count: number;
  ambiguous_count: number;
  neither_hit_count: number;
  tp_hit_pct?: number | null;
  sl_hit_pct?: number | null;
  avg_minutes_to_tp?: number | null;
  avg_minutes_to_sl?: number | null;
  total_extra_pnl_to_tp?: number | null;
  total_extra_pnl_to_sl?: number | null;
};

export type HoldPositionSimulationTradeRow = {
  ticket: string;
  symbol_root?: string | null;
  side?: string | null;
  open_time?: string | null;
  close_time?: string | null;
  volume?: number | null;
  exit_price?: number | null;
  tp?: number | null;
  sl?: number | null;
  simulation_end_time?: string | null;
  simulation_close_price?: number | null;
  tp_hit: boolean;
  sl_hit: boolean;
  minutes_to_tp?: number | null;
  minutes_to_sl?: number | null;
  extra_move_to_tp?: number | null;
  extra_move_to_sl?: number | null;
  extra_pnl_to_tp?: number | null;
  extra_pnl_to_sl?: number | null;
  data_found: boolean;
  eligible: boolean;
  outcome: string;
};

export type HoldPositionSimulation = {
  summary: HoldPositionSimulationSummary;
  trade_rows: HoldPositionSimulationTradeRow[];
};

export type DeepAssistantAnalysisResponse = {
  model: string;
  analysis: string;
};

export function getStoredAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(AUTH_STORAGE_KEY);
}

export function setStoredAuthToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) {
    window.localStorage.setItem(AUTH_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  }
}

async function authFetch(input: string, init: RequestInit = {}) {
  const token = getStoredAuthToken();
  const headers = new Headers(init.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(input, { ...init, headers });
}

async function parseError(response: Response, fallback: string) {
  try {
    const data = await response.json();
    return data.detail || fallback;
  } catch {
    return fallback;
  }
}

export async function loginUser(email: string, password: string): Promise<AuthSession> {
  const response = await fetch(`${API_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie zalogowac."));
  }
  return response.json();
}

export async function getCurrentUser(): Promise<AuthUser> {
  const response = await authFetch(`${API_URL}/auth/me`);
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie pobrac sesji."));
  }
  return response.json();
}

export async function logoutUser() {
  const response = await authFetch(`${API_URL}/auth/logout`, { method: "POST" });
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie wylogowac."));
  }
  return response.json();
}

export async function getProjects(): Promise<Project[]> {
  const response = await authFetch(`${API_URL}/projects`);
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie pobrac projektow."));
  }
  return response.json();
}

export async function createProject(name: string): Promise<Project> {
  const response = await authFetch(`${API_URL}/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie utworzyc projektu."));
  }
  return response.json();
}

export async function deleteProject(projectId: number) {
  const response = await authFetch(`${API_URL}/projects/${projectId}`, { method: "DELETE" });
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie usunac projektu."));
  }
  return response.json();
}

export async function uploadStatement(projectId: number, file: File, statementFormat: StatementFormat) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("statement_format", statementFormat);
  const response = await authFetch(`${API_URL}/projects/${projectId}/upload-statement`, {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    throw new Error(await parseError(response, "Blad podczas uploadu statementu."));
  }
  return response.json();
}

export async function getTrades(projectId: number): Promise<Trade[]> {
  const response = await authFetch(`${API_URL}/projects/${projectId}/trades`);
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie pobrac listy transakcji."));
  }
  return response.json();
}

export async function getProjectMarkets(projectId: number): Promise<string[]> {
  const response = await authFetch(`${API_URL}/projects/${projectId}/markets`);
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie pobrac listy rynkow."));
  }
  const data = await response.json();
  return data.markets ?? [];
}

export async function getStatementSummary(projectId: number): Promise<StatementSummary | null> {
  const response = await authFetch(`${API_URL}/projects/${projectId}/statement-summary`);
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie pobrac statement summary."));
  }
  return response.json();
}

export async function getBalanceOperations(projectId: number): Promise<BalanceOperation[]> {
  const response = await authFetch(`${API_URL}/projects/${projectId}/balance-operations`);
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie pobrac operacji kapitalowych."));
  }
  return response.json();
}

export async function runMaximumProfitSimulation(projectId: number, market: string, usdPerMovePerLot: number, file: File): Promise<MaximumProfitSimulation> {
  const formData = new FormData();
  formData.append("market", market);
  formData.append("usd_per_1_price_move_per_1_lot", String(usdPerMovePerLot));
  formData.append("file", file);
  const response = await authFetch(`${API_URL}/projects/${projectId}/maximum-profit-simulation`, {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie policzyc symulacji maximum profit."));
  }
  return response.json();
}

export async function runHoldPositionSimulation(projectId: number, market: string, usdPerMovePerLot: number, file: File): Promise<HoldPositionSimulation> {
  const formData = new FormData();
  formData.append("market", market);
  formData.append("usd_per_1_price_move_per_1_lot", String(usdPerMovePerLot));
  formData.append("file", file);
  const response = await authFetch(`${API_URL}/projects/${projectId}/hold-position-simulation`, {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie policzyc hold position simulation."));
  }
  return response.json();
}

export async function analyzeWithDeepAssistant(projectName: string | null, dashboardContext: string): Promise<DeepAssistantAnalysisResponse> {
  const response = await authFetch(`${API_URL}/ai/deep-assistant`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      project_name: projectName,
      dashboard_context: dashboardContext,
    }),
  });
  if (!response.ok) {
    throw new Error(await parseError(response, "Nie udalo sie pobrac analizy Manticore AI Asystent."));
  }
  return response.json();
}
