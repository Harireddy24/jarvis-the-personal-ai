"""Master AI Agent: autonomous planner, parallel delegator, validator, and coordinator."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import re
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.agents.registry import (
    MAX_PLAN_SUBTASKS,
    SPECIALIZED_AGENT_IDS,
    ensure_user_agents,
    record_agent_outcome,
    set_agent_running,
)
from app.agents.specialized_agents import run_specialized_agent
from app.database import SessionLocal
from app.models import AgentMessage, AgentRun, AgentSubtask, User
from app.schemas import AgentRunCreateRequest
from app.services.ai_service import generate_chat_completion, parse_json_response
from app.utils.logger import get_logger

logger = get_logger(__name__)

SENSITIVE_ACTION_PATTERN = re.compile(
    r"\b(send\s+(?:an?\s+)?email|email\s+to|delete\s+(?:all\s+)?files|remove\s+files|"
    r"purchase|buy\s+|checkout|spend\s+money|pay\s+\$?|publish\s+|post\s+publicly|"
    r"change\s+(?:my\s+)?(?:account\s+)?settings|reset\s+password|transfer\s+money)\b",
    re.I,
)


def detect_sensitive_approval_reason(goal: str) -> Optional[str]:
    """Require explicit human approval for external/destructive/financial actions."""
    match = SENSITIVE_ACTION_PATTERN.search(goal)
    if match:
        return (
            f"Sensitive action detected ('{match.group(0).strip()}'). "
            "Explicit user approval is required before execution."
        )
    return None


def _log_agent_message(
    db: Session,
    run_id: int,
    from_agent_id: str,
    to_agent_id: str,
    message_type: str,
    content: str,
    payload_json: Optional[Dict[str, Any]] = None,
) -> None:
    msg = AgentMessage(
        run_id=run_id,
        from_agent_id=from_agent_id,
        to_agent_id=to_agent_id,
        message_type=message_type,
        content=content[:3000],
        payload_json=payload_json,
    )
    db.add(msg)
    db.commit()


def _fallback_plan(goal: str, dataset_id: Optional[int]) -> List[Dict[str, Any]]:
    """Deterministic fallback planner if LLM JSON planning fails."""
    lowered = goal.lower()
    steps: List[Dict[str, Any]] = []
    idx = 1

    steps.append(
        {
            "step_index": idx,
            "agent_id": "memory-agent",
            "title": "Retrieve relevant personal context",
            "instructions": goal,
            "depends_on_step": None,
        }
    )
    idx += 1

    if dataset_id is not None or any(w in lowered for w in ["csv", "excel", "dataset", "chart", "data"]):
        steps.append(
            {
                "step_index": idx,
                "agent_id": "data-analyst-agent",
                "title": "Analyze dataset and metrics",
                "instructions": goal,
                "depends_on_step": None,
            }
        )
        idx += 1

    if any(w in lowered for w in ["research", "search", "latest", "news", "compare", "find"]):
        steps.append(
            {
                "step_index": idx,
                "agent_id": "research-agent",
                "title": "Conduct live web research",
                "instructions": goal,
                "depends_on_step": None,
            }
        )
        idx += 1

    if any(w in lowered for w in ["code", "python", "javascript", "sql", "debug", "script", "api"]):
        steps.append(
            {
                "step_index": idx,
                "agent_id": "coding-agent",
                "title": "Generate or debug code solution",
                "instructions": goal,
                "depends_on_step": idx - 1 if idx > 2 else None,
            }
        )
        idx += 1

    if any(w in lowered for w in ["task", "schedule", "remind", "plan", "summary", "productivity"]):
        steps.append(
            {
                "step_index": idx,
                "agent_id": "personal-assistant-agent",
                "title": "Organize tasks and daily plan",
                "instructions": goal,
                "depends_on_step": None,
            }
        )
        idx += 1

    if len(steps) == 1:
        steps.append(
            {
                "step_index": idx,
                "agent_id": "personal-assistant-agent",
                "title": "Synthesize assistant action plan",
                "instructions": goal,
                "depends_on_step": 1,
            }
        )

    return steps[:MAX_PLAN_SUBTASKS]


def generate_execution_plan(
    goal: str,
    active_agent_ids: List[str],
    dataset_id: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """Ask the Master Agent LLM to decompose the goal into bounded DAG subtasks."""
    allowed = [aid for aid in active_agent_ids if aid in SPECIALIZED_AGENT_IDS]
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="All specialized agents are currently inactive or paused. Activate at least one agent.",
        )

    messages = [
        {
            "role": "system",
            "content": (
                "You are the ZETESIS AI Master AI Agent Planner. Decompose the user's goal into 1 to 5 "
                "focused subtasks using ONLY these active specialized agents: "
                f"{', '.join(allowed)}.\n"
                "Rules:\n"
                "1. Independent subtasks must have depends_on_step = null so they execute in parallel.\n"
                "2. Dependent synthesis/coding steps may set depends_on_step to an earlier integer step_index.\n"
                "3. Never create circular dependencies or exceed 5 steps.\n"
                "Return valid JSON object with key 'subtasks' containing an array of objects:\n"
                '{"step_index": 1, "agent_id": "...", "title": "...", "instructions": "...", "depends_on_step": null}'
            ),
        },
        {
            "role": "user",
            "content": (
                f"Goal: {goal}\n"
                + (f"Attached Dataset ID: {dataset_id}" if dataset_id else "")
            ),
        },
    ]

    try:
        raw = generate_chat_completion(
            messages=messages,
            temperature=0.2,
            max_tokens=900,
            response_format={"type": "json_object"},
        )
        parsed = parse_json_response(raw)
        raw_steps = parsed.get("subtasks", [])
    except Exception as exc:
        logger.warning("LLM planning fallback activated: %s", exc)
        raw_steps = _fallback_plan(goal, dataset_id)

    clean_steps: List[Dict[str, Any]] = []
    for idx, item in enumerate(raw_steps[:MAX_PLAN_SUBTASKS], start=1):
        agent_id = str(item.get("agent_id", "")).strip()
        if agent_id not in allowed:
            agent_id = allowed[0]
        dep = item.get("depends_on_step")
        if not isinstance(dep, int) or dep < 1 or dep >= idx:
            dep = None
        clean_steps.append(
            {
                "step_index": idx,
                "agent_id": agent_id,
                "title": str(item.get("title") or f"Step {idx}")[:255],
                "instructions": str(item.get("instructions") or goal)[:2000],
                "depends_on_step": dep,
            }
        )

    if not clean_steps:
        return _fallback_plan(goal, dataset_id)
    return clean_steps


def create_agent_run(
    db: Session, user: User, payload: AgentRunCreateRequest
) -> AgentRun:
    """Create a persistent AgentRun record, planning subtasks and enforcing approval gates."""
    agents = ensure_user_agents(db, user.id)
    active_ids = [a.agent_id for a in agents if a.status == "active"]
    approval_reason = detect_sensitive_approval_reason(payload.goal)

    run = AgentRun(
        user_id=user.id,
        goal=payload.goal.strip(),
        status="awaiting_approval" if approval_reason else "planning",
        max_retries=payload.max_retries,
        approval_reason=approval_reason,
        scheduled_for=payload.scheduled_for,
        cron_expression=payload.cron_expression.strip() if payload.cron_expression else None,
    )
    db.add(run)
    db.commit()
    db.refresh(run)

    plan = generate_execution_plan(
        goal=run.goal,
        active_agent_ids=active_ids,
        dataset_id=payload.dataset_id,
    )
    run.plan_json = plan
    db.add(run)

    for step in plan:
        subtask = AgentSubtask(
            run_id=run.id,
            user_id=user.id,
            step_index=step["step_index"],
            agent_id=step["agent_id"],
            title=step["title"],
            instructions=step["instructions"],
            depends_on_step=step["depends_on_step"],
            status="awaiting_approval" if approval_reason else "pending",
            artifacts_json={"dataset_id": payload.dataset_id}
            if payload.dataset_id and step["agent_id"] == "data-analyst-agent"
            else None,
            requires_approval=bool(approval_reason),
            approval_granted=False,
        )
        db.add(subtask)
    db.commit()

    _log_agent_message(
        db,
        run.id,
        "master-agent",
        "master-agent",
        "delegation",
        f"Planned {len(plan)} subtask(s) for goal: '{run.goal[:140]}'.",
        {"plan_steps": len(plan), "requires_approval": bool(approval_reason)},
    )

    if approval_reason:
        _log_agent_message(
            db,
            run.id,
            "master-agent",
            "user",
            "validation",
            approval_reason,
        )

    db.refresh(run)
    return run


def execute_agent_run(run_id: int, user_id: int) -> None:
    """
    Execute all pending subtasks of an AgentRun with parallel waves,
    inter-agent handoff messages, retry limits, and Master Agent final validation.
    Safe to run in a FastAPI BackgroundTask.
    """
    db = SessionLocal()
    try:
        run = (
            db.query(AgentRun)
            .filter(AgentRun.id == run_id, AgentRun.user_id == user_id)
            .first()
        )
        user = db.query(User).filter(User.id == user_id).first()
        if not run or not user:
            return
        if run.status in ("awaiting_approval", "cancelled", "paused", "completed"):
            return

        set_agent_running(db, user_id, "master-agent", True)
        run.status = "running"
        db.add(run)
        db.commit()

        completed_outputs: Dict[int, str] = {}
        max_waves = MAX_PLAN_SUBTASKS + 2

        for _ in range(max_waves):
            db.refresh(run)
            if run.status in ("paused", "cancelled"):
                return

            agents_map = {
                a.agent_id: a for a in ensure_user_agents(db, user_id)
            }
            subtasks = (
                db.query(AgentSubtask)
                .filter(AgentSubtask.run_id == run.id)
                .order_by(AgentSubtask.step_index.asc())
                .all()
            )
            for st in subtasks:
                if st.status == "completed" and st.output_text:
                    completed_outputs[st.step_index] = st.output_text

            ready: List[AgentSubtask] = []
            for st in subtasks:
                if st.status != "pending":
                    continue
                if st.depends_on_step is None:
                    ready.append(st)
                else:
                    dep_row = next(
                        (x for x in subtasks if x.step_index == st.depends_on_step), None
                    )
                    if dep_row and dep_row.status == "completed":
                        ready.append(st)
                    elif dep_row and dep_row.status in ("failed", "skipped"):
                        st.status = "skipped"
                        st.error_log = f"Skipped because step {st.depends_on_step} did not complete."
                        db.add(st)
                        db.commit()

            if not ready:
                break

            # Filter out inactive/paused agents
            runnable: List[AgentSubtask] = []
            for st in ready:
                cfg = agents_map.get(st.agent_id)
                if cfg and cfg.status == "inactive":
                    st.status = "skipped"
                    st.error_log = f"Agent '{st.agent_id}' is inactive."
                    db.add(st)
                    db.commit()
                    continue
                if cfg and cfg.status == "paused":
                    run.status = "paused"
                    db.add(run)
                    db.commit()
                    set_agent_running(db, user_id, "master-agent", False)
                    return
                runnable.append(st)

            if not runnable:
                continue

            # Mark wave subtasks running & log Master delegation
            for st in runnable:
                st.status = "running"
                set_agent_running(db, user_id, st.agent_id, True)
                db.add(st)
                _log_agent_message(
                    db,
                    run.id,
                    "master-agent",
                    st.agent_id,
                    "delegation",
                    f"Step {st.step_index}: {st.title}",
                )
            db.commit()

            # Execute independent subtasks in parallel
            def _worker(sub_id: int, agent_id: str, instr: str, shared: str, ds_id: Optional[int]) -> Tuple[int, Optional[str], Optional[Dict[str, Any]], Optional[str]]:
                try:
                    out_text, artifacts = run_specialized_agent(
                        agent_id=agent_id,
                        user=user,
                        instructions=instr,
                        shared_context=shared,
                        dataset_id=ds_id,
                    )
                    return sub_id, out_text, artifacts, None
                except Exception as exc:
                    return sub_id, None, None, str(exc)

            futures = []
            with ThreadPoolExecutor(max_workers=min(4, len(runnable))) as pool:
                for st in runnable:
                    shared_ctx = ""
                    if st.depends_on_step and st.depends_on_step in completed_outputs:
                        shared_ctx = completed_outputs[st.depends_on_step][:4000]
                        dep_agent = next(
                            (x.agent_id for x in subtasks if x.step_index == st.depends_on_step),
                            "master-agent",
                        )
                        _log_agent_message(
                            db,
                            run.id,
                            dep_agent,
                            st.agent_id,
                            "handoff",
                            f"Shared output from step {st.depends_on_step} with {st.agent_id}.",
                        )
                    elif completed_outputs:
                        shared_ctx = "\n\n".join(
                            f"[Step {k}]\n{v[:1500]}" for k, v in completed_outputs.items()
                        )

                    ds_id = (st.artifacts_json or {}).get("dataset_id")
                    futures.append(
                        pool.submit(
                            _worker,
                            st.id,
                            st.agent_id,
                            st.instructions,
                            shared_ctx,
                            ds_id,
                        )
                    )

                for fut in as_completed(futures):
                    sub_id, out_text, artifacts, err_msg = fut.result()
                    st_row = (
                        db.query(AgentSubtask)
                        .filter(AgentSubtask.id == sub_id)
                        .first()
                    )
                    if not st_row:
                        continue
                    st_row.attempt_count += 1
                    if err_msg is None and out_text:
                        st_row.status = "completed"
                        st_row.output_text = out_text
                        st_row.artifacts_json = artifacts
                        st_row.completed_at = datetime.now(timezone.utc)
                        completed_outputs[st_row.step_index] = out_text
                        record_agent_outcome(db, user_id, st_row.agent_id, success=True)
                        _log_agent_message(
                            db,
                            run.id,
                            st_row.agent_id,
                            "master-agent",
                            "report",
                            f"Completed step {st_row.step_index} ({st_row.title}).",
                        )
                    else:
                        if st_row.attempt_count <= run.max_retries:
                            st_row.status = "pending"
                            st_row.error_log = f"Attempt {st_row.attempt_count} failed, retrying: {err_msg}"
                            run.retry_count += 1
                            _log_agent_message(
                                db,
                                run.id,
                                st_row.agent_id,
                                "master-agent",
                                "error",
                                f"Retry queued for step {st_row.step_index}: {err_msg}",
                            )
                        else:
                            st_row.status = "failed"
                            st_row.error_log = err_msg
                            record_agent_outcome(
                                db, user_id, st_row.agent_id, success=False, error_message=err_msg or ""
                            )
                            _log_agent_message(
                                db,
                                run.id,
                                st_row.agent_id,
                                "master-agent",
                                "error",
                                f"Step {st_row.step_index} failed after retries: {err_msg}",
                            )
                    db.add(st_row)
                    db.add(run)
                    db.commit()

        # Master Agent validation and final synthesis
        final_subtasks = (
            db.query(AgentSubtask)
            .filter(AgentSubtask.run_id == run.id)
            .order_by(AgentSubtask.step_index.asc())
            .all()
        )
        completed_list = [s for s in final_subtasks if s.status == "completed"]
        failed_list = [s for s in final_subtasks if s.status == "failed"]

        if not completed_list and failed_list:
            run.status = "failed"
            run.error_message = "; ".join(
                f"{s.agent_id}: {s.error_log}" for s in failed_list
            )[:1500]
            record_agent_outcome(
                db, user_id, "master-agent", success=False, error_message=run.error_message
            )
        else:
            combined_sections = "\n\n".join(
                f"## Step {s.step_index}: {s.title} ({s.agent_id})\n{s.output_text}"
                for s in completed_list
            )
            try:
                final_report = generate_chat_completion(
                    messages=[
                        {
                            "role": "system",
                            "content": (
                                "You are the ZETESIS AI Master AI Agent. Validate the specialized agent "
                                "outputs below against the user's original goal and produce a clear, "
                                "unified executive final report. Do not invent facts outside the outputs."
                            ),
                        },
                        {
                            "role": "user",
                            "content": f"Original Goal: {run.goal}\n\nAgent Outputs:\n{combined_sections[:14000]}",
                        },
                    ],
                    temperature=0.3,
                    max_tokens=1400,
                )
            except Exception:
                final_report = combined_sections or "Mission completed."

            run.final_report = final_report
            run.status = "completed"
            run.completed_at = datetime.now(timezone.utc)
            if failed_list:
                run.error_message = f"{len(failed_list)} subtask(s) failed; partial results compiled."
            record_agent_outcome(db, user_id, "master-agent", success=True)
            _log_agent_message(
                db,
                run.id,
                "master-agent",
                "user",
                "validation",
                f"Mission validated and completed ({len(completed_list)}/{len(final_subtasks)} subtasks succeeded).",
            )

        db.add(run)
        db.commit()
    except Exception as exc:
        logger.exception("Master Agent fatal error on run_id=%s: %s", run_id, exc)
        run = db.query(AgentRun).filter(AgentRun.id == run_id).first()
        if run:
            run.status = "failed"
            run.error_message = str(exc)[:1000]
            db.add(run)
            db.commit()
        record_agent_outcome(db, user_id, "master-agent", success=False, error_message=str(exc))
    finally:
        set_agent_running(db, user_id, "master-agent", False)
        db.close()


def handle_run_approval(
    db: Session, user: User, run_id: int, approve: bool, note: Optional[str] = None
) -> AgentRun:
    run = (
        db.query(AgentRun)
        .filter(AgentRun.id == run_id, AgentRun.user_id == user.id)
        .first()
    )
    if not run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Agent run not found.",
        )
    if run.status != "awaiting_approval":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This mission is not awaiting approval.",
        )

    if not approve:
        run.status = "cancelled"
        run.error_message = f"Rejected by user{': ' + note if note else '.'}"
        db.query(AgentSubtask).filter(AgentSubtask.run_id == run.id).update(
            {"status": "skipped"}
        )
        db.add(run)
        db.commit()
        _log_agent_message(
            db, run.id, "user", "master-agent", "validation", "User rejected sensitive action."
        )
        db.refresh(run)
        return run

    run.status = "queued"
    db.query(AgentSubtask).filter(AgentSubtask.run_id == run.id).update(
        {"status": "pending", "approval_granted": True}
    )
    db.add(run)
    db.commit()
    _log_agent_message(
        db, run.id, "user", "master-agent", "validation", "User approved mission execution."
    )
    db.refresh(run)
    return run
