import os
import re
from pathlib import Path
from typing import Any

import pandas as pd
from bs4 import BeautifulSoup
from sqlalchemy.orm import Session

from models import BalanceOperation, OpenTrade, OrderRecord, StatementSummary, Trade


EXPECTED_HEADER = [
    "Ticket",
    "Open Time",
    "Type",
    "Size",
    "Item",
    "Price",
    "S / L",
    "T / P",
    "Close Time",
    "Price",
    "Commission",
    "Taxes",
    "Swap",
    "Profit",
]

OPEN_TRADES_HEADER_START = ["Ticket", "Open Time", "Type", "Size", "Item", "Price", "S / L", "T / P"]


def _normalize_text(value: Any) -> str:
    if value is None:
        return ""

    text = str(value)
    text = text.replace("\xa0", " ")
    text = text.replace("\n", " ")
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def _parse_number(value: Any):
    text = _normalize_text(value)
    if not text:
        return None

    lowered = text.lower()
    if lowered in {"cancelled", "none", "nan"}:
        return None

    text = text.replace(" ", "")
    text = text.replace(",", "")

    try:
        return float(text)
    except Exception:
        return None


def _parse_datetime(value: Any):
    text = _normalize_text(value)
    if not text:
        return pd.NaT

    return pd.to_datetime(text, format="%Y.%m.%d %H:%M:%S", errors="coerce")


def _parse_statement_generated_at(value: str):
    text = _normalize_text(value)
    if not text:
        return pd.NaT

    for fmt in ("%Y %B %d, %H:%M", "%Y.%m.%d %H:%M"):
        parsed = pd.to_datetime(text, format=fmt, errors="coerce")
        if not pd.isna(parsed):
            return parsed

    return pd.to_datetime(text, errors="coerce")


def _parse_labeled_header_value(text: str, label: str) -> str:
    normalized = _normalize_text(text)
    prefix = f"{label}:"
    if normalized.startswith(prefix):
        return normalized[len(prefix):].strip()
    return ""


def _extract_close_reason(title: str):
    normalized = _normalize_text(title)
    match = re.search(r"\[([^\]]+)\]\s*$", normalized)
    if not match:
        return None
    return match.group(1).strip().upper()


def _extract_comment(title: str):
    normalized = _normalize_text(title)
    if not normalized:
        return None

    comment = re.sub(r"\[[^\]]+\]\s*$", "", normalized).strip()
    return comment or None


def _parse_count_pct_pair(text: str):
    match = re.match(r"^\s*(-?\d+)\s*\(([-\d.]+)%\)\s*$", _normalize_text(text))
    if not match:
        return None, None
    return int(match.group(1)), float(match.group(2))


def _parse_value_pct_pair(text: str):
    match = re.match(r"^\s*([-\d.\s,]+)\s*\(([-\d.]+)%\)\s*$", _normalize_text(text))
    if not match:
        return None, None
    return _parse_number(match.group(1)), float(match.group(2))


def _parse_count_value_pair(text: str):
    match = re.match(r"^\s*(-?\d+)\s*\(([-\d.\s,]+)\)\s*$", _normalize_text(text))
    if not match:
        return None, None
    return int(match.group(1)), _parse_number(match.group(2))


def _parse_value_count_pair(text: str):
    match = re.match(r"^\s*([-\d.\s,]+)\s*\(([-\d]+)\)\s*$", _normalize_text(text))
    if not match:
        return None, None
    return _parse_number(match.group(1)), int(match.group(2))


def _read_text_file_any_encoding(file_path: str) -> str:
    encodings = ["utf-8", "utf-16", "utf-16le", "utf-16be", "cp1250", "cp1252", "latin1"]

    for encoding in encodings:
        try:
            with open(file_path, "r", encoding=encoding, errors="strict") as file_handle:
                return file_handle.read()
        except Exception:
            continue

    with open(file_path, "r", encoding="utf-8", errors="ignore") as file_handle:
        return file_handle.read()


