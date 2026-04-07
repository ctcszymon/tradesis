from pathlib import Path

from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker

from runtime_paths import get_data_base_dir


# Tworzymy folder storage, jeśli jeszcze nie istnieje.
BASE_DIR = get_data_base_dir()
STORAGE_DIR = BASE_DIR / "storage"
STORAGE_DIR.mkdir(exist_ok=True)

# Ścieżka do lokalnej bazy SQLite.
DATABASE_URL = f"sqlite:///{STORAGE_DIR / 'deepview.db'}"

# check_same_thread=False jest potrzebne przy SQLite i FastAPI.
engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False},
)

# Fabryka sesji do komunikacji z bazą.
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# Bazowa klasa dla modeli SQLAlchemy.
Base = declarative_base()


def ensure_sqlite_schema():
    """
    Lekka migracja dla istniejącej bazy SQLite bez użycia Alembic.
    """

    required_trade_columns = {
        "comment": "ALTER TABLE trades ADD COLUMN comment VARCHAR",
        "close_reason": "ALTER TABLE trades ADD COLUMN close_reason VARCHAR",
    }
    required_project_columns = {
        "user_id": "ALTER TABLE projects ADD COLUMN user_id INTEGER",
    }

    with engine.begin() as connection:
        existing_columns = {
            row[1]
            for row in connection.execute(text("PRAGMA table_info(trades)"))
        }

        for column_name, sql in required_trade_columns.items():
            if column_name not in existing_columns:
                connection.execute(text(sql))

        existing_project_columns = {
            row[1]
            for row in connection.execute(text("PRAGMA table_info(projects)"))
        }

        for column_name, sql in required_project_columns.items():
            if column_name not in existing_project_columns:
                connection.execute(text(sql))


def get_db():
    """
    Generator sesji bazy danych dla FastAPI.
    """

    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
