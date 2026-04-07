from datetime import datetime
from typing import Optional

from pydantic import BaseModel


class UserLoginRequest(BaseModel):
    email: str
    password: str


class UserRead(BaseModel):
    id: int
    email: str
    created_at: datetime

    class Config:
        from_attributes = True


class AuthSessionRead(BaseModel):
    token: str
    user: UserRead


class ProjectCreate(BaseModel):
    """
    Schemat do tworzenia projektu.
    """

    name: str


class ProjectRead(BaseModel):
    """
    Schemat odpowiedzi projektu.
    """

    id: int
    name: str
    created_at: datetime

    class Config:
        from_attributes = True


class TradeRead(BaseModel):
    """
    Schemat odpowiedzi pojedynczej zamkniętej transakcji.
    """

    id: int
    project_id: int
    ticket: str

    open_time: Optional[datetime] = None
    close_time: Optional[datetime] = None
    symbol: Optional[str] = None
    side: Optional[str] = None

    size: Optional[float] = None
    open_price: Optional[float] = None
    close_price: Optional[float] = None
    sl: Optional[float] = None
    tp: Optional[float] = None

    commission: Optional[float] = None
    taxes: Optional[float] = None
    swap: Optional[float] = None
    profit: Optional[float] = None
    net_result: Optional[float] = None

    duration_minutes: Optional[float] = None
    weekday: Optional[str] = None
    open_hour: Optional[int] = None
    close_hour: Optional[int] = None
    comment: Optional[str] = None
    close_reason: Optional[str] = None

    class Config:
        from_attributes = True


class StatementSummaryRead(BaseModel):
    id: int
    project_id: int

    account_number: Optional[str] = None
    account_name: Optional[str] = None
    currency: Optional[str] = None
    leverage: Optional[str] = None
    statement_generated_at: Optional[datetime] = None

    deposit_withdrawal: Optional[float] = None
    credit_facility: Optional[float] = None
    closed_trade_pl: Optional[float] = None
    floating_pl: Optional[float] = None
    margin: Optional[float] = None
    balance: Optional[float] = None
    equity: Optional[float] = None
    free_margin: Optional[float] = None

    gross_profit: Optional[float] = None
    gross_loss: Optional[float] = None
    total_net_profit: Optional[float] = None
    profit_factor: Optional[float] = None
    expected_payoff: Optional[float] = None

    absolute_drawdown: Optional[float] = None
    maximal_drawdown_value: Optional[float] = None
    maximal_drawdown_pct: Optional[float] = None
    relative_drawdown_pct: Optional[float] = None
    relative_drawdown_value: Optional[float] = None

    total_trades: Optional[int] = None
    short_positions: Optional[int] = None
    short_positions_won_pct: Optional[float] = None
    long_positions: Optional[int] = None
    long_positions_won_pct: Optional[float] = None
    profit_trades_count: Optional[int] = None
    profit_trades_pct: Optional[float] = None
    loss_trades_count: Optional[int] = None
    loss_trades_pct: Optional[float] = None

    largest_profit_trade: Optional[float] = None
    largest_loss_trade: Optional[float] = None
    average_profit_trade: Optional[float] = None
    average_loss_trade: Optional[float] = None

    maximum_consecutive_wins_count: Optional[int] = None
    maximum_consecutive_wins_value: Optional[float] = None
    maximum_consecutive_losses_count: Optional[int] = None
    maximum_consecutive_losses_value: Optional[float] = None
    maximal_consecutive_profit_value: Optional[float] = None
    maximal_consecutive_profit_count: Optional[int] = None
    maximal_consecutive_loss_value: Optional[float] = None
    maximal_consecutive_loss_count: Optional[int] = None
    average_consecutive_wins: Optional[float] = None
    average_consecutive_losses: Optional[float] = None

    class Config:
        from_attributes = True


class BalanceOperationRead(BaseModel):
    id: int
    project_id: int
    ticket: str
    time: Optional[datetime] = None
    operation_type: Optional[str] = None
    description: Optional[str] = None
    amount: Optional[float] = None

    class Config:
        from_attributes = True


class OpenTradeRead(BaseModel):
    id: int
    project_id: int
    ticket: str
    open_time: Optional[datetime] = None
    order_type: Optional[str] = None
    size: Optional[float] = None
    symbol: Optional[str] = None
    open_price: Optional[float] = None
    sl: Optional[float] = None
    tp: Optional[float] = None
    current_price: Optional[float] = None
    commission: Optional[float] = None
    taxes: Optional[float] = None
    swap: Optional[float] = None
    profit: Optional[float] = None
    comment: Optional[str] = None
    status: Optional[str] = None

    class Config:
        from_attributes = True