def _extract_rows_with_meta(file_path: str):
    html = _read_text_file_any_encoding(file_path)

    soup = BeautifulSoup(html, "html.parser")
    table = soup.find("table")
    if table is None:
        raise ValueError("W pliku nie znaleziono żadnej tabeli HTML.")

    rows = []
    for tr in table.find_all("tr"):
        cells = []
        for cell in tr.find_all(["td", "th"]):
            cells.append(
                {
                    "text": _normalize_text(cell.get_text(" ", strip=True)),
                    "title": _normalize_text(cell.get("title")),
                    "classes": [str(item).lower() for item in (cell.get("class") or [])],
                }
            )
        if cells:
            rows.append(cells)

    return rows


def _row_texts(row):
    return [cell["text"] for cell in row]


def _row_visible_texts(row):
    return [cell["text"] for cell in row if "hidden" not in set(cell.get("classes") or [])]


def _find_section_index(rows, section_name: str, row_text_getter=_row_texts):
    for idx, row in enumerate(rows):
        texts = row_text_getter(row)
        if texts and texts[0] == section_name:
            return idx
    raise ValueError(f"Nie znaleziono sekcji {section_name}")


def _extract_statement_summary(rows):
    header_row = _row_texts(rows[0])

    summary = {
        "account_number": _parse_labeled_header_value(header_row[0], "Account") if len(header_row) > 0 else None,
        "account_name": _parse_labeled_header_value(header_row[1], "Name") if len(header_row) > 1 else None,
        "currency": _parse_labeled_header_value(header_row[2], "Currency") if len(header_row) > 2 else None,
        "leverage": _parse_labeled_header_value(header_row[3], "Leverage") if len(header_row) > 3 else None,
        "statement_generated_at": None,
    }

    if len(header_row) > 4:
        generated_at = _parse_statement_generated_at(header_row[4])
        summary["statement_generated_at"] = None if pd.isna(generated_at) else generated_at.to_pydatetime()

    summary_idx = _find_section_index(rows, "Summary:")
    details_idx = _find_section_index(rows, "Details:")

    for row in rows[summary_idx + 1:details_idx]:
        texts = [text for text in _row_texts(row) if text]
        for i in range(0, len(texts) - 1, 2):
            label = texts[i].rstrip(":")
            value = texts[i + 1]
            if label == "Deposit/Withdrawal":
                summary["deposit_withdrawal"] = _parse_number(value)
            elif label == "Credit Facility":
                summary["credit_facility"] = _parse_number(value)
            elif label == "Closed Trade P/L":
                summary["closed_trade_pl"] = _parse_number(value)
            elif label == "Floating P/L":
                summary["floating_pl"] = _parse_number(value)
            elif label == "Margin":
                summary["margin"] = _parse_number(value)
            elif label == "Balance":
                summary["balance"] = _parse_number(value)
            elif label == "Equity":
                summary["equity"] = _parse_number(value)
            elif label == "Free Margin":
                summary["free_margin"] = _parse_number(value)

    detail_rows = [_row_texts(row) for row in rows[details_idx + 1:] if any(_row_texts(row))]

    for texts in detail_rows:
        if len(texts) < 2:
            continue

        if texts[0] == "Gross Profit:":
            summary["gross_profit"] = _parse_number(texts[1])
            summary["gross_loss"] = _parse_number(texts[3]) if len(texts) > 3 else None
            summary["total_net_profit"] = _parse_number(texts[5]) if len(texts) > 5 else None
        elif texts[0] == "Profit Factor:":
            summary["profit_factor"] = _parse_number(texts[1])
            summary["expected_payoff"] = _parse_number(texts[3]) if len(texts) > 3 else None
        elif texts[0] == "Absolute Drawdown:":
            summary["absolute_drawdown"] = _parse_number(texts[1])
            max_value, max_pct = _parse_value_pct_pair(texts[3]) if len(texts) > 3 else (None, None)
            summary["maximal_drawdown_value"] = max_value
            summary["maximal_drawdown_pct"] = max_pct
            rel_match = re.match(r"^\s*([-\d.]+)%\s*\(([-\d.\s,]+)\)\s*$", _normalize_text(texts[5]))
            if rel_match:
                summary["relative_drawdown_pct"] = float(rel_match.group(1))
                summary["relative_drawdown_value"] = _parse_number(rel_match.group(2))
        elif texts[0] == "Total Trades:":
            summary["total_trades"] = int(_parse_number(texts[1]) or 0)
            summary["short_positions"], summary["short_positions_won_pct"] = _parse_count_pct_pair(texts[3]) if len(texts) > 3 else (None, None)
            summary["long_positions"], summary["long_positions_won_pct"] = _parse_count_pct_pair(texts[5]) if len(texts) > 5 else (None, None)
        elif texts[0] == "Profit Trades (% of total):":
            summary["profit_trades_count"], summary["profit_trades_pct"] = _parse_count_pct_pair(texts[1])
            summary["loss_trades_count"], summary["loss_trades_pct"] = _parse_count_pct_pair(texts[3]) if len(texts) > 3 else (None, None)
        elif texts[0] == "Largest":
            summary["largest_profit_trade"] = _parse_number(texts[2]) if len(texts) > 2 else None
            summary["largest_loss_trade"] = _parse_number(texts[4]) if len(texts) > 4 else None
        elif texts[0] == "Average" and len(texts) > 1 and texts[1] == "profit trade:":
            summary["average_profit_trade"] = _parse_number(texts[2]) if len(texts) > 2 else None
            summary["average_loss_trade"] = _parse_number(texts[4]) if len(texts) > 4 else None
        elif texts[0] == "Maximum":
            wins_count, wins_value = _parse_count_value_pair(texts[2]) if len(texts) > 2 else (None, None)
            losses_count, losses_value = _parse_count_value_pair(texts[4]) if len(texts) > 4 else (None, None)
            summary["maximum_consecutive_wins_count"] = wins_count
            summary["maximum_consecutive_wins_value"] = wins_value
            summary["maximum_consecutive_losses_count"] = losses_count
            summary["maximum_consecutive_losses_value"] = losses_value
        elif texts[0] == "Maximal":
            profit_value, profit_count = _parse_value_count_pair(texts[2]) if len(texts) > 2 else (None, None)
            loss_value, loss_count = _parse_value_count_pair(texts[4]) if len(texts) > 4 else (None, None)
            summary["maximal_consecutive_profit_value"] = profit_value
            summary["maximal_consecutive_profit_count"] = profit_count
            summary["maximal_consecutive_loss_value"] = loss_value
            summary["maximal_consecutive_loss_count"] = loss_count
        elif texts[0] == "Average" and len(texts) > 1 and texts[1] == "consecutive wins:":
            summary["average_consecutive_wins"] = _parse_number(texts[2]) if len(texts) > 2 else None
            summary["average_consecutive_losses"] = _parse_number(texts[4]) if len(texts) > 4 else None

    return summary


