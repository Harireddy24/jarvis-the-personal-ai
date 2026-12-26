"""Agent registry, per-user initialization, and lifecycle management controls."""

from typing import Dict, List

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models import AgentConfig, AgentSubtask

MAX_PLAN_SUBTASKS = 6
MAX_SUBTASK_RETRIES = 2

DEFAULT_AGENT_SPECS: List[Dict] = [
    {
        "agent_id": "master-agent",
        "name": "Master AI Agent",
        "description": (
            "Central orchestrator brain that parses user intentions, decomposes complex goals "
            "into subtasks, selects and coordinates specialized agents, validates outputs, "
            "handles retries, and synthesizes final reports."
        ),
        "responsibilities": [
            "Analyze natural-language and voice commands",
            "Break complex missions into ordered/parallel subtasks",
            "Delegate tasks and monitor execution",
            "Enforce safety approvals and retry limits",
            "Validate and compile final reports",
        ],
        "system_instructions": (
            "Act as the central coordinator. Decompose goals safely, avoid infinite loops, "
            "respect inactive/paused agents, and verify all subtask results before reporting."
        ),
        "available_tools": [
            "task_planner",
            "agent_router",
            "parallel_executor",
            "output_validator",
            "approval_gate",
        ],
    },
    {
        "agent_id": "research-agent",
        "name": "Research Agent",
        "description": (
            "Performs real-time internet searches via Tavily API, compares multiple sources, "
            "and generates cited research reports."
        ),
        "responsibilities": [
            "Search live internet sources using Tavily API",
            "Compare multiple viewpoints and products",
            "Produce cited research summaries",
            "Separate verified source excerpts from AI conclusions",
        ],
        "system_instructions": (
            "Ground all factual claims in retrieved Tavily sources, cite URLs, and never invent links."
        ),
        "available_tools": ["tavily_web_search", "multi_source_synthesis"],
    },
    {
        "agent_id": "coding-agent",
        "name": "Coding Agent",
        "description": (
            "Generates Python, JavaScript, SQL, and full-stack code, debugs errors, "
            "explains algorithms, and designs project structures."
        ),
        "responsibilities": [
            "Generate production-quality code in Python, JS, SQL, etc.",
            "Debug errors and stack traces",
            "Explain code architecture clearly",
            "Suggest refactors and project folder layouts",
        ],
        "system_instructions": (
            "Write clean, modular, secure code with error handling and concise explanations."
        ),
        "available_tools": ["code_generator", "debugger", "architecture_designer"],
    },
    {
        "agent_id": "voice-agent",
        "name": "Voice Agent",
        "description": (
            "Processes speech transcripts, supports multilingual voice interaction (English, Telugu, Hindi), "
            "and formats natural spoken responses."
        ),
        "responsibilities": [
            "Convert speech transcripts into structured intent",
            "Format concise, natural TTS-ready spoken responses",
            "Support multilingual voice interaction and continuous mode",
        ],
        "system_instructions": (
            "Produce clear, conversational, TTS-friendly answers in the user's preferred language."
        ),
        "available_tools": ["speech_recognition", "speech_synthesis", "whisper_fallback"],
    },
    {
        "agent_id": "personal-assistant-agent",
        "name": "Personal Assistant Agent",
        "description": (
            "Manages daily tasks, reminders, schedules, and produces productivity briefings."
        ),
        "responsibilities": [
            "Manage and summarize pending tasks",
            "Organize daily schedules and priorities",
            "Propose new tasks/reminders cleanly",
        ],
        "system_instructions": (
            "Keep schedules realistic, prioritize urgent deadlines, and summarize pending tasks clearly."
        ),
        "available_tools": ["task_manager", "schedule_planner", "daily_briefing"],
    },
    {
        "agent_id": "data-analyst-agent",
        "name": "Data Analyst Agent",
        "description": (
            "Reads CSV and Excel files, cleans datasets, computes statistics, "
            "generates chart datasets, and produces downloadable analysis reports."
        ),
        "responsibilities": [
            "Parse CSV and Excel (.xlsx) spreadsheets",
            "Clean whitespace, empty rows, and numeric types",
            "Generate column statistics and chart data",
            "Build downloadable Markdown analysis reports",
        ],
        "system_instructions": (
            "Report exact computed metrics, nulls, and anomalies grounded strictly in the dataset."
        ),
        "available_tools": ["csv_excel_parser", "data_cleaner", "chart_builder", "report_exporter"],
    },
    {
        "agent_id": "automation-agent",
        "name": "Automation Agent",
        "description": (
            "Executes repeatable internal and approved external workflows, schedules runs, "
            "and enforces explicit human approval for sensitive actions."
        ),
        "responsibilities": [
            "Run scheduled and repeatable workflows",
            "Connect approved external APIs/webhooks safely",
            "Monitor workflow execution and report failures",
        ],
        "system_instructions": (
            "Never execute unapproved external webhooks, emails, deletions, or purchases. "
            "Log every execution outcome clearly."
        ),
        "available_tools": ["workflow_runner", "safe_http_webhook", "task_scheduler"],
    },
    {
        "agent_id": "memory-agent",
        "name": "Memory Agent",
        "description": (
            "Retrieves relevant conversation history and approved long-term user memories, "
            "and proposes new user-approved memory entries."
        ),
        "responsibilities": [
            "Retrieve relevant past conversations and approved facts",
            "Maintain ongoing project context",
            "Protect sensitive data with explicit consent checks",
        ],
        "system_instructions": (
            "Only surface approved user memories and never store sensitive details without explicit consent."
        ),
        "available_tools": ["memory_retriever", "conversation_search", "consent_guard"],
    },
]

