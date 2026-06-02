# TRADESIS — Tiphos

Monorepo nowej linii produktu (**Tiphos**).

## Aplikacja

| Ścieżka | Opis |
|---------|------|
| [`apps/web/`](apps/web/) | Front Tiphos (Vite + TypeScript) — **jedyny aktywny kod aplikacji** |

```powershell
cd apps\web
npm ci
npm run dev
```

## Dokumentacja

- [`docs/DEPLOY_VPS.md`](docs/DEPLOY_VPS.md) — wdrożenie statycznego `dist/` na VPS
- [`docs/STATEMENT_IMPORT_FORMATS.md`](docs/STATEMENT_IMPORT_FORMATS.md) — formaty importu

## Zasady rozwoju

1. Nowa logika domenowa → moduły w `apps/web/src/` (lub później `packages/`).
2. Persystencja: `userStorage.ts` + klucze `tradesis_*` (localStorage).
3. Backend API — dopiero gdy będzie potrzebny osobny serwis w `apps/api/` (na razie brak).

## Rezerwa struktury

- `packages/` — współdzielone typy / domena (pusto)
- `scripts/` — automatyzacja CI/deploy (pusto)

Struktura repo: [`../PROJECTS.md`](../PROJECTS.md).