def _extract_closed_section(rows):
    start_idx = _find_section_index(rows, "Closed Transactions:")
    end_idx = _find_section_index(rows, "Open Trades:")
    return rows[start_idx + 1:end_idx]


def _extract_open_section(rows):
    start_idx = _find_section_index(rows, "Open Trades:")
    end_idx = _find_section_index(rows, "Working Orders:")
    return rows[start_idx + 1:end_idx]


def _extract_working_orders_section(rows):
    start_idx = _find_section_index(rows, "Working Orders:")
    end_idx = _find_section_index(rows, "Summary:")
    return rows[start_idx + 1:end_idx]


def _is_trade_header(row):
    return _row_texts(row)[:14] == EXPECTED_HEADER


def _build_closed_trades_df(records):
    columns = [
        "ticket",
        "open_time",
        "type",
        "size",
        "symbol",
        "open_price",
        "sl",
        "tp",
        "close_time",
        "close_price",
        "commission",
        "taxes",
        "swap",
        "profit",
        "comment",
        "close_reason",
    ]

    df = pd.DataFrame(records, columns=columns)
    df["type_clean"] = df["type"].astype(str).str.strip().str.lower()
    df = df[df["type_clean"].isin({"buy", "sell"})].copy()

    if df.empty:
        raise ValueError("Po filtracji nie zostały żadne transakcje BUY/SELL.")

    df["open_time"] = df["open_time"].apply(_parse_datetime)
    df["close_time"] = df["close_time"].apply(_parse_datetime)

    numeric_cols = [
        "size",
        "open_price",
        "sl",
        "tp",
        "close_price",
        "commission",
        "taxes",
        "swap",
        "profit",
    ]

    for col in numeric_cols:
        df[col] = df[col].apply(_parse_number)

    df["ticket"] = df["ticket"].astype(str).str.strip()
    df["symbol"] = df["symbol"].astype(str).str.strip()
    df["side"] = df["type_clean"].str.upper()
    df["comment"] = df["comment"].apply(_normalize_text)
    df["close_reason"] = df["close_reason"].apply(_normalize_text)

    df["commission"] = df["commission"].fillna(0.0)
    df["taxes"] = df["taxes"].fillna(0.0)
    df["swap"] = df["swap"].fillna(0.0)
    df["profit"] = df["profit"].fillna(0.0)

    df["net_result"] = df["profit"] + df["commission"] + df["taxes"] + df["swap"]
    df["duration_minutes"] = (df["close_time"] - df["open_time"]).dt.total_seconds() / 60.0

    weekday_map = {
        "Monday": "Poniedziałek",
        "Tuesday": "Wtorek",
        "Wednesday": "Środa",
        "Thursday": "Czwartek",
        "Friday": "Piątek",
        "Saturday": "Sobota",
        "Sunday": "Niedziela",
    }

    df["weekday"] = df["open_time"].dt.day_name().map(weekday_map)
    df["open_hour"] = df["open_time"].dt.hour
    df["close_hour"] = df["close_time"].dt.hour

    return df.sort_values(by=["open_time", "ticket"]).reset_index(drop=True)


