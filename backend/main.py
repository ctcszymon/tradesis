import re
import os
import json
from datetime import datetime
from urllib import error as urllib_error
from urllib import request as urllib_request
from pathlib import Path
from typing import List

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from auth import create_user_session, ensure_default_users, get_current_user, hash_session_token, normalize_email, verify_password
from database import Base, engine, ensure_sqlite_schema, get_db
from env_loader import load_local_env
from max_profit_simulation import get_project_markets, simulate_hold_positions, simulate_max_profit
from models import BalanceOperation, OpenTrade, OrderRecord, Project, StatementSummary, Trade, User, UserSession
from runtime_paths import get_bundle_base_dir, get_data_base_dir
from schemas import (
    BalanceOperationRead,
    AuthSessionRead,
    DeepAssistantAnalyzeRead,
    DeepAssistantAnalyzeRequest,
    HoldPositionSimulationRead,
    MarketListRead,
    MaximumProfitSimulationRead,
    OpenTradeRead,
    OrderRecordRead,
    ProjectCreate,
    ProjectRead,
    StatementSummaryRead,
    TradeRead,
    UserLoginRequest,
    UserRead,
)
from statement_import import import_statement_to_db

load_local_env(Path(__file__).resolve().parents[1])


# Tworzymy tabele w bazie przy starcie aplikacji.
Base.metadata.create_all(bind=engine)
ensure_sqlite_schema()
with Session(bind=engine) as seed_db:
    ensure_default_users(seed_db)

app = FastAPI(title="Manticore API")

allowed_origins_env = os.getenv("ALLOWED_ORIGINS", "").strip()
if allowed_origins_env:
    allowed_origins = [origin.strip() for origin in allowed_origins_env.split(",") if origin.strip()]
else:
    allowed_origins = [
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:4173",
        "http://localhost:4173",
        "https://app.manticoreinvestments.com",
    ]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Folder na uploady.
DATA_BASE_DIR = get_data_base_dir()
BUNDLE_BASE_DIR = get_bundle_base_dir()
UPLOAD_DIR = DATA_BASE_DIR / "storage" / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
SIMULATION_DIR = DATA_BASE_DIR / "storage" / "simulation_uploads"
SIMULATION_DIR.mkdir(parents=True, exist_ok=True)
FRONTEND_DIST_DIR = BUNDLE_BASE_DIR / "frontend" / "dist"
FRONTEND_ASSETS_DIR = FRONTEND_DIST_DIR / "assets"
OPENAI_API_URL = "https://api.openai.com/v1/responses"
DEEP_ASSISTANT_MODEL = "gpt-5-mini"


def _build_safe_upload_name(*parts: str) -> str:
    sanitized_parts: list[str] = []
    for part in parts:
        base_name = Path(part).name
        sanitized = re.sub(r"[^A-Za-z0-9._-]+", "_", base_name).strip("._")
        sanitized_parts.append(sanitized or "file")
    return "_".join(sanitized_parts)


