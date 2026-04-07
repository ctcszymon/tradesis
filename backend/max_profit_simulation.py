import re
from io import StringIO
from pathlib import Path
from typing import Any

import pandas as pd

from models import Trade


def _normalize_text(value: Any) -> str:
    if value is None:
        return ""

    text = str(value).strip()
    text = text.replace("\xa0", " ")
    text = re.sub(r"\s+", " ", text)
    return text


def _safe_round(value, digits=2):
    if pd.isna(value):
        return None
    return round(float(value), digits)


def get_symbol_root(symbol: str | None) -> str | None:
    normalized = _normalize_text(symbol)
    if not normalized:
        return None
    return normalized.split(".")[0].upper()


def get_project_markets(trades: list[Trade]) -> list[str]:
    markets = sorted(
        {
            symbol_root
            for symbol_root in (get_symbol_root(trade.symbol) for trade in trades)
            if symbol_root
        }
    )
    return markets


def _read_text_file_any_encoding(file_path: str) -> str:
    encodings = ["utf-8", "utf-16", "utf-16le", "utf-16be", "cp1250", "cp1252", "latin1"]

    for encoding in encodings:
        try:
            return Path(file_path).read_text(encoding=encoding)
        except Exception:
            continue

    return Path(file_path).read_text(encoding="utf-8", errors="ignore")


def _normalize_m1_columns(df: pd.DataFrame) -> pd.DataFrame:
    normalized_columns = []
    for column in df.columns:
        text = _normalize_text(column).lower().replace("<", "").replace(">", "")
        normalized_columns.append(text)
    df.columns = normalized_columns
    return df


def load_mt5_m1_file(file_path: str) -> pd.DataFrame:
    if not Path(file_path).exists():
        raise FileNotFoundError(f"Nie znaleziono pliku M1: {file_path}")

    raw_text = _read_text_file_any_encoding(file_path)
    separators_to_try = [",", ";", "\t"]
    parsed_df = None

    for separator in separators_to_try:
        try:
            temp_df = pd.read_csv(StringIO(raw_text), sep=separator)
            temp_df = _normalize_m1_columns(temp_df)
            columns = set(temp_df.columns)

            if {"date", "time", "open", "high", "low", "close"}.issubset(columns):
                parsed_df = temp_df
                break
        except Exception:
            continue

    if parsed_df is None:
        try:
            temp_df = pd.read_csv(StringIO(raw_text), delim_whitespace=True)
            temp_df = _normalize_m1_columns(temp_df)
            columns = set(temp_df.columns)

            if {"date", "time", "open", "high", "low", "close"}.issubset(columns):
                parsed_df = temp_df
        except Exception:
            parsed_df = None

    if parsed_df is None:
        raise ValueError(
            "Nie udalo sie odczytac pliku M1. Plik musi zawierac kolumny DATE, TIME, OPEN, HIGH, LOW, CLOSE."
        )

    parsed_df["datetime"] = pd.to_datetime(
        parsed_df["date"].astype(str).str.strip() + " " + parsed_df["time"].astype(str).str.strip(),
        errors="coerce",
    )

    for column in ["open", "high", "low", "close"]:
        parsed_df[column] = pd.to_numeric(parsed_df[column], errors="coerce")

    parsed_df = parsed_df.dropna(subset=["datetime", "open", "high", "low", "close"]).copy()
    parsed_df = parsed_df.sort_values("datetime").reset_index(drop=True)

    if parsed_df.empty:
        raise ValueError("Po wczytaniu pliku M1 nie ma zadnych poprawnych swiec.")

    return parsed_df


def _serialize_optional_datetime(value):
    if value is None or pd.isna(value):
        return None
    return pd.Timestamp(value).isoformat()