def _parse_closed_records(section_rows):
    records = []
    balance_operations = []
    order_records = []

    header_found = False
    for row in section_rows:
        texts = _row_texts(row)
        if _is_trade_header(row):
            header_found = True
            continue

        if not header_found or not texts:
            continue

        ticket = texts[0]
        if not re.fullmatch(r"\d+", _normalize_text(ticket)):
            continue

        row_title = row[0]["title"] if row else ""
        row_type = _normalize_text(texts[2]).lower() if len(texts) > 2 else ""

        if row_type in {"buy", "sell"} and len(texts) >= 14:
            records.append(
                texts[:14]
                + [
                    _extract_comment(row_title),
                    _extract_close_reason(row_title),
                ]
            )
            continue

        if row_type == "balance":
            balance_operations.append(
                {
                    "ticket": texts[0],
                    "time": texts[1] if len(texts) > 1 else None,
                    "operation_type": texts[2] if len(texts) > 2 else None,
                    "description": texts[3] if len(texts) > 3 else None,
                    "amount": texts[-1] if texts else None,
                }
            )
            continue

        order_records.append(
            {
                "ticket": texts[0],
                "open_time": texts[1] if len(texts) > 1 else None,
                "order_type": texts[2] if len(texts) > 2 else None,
                "size": texts[3] if len(texts) > 3 else None,
                "symbol": texts[4] if len(texts) > 4 else None,
                "price": texts[5] if len(texts) > 5 else None,
                "sl": texts[6] if len(texts) > 6 else None,
                "tp": texts[7] if len(texts) > 7 else None,
                "close_time": texts[8] if len(texts) > 8 else None,
                "close_price": texts[9] if len(texts) > 9 else None,
                "market_price": None,
                "status": texts[-1] if texts else None,
                "comment": _extract_comment(row_title),
            }
        )

    return _build_closed_trades_df(records), balance_operations, order_records


def _parse_open_trades(section_rows):
    open_trades = []
    header_found = False

    for row in section_rows:
        texts = _row_texts(row)
        if texts[:8] == OPEN_TRADES_HEADER_START:
            header_found = True
            continue

        if not header_found or not texts:
            continue

        if not re.fullmatch(r"\d+", _normalize_text(texts[0])):
            continue

        open_trades.append(
            {
                "ticket": texts[0],
                "open_time": texts[1] if len(texts) > 1 else None,
                "order_type": texts[2] if len(texts) > 2 else None,
                "size": texts[3] if len(texts) > 3 else None,
                "symbol": texts[4] if len(texts) > 4 else None,
                "open_price": texts[5] if len(texts) > 5 else None,
                "sl": texts[6] if len(texts) > 6 else None,
                "tp": texts[7] if len(texts) > 7 else None,
                "current_price": texts[9] if len(texts) > 9 else None,
                "commission": texts[10] if len(texts) > 10 else None,
                "taxes": texts[11] if len(texts) > 11 else None,
                "swap": texts[12] if len(texts) > 12 else None,
                "profit": texts[13] if len(texts) > 13 else None,
                "comment": _extract_comment(row[0]["title"]),
                "status": "open",
            }
        )

    return open_trades