def _get_project_or_404(project_id: int, db: Session, user: User):
    project = db.query(Project).filter(Project.id == project_id, Project.user_id == user.id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Projekt nie istnieje.")
    return project


def _extract_response_text(payload: dict) -> str:
    output = payload.get("output") or []
    collected: list[str] = []

    for item in output:
        for content in item.get("content") or []:
            if content.get("type") in {"output_text", "text"} and content.get("text"):
                collected.append(str(content["text"]))

    if collected:
        return "\n".join(collected).strip()

    return ""


def _request_deep_assistant_analysis(project_name: str | None, dashboard_context: str) -> tuple[str, str]:
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(
            status_code=500,
            detail="Brak OPENAI_API_KEY w zmiennych srodowiskowych backendu.",
        )

    system_prompt = (
        "Jestes AI asystentem dla aplikacji Manticore. "
        "Twoim zadaniem jest przeanalizowac dashboard tradingowy oraz wszystkie pozycje ze statementu i napisac "
        "praktyczny raport po polsku dla tradera. "
        "Masz analizowac po kolei najwazniejsze metryki i zestawiac je z pelna lista pozycji: "
        "Net Profit, Trade Win %, Profit Factor, Avg Win / Loss, najlepsze i najgorsze dni, rynki, sesje, pozycje, "
        "execution metrics oraz wszelkie wzorce widoczne w transakcjach. "
        "Masz wyciagac rzeczy nieoczywiste, ktore zwykly uzytkownik moze przeoczyc: powtarzalne bledy, "
        "slabe dni tygodnia, problematyczne rynki, zmiany skutecznosci przy dluzszym trzymaniu, "
        "zaleznosc wyniku od obciazenia pozycjami, problem z recznym domykaniem, slaby capture zyskow, "
        "rozjazd miedzy WR i expectancy, oraz inne sygnaly wynikajace z danych. "
        "Nie analizuj symulatorow, jesli kontekst wprost zabrania. "
        "Pisz zwiezle, konkretnie i bez lania wody. "
        "Twoja odpowiedz ma miec ten uklad: "
        "1. Ogolny obraz. "
        "2. Komentarz do kluczowych metryk po kolei. "
        "3. Wzorce, ktore latwo przeoczyc. "
        "4. Rekomendacje na kolejny okres tradingowy. "
        "W rekomendacjach dawaj praktyczne ruchy, np. utrzymaj lub zwieksz wolumen w obszarach przewagi, "
        "a w slabszych dniach lub rynkach czekaj na lepsze potwierdzenia, zmniejsz wolumen albo ogranicz aktywnosc. "
        "Nie wymyslaj danych, trzymaj sie przekazanego kontekstu."
    )

    user_prompt = (
        f"project_name: {project_name or 'n/a'}\n\n"
        f"{dashboard_context}"
    )

    request_body = {
        "model": DEEP_ASSISTANT_MODEL,
        "input": [
            {
                "role": "system",
                "content": [{"type": "input_text", "text": system_prompt}],
            },
            {
                "role": "user",
                "content": [{"type": "input_text", "text": user_prompt}],
            },
        ],
    }

    http_request = urllib_request.Request(
        OPENAI_API_URL,
        data=json.dumps(request_body).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )

    try:
        with urllib_request.urlopen(http_request, timeout=90) as response:
            response_payload = json.loads(response.read().decode("utf-8"))
    except urllib_error.HTTPError as exc:
        detail_text = exc.read().decode("utf-8", errors="ignore")
        try:
            error_payload = json.loads(detail_text)
            detail_message = error_payload.get("error", {}).get("message") or detail_text
        except json.JSONDecodeError:
            detail_message = detail_text or str(exc)
        raise HTTPException(status_code=502, detail=f"OpenAI API error: {detail_message}")
    except urllib_error.URLError as exc:
        raise HTTPException(status_code=502, detail=f"Nie udalo sie polaczyc z OpenAI API: {exc.reason}")
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Nie udalo sie pobrac analizy AI: {exc}")

    analysis_text = _extract_response_text(response_payload)
    if not analysis_text:
        raise HTTPException(status_code=502, detail="OpenAI API nie zwrocilo tekstu analizy.")

    return DEEP_ASSISTANT_MODEL, analysis_text


@app.get("/")
def root():
    index_path = FRONTEND_DIST_DIR / "index.html"
    if index_path.exists():
        return FileResponse(index_path)
    return {"message": "Manticore backend działa"}


@app.post("/auth/login", response_model=AuthSessionRead)
def login_user(payload: UserLoginRequest, db: Session = Depends(get_db)):
    email = normalize_email(payload.email)
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Nieprawidlowy email lub haslo.")
    token = create_user_session(user, db)
    return {"token": token, "user": user}


@app.get("/auth/me", response_model=UserRead)
def auth_me(current_user: User = Depends(get_current_user)):
    return current_user


@app.post("/auth/logout")
def logout_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    token = authorization.split(" ", 1)[1].strip()
    token_hash = hash_session_token(token)
    session = db.query(UserSession).filter(UserSession.token_hash == token_hash, UserSession.user_id == current_user.id).first()
    if session:
        db.delete(session)
        db.commit()
    return {"message": "Wylogowano."}


@app.post("/projects", response_model=ProjectRead)
def create_project(payload: ProjectCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Nazwa projektu nie może być pusta.")

    project = Project(name=name, user_id=current_user.id)
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


@app.get("/projects", response_model=List[ProjectRead])
def list_projects(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return db.query(Project).filter(Project.user_id == current_user.id).order_by(Project.created_at.desc()).all()


@app.delete("/projects/{project_id}")
def delete_project(project_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    project = _get_project_or_404(project_id, db, current_user)

    for file_path in UPLOAD_DIR.glob(f"project_{project_id}_*"):
        file_path.unlink(missing_ok=True)
    for file_path in SIMULATION_DIR.glob(f"project_{project_id}_*"):
        file_path.unlink(missing_ok=True)

    project_name = project.name
    db.delete(project)
    db.commit()

    return {
        "message": "Projekt został usunięty.",
        "project_id": project_id,
        "project_name": project_name,
    }


@app.post("/projects/{project_id}/upload-statement")
def upload_statement(
    project_id: int,
    statement_format: str = Form("mt4"),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _get_project_or_404(project_id, db, current_user)

    if not file.filename:
        raise HTTPException(status_code=400, detail="Brak nazwy pliku.")

    ext = Path(file.filename).suffix.lower()
    if ext not in [".html", ".htm"]:
        raise HTTPException(status_code=400, detail="Dozwolone są tylko pliki HTML / HTM.")

    statement_format_normalized = statement_format.strip().lower()
    if statement_format_normalized not in {"mt4", "mt5"}:
        raise HTTPException(status_code=400, detail="Nieprawidlowy format statementu. Uzyj mt4 albo mt5.")

    safe_name = _build_safe_upload_name(f"project_{project_id}", file.filename)
    save_path = UPLOAD_DIR / safe_name
    save_path.write_bytes(file.file.read())

    try:
        import_result = import_statement_to_db(
            str(save_path),
            project_id,
            db,
            statement_format=statement_format_normalized,
        )
    except Exception as e:
        save_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=str(e))

    return {
        "message": "Statement został zaimportowany.",
        "project_id": project_id,
        "statement_format": statement_format_normalized,
        "file_name": file.filename,
        **import_result,
    }


@app.get("/projects/{project_id}/trades", response_model=List[TradeRead])
def list_trades(project_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _get_project_or_404(project_id, db, current_user)
    return (
        db.query(Trade)
        .filter(Trade.project_id == project_id)
        .order_by(Trade.open_time.asc(), Trade.id.asc())
        .all()
    )


@app.get("/projects/{project_id}/markets", response_model=MarketListRead)
def list_project_markets(project_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _get_project_or_404(project_id, db, current_user)
    trades = db.query(Trade).filter(Trade.project_id == project_id).all()
    return {"markets": get_project_markets(trades)}


@app.get("/projects/{project_id}/statement-summary", response_model=StatementSummaryRead)
def get_statement_summary(project_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _get_project_or_404(project_id, db, current_user)
    summary = db.query(StatementSummary).filter(StatementSummary.project_id == project_id).first()
    if not summary:
        raise HTTPException(status_code=404, detail="Brak zaimportowanego statement summary dla projektu.")
    return summary


@app.get("/projects/{project_id}/balance-operations", response_model=List[BalanceOperationRead])
def list_balance_operations(project_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _get_project_or_404(project_id, db, current_user)
    return (
        db.query(BalanceOperation)
        .filter(BalanceOperation.project_id == project_id)
        .order_by(BalanceOperation.time.asc(), BalanceOperation.id.asc())
        .all()
    )


@app.get("/projects/{project_id}/open-trades", response_model=List[OpenTradeRead])
def list_open_trades(project_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _get_project_or_404(project_id, db, current_user)
    return (
        db.query(OpenTrade)
        .filter(OpenTrade.project_id == project_id)
        .order_by(OpenTrade.open_time.asc(), OpenTrade.id.asc())
        .all()
    )


@app.get("/projects/{project_id}/order-records", response_model=List[OrderRecordRead])
def list_order_records(project_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _get_project_or_404(project_id, db, current_user)
    return (
        db.query(OrderRecord)
        .filter(OrderRecord.project_id == project_id)
        .order_by(OrderRecord.open_time.asc(), OrderRecord.id.asc())
        .all()
    )


@app.post("/projects/{project_id}/maximum-profit-simulation", response_model=MaximumProfitSimulationRead)
def run_maximum_profit_simulation(
    project_id: int,
    market: str = Form(...),
    usd_per_1_price_move_per_1_lot: float = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _get_project_or_404(project_id, db, current_user)

    if usd_per_1_price_move_per_1_lot <= 0:
        raise HTTPException(status_code=400, detail="Parametr USD per move musi byc dodatni.")

    if not file.filename:
        raise HTTPException(status_code=400, detail="Brak nazwy pliku M1.")

    safe_name = _build_safe_upload_name(f"project_{project_id}", market, file.filename)
    save_path = SIMULATION_DIR / safe_name
    save_path.write_bytes(file.file.read())

    try:
        trades = (
            db.query(Trade)
            .filter(Trade.project_id == project_id)
            .order_by(Trade.open_time.asc(), Trade.id.asc())
            .all()
        )
        return simulate_max_profit(
            trades=trades,
            market=market,
            m1_file_path=str(save_path),
            usd_per_1_price_move_per_1_lot=usd_per_1_price_move_per_1_lot,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Nie udalo sie policzyc symulacji: {exc}")
    finally:
        save_path.unlink(missing_ok=True)


@app.post("/projects/{project_id}/hold-position-simulation", response_model=HoldPositionSimulationRead)
def run_hold_position_simulation(
    project_id: int,
    market: str = Form(...),
    usd_per_1_price_move_per_1_lot: float = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _get_project_or_404(project_id, db, current_user)

    if usd_per_1_price_move_per_1_lot <= 0:
        raise HTTPException(status_code=400, detail="USD per move musi byc dodatni.")

    if not file.filename:
        raise HTTPException(status_code=400, detail="Brak nazwy pliku M1.")

    safe_name = _build_safe_upload_name(f"project_{project_id}", "hold", market, file.filename)
    save_path = SIMULATION_DIR / safe_name
    save_path.write_bytes(file.file.read())

    try:
        trades = (
            db.query(Trade)
            .filter(Trade.project_id == project_id)
            .order_by(Trade.open_time.asc(), Trade.id.asc())
            .all()
        )
        return simulate_hold_positions(
            trades=trades,
            market=market,
            m1_file_path=str(save_path),
            usd_per_1_price_move_per_1_lot=usd_per_1_price_move_per_1_lot,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Nie udalo sie policzyc hold simulation: {exc}")
    finally:
        save_path.unlink(missing_ok=True)


@app.post("/ai/deep-assistant", response_model=DeepAssistantAnalyzeRead)
def analyze_with_deep_assistant(payload: DeepAssistantAnalyzeRequest, current_user: User = Depends(get_current_user)):
    dashboard_context = payload.dashboard_context.strip()
    if not dashboard_context:
        raise HTTPException(status_code=400, detail="Brak danych dashboardu do analizy.")

    model, analysis = _request_deep_assistant_analysis(payload.project_name, dashboard_context)
    return {
        "model": model,
        "analysis": analysis,
    }


if FRONTEND_ASSETS_DIR.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_ASSETS_DIR), name="frontend-assets")


@app.get("/{full_path:path}")
def frontend_spa(full_path: str):
    requested_path = (FRONTEND_DIST_DIR / full_path).resolve()
    frontend_dist_resolved = FRONTEND_DIST_DIR.resolve()

    if (
        FRONTEND_DIST_DIR.exists()
        and str(requested_path).startswith(str(frontend_dist_resolved))
        and requested_path.is_file()
    ):
        return FileResponse(requested_path)

    index_path = FRONTEND_DIST_DIR / "index.html"
    if index_path.exists():
        return FileResponse(index_path)

    raise HTTPException(status_code=404, detail="Nie znaleziono zasobu.")