class OrderRecordRead(BaseModel):
    id: int
    project_id: int
    ticket: str
    open_time: Optional[datetime] = None
    close_time: Optional[datetime] = None
    order_type: Optional[str] = None
    size: Optional[float] = None
    symbol: Optional[str] = None
    price: Optional[float] = None
    sl: Optional[float] = None
    tp: Optional[float] = None
    close_price: Optional[float] = None
    market_price: Optional[float] = None
    status: Optional[str] = None
    comment: Optional[str] = None

    class Config:
        from_attributes = True


class MarketListRead(BaseModel):
    markets: list[str]


class SimulationSummaryRead(BaseModel):
    market: str
    positions_count: int
    covered_positions_count: Optional[int] = None
    missing_positions_count: Optional[int] = None
    m1_start: Optional[str] = None
    m1_end: Optional[str] = None
    real_result: Optional[float] = None
    simulated_result: Optional[float] = None
    simulated_75_result: Optional[float] = None
    simulated_50_result: Optional[float] = None
    extra_potential_full: Optional[float] = None
    extra_potential_75: Optional[float] = None
    extra_potential_50: Optional[float] = None
    ever_in_profit_count: int
    lost_from_peak_count: int
    avg_giveback: Optional[float] = None
    biggest_giveback: Optional[float] = None


class SimulationEquityPointRead(BaseModel):
    label: Optional[str] = None
    real_equity: float
    simulated_equity: float
    simulated_75_equity: float
    simulated_50_equity: float


class SimulationTradeRowRead(BaseModel):
    ticket: str
    symbol_root: Optional[str] = None
    side: Optional[str] = None
    open_time: Optional[datetime] = None
    close_time: Optional[datetime] = None
    entry_price: Optional[float] = None
    exit_price: Optional[float] = None
    volume: Optional[float] = None
    final_result: Optional[float] = None
    max_favorable_price: Optional[float] = None
    max_favorable_move: Optional[float] = None
    max_profit_simulated: Optional[float] = None
    giveback_value: Optional[float] = None
    was_ever_in_profit: bool
    capture_ratio: Optional[float] = None
    simulated_result: Optional[float] = None


class MaximumProfitSimulationRead(BaseModel):
    summary: SimulationSummaryRead
    equity_points: list[SimulationEquityPointRead]
    trade_rows: list[SimulationTradeRowRead]


class HoldPositionSimulationSummaryRead(BaseModel):
    market: str
    positions_count: int
    eligible_positions_count: int
    covered_positions_count: int
    missing_positions_count: int
    m1_start: Optional[str] = None
    m1_end: Optional[str] = None
    usd_per_1_price_move_per_1_lot: Optional[float] = None
    tp_hit_count: int
    sl_hit_count: int
    ambiguous_count: int
    neither_hit_count: int
    tp_hit_pct: Optional[float] = None
    sl_hit_pct: Optional[float] = None
    avg_minutes_to_tp: Optional[float] = None
    avg_minutes_to_sl: Optional[float] = None
    total_extra_pnl_to_tp: Optional[float] = None
    total_extra_pnl_to_sl: Optional[float] = None


class HoldPositionSimulationTradeRowRead(BaseModel):
    ticket: str
    symbol_root: Optional[str] = None
    side: Optional[str] = None
    open_time: Optional[datetime] = None
    close_time: Optional[datetime] = None
    volume: Optional[float] = None
    exit_price: Optional[float] = None
    tp: Optional[float] = None
    sl: Optional[float] = None
    simulation_end_time: Optional[datetime] = None
    simulation_close_price: Optional[float] = None
    tp_hit: bool
    sl_hit: bool
    minutes_to_tp: Optional[float] = None
    minutes_to_sl: Optional[float] = None
    extra_move_to_tp: Optional[float] = None
    extra_move_to_sl: Optional[float] = None
    extra_pnl_to_tp: Optional[float] = None
    extra_pnl_to_sl: Optional[float] = None
    data_found: bool
    eligible: bool
    outcome: str


class HoldPositionSimulationRead(BaseModel):
    summary: HoldPositionSimulationSummaryRead
    trade_rows: list[HoldPositionSimulationTradeRowRead]


class DeepAssistantAnalyzeRequest(BaseModel):
    project_name: Optional[str] = None
    dashboard_context: str


class DeepAssistantAnalyzeRead(BaseModel):
    model: str
    analysis: str