def _parse_working_orders(section_rows):
    orders = []
    header_found = False

    for row in section_rows:
        texts = _row_texts(row)
        if texts[:8] == ["Ticket", "Open Time", "Type", "Size", "Item", "Price", "S / L", "T / P"]:
            header_found = True
            continue

        if not header_found or not texts:
            continue

        if texts[0] == "No transactions":
            continue

        if not re.fullmatch(r"\d+", _normalize_text(texts[0])):
            continue

        orders.append(
            {
                "ticket": texts[0],
                "open_time": texts[1] if len(texts) > 1 else None,
                "close_time": None,
                "order_type": texts[2] if len(texts) > 2 else None,
                "size": texts[3] if len(texts) > 3 else None,
                "symbol": texts[4] if len(texts) > 4 else None,
                "price": texts[5] if len(texts) > 5 else None,
                "sl": texts[6] if len(texts) > 6 else None,
                "tp": texts[7] if len(texts) > 7 else None,
                "close_price": None,
                "market_price": texts[8] if len(texts) > 8 else None,
                "status": "working",
                "comment": _extract_comment(row[0]["title"]),
            }
        )

    return orders


def _nonempty_visible_texts(row):
    return [text for text in _row_visible_texts(row) if text]


def _extract_mt5_positions_section(rows):
    start_idx = _find_section_index(rows, "Pozycje", row_text_getter=_nonempty_visible_texts)
    end_idx = _find_section_index(rows, "Zlecenia", row_text_getter=_nonempty_visible_texts)
    return rows[start_idx + 1:end_idx]


def _extract_mt5_deals_section(rows):
    start_idx = _find_section_index(rows, "Transakcje", row_text_getter=_nonempty_visible_texts)
    end_idx = _find_section_index(rows, "Saldo:", row_text_getter=_nonempty_visible_texts)
    return rows[start_idx + 1:end_idx]


