# Struktura repozytorium — Tiphos

Repozytorium zawiera **wyłącznie** aplikację **Tiphos** (katalog wewnętrzny `TRADESIS/`).

Stary stack **Manticore** (Python `backend/` + React `frontend/`) został usunięty z tego repo — logika UI jest w `TRADESIS/apps/web/` (Vite + TypeScript, dane w `localStorage`).

## Drzewo

```
DeepView/  (repo root)
├── README.md
├── PROJECTS.md              ← ten plik
├── .gitignore
├── .gitattributes
└── TRADESIS/
    ├── README.md
    ├── docs/
    │   ├── DEPLOY_VPS.md
    │   └── STATEMENT_IMPORT_FORMATS.md
    ├── apps/
    │   └── web/             ← cała aplikacja Tiphos
    │       ├── index.html
    │       ├── package.json
    │       ├── public/
    │       └── src/
    │           ├── main.ts
    │           ├── auth.ts
    │           ├── userStorage.ts
    │           ├── overviewStats.ts
    │           ├── calendarStats.ts
    │           ├── tradingJournal.ts
    │           ├── tradingStyleFilter.ts
    │           ├── tradingViewAdvancedChart.ts
    │           └── style.css
    ├── packages/            (rezerwa)
    └── scripts/             (rezerwa)
```

## Moduły `src/` (Tiphos)

| Plik | Odpowiedzialność |
|------|------------------|
| `main.ts` | SPA: layout, routing (`#overview`, `#journal`, …), import statementów |
| `auth.ts` | Sesja, konta dev |
| `userStorage.ts` | `localStorage` per użytkownik |
| `overviewStats.ts` | KPI, wykres salda, próg BE |
| `calendarStats.ts` | Kalendarz PnL |
| `tradingJournal.ts` | Dziennik, cele, streaki |
| `tradingStyleFilter.ts` | Filtry scalping / intraday / general |
| `tradingViewAdvancedChart.ts` | Widget TradingView |

## Runtime

| Aspekt | Wartość |
|--------|---------|
| Backend | **Brak** — wszystko w przeglądarce |
| Routing | Hash URL (`#calendar`, `#profile`, …) |
| Deploy | `npm run build` → `dist/` → nginx |

## Czego nie ma w repo (świadomie usunięte)

- `backend/`, `frontend/` (Manticore)
- `launch_deepview.py`, `requirements.txt`
- `installer/`, `deploy/manticore.service.example`
- `scripts/run-stack.*` (uvicorn Manticore)

Komentarze w kodzie Tiphos mogą nadal wspominać „Manticore” jako **źródło inspiracji UX** — to nie są zależności runtime.
