from datetime import datetime

from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.orm import relationship

from database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, nullable=False, unique=True, index=True)
    password_hash = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    projects = relationship("Project", back_populates="user", cascade="all, delete-orphan")
    sessions = relationship("UserSession", back_populates="user", cascade="all, delete-orphan")


class UserSession(Base):
    __tablename__ = "user_sessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    token_hash = Column(String, nullable=False, unique=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    expires_at = Column(DateTime, nullable=False)

    user = relationship("User", back_populates="sessions")


class Project(Base):
    """
    Minimalny model projektu.
    """

    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    name = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    user = relationship("User", back_populates="projects")
    trades = relationship("Trade", back_populates="project", cascade="all, delete-orphan")
    statement_summary = relationship(
        "StatementSummary",
        back_populates="project",
        cascade="all, delete-orphan",
        uselist=False,
    )
    balance_operations = relationship(
        "BalanceOperation",
        back_populates="project",
        cascade="all, delete-orphan",
    )
    open_trades = relationship(
        "OpenTrade",
        back_populates="project",
        cascade="all, delete-orphan",
    )
    order_records = relationship(
        "OrderRecord",
        back_populates="project",
        cascade="all, delete-orphan",
    )


class Trade(Base):
    """
    Model pojedynczej zamkniętej transakcji zapisanej po imporcie statementu.
    """

    __tablename__ = "trades"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False)

    ticket = Column(String, nullable=False)
    open_time = Column(DateTime, nullable=True)
    close_time = Column(DateTime, nullable=True)

    symbol = Column(String, nullable=True)
    side = Column(String, nullable=True)
    size = Column(Float, nullable=True)

    open_price = Column(Float, nullable=True)
    close_price = Column(Float, nullable=True)
    sl = Column(Float, nullable=True)
    tp = Column(Float, nullable=True)

    commission = Column(Float, default=0.0)
    taxes = Column(Float, default=0.0)
    swap = Column(Float, default=0.0)
    profit = Column(Float, default=0.0)
    net_result = Column(Float, default=0.0)

    duration_minutes = Column(Float, nullable=True)
    weekday = Column(String, nullable=True)
    open_hour = Column(Integer, nullable=True)
    close_hour = Column(Integer, nullable=True)
    comment = Column(String, nullable=True)
    close_reason = Column(String, nullable=True)

    project = relationship("Project", back_populates="trades")


class StatementSummary(Base):
    """
    Snapshot danych konta i statystyk wyliczonych przez statement.
    """

    __tablename__ = "statement_summaries"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False, unique=True)

    account_number = Column(String, nullable=True)
    account_name = Column(String, nullable=True)
    currency = Column(String, nullable=True)
    leverage = Column(String, nullable=True)
    statement_generated_at = Column(DateTime, nullable=True)

    deposit_withdrawal = Column(Float, nullable=True)
    credit_facility = Column(Float, nullable=True)
    closed_trade_pl = Column(Float, nullable=True)
    floating_pl = Column(Float, nullable=True)
    margin = Column(Float, nullable=True)
    balance = Column(Float, nullable=True)
    equity = Column(Float, nullable=True)
    free_margin = Column(Float, nullable=True)

    gross_profit = Column(Float, nullable=True)
    gross_loss = Column(Float, nullable=True)
    total_net_profit = Column(Float, nullable=True)
    profit_factor = Column(Float, nullable=True)
    expected_payoff = Column(Float, nullable=True)

    absolute_drawdown = Column(Float, nullable=True)
    maximal_drawdown_value = Column(Float, nullable=True)
    maximal_drawdown_pct = Column(Float, nullable=True)
    relative_drawdown_pct = Column(Float, nullable=True)
    relative_drawdown_value = Column(Float, nullable=True)

    total_trades = Column(Integer, nullable=True)
    short_positions = Column(Integer, nullable=True)
    short_positions_won_pct = Column(Float, nullable=True)
    long_positions = Column(Integer, nullable=True)
    long_positions_won_pct = Column(Float, nullable=True)
    profit_trades_count = Column(Integer, nullable=True)
    profit_trades_pct = Column(Float, nullable=True)
    loss_trades_count = Column(Integer, nullable=True)
    loss_trades_pct = Column(Float, nullable=True)

    largest_profit_trade = Column(Float, nullable=True)
    largest_loss_trade = Column(Float, nullable=True)
    average_profit_trade = Column(Float, nullable=True)
    average_loss_trade = Column(Float, nullable=True)

    maximum_consecutive_wins_count = Column(Integer, nullable=True)
    maximum_consecutive_wins_value = Column(Float, nullable=True)
    maximum_consecutive_losses_count = Column(Integer, nullable=True)
    maximum_consecutive_losses_value = Column(Float, nullable=True)

    maximal_consecutive_profit_value = Column(Float, nullable=True)
    maximal_consecutive_profit_count = Column(Integer, nullable=True)
    maximal_consecutive_loss_value = Column(Float, nullable=True)
    maximal_consecutive_loss_count = Column(Integer, nullable=True)

    average_consecutive_wins = Column(Float, nullable=True)
    average_consecutive_losses = Column(Float, nullable=True)

    project = relationship("Project", back_populates="statement_summary")


class BalanceOperation(Base):
    """
    Operacje balance / transfer / deposit z sekcji Closed Transactions.
    """

    __tablename__ = "balance_operations"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False)

    ticket = Column(String, nullable=False)
    time = Column(DateTime, nullable=True)
    operation_type = Column(String, nullable=True)
    description = Column(String, nullable=True)
    amount = Column(Float, nullable=True)

    project = relationship("Project", back_populates="balance_operations")


class OpenTrade(Base):
    """
    Otwarte pozycje z sekcji Open Trades.
    """

    __tablename__ = "open_trades"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False)

    ticket = Column(String, nullable=False)
    open_time = Column(DateTime, nullable=True)
    order_type = Column(String, nullable=True)
    size = Column(Float, nullable=True)
    symbol = Column(String, nullable=True)
    open_price = Column(Float, nullable=True)
    sl = Column(Float, nullable=True)
    tp = Column(Float, nullable=True)
    current_price = Column(Float, nullable=True)
    commission = Column(Float, nullable=True)
    taxes = Column(Float, nullable=True)
    swap = Column(Float, nullable=True)
    profit = Column(Float, nullable=True)
    comment = Column(String, nullable=True)
    status = Column(String, nullable=True)

    project = relationship("Project", back_populates="open_trades")


class OrderRecord(Base):
    """
    Pending / working / cancelled orders.
    """

    __tablename__ = "order_records"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False)

    ticket = Column(String, nullable=False)
    open_time = Column(DateTime, nullable=True)
    close_time = Column(DateTime, nullable=True)
    order_type = Column(String, nullable=True)
    size = Column(Float, nullable=True)
    symbol = Column(String, nullable=True)
    price = Column(Float, nullable=True)
    sl = Column(Float, nullable=True)
    tp = Column(Float, nullable=True)
    close_price = Column(Float, nullable=True)
    market_price = Column(Float, nullable=True)
    status = Column(String, nullable=True)
    comment = Column(String, nullable=True)

    project = relationship("Project", back_populates="order_records")