def _extract_mt5_statement_summary(rows):
    header_pairs: dict[str, str] = {}

    for row in rows[:6]:
        texts = _nonempty_visible_texts(row)
        if len(texts) >= 2 and texts[0].endswith(":"):
            header_pairs[texts[0].rstrip(":")] = texts[1]

    account_value = header_pairs.get("Rachunek", "")
    account_number_match = re.match(r"^\s*(\d+)", account_value)
    currency_match = re.search(r"\(\s*([A-Z]+)\s*,", account_value)
    generated_at = _parse_statement_generated_at(header_pairs.get("Data", ""))

    summary = {
        "account_number": account_number_match.group(1) if account_number_match else None,
        "account_name": header_pairs.get("Nazwa"),
        "currency": currency_match.group(1) if currency_match else None,
        "leverage": None,
        "statement_generated_at": None if pd.isna(generated_at) else generated_at.to_pydatetime(),
        "deposit_withdrawal": None,
        "credit_facility": None,
        "closed_trade_pl": None,
        "floating_pl": None,
        "margin": None,
        "balance": None,
        "equity": None,
        "free_margin": None,
    }

    results_idx = _find_section_index(rows, "Wyniki", row_text_getter=_nonempty_visible_texts)

    for row in rows[:results_idx]:
        texts = _nonempty_visible_texts(row)
        if len(texts) < 2:
            continue

        if texts[0] == "Saldo:":
            summary["balance"] = _parse_number(texts[1])
            summary["free_margin"] = _parse_number(texts[3]) if len(texts) > 3 else None
        elif texts[0] == "Kredytowe środki:":
            summary["credit_facility"] = _parse_number(texts[1])
            summary["margin"] = _parse_number(texts[3]) if len(texts) > 3 else None
        elif texts[0] == "Pływający Profit/Ubytek:":
            summary["floating_pl"] = _parse_number(texts[1])
        elif texts[0] == "Kapitał:":
            summary["equity"] = _parse_number(texts[1])

    detail_rows = [_nonempty_visible_texts(row) for row in rows[results_idx + 1:] if any(_nonempty_visible_texts(row))]

    for texts in detail_rows:
        if len(texts) < 2:
            continue

        if texts[0] == "Zysk Netto Ogółem:":
            summary["total_net_profit"] = _parse_number(texts[1])
            summary["closed_trade_pl"] = _parse_number(texts[1])
            summary["gross_profit"] = _parse_number(texts[3]) if len(texts) > 3 else None
            summary["gross_loss"] = _parse_number(texts[5]) if len(texts) > 5 else None
        elif texts[0] == "Wskaźnik Zysku:":
            summary["profit_factor"] = _parse_number(texts[1])
            summary["expected_payoff"] = _parse_number(texts[3]) if len(texts) > 3 else None
        elif texts[0] == "Względne Obsunięcia Kapitału Salda:" and len(texts) >= 6:
            summary["absolute_drawdown"] = _parse_number(texts[1])
            max_value, max_pct = _parse_value_pct_pair(texts[3])
            summary["maximal_drawdown_value"] = max_value
            summary["maximal_drawdown_pct"] = max_pct
            rel_match = re.match(r"^\s*([-\d.]+)%\s*\(([-\d.\s,]+)\)\s*$", _normalize_text(texts[5]))
            if rel_match:
                summary["relative_drawdown_pct"] = float(rel_match.group(1))
                summary["relative_drawdown_value"] = _parse_number(rel_match.group(2))
        elif texts[0] == "Wszystkie Transakcje:":
            summary["total_trades"] = int(_parse_number(texts[1]) or 0)
            summary["short_positions"], summary["short_positions_won_pct"] = _parse_count_pct_pair(texts[3]) if len(texts) > 3 else (None, None)
            summary["long_positions"], summary["long_positions_won_pct"] = _parse_count_pct_pair(texts[5]) if len(texts) > 5 else (None, None)
        elif texts[0] == "Profit Trades (% całości):":
            summary["profit_trades_count"], summary["profit_trades_pct"] = _parse_count_pct_pair(texts[1])
            summary["loss_trades_count"], summary["loss_trades_pct"] = _parse_count_pct_pair(texts[3]) if len(texts) > 3 else (None, None)
        elif texts[0] == "Największy zyskowna transakcja:":
            summary["largest_profit_trade"] = _parse_number(texts[1])
            summary["largest_loss_trade"] = _parse_number(texts[3]) if len(texts) > 3 else None
        elif texts[0] == "Średnia zyskowna transakcja:":
            summary["average_profit_trade"] = _parse_number(texts[1])
            summary["average_loss_trade"] = _parse_number(texts[3]) if len(texts) > 3 else None
        elif texts[0] == "Maksimum kolejne wygrane ($):":
            wins_count, wins_value = _parse_count_value_pair(texts[1])
            losses_count, losses_value = _parse_count_value_pair(texts[3]) if len(texts) > 3 else (None, None)
            summary["maximum_consecutive_wins_count"] = wins_count
            summary["maximum_consecutive_wins_value"] = wins_value
            summary["maximum_consecutive_losses_count"] = losses_count
            summary["maximum_consecutive_losses_value"] = losses_value
        elif texts[0] == "Maksimum zysk (count):":
            profit_value, profit_count = _parse_value_count_pair(texts[1])
            loss_value, loss_count = _parse_value_count_pair(texts[3]) if len(texts) > 3 else (None, None)
            summary["maximal_consecutive_profit_value"] = profit_value
            summary["maximal_consecutive_profit_count"] = profit_count
            summary["maximal_consecutive_loss_value"] = loss_value
            summary["maximal_consecutive_loss_count"] = loss_count
        elif texts[0] == "Średnia kolejne wygrane:":
            summary["average_consecutive_wins"] = _parse_number(texts[1])
            summary["average_consecutive_losses"] = _parse_number(texts[3]) if len(texts) > 3 else None

    return summary


