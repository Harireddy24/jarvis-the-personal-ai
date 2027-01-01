"""SQLAlchemy database engine, session factory, and Base class."""

from sqlalchemy import create_engine, event
from sqlalchemy.orm import declarative_base, sessionmaker

from app.config import get_settings

settings = get_settings()

is_sqlite = settings.DATABASE_URL.startswith("sqlite")

engine_kwargs = {
    "echo": False,
    "pool_pre_ping": True,
}

if is_sqlite:
    engine_kwargs["connect_args"] = {"check_same_thread": False, "timeout": 30}
else:
    engine_kwargs["pool_recycle"] = 1800
    engine_kwargs["pool_size"] = 5
    engine_kwargs["max_overflow"] = 10

engine = create_engine(settings.DATABASE_URL, **engine_kwargs)

if is_sqlite:
    @event.listens_for(engine, "connect")
    def _configure_sqlite_pragmas(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL;")
        cursor.execute("PRAGMA synchronous=NORMAL;")
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.execute("PRAGMA busy_timeout=30000;")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    """FastAPI dependency that yields a database session and closes it safely."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Create all tables if they do not exist and apply lightweight column checks."""
    from sqlalchemy import inspect, text
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=engine)

    inspector = inspect(engine)
    if "users" in inspector.get_table_names():
        existing_cols = {col["name"] for col in inspector.get_columns("users")}
        statements = []
        if "auth_provider" not in existing_cols:
            statements.append(
                "ALTER TABLE users ADD COLUMN auth_provider VARCHAR(32) NOT NULL DEFAULT 'local'"
            )
        if "google_sub" not in existing_cols:
            statements.append(
                "ALTER TABLE users ADD COLUMN google_sub VARCHAR(255) NULL"
            )
        if "avatar_url" not in existing_cols:
            statements.append(
                "ALTER TABLE users ADD COLUMN avatar_url VARCHAR(512) NULL"
            )
        if "face_descriptor" not in existing_cols:
            statements.append(
                "ALTER TABLE users ADD COLUMN face_descriptor JSON NULL"
            )
        if "face_enabled" not in existing_cols:
            statements.append(
                "ALTER TABLE users ADD COLUMN face_enabled BOOLEAN NOT NULL DEFAULT 0"
            )
        if statements:
            with engine.begin() as conn:
                for stmt in statements:
                    conn.execute(text(stmt))

    if "password_reset_tokens" in inspector.get_table_names():
        prt_cols = {
            col["name"] for col in inspector.get_columns("password_reset_tokens")
        }
        if "otp_hash" not in prt_cols:
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "ALTER TABLE password_reset_tokens ADD COLUMN otp_hash VARCHAR(64) NULL"
                    )
                )

    if "tasks" in inspector.get_table_names():
        task_cols = {col["name"] for col in inspector.get_columns("tasks")}
        task_statements = []
        if "ai_result" not in task_cols:
            task_statements.append("ALTER TABLE tasks ADD COLUMN ai_result TEXT NULL")
        if "executed_at" not in task_cols:
            task_statements.append("ALTER TABLE tasks ADD COLUMN executed_at DATETIME NULL")
        if task_statements:
            with engine.begin() as conn:
                for stmt in task_statements:
                    conn.execute(text(stmt))

    if "user_memories" in inspector.get_table_names():
        mem_cols = {col["name"] for col in inspector.get_columns("user_memories")}
        mem_statements = []
        if "related_concepts_json" not in mem_cols:
            mem_statements.append(
                "ALTER TABLE user_memories ADD COLUMN related_concepts_json JSON NULL"
            )
        if "access_level" not in mem_cols:
            mem_statements.append(
                "ALTER TABLE user_memories ADD COLUMN access_level VARCHAR(32) NOT NULL DEFAULT 'private'"
            )
        if mem_statements:
            with engine.begin() as conn:
                for stmt in mem_statements:
                    conn.execute(text(stmt))