SPECIALIZED_AGENT_IDS = {
    spec["agent_id"]
    for spec in DEFAULT_AGENT_SPECS
    if spec["agent_id"] != "master-agent"
}


def ensure_user_agents(db: Session, user_id: int) -> List[AgentConfig]:
    """Ensure all 8 default agents exist in DB for this user."""
    existing = (
        db.query(AgentConfig)
        .filter(AgentConfig.user_id == user_id)
        .all()
    )
    existing_ids = {a.agent_id for a in existing}
    created_any = False

    for spec in DEFAULT_AGENT_SPECS:
        if spec["agent_id"] not in existing_ids:
            row = AgentConfig(
                user_id=user_id,
                agent_id=spec["agent_id"],
                name=spec["name"],
                description=spec["description"],
                responsibilities=spec["responsibilities"],
                system_instructions=spec["system_instructions"],
                available_tools=spec["available_tools"],
                status="active",
                execution_state="idle",
            )
            db.add(row)
            created_any = True

    if created_any:
        db.commit()
        existing = (
            db.query(AgentConfig)
            .filter(AgentConfig.user_id == user_id)
            .all()
        )

    order = {spec["agent_id"]: idx for idx, spec in enumerate(DEFAULT_AGENT_SPECS)}
    return sorted(existing, key=lambda a: order.get(a.agent_id, 99))


def get_agent_for_user(db: Session, user_id: int, agent_id: str) -> AgentConfig:
    ensure_user_agents(db, user_id)
    agent = (
        db.query(AgentConfig)
        .filter(AgentConfig.user_id == user_id, AgentConfig.agent_id == agent_id)
        .first()
    )
    if not agent:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found.",
        )
    return agent


def control_agent(
    db: Session, user_id: int, agent_id: str, action: str
) -> AgentConfig:
    """Activate, deactivate, pause, or resume an agent."""
    agent = get_agent_for_user(db, user_id, agent_id)

    if action == "activate" or action == "resume":
        agent.status = "active"
        if agent.execution_state == "error":
            agent.execution_state = "idle"
    elif action == "deactivate":
        if agent_id == "master-agent":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Master Agent cannot be deactivated; pause runs instead.",
            )
        agent.status = "inactive"
        agent.execution_state = "idle"
    elif action == "pause":
        agent.status = "paused"

    db.add(agent)
    db.commit()
    db.refresh(agent)
    return agent


def set_agent_running(db: Session, user_id: int, agent_id: str, running: bool) -> None:
    agent = get_agent_for_user(db, user_id, agent_id)
    agent.execution_state = "running" if running else "idle"
    db.add(agent)
    db.commit()


def record_agent_outcome(
    db: Session,
    user_id: int,
    agent_id: str,
    success: bool,
    error_message: str = "",
) -> None:
    agent = get_agent_for_user(db, user_id, agent_id)
    if success:
        agent.tasks_completed += 1
        agent.execution_state = "idle"
    else:
        agent.tasks_failed += 1
        agent.execution_state = "error"
        agent.last_error = error_message[:1000] if error_message else "Unknown error"
    db.add(agent)
    db.commit()


def get_recent_subtasks_for_agent(
    db: Session, user_id: int, agent_id: str, limit: int = 5
) -> List[AgentSubtask]:
    return (
        db.query(AgentSubtask)
        .filter(AgentSubtask.user_id == user_id, AgentSubtask.agent_id == agent_id)
        .order_by(AgentSubtask.created_at.desc())
        .limit(limit)
        .all()
    )