def _build_mt5_close_details_map_and_balance_ops(section_rows):
    close_details_map: dict[tuple[str, str, str, str, str], dict[str, str | None]] = {}
    balance_operations = []
    header_found = False

    for row in section_rows:
        texts = _row_visible_texts(row)
        if texts[:4] == ["Czas", "Umowa", "Instrument", "Typ"]:
            header_found = True
            continue

        if not header_found or len(texts) < 2:
            continue

        if pd.isna(_parse_datetime(texts[0])):
            continue

        row_type = _normalize_text(texts[3]).lower() if len(texts) > 3 else ""
        if row_type == "balance":
            balance_operations.append(
                {
                    "ticket": texts[1] if len(texts) > 1 else "",
                    "time": texts[0] if len(texts) > 0 else None,
                    "operation_type": texts[3] if len(texts) > 3 else None,
                    "description": texts[13] if len(texts) > 13 else None,
                    "amount": texts[11] if len(texts) > 11 else None,
                }
            )
            continue

        direction = _normalize_text(texts[4]).lower() if len(texts) > 4 else ""
        if direction != "out":
            continue

        key = (
            _normalize_text(texts[2]).upper(),
            _normalize_text(texts[0]),
            _normalize_text(texts[6]),
            _normalize_text(texts[5]),
            _normalize_text(texts[11]),
        )
        comment_text = texts[13] if len(texts) > 13 else None
        close_details_map[key] = {
            "comment": _extract_comment(comment_text),
            "close_reason": _extract_close_reason(comment_text),
            "taxes": texts[9] if len(texts) > 9 else None,
        }

    return close_details_map, balance_operations


def _parse_mt5_closed_records(position_rows, deal_rows):
    records = []
    close_details_map, balance_operations = _build_mt5_close_details_map_and_balance_ops(deal_rows)

    header_found = False
    for row in position_rows:
        texts = _row_visible_texts(row)
        if texts[:4] == ["Czas", "Pozycja", "Instrument", "Typ"]:
            header_found = True
            continue

        if not header_found or len(texts) < 13:
            continue

        ticket = _normalize_text(texts[1])
        row_type = _normalize_text(texts[3]).lower()
        if not re.fullmatch(r"\d+", ticket) or row_type not in {"buy", "sell"}:
            continue

        close_key = (
            _normalize_text(texts[2]).upper(),
            _normalize_text(texts[8]),
            _normalize_text(texts[9]),
            _normalize_text(texts[4]),
            _normalize_text(texts[12]),
        )
        close_details = close_details_map.get(close_key, {})

        records.append(
            [
                ticket,
                texts[0],
                texts[3],
                texts[4],
                texts[2],
                texts[5],
                texts[6],
                texts[7],
                texts[8],
                texts[9],
                texts[10],
                close_details.get("taxes"),
                texts[11],
                texts[12],
                close_details.get("comment"),
                close_details.get("close_reason"),
            ]
        )

    return _build_closed_trades_df(records), balance_operations


