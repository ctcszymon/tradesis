# Co w repozytorium jest „Manticore”, a co „Tiphos”

Krótki podział **w tym samym workspace** — żeby deploy i nazewnictwo były jednoznaczne.

## Manticore — obecna, działająca aplikacja (to wrzucasz na serwer jako „pełny stack”)

**Produkt w UI / API:** marka **Manticore** (logowanie, dashboard, import statementów, AI asystent itd.).

**Ścieżki w repo:**

| Element | Opis |
|--------|------|
| `backend/` | FastAPI — sesje, użytkownicy, projekty, import HTML MT4/MT5, symulacje, endpoint `/ai/deep-assistant`. |
| `frontend/` | React (Vite) — build do `frontend/dist/`, serwowany przez ten sam backend w produkcji. |
| `launch_deepview.py` | Lokalny start „jak produkcja”: jeden port (np. 8000), front z `dist` + API. |
| `scripts/run-stack.sh`, `scripts/run-stack.ps1` | Ten sam model uruchomienia co launcher (zmienne `DEEPVIEW_*`, `PYTHONPATH`, `uvicorn main:app`). |
| `requirements.txt`, `deploy/`, `installer/` | Zależności Pythona, przykład systemd, pakiet Windows. |

**Na VPS (`~/deepview`):** to jest właśnie ten zestaw (`backend` + zbudowany `frontend/dist` + venv + opcjonalnie `.env`). **Domena `tiphos.com` to tylko adres hostingu** — nie zmienia to automatycznie marki w kodzie Manticore.

---

## Tiphos / TRADESIS — nowa wersja (na razie osobny front, bez tego backendu)

**Produkt w UI:** marka **Tiphos** (np. tytuł strony i nagłówki w `TRADESIS/apps/web`).

**Ścieżki w repo:**

| Element | Opis |
|--------|------|
| `TRADESIS/` | Nowa linia produktu: monorepo-szkielet (`apps/`, `docs/`, `packages/`). |
| `TRADESIS/apps/web/` | Aplikacja web **Vite + TypeScript** (vanilla), osobny `package.json` — dashboardy, kalendarz, dziennik itd. **Nie** podłączona pod `backend/` z roota w tym samym modelu co Manticore. |
| `TRADESIS/README.md` | Założenia architektoniczne nowej wersji vs. referencja do starego MVP. |

To jest **„nowa wersja”, którą chcesz dopracować i docelowo wrzucić na serwer** — ale **dopóki nie zintegrujesz** jej z API / hostingiem tak jak dzisiejszy Manticore, **produkcyjnie na VPS stoi stary stack** (`backend` + `frontend` z roota).

---

## Katalog do zignorowania

- `cUsersszymoDesktopDeepViewTRADESISappsweb/` — wygląda na **przypadkową kopię** ścieżki z Windows; **nie** traktuj tego jako źródła prawdy. Pracuj na `TRADESIS/apps/web/`.

---

## Jedno zdanie

- **Manticore** = **dzisiejszy deploy** (Python + React w korzeniu repo).  
- **Tiphos (TRADESIS)** = **nowy front / nowa architektura** w `TRADESIS/`, pod własną domeną dopiero po decyzji o integracji i backendzie.