def _simulate_single_trade(
    trade: Trade,
    m1_df: pd.DataFrame,
    usd_per_1_price_move_per_1_lot: float,
):
    if not trade.open_time or not trade.close_time:
        return {
            "ticket": trade.ticket,
            "symbol_root": get_symbol_root(trade.symbol),
            "side": trade.side,
            "open_time": trade.open_time,
            "close_time": trade.close_time,
            "entry_price": trade.open_price,
            "exit_price": trade.close_price,
            "volume": trade.size,
            "final_result": trade.net_result or 0.0,
            "max_favorable_price": None,
            "max_favorable_move": None,
            "max_profit_simulated": None,
            "max_adverse_price": None,
            "max_adverse_move": None,
            "giveback_value": None,
            "was_ever_in_profit": False,
            "capture_ratio": None,
            "data_found": False,
        }

    side = (trade.side or "").upper()
    entry_price = float(trade.open_price or 0.0)
    exit_price = float(trade.close_price or 0.0)
    volume = float(trade.size or 0.0)
    final_result = float(trade.net_result or 0.0)

    life_df = m1_df[(m1_df["datetime"] >= trade.open_time) & (m1_df["datetime"] <= trade.close_time)].copy()

    if life_df.empty:
        return {
            "ticket": trade.ticket,
            "symbol_root": get_symbol_root(trade.symbol),
            "side": side,
            "open_time": trade.open_time,
            "close_time": trade.close_time,
            "entry_price": entry_price,
            "exit_price": exit_price,
            "volume": volume,
            "final_result": final_result,
            "max_favorable_price": None,
            "max_favorable_move": None,
            "max_profit_simulated": None,
            "max_adverse_price": None,
            "max_adverse_move": None,
            "giveback_value": None,
            "was_ever_in_profit": False,
            "capture_ratio": None,
            "data_found": False,
        }

    if side == "BUY":
        max_favorable_price = float(life_df["high"].max())
        max_adverse_price = float(life_df["low"].min())
        max_favorable_move = max_favorable_price - entry_price
        max_adverse_move = entry_price - max_adverse_price
    elif side == "SELL":
        max_favorable_price = float(life_df["low"].min())
        max_adverse_price = float(life_df["high"].max())
        max_favorable_move = entry_price - max_favorable_price
        max_adverse_move = max_adverse_price - entry_price
    else:
        max_favorable_price = None
        max_adverse_price = None
        max_favorable_move = None
        max_adverse_move = None

    if max_favorable_move is None:
        max_profit_simulated = None
        was_ever_in_profit = False
    else:
        max_favorable_move = max(0.0, max_favorable_move)
        max_profit_simulated = max_favorable_move * usd_per_1_price_move_per_1_lot * volume
        was_ever_in_profit = max_profit_simulated > 0

    if max_adverse_move is not None:
        max_adverse_move = max(0.0, max_adverse_move)

    if max_profit_simulated is not None and was_ever_in_profit:
        giveback_value = max_profit_simulated - final_result
        capture_ratio = final_result / max_profit_simulated if max_profit_simulated != 0 else None
    else:
        giveback_value = None
        capture_ratio = None

    return {
        "ticket": trade.ticket,
        "symbol_root": get_symbol_root(trade.symbol),
        "side": side,
        "open_time": trade.open_time,
        "close_time": trade.close_time,
        "entry_price": entry_price,
        "exit_price": exit_price,
        "volume": volume,
        "final_result": final_result,
        "max_favorable_price": _safe_round(max_favorable_price, 5) if max_favorable_price is not None else None,
        "max_favorable_move": _safe_round(max_favorable_move, 5) if max_favorable_move is not None else None,
        "max_profit_simulated": _safe_round(max_profit_simulated, 2) if max_profit_simulated is not None else None,
        "max_adverse_price": _safe_round(max_adverse_price, 5) if max_adverse_price is not None else None,
        "max_adverse_move": _safe_round(max_adverse_move, 5) if max_adverse_move is not None else None,
        "giveback_value": _safe_round(giveback_value, 2) if giveback_value is not None else None,
        "was_ever_in_profit": was_ever_in_profit,
        "capture_ratio": _safe_round(capture_ratio, 4) if capture_ratio is not None else None,
        "data_found": True,
    }


