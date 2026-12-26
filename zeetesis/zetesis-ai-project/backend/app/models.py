"""SQLAlchemy ORM models mapping to MySQL tables."""

from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    """Registered user account."""

    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    full_name = Column(String(120), nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=True)
    auth_provider = Column(String(32), default="local", nullable=False)
    google_sub = Column(String(255), unique=True, index=True, nullable=True)
    avatar_url = Column(String(512), nullable=True)
    face_descriptor = Column(JSON, nullable=True)
    face_enabled = Column(Boolean, default=False, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    voice_preferences = Column(
        JSON,
        nullable=True,
        default=lambda: {
            "auto_speak": True,
            "rate": 1.0,
            "pitch": 1.0,
            "voice_name": "",
            "language": "en-US",
        },
    )
    created_at = Column(DateTime, default=utcnow, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    conversations = relationship(
        "Conversation",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    memories = relationship(
        "UserMemory",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    tasks = relationship(
        "Task",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    documents = relationship(
        "UploadedDocument",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    reset_tokens = relationship(
        "PasswordResetToken",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    resume_analyses = relationship(
        "ResumeAnalysis",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    job_applications = relationship(
        "JobApplication",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    saved_locations = relationship(
        "SavedLocation",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    emergency_contacts = relationship(
        "EmergencyContact",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    agents = relationship(
        "AgentConfig",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    agent_runs = relationship(
        "AgentRun",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    datasets = relationship(
        "DataDataset",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    workflows = relationship(
        "AutomationWorkflow",
        back_populates="user",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class PasswordResetToken(Base):
    """Single-use hashed password reset token."""

    __tablename__ = "password_reset_tokens"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_hash = Column(String(64), unique=True, index=True, nullable=False)
    otp_hash = Column(String(64), nullable=True)
    expires_at = Column(DateTime, nullable=False)
    used = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=utcnow, nullable=False)

    user = relationship("User", back_populates="reset_tokens")


class EmailLoginCode(Base):
    """Single-use hashed 6-digit OTP for passwordless email/Gmail sign-in."""

    __tablename__ = "email_login_codes"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    email = Column(String(255), index=True, nullable=False)
    code_hash = Column(String(64), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    used = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=utcnow, nullable=False)


class Conversation(Base):
    """Conversation thread owned by a user."""

    __tablename__ = "conversations"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title = Column(String(255), default="New Conversation", nullable=False)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="conversations")
    messages = relationship(
        "Message",
        back_populates="conversation",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="Message.created_at.asc()",
    )


class Message(Base):
    """Individual message inside a conversation."""

    __tablename__ = "messages"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    conversation_id = Column(
        Integer,
        ForeignKey("conversations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role = Column(String(32), nullable=False)  # 'user' | 'assistant' | 'system'
    content = Column(Text, nullable=False)
    sources = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=utcnow, nullable=False)

    conversation = relationship("Conversation", back_populates="messages")


class UserMemory(Base):
    """User-approved persistent personal memory."""

    __tablename__ = "user_memories"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    category = Column(String(64), default="preference", nullable=False)
    content = Column(Text, nullable=False)
    is_approved = Column(Boolean, default=True, nullable=False)
    is_sensitive = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="memories")


class Task(Base):
    """Personal task / reminder managed via text or voice."""

    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    due_date = Column(DateTime, nullable=True, index=True)
    priority = Column(String(20), default="medium", nullable=False)
    is_completed = Column(Boolean, default=False, nullable=False, index=True)
    created_via = Column(String(20), default="text", nullable=False)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="tasks")


class UploadedDocument(Base):
    """Uploaded PDF document with page-indexed extracted text."""

    __tablename__ = "uploaded_documents"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    original_filename = Column(String(255), nullable=False)
    stored_filename = Column(String(255), nullable=False)
    file_size_bytes = Column(Integer, nullable=False)
    page_count = Column(Integer, default=0, nullable=False)
    extracted_text = Column(Text, nullable=False)
    pages_json = Column(JSON, nullable=False)
    summary = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utcnow, nullable=False)

    user = relationship("User", back_populates="documents")


class ResumeAnalysis(Base):
    """Saved ATS & AI analysis of a user's uploaded resume PDF."""

    __tablename__ = "resume_analyses"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    document_id = Column(
        Integer,
        ForeignKey("uploaded_documents.id", ondelete="CASCADE"),
        nullable=False,
    )
    target_role = Column(String(255), nullable=True)
    ats_score = Column(Integer, default=0, nullable=False)
    analysis_json = Column(JSON, nullable=False)
    created_at = Column(DateTime, default=utcnow, nullable=False)

    user = relationship("User", back_populates="resume_analyses")


class JobApplication(Base):
    """Tracked job application with AI-prepared cover letter and highlights."""

    __tablename__ = "job_applications"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    document_id = Column(
        Integer,
        ForeignKey("uploaded_documents.id", ondelete="SET NULL"),
        nullable=True,
    )
    job_title = Column(String(255), nullable=False)
    company = Column(String(255), default="Employer", nullable=False)
    job_url = Column(String(1024), nullable=True)
    location = Column(String(255), nullable=True)
    status = Column(String(32), default="ready_for_review", nullable=False, index=True)
    cover_letter = Column(Text, nullable=True)
    tailored_highlights = Column(JSON, nullable=True)
    notes = Column(Text, nullable=True)
    applied_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="job_applications")


class SavedLocation(Base):
    """User-saved personal location or GPS coordinate."""

    __tablename__ = "saved_locations"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    label = Column(String(80), nullable=False)
    address = Column(String(512), nullable=False)
    city = Column(String(120), nullable=True)
    country = Column(String(120), nullable=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    is_default = Column(Boolean, default=False, nullable=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="saved_locations")


class EmergencyContact(Base):
    """Trusted personal emergency contact for one-tap SOS calling."""

    __tablename__ = "emergency_contacts"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name = Column(String(120), nullable=False)
    relationship_label = Column("relationship", String(80), default="Family", nullable=False)
    phone_number = Column(String(32), nullable=False)
    is_primary = Column(Boolean, default=False, nullable=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="emergency_contacts")


class AgentConfig(Base):
    """Per-user autonomous agent registry and runtime controls."""

    __tablename__ = "agents"
    __table_args__ = (
        UniqueConstraint("user_id", "agent_id", name="uq_user_agent"),
    )

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    agent_id = Column(String(64), nullable=False)
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=False)
    responsibilities = Column(JSON, nullable=False)
    system_instructions = Column(Text, nullable=False)
    available_tools = Column(JSON, nullable=False)
    status = Column(String(32), default="active", nullable=False)
    execution_state = Column(String(32), default="idle", nullable=False)
    last_error = Column(Text, nullable=True)
    tasks_completed = Column(Integer, default=0, nullable=False)
    tasks_failed = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="agents")


class AgentRun(Base):
    """Autonomous Master Agent mission run."""

    __tablename__ = "agent_runs"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    goal = Column(Text, nullable=False)
    status = Column(String(32), default="queued", nullable=False, index=True)
    plan_json = Column(JSON, nullable=True)
    final_report = Column(Text, nullable=True)
    error_message = Column(Text, nullable=True)
    retry_count = Column(Integer, default=0, nullable=False)
    max_retries = Column(Integer, default=2, nullable=False)
    approval_reason = Column(Text, nullable=True)
    scheduled_for = Column(DateTime, nullable=True)
    cron_expression = Column(String(64), nullable=True)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)
    completed_at = Column(DateTime, nullable=True)

    user = relationship("User", back_populates="agent_runs")
    subtasks = relationship(
        "AgentSubtask",
        back_populates="run",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="AgentSubtask.step_index.asc()",
    )
    messages = relationship(
        "AgentMessage",
        back_populates="run",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="AgentMessage.created_at.asc()",
    )


class AgentSubtask(Base):
    """Subtask delegated to a specialized agent inside an AgentRun."""

    __tablename__ = "agent_subtasks"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    run_id = Column(
        Integer,
        ForeignKey("agent_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    step_index = Column(Integer, nullable=False)
    agent_id = Column(String(64), nullable=False)
    title = Column(String(255), nullable=False)
    instructions = Column(Text, nullable=False)
    depends_on_step = Column(Integer, nullable=True)
    status = Column(String(32), default="pending", nullable=False)
    output_text = Column(Text, nullable=True)
    artifacts_json = Column(JSON, nullable=True)
    error_log = Column(Text, nullable=True)
    attempt_count = Column(Integer, default=0, nullable=False)
    requires_approval = Column(Boolean, default=False, nullable=False)
    approval_granted = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    completed_at = Column(DateTime, nullable=True)

    run = relationship("AgentRun", back_populates="subtasks")


class AgentMessage(Base):
    """Inter-agent communication and handoff log."""

    __tablename__ = "agent_messages"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    run_id = Column(
        Integer,
        ForeignKey("agent_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    from_agent_id = Column(String(64), nullable=False)
    to_agent_id = Column(String(64), nullable=False)
    message_type = Column(String(32), default="handoff", nullable=False)
    content = Column(Text, nullable=False)
    payload_json = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=utcnow, nullable=False)

    run = relationship("AgentRun", back_populates="messages")


class DataDataset(Base):
    """Uploaded CSV/Excel dataset analyzed by Data Analyst Agent."""

    __tablename__ = "data_datasets"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    filename = Column(String(255), nullable=False)
    row_count = Column(Integer, default=0, nullable=False)
    columns_json = Column(JSON, nullable=False)
    summary_stats_json = Column(JSON, nullable=False)
    chart_data_json = Column(JSON, nullable=False)
    cleaned_preview_json = Column(JSON, nullable=False)
    report_text = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utcnow, nullable=False)

    user = relationship("User", back_populates="datasets")


class AutomationWorkflow(Base):
    """Saved and scheduled workflow managed by Automation Agent."""

    __tablename__ = "automation_workflows"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_id = Column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name = Column(String(160), nullable=False)
    description = Column(Text, nullable=True)
    action_type = Column(String(64), nullable=False)
    config_json = Column(JSON, nullable=True)
    schedule_cron = Column(String(64), nullable=True)
    is_enabled = Column(Boolean, default=True, nullable=False)
    requires_approval = Column(Boolean, default=True, nullable=False)
    last_run_at = Column(DateTime, nullable=True)
    last_status = Column(String(32), nullable=True)
    last_output = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utcnow, nullable=False)
    updated_at = Column(DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="workflows")