def import_statement_to_db(file_path: str, project_id: int, db: Session, statement_format: str = "mt4"):
    """
    Parsuje pełny statement HTML i zapisuje dane do bazy.
    """
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Nie znaleziono pliku: {file_path}")

    ext = Path(file_path).suffix.lower()
    if ext not in [".html", ".htm"]:
        raise ValueError("Obsługiwane są tylko pliki HTML / HTM.")

    statement_format_normalized = _normalize_text(statement_format).lower() or "mt4"
    if statement_format_normalized not in {"mt4", "mt5"}:
        raise ValueError("Nieobslugiwany format statementu. Uzyj mt4 albo mt5.")

    rows = _extract_rows_with_meta(file_path)

    if statement_format_normalized == "mt5":
        statement_summary_payload = _extract_mt5_statement_summary(rows)
        trades_df, balance_operations = _parse_mt5_closed_records(
            _extract_mt5_positions_section(rows),
            _extract_mt5_deals_section(rows),
        )
        open_trades = []
        all_order_records = []
    else:
        statement_summary_payload = _extract_statement_summary(rows)
        trades_df, balance_operations, closed_order_records = _parse_closed_records(_extract_closed_section(rows))
        open_trades = _parse_open_trades(_extract_open_section(rows))
        working_orders = _parse_working_orders(_extract_working_orders_section(rows))
        all_order_records = closed_order_records + working_orders

    db.query(Trade).filter(Trade.project_id == project_id).delete()
    db.query(BalanceOperation).filter(BalanceOperation.project_id == project_id).delete()
    db.query(OpenTrade).filter(OpenTrade.project_id == project_id).delete()
    db.query(OrderRecord).filter(OrderRecord.project_id == project_id).delete()
    db.query(StatementSummary).filter(StatementSummary.project_id == project_id).delete()

    summary = StatementSummary(project_id=project_id, **statement_summary_payload)
    db.add(summary)

    for _, row in trades_df.iterrows():
        db.add(
            Trade(
                project_id=project_id,
                ticket=str(row["ticket"]),
                open_time=None if pd.isna(row["open_time"]) else row["open_time"].to_pydatetime(),
                close_time=None if pd.isna(row["close_time"]) else row["close_time"].to_pydatetime(),
                symbol=row.get("symbol"),
                side=row.get("side"),
                size=None if pd.isna(row.get("size")) else float(row.get("size")),
                open_price=None if pd.isna(row.get("open_price")) else float(row.get("open_price")),
                close_price=None if pd.isna(row.get("close_price")) else float(row.get("close_price")),
                sl=None if pd.isna(row.get("sl")) else float(row.get("sl")),
                tp=None if pd.isna(row.get("tp")) else float(row.get("tp")),
                commission=float(row.get("commission", 0.0) or 0.0),
                taxes=float(row.get("taxes", 0.0) or 0.0),
                swap=float(row.get("swap", 0.0) or 0.0),
                profit=float(row.get("profit", 0.0) or 0.0),
                net_result=float(row.get("net_result", 0.0) or 0.0),
                duration_minutes=None if pd.isna(row.get("duration_minutes")) else float(row.get("duration_minutes")),
                weekday=row.get("weekday"),
                open_hour=None if pd.isna(row.get("open_hour")) else int(row.get("open_hour")),
                close_hour=None if pd.isna(row.get("close_hour")) else int(row.get("close_hour")),
                comment=row.get("comment") or None,
                close_reason=row.get("close_reason") or None,
            )
        )

    for operation in balance_operations:
        parsed_time = _parse_datetime(operation["time"])
        db.add(
            BalanceOperation(
                project_id=project_id,
                ticket=str(operation["ticket"]),
                time=None if pd.isna(parsed_time) else parsed_time.to_pydatetime(),
                operation_type=operation.get("operation_type"),
                description=operation.get("description"),
                amount=_parse_number(operation.get("amount")),
            )
        )

    for trade in open_trades:
        parsed_time = _parse_datetime(trade["open_time"])
        db.add(
            OpenTrade(
                project_id=project_id,
                ticket=str(trade["ticket"]),
                open_time=None if pd.isna(parsed_time) else parsed_time.to_pydatetime(),
                order_type=trade.get("order_type"),
                size=_parse_number(trade.get("size")),
                symbol=trade.get("symbol"),
                open_price=_parse_number(trade.get("open_price")),
                sl=_parse_number(trade.get("sl")),
                tp=_parse_number(trade.get("tp")),
                current_price=_parse_number(trade.get("current_price")),
                commission=_parse_number(trade.get("commission")),
                taxes=_parse_number(trade.get("taxes")),
                swap=_parse_number(trade.get("swap")),
                profit=_parse_number(trade.get("profit")),
                comment=trade.get("comment"),
                status=trade.get("status"),
            )
        )

    for order in all_order_records:
        parsed_open_time = _parse_datetime(order.get("open_time"))
        parsed_close_time = _parse_datetime(order.get("close_time"))
        db.add(
            OrderRecord(
                project_id=project_id,
                ticket=str(order["ticket"]),
                open_time=None if pd.isna(parsed_open_time) else parsed_open_time.to_pydatetime(),
                close_time=None if pd.isna(parsed_close_time) else parsed_close_time.to_pydatetime(),
                order_type=order.get("order_type"),
                size=_parse_number(order.get("size")),
                symbol=order.get("symbol"),
                price=_parse_number(order.get("price")),
                sl=_parse_number(order.get("sl")),
                tp=_parse_number(order.get("tp")),
                close_price=_parse_number(order.get("close_price")),
                market_price=_parse_number(order.get("market_price")),
                status=order.get("status"),
                comment=order.get("comment"),
            )
        )

    db.commit()

    return {
        "closed_trades_count": len(trades_df),
        "balance_operations_count": len(balance_operations),
        "open_trades_count": len(open_trades),
        "orders_count": len(all_order_records),
        "inserted_count": len(trades_df),
    }