def simulate_max_profit(
    trades: list[Trade],
    market: str,
    m1_file_path: str,
    usd_per_1_price_move_per_1_lot: float,
):
    market_upper = _normalize_text(market).upper()
    filtered_trades = [trade for trade in trades if get_symbol_root(trade.symbol) == market_upper]

    if not filtered_trades:
        raise ValueError("Brak pozycji dla wybranego rynku w statementcie.")

    m1_df = load_mt5_m1_file(m1_file_path)
    results = [
        _simulate_single_trade(trade, m1_df, usd_per_1_price_move_per_1_lot)
        for trade in filtered_trades
    ]

    result_df = pd.DataFrame(results)
    if result_df.empty:
        raise ValueError("Nie udalo sie policzyc symulacji.")

    result_df["simulated_result"] = result_df.apply(
        lambda row: row["max_profit_simulated"]
        if (pd.notna(row["max_profit_simulated"]) and row["max_profit_simulated"] > 0)
        else row["final_result"],
        axis=1,
    )
    result_df["simulated_75_result"] = result_df.apply(
        lambda row: (row["max_profit_simulated"] * 0.75)
        if (pd.notna(row["max_profit_simulated"]) and row["max_profit_simulated"] > 0)
        else row["final_result"],
        axis=1,
    )
    result_df["simulated_50_result"] = result_df.apply(
        lambda row: (row["max_profit_simulated"] * 0.50)
        if (pd.notna(row["max_profit_simulated"]) and row["max_profit_simulated"] > 0)
        else row["final_result"],
        axis=1,
    )

    result_df = result_df.sort_values(by=["open_time", "ticket"]).reset_index(drop=True)
    result_df["real_equity"] = result_df["final_result"].fillna(0).cumsum()
    result_df["simulated_equity"] = result_df["simulated_result"].fillna(0).cumsum()
    result_df["simulated_75_equity"] = result_df["simulated_75_result"].fillna(0).cumsum()
    result_df["simulated_50_equity"] = result_df["simulated_50_result"].fillna(0).cumsum()

    real_result = result_df["final_result"].fillna(0).sum()
    simulated_result = result_df["simulated_result"].fillna(0).sum()
    simulated_75_result = result_df["simulated_75_result"].fillna(0).sum()
    simulated_50_result = result_df["simulated_50_result"].fillna(0).sum()

    ever_in_profit_count = int(result_df["was_ever_in_profit"].fillna(False).sum())
    lost_from_peak_count = int(
        (
            (result_df["was_ever_in_profit"] == True)
            & (result_df["giveback_value"].fillna(0) > 0)
        ).sum()
    )

    avg_giveback = result_df["giveback_value"].dropna().mean()
    biggest_giveback = result_df["giveback_value"].dropna().max()

    summary = {
        "market": market_upper,
        "positions_count": int(len(result_df)),
        "covered_positions_count": int(result_df["data_found"].fillna(False).sum()),
        "missing_positions_count": int((~result_df["data_found"].fillna(False)).sum()),
        "m1_start": _serialize_optional_datetime(m1_df["datetime"].min() if not m1_df.empty else None),
        "m1_end": _serialize_optional_datetime(m1_df["datetime"].max() if not m1_df.empty else None),
        "real_result": _safe_round(real_result, 2),
        "simulated_result": _safe_round(simulated_result, 2),
        "simulated_75_result": _safe_round(simulated_75_result, 2),
        "simulated_50_result": _safe_round(simulated_50_result, 2),
        "extra_potential_full": _safe_round(simulated_result - real_result, 2),
        "extra_potential_75": _safe_round(simulated_75_result - real_result, 2),
        "extra_potential_50": _safe_round(simulated_50_result - real_result, 2),
        "ever_in_profit_count": ever_in_profit_count,
        "lost_from_peak_count": lost_from_peak_count,
        "avg_giveback": _safe_round(avg_giveback, 2) if pd.notna(avg_giveback) else None,
        "biggest_giveback": _safe_round(biggest_giveback, 2) if pd.notna(biggest_giveback) else None,
    }

    equity_points = []
    for _, row in result_df.iterrows():
        open_time = row["open_time"]
        label = None if pd.isna(open_time) else pd.Timestamp(open_time).isoformat()
        equity_points.append(
            {
                "label": label,
                "real_equity": _safe_round(row["real_equity"], 2) or 0.0,
                "simulated_equity": _safe_round(row["simulated_equity"], 2) or 0.0,
                "simulated_75_equity": _safe_round(row["simulated_75_equity"], 2) or 0.0,
                "simulated_50_equity": _safe_round(row["simulated_50_equity"], 2) or 0.0,
            }
        )

    trade_rows = []
    for _, row in result_df.iterrows():
        trade_rows.append(
            {
                "ticket": str(row.get("ticket") or ""),
                "symbol_root": row.get("symbol_root"),
                "side": row.get("side"),
                "open_time": None if pd.isna(row.get("open_time")) else pd.Timestamp(row.get("open_time")).to_pydatetime(),
                "close_time": None if pd.isna(row.get("close_time")) else pd.Timestamp(row.get("close_time")).to_pydatetime(),
                "entry_price": _safe_round(row.get("entry_price"), 5),
                "exit_price": _safe_round(row.get("exit_price"), 5),
                "volume": _safe_round(row.get("volume"), 2),
                "final_result": _safe_round(row.get("final_result"), 2),
                "max_favorable_price": _safe_round(row.get("max_favorable_price"), 5),
                "max_favorable_move": _safe_round(row.get("max_favorable_move"), 5),
                "max_profit_simulated": _safe_round(row.get("max_profit_simulated"), 2),
                "giveback_value": _safe_round(row.get("giveback_value"), 2),
                "was_ever_in_profit": bool(row.get("was_ever_in_profit")),
                "capture_ratio": _safe_round(row.get("capture_ratio"), 4),
                "simulated_result": _safe_round(row.get("simulated_result"), 2),
            }
        )

    return {
        "summary": summary,
        "equity_points": equity_points,
        "trade_rows": trade_rows,
    }


