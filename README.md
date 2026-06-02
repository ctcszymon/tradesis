# Tiphos (TRADESIS)

Aplikacja web do analityki tradingowej — dziennik, overview, kalendarz, import statementów MT4/MT5.

**Kod aplikacji:** [`TRADESIS/apps/web/`](TRADESIS/apps/web/)

## Uruchomienie lokalne

```powershell
cd TRADESIS\apps\web
npm ci
npm run dev
```

Domyślnie: http://localhost:5173 — logowanie dev: `dev` / `dev` (tylko środowisko developerskie).

## Build produkcyjny

```powershell
cd TRADESIS\apps\web
npm run build
```

Wynik: `TRADESIS/apps/web/dist/` — statyczne pliki pod nginx (bez backendu Python).

## Dokumentacja

| Plik | Opis |
|------|------|
| [PROJECTS.md](PROJECTS.md) | Struktura repozytorium |
| [TRADESIS/README.md](TRADESIS/README.md) | Architektura monorepo |
| [TRADESIS/docs/DEPLOY_VPS.md](TRADESIS/docs/DEPLOY_VPS.md) | Wdrożenie na VPS |

## Repozytorium

- GitHub: https://github.com/ctcszymon/tradesis
- Branch konsultacyjny: `konsultacje2705`
