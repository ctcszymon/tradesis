# Statement Import Formats (TRADESIS)

Ten dokument opisuje realne wymagania formatu statementów na bazie parsera ze starego MVP (`backend/statement_import.py`).

## Aktualnie obsługiwane produkcyjnie

- MT4: `HTML` / `HTM`
- MT5: `HTML` / `HTM`

## MT4 (HTML/HTM)

Wymagania parsera:
- Tabela HTML musi istnieć i zawierać sekcje:
  - `Summary:`
  - `Details:`
  - `Closed Transactions:`
  - `Open Trades:`
  - `Working Orders:`
- Nagłówek closed trades oczekiwany przez parser:
  - `Ticket`, `Open Time`, `Type`, `Size`, `Item`, `Price`, `S / L`, `T / P`, `Close Time`, `Price`, `Commission`, `Taxes`, `Swap`, `Profit`
- Daty pozycji:
  - format preferowany: `YYYY.MM.DD HH:MM:SS`

Mapowanie do DB:
- zamknięte pozycje -> `Trade`
- operacje salda -> `BalanceOperation`
- otwarte pozycje -> `OpenTrade`
- zlecenia robocze / historyczne -> `OrderRecord`
- snapshot statystyk -> `StatementSummary`

## MT5 (HTML/HTM)

Wymagania parsera:
- Tabela HTML musi zawierać sekcje po polskich etykietach:
  - `Pozycje`
  - `Zlecenia`
  - `Transakcje`
  - `Saldo:`
  - `Wyniki`
- Daty pozycji:
  - format preferowany: `YYYY.MM.DD HH:MM:SS`

Mapowanie do DB:
- pozycje zamknięte -> `Trade`
- operacje balance -> `BalanceOperation`
- snapshot statystyk -> `StatementSummary`

## cTrader (planowane)

Status:
- UI przygotowane na wybór `cTrader`, ale parser backendowy nie jest jeszcze wdrożony.

Rekomendowany format wejściowy:
- `CSV` z historią transakcji/pozycji.

Minimalne kolumny do mapowania:
- `position_id` lub `ticket`
- `symbol`
- `side` (`buy`/`sell`)
- `volume`
- `open_time`
- `close_time`
- `open_price`
- `close_price`
- `commission`
- `swap`
- `net_profit`

## Ograniczenia obecnego parsera MVP

- Akceptowane rozszerzenia tylko: `.html`, `.htm`.
- Obsługiwane `statement_format` tylko: `mt4`, `mt5`.
- Parser jest czuły na układ sekcji i nagłówki tabel.
- Przy imporcie projektu dane są nadpisywane (delete + insert).