def _simulate_hold_single_trade(
    trade: Trade,
    m1_df: pd.DataFrame,
    usd_per_1_price_move_per_1_lot: float,
):
    tp = trade.tp
    sl = trade.sl
    close_time = trade.close_time
    close_price = trade.close_price
    side = (trade.side or "").upper()

    if not close_time or close_price is None or tp is None or tp <= 0 or side not in {"BUY", "SELL"}:
        return {
            "ticket": trade.ticket,
            "symbol_root": get_symbol_root(trade.symbol),
            "side": trade.side,
            "open_time": trade.open_time,
            "close_time": trade.close_time,
            "volume": trade.size,
            "exit_price": trade.close_price,
            "tp": trade.tp,
            "simulation_end_time": None,
            "simulation_close_price": None,
            "tp_hit": False,
            "sl_hit": False,
            "minutes_to_tp": None,
            "minutes_to_sl": None,
            "extra_move_to_tp": None,
            "extra_move_to_sl": None,
            "extra_pnl_to_tp": None,
            "extra_pnl_to_sl": None,
            "data_found": False,
            "eligible": False,
            "outcome": "missing_tp",
        }

    hold_df = m1_df[m1_df["datetime"] > close_time].copy()

    if hold_df.empty:
        return {
            "ticket": trade.ticket,
            "symbol_root": get_symbol_root(trade.symbol),
            "side": side,
            "open_time": trade.open_time,
            "close_time": trade.close_time,
            "volume": trade.size,
            "exit_price": float(close_price),
            "tp": float(tp),
            "simulation_end_time": None,
            "simulation_close_price": None,
            "tp_hit": False,
            "sl_hit": False,
            "minutes_to_tp": None,
            "minutes_to_sl": None,
            "extra_move_to_tp": None,
            "extra_move_to_sl": None,
            "extra_pnl_to_tp": None,
            "extra_pnl_to_sl": None,
            "data_found": False,
            "eligible": True,
            "outcome": "no_data",
        }

    tp_hit_row = None
    sl_hit_row = None
    volume = float(trade.size or 0.0)
    if side == "BUY":
        hit_rows = hold_df[hold_df["high"] >= tp]
        extra_move_to_tp = float(tp) - float(close_price)
        if sl is not None and sl > 0:
            sl_rows = hold_df[hold_df["low"] <= sl]
            if not sl_rows.empty:
                sl_hit_row = sl_rows.iloc[0]
            extra_move_to_sl = float(close_price) - float(sl)
        else:
            extra_move_to_sl = None
    else:
        hit_rows = hold_df[hold_df["low"] <= tp]
        extra_move_to_tp = float(close_price) - float(tp)
        if sl is not None and sl > 0:
            sl_rows = hold_df[hold_df["high"] >= sl]
            if not sl_rows.empty:
                sl_hit_row = sl_rows.iloc[0]
            extra_move_to_sl = float(sl) - float(close_price)
        else:
            extra_move_to_sl = None

    if not hit_rows.empty:
        tp_hit_row = hit_rows.iloc[0]

    simulation_close_price = float(hold_df.iloc[-1]["close"])
    simulation_end_time = pd.Timestamp(hold_df.iloc[-1]["datetime"])
    minutes_to_tp = None
    minutes_to_sl = None
    if tp_hit_row is not None:
        minutes_to_tp = max(
            0.0,
            (pd.Timestamp(tp_hit_row["datetime"]) - pd.Timestamp(close_time)).total_seconds() / 60.0,
        )
    if sl_hit_row is not None:
        minutes_to_sl = max(
            0.0,
            (pd.Timestamp(sl_hit_row["datetime"]) - pd.Timestamp(close_time)).total_seconds() / 60.0,
        )

    extra_pnl_to_tp = (
        extra_move_to_tp * usd_per_1_price_move_per_1_lot * volume
        if extra_move_to_tp is not None
        else None
    )
    extra_pnl_to_sl = (
        extra_move_to_sl * usd_per_1_price_move_per_1_lot * volume
        if extra_move_to_sl is not None
        else None
    )

    if tp_hit_row is not None and sl_hit_row is not None:
        tp_hit_time = pd.Timestamp(tp_hit_row["datetime"])
        sl_hit_time = pd.Timestamp(sl_hit_row["datetime"])
        if tp_hit_time < sl_hit_time:
            outcome = "tp_hit"
        elif sl_hit_time < tp_hit_time:
            outcome = "sl_hit"
        else:
            outcome = "ambiguous"
    elif tp_hit_row is not None:
        outcome = "tp_hit"
    elif sl_hit_row is not None:
        outcome = "sl_hit"
    else:
        outcome = "neither_hit"

    return {
        "ticket": trade.ticket,
        "symbol_root": get_symbol_root(trade.symbol),
        "side": side,
        "open_time": trade.open_time,
        "close_time": trade.close_time,
        "volume": _safe_round(volume, 2),
        "exit_price": _safe_round(close_price, 5),
        "tp": _safe_round(tp, 5),
        "sl": _safe_round(sl, 5) if sl is not None else None,
        "simulation_end_time": simulation_end_time,
        "simulation_close_price": _safe_round(simulation_close_price, 5),
        "tp_hit": outcome == "tp_hit",
        "sl_hit": outcome == "sl_hit",
        "minutes_to_tp": _safe_round(minutes_to_tp, 2) if minutes_to_tp is not None else None,
        "minutes_to_sl": _safe_round(minutes_to_sl, 2) if minutes_to_sl is not None else None,
        "extra_move_to_tp": _safe_round(extra_move_to_tp, 5),
        "extra_move_to_sl": _safe_round(extra_move_to_sl, 5) if extra_move_to_sl is not None else None,
        "extra_pnl_to_tp": _safe_round(extra_pnl_to_tp, 2) if extra_pnl_to_tp is not None else None,
        "extra_pnl_to_sl": _safe_round(extra_pnl_to_sl, 2) if extra_pnl_to_sl is not None else None,
        "data_found": True,
        "eligible": True,
        "outcome": outcome,
    }


