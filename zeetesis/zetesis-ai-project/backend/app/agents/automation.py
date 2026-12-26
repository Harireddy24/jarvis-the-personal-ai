"""Automation Agent: safe workflow management, SSRF-guarded webhooks, and execution logging."""

from datetime import datetime, timezone
import ipaddress
import socket
from typing import List
from urllib.parse import urlparse

import httpx
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.agents.registry import record_agent_outcome
from app.models import AutomationWorkflow, Task, User
from app.schemas import AutomationWorkflowCreate
from app.services.search_service import research_topic
from app.utils.logger import get_logger

logger = get_logger(__name__)


def _validate_public_webhook_url(raw_url: str) -> str:
    """Validate an external webhook URL and block localhost/private-network SSRF targets."""
    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in ("https", "http") or not parsed.hostname:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Webhook URL must be a valid http(s) URL.",
        )
    host = parsed.hostname.lower()
    if host in ("localhost", "127.0.0.1", "::1", "0.0.0.0"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Localhost / loopback webhook targets are blocked for security.",
        )
    try:
        resolved_ip = ipaddress.ip_address(socket.gethostbyname(host))
        if (
            resolved_ip.is_private
            or resolved_ip.is_loopback
            or resolved_ip.is_link_local
            or resolved_ip.is_reserved
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Private or internal network webhook targets are not permitted.",
            )
    except HTTPException:
        raise
    except OSError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not resolve webhook hostname.",
        )
    return raw_url.strip()


def list_workflows(db: Session, user_id: int) -> List[AutomationWorkflow]:
    return (
        db.query(AutomationWorkflow)
        .filter(AutomationWorkflow.user_id == user_id)
        .order_by(AutomationWorkflow.updated_at.desc())
        .all()
    )


def create_workflow(
    db: Session, user_id: int, payload: AutomationWorkflowCreate
) -> AutomationWorkflow:
    config = payload.config_json or {}
    if payload.action_type == "approved_webhook":
        webhook_url = config.get("url", "")
        if not webhook_url:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="config_json.url is required for approved_webhook workflows.",
            )
        config["url"] = _validate_public_webhook_url(str(webhook_url))
        # External API webhooks always require explicit approval
        requires_approval = True
    else:
        requires_approval = payload.requires_approval

    wf = AutomationWorkflow(
        user_id=user_id,
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        action_type=payload.action_type,
        config_json=config,
        schedule_cron=payload.schedule_cron.strip() if payload.schedule_cron else None,
        is_enabled=True,
        requires_approval=requires_approval,
    )
    db.add(wf)
    db.commit()
    db.refresh(wf)
    return wf


def execute_workflow(
    db: Session,
    user: User,
    workflow_id: int,
    approve_execution: bool = False,
) -> AutomationWorkflow:
    wf = (
        db.query(AutomationWorkflow)
        .filter(
            AutomationWorkflow.id == workflow_id,
            AutomationWorkflow.user_id == user.id,
        )
        .first()
    )
    if not wf:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Workflow not found.",
        )
    if not wf.is_enabled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Workflow is disabled.",
        )
    if wf.requires_approval and not approve_execution:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Explicit user approval is required before executing this workflow.",
        )

    config = wf.config_json or {}
    try:
        if wf.action_type == "task_summary" or wf.action_type == "daily_briefing":
            pending = (
                db.query(Task)
                .filter(Task.user_id == user.id, Task.is_completed.is_(False))
                .order_by(Task.due_date.asc())
                .all()
            )
            titles = ", ".join(t.title for t in pending[:8]) or "None"
            output = (
                f"Daily Productivity Briefing for {user.full_name}: "
                f"{len(pending)} pending task(s). Top items: {titles}."
            )
        elif wf.action_type == "research_digest":
            topic = str(config.get("query") or "latest AI developments")
            res = research_topic(query=topic, search_depth="basic", max_results=3)
            output = (
                f"Research Digest for '{topic}':\n"
                + "\n".join(f"- {pt}" for pt in res.verified_summary_points)
                + f"\n\nSummary: {res.ai_analysis_and_conclusions}"
            )
        elif wf.action_type == "approved_webhook":
            url = _validate_public_webhook_url(str(config.get("url", "")))
            body = config.get("payload") or {
                "source": "jarvis-automation-agent",
                "workflow": wf.name,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
            resp = httpx.post(url, json=body, timeout=8.0)
            resp.raise_for_status()
            output = f"Webhook POST {url} succeeded (HTTP {resp.status_code})."
        else:
            raise ValueError(f"Unsupported action_type: {wf.action_type}")

        wf.last_run_at = datetime.now(timezone.utc)
        wf.last_status = "completed"
        wf.last_output = output[:4000]
        db.add(wf)
        db.commit()
        db.refresh(wf)
        record_agent_outcome(db, user.id, "automation-agent", success=True)
        return wf

    except Exception as exc:
        wf.last_run_at = datetime.now(timezone.utc)
        wf.last_status = "failed"
        wf.last_output = str(exc)[:1000]
        db.add(wf)
        db.commit()
        db.refresh(wf)
        record_agent_outcome(
            db, user.id, "automation-agent", success=False, error_message=str(exc)
        )
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Workflow execution failed: {str(exc)}",
        ) from exc


def delete_workflow(db: Session, user_id: int, workflow_id: int) -> None:
    wf = (
        db.query(AutomationWorkflow)
        .filter(
            AutomationWorkflow.id == workflow_id,
            AutomationWorkflow.user_id == user_id,
        )
        .first()
    )
    if not wf:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Workflow not found.",
        )
    db.delete(wf)
    db.commit()