def simulate_hold_positions(
    trades: list[Trade],
    market: str,
    m1_file_path: str,
    usd_per_1_price_move_per_1_lot: float,
):
    if usd_per_1_price_move_per_1_lot <= 0:
        raise ValueError("USD per move musi byc dodatni.")

    market_upper = _normalize_text(market).upper()
    filtered_trades = [trade for trade in trades if get_symbol_root(trade.symbol) == market_upper]

    if not filtered_trades:
        raise ValueError("Brak pozycji dla wybranego rynku w statementcie.")

    m1_df = load_mt5_m1_file(m1_file_path)
    results = [
        _simulate_hold_single_trade(trade, m1_df, usd_per_1_price_move_per_1_lot)
        for trade in filtered_trades
    ]
    result_df = pd.DataFrame(results)

    if result_df.empty:
        raise ValueError("Nie udalo sie policzyc hold simulation.")

    eligible_df = result_df[result_df["eligible"] == True].copy()
    covered_df = eligible_df[eligible_df["data_found"] == True].copy()
    tp_hit_df = covered_df[covered_df["outcome"] == "tp_hit"].copy()
    sl_hit_df = covered_df[covered_df["outcome"] == "sl_hit"].copy()
    ambiguous_df = covered_df[covered_df["outcome"] == "ambiguous"].copy()
    neither_hit_df = covered_df[covered_df["outcome"] == "neither_hit"].copy()
    total_extra_pnl_to_tp = tp_hit_df["extra_pnl_to_tp"].dropna().sum() if not tp_hit_df.empty else 0.0
    total_extra_pnl_to_sl = sl_hit_df["extra_pnl_to_sl"].dropna().sum() if not sl_hit_df.empty else 0.0

    summary = {
        "market": market_upper,
        "positions_count": int(len(result_df)),
        "eligible_positions_count": int(len(eligible_df)),
        "covered_positions_count": int(len(covered_df)),
        "missing_positions_count": int(len(eligible_df) - len(covered_df)),
        "m1_start": _serialize_optional_datetime(m1_df["datetime"].min() if not m1_df.empty else None),
        "m1_end": _serialize_optional_datetime(m1_df["datetime"].max() if not m1_df.empty else None),
        "usd_per_1_price_move_per_1_lot": _safe_round(usd_per_1_price_move_per_1_lot, 2),
        "tp_hit_count": int(len(tp_hit_df)),
        "sl_hit_count": int(len(sl_hit_df)),
        "ambiguous_count": int(len(ambiguous_df)),
        "neither_hit_count": int(len(neither_hit_df)),
        "tp_hit_pct": _safe_round((len(tp_hit_df) / len(covered_df)) * 100, 2) if len(covered_df) > 0 else None,
        "sl_hit_pct": _safe_round((len(sl_hit_df) / len(covered_df)) * 100, 2) if len(covered_df) > 0 else None,
        "avg_minutes_to_tp": _safe_round(tp_hit_df["minutes_to_tp"].dropna().mean(), 2) if not tp_hit_df.empty else None,
        "avg_minutes_to_sl": _safe_round(sl_hit_df["minutes_to_sl"].dropna().mean(), 2) if not sl_hit_df.empty else None,
        "total_extra_pnl_to_tp": _safe_round(total_extra_pnl_to_tp, 2),
        "total_extra_pnl_to_sl": _safe_round(total_extra_pnl_to_sl, 2),
    }

    rows = []
    for _, row in result_df.sort_values(by=["close_time", "ticket"]).iterrows():
        rows.append(
            {
                "ticket": str(row.get("ticket") or ""),
                "symbol_root": row.get("symbol_root"),
                "side": row.get("side"),
                "open_time": None if pd.isna(row.get("open_time")) else pd.Timestamp(row.get("open_time")).to_pydatetime(),
                "close_time": None if pd.isna(row.get("close_time")) else pd.Timestamp(row.get("close_time")).to_pydatetime(),
                "volume": _safe_round(row.get("volume"), 2),
                "exit_price": _safe_round(row.get("exit_price"), 5),
                "tp": _safe_round(row.get("tp"), 5),
                "sl": _safe_round(row.get("sl"), 5),
                "simulation_end_time": None if pd.isna(row.get("simulation_end_time")) else pd.Timestamp(row.get("simulation_end_time")).to_pydatetime(),
                "simulation_close_price": _safe_round(row.get("simulation_close_price"), 5),
                "tp_hit": bool(row.get("tp_hit")),
                "sl_hit": bool(row.get("sl_hit")),
                "minutes_to_tp": _safe_round(row.get("minutes_to_tp"), 2),
                "minutes_to_sl": _safe_round(row.get("minutes_to_sl"), 2),
                "extra_move_to_tp": _safe_round(row.get("extra_move_to_tp"), 5),
                "extra_move_to_sl": _safe_round(row.get("extra_move_to_sl"), 5),
                "extra_pnl_to_tp": _safe_round(row.get("extra_pnl_to_tp"), 2),
                "extra_pnl_to_sl": _safe_round(row.get("extra_pnl_to_sl"), 2),
                "data_found": bool(row.get("data_found")),
                "eligible": bool(row.get("eligible")),
                "outcome": str(row.get("outcome") or ""),
            }
        )

    return {
        "summary": summary,
        "trade_rows": rows,
    }
