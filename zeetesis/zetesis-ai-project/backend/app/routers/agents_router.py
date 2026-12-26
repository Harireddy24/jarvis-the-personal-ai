"""Multi-Agent Orchestration, Agent Management, Data Analyst & Automation API routes."""

from typing import List, Optional

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.agents.automation import (
    create_workflow,
    delete_workflow,
    execute_workflow,
    list_workflows,
)
from app.agents.data_analyst import (
    get_user_dataset,
    list_datasets,
    process_dataset_upload,
)
from app.agents.master_agent import (
    create_agent_run,
    execute_agent_run,
    handle_run_approval,
)
from app.agents.registry import (
    control_agent,
    ensure_user_agents,
    get_recent_subtasks_for_agent,
)
from app.database import get_db
from app.models import AgentRun, User
from app.schemas import (
    AgentConfigResponse,
    AgentControlRequest,
    AgentMessageResponse,
    AgentRunApprovalRequest,
    AgentRunCreateRequest,
    AgentRunDetailResponse,
    AgentRunResponse,
    AgentSubtaskSummary,
    AutomationWorkflowCreate,
    AutomationWorkflowResponse,
    AutomationWorkflowRunRequest,
    DatasetResponse,
)
from app.services.authentication_service import get_current_user

router = APIRouter(prefix="/api/agents", tags=["Multi-Agent System"])


@router.get("", response_model=List[AgentConfigResponse])
def list_all_agents(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    agents = ensure_user_agents(db, current_user.id)
    results: List[AgentConfigResponse] = []
    for agent in agents:
        recent = get_recent_subtasks_for_agent(db, current_user.id, agent.agent_id)
        item = AgentConfigResponse.model_validate(agent)
        item.recent_subtasks = [
            AgentSubtaskSummary.model_validate(st) for st in recent
        ]
        results.append(item)
    return results


@router.post("/{agent_id}/control", response_model=AgentConfigResponse)
def update_agent_control(
    agent_id: str,
    payload: AgentControlRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    agent = control_agent(db, current_user.id, agent_id, payload.action)
    item = AgentConfigResponse.model_validate(agent)
    item.recent_subtasks = [
        AgentSubtaskSummary.model_validate(st)
        for st in get_recent_subtasks_for_agent(db, current_user.id, agent.agent_id)
    ]
    return item


@router.get("/runs", response_model=List[AgentRunResponse])
def list_runs(
    status_filter: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = db.query(AgentRun).filter(AgentRun.user_id == current_user.id)
    if status_filter and status_filter != "all":
        query = query.filter(AgentRun.status == status_filter)
    return query.order_by(AgentRun.created_at.desc()).limit(50).all()


@router.get("/runs/{run_id}", response_model=AgentRunDetailResponse)
def get_run_detail(
    run_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    run = (
        db.query(AgentRun)
        .filter(AgentRun.id == run_id, AgentRun.user_id == current_user.id)
        .first()
    )
    if not run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Agent run not found.",
        )
    return AgentRunDetailResponse(
        **AgentRunResponse.model_validate(run).model_dump(),
        subtasks=[AgentSubtaskSummary.model_validate(s) for s in run.subtasks],
        messages=[AgentMessageResponse.model_validate(m) for m in run.messages],
    )


@router.post("/runs", response_model=AgentRunDetailResponse, status_code=status.HTTP_201_CREATED)
def launch_autonomous_run(
    payload: AgentRunCreateRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    run = create_agent_run(db, current_user, payload)
    if run.status != "awaiting_approval":
        if payload.run_in_background:
            background_tasks.add_task(execute_agent_run, run.id, current_user.id)
        else:
            execute_agent_run(run.id, current_user.id)
            db.refresh(run)

    return AgentRunDetailResponse(
        **AgentRunResponse.model_validate(run).model_dump(),
        subtasks=[AgentSubtaskSummary.model_validate(s) for s in run.subtasks],
        messages=[AgentMessageResponse.model_validate(m) for m in run.messages],
    )


@router.post("/runs/{run_id}/approve", response_model=AgentRunDetailResponse)
def approve_or_reject_run(
    run_id: int,
    payload: AgentRunApprovalRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    run = handle_run_approval(
        db=db,
        user=current_user,
        run_id=run_id,
        approve=payload.approve,
        note=payload.note,
    )
    if payload.approve and run.status == "queued":
        background_tasks.add_task(execute_agent_run, run.id, current_user.id)

    db.refresh(run)
    return AgentRunDetailResponse(
        **AgentRunResponse.model_validate(run).model_dump(),
        subtasks=[AgentSubtaskSummary.model_validate(s) for s in run.subtasks],
        messages=[AgentMessageResponse.model_validate(m) for m in run.messages],
    )


@router.post("/runs/{run_id}/pause", response_model=AgentRunResponse)
def pause_run(
    run_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    run = (
        db.query(AgentRun)
        .filter(AgentRun.id == run_id, AgentRun.user_id == current_user.id)
        .first()
    )
    if not run:
        raise HTTPException(status_code=404, detail="Agent run not found.")
    if run.status in ("running", "queued", "planning"):
        run.status = "paused"
        db.add(run)
        db.commit()
        db.refresh(run)
    return run


@router.post("/runs/{run_id}/resume", response_model=AgentRunResponse)
def resume_run(
    run_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    run = (
        db.query(AgentRun)
        .filter(AgentRun.id == run_id, AgentRun.user_id == current_user.id)
        .first()
    )
    if not run:
        raise HTTPException(status_code=404, detail="Agent run not found.")
    if run.status == "paused":
        run.status = "queued"
        db.add(run)
        db.commit()
        db.refresh(run)
        background_tasks.add_task(execute_agent_run, run.id, current_user.id)
    return run


@router.post("/runs/{run_id}/cancel", response_model=AgentRunResponse)
def cancel_run(
    run_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    run = (
        db.query(AgentRun)
        .filter(AgentRun.id == run_id, AgentRun.user_id == current_user.id)
        .first()
    )
    if not run:
        raise HTTPException(status_code=404, detail="Agent run not found.")
    if run.status not in ("completed", "cancelled"):
        run.status = "cancelled"
        db.add(run)
        db.commit()
        db.refresh(run)
    return run


# ==========================================
# Data Analyst Agent Endpoints
# ==========================================
@router.post("/data/upload", response_model=DatasetResponse, status_code=status.HTTP_201_CREATED)
async def upload_dataset(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return await process_dataset_upload(db, current_user, file)


@router.get("/data", response_model=List[DatasetResponse])
def get_datasets(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return list_datasets(db, current_user.id)


@router.get("/data/{dataset_id}/report")
def download_dataset_report(
    dataset_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ds = get_user_dataset(db, current_user.id, dataset_id)
    safe_name = ds.filename.rsplit(".", 1)[0]
    return PlainTextResponse(
        content=ds.report_text or "",
        headers={
            "Content-Disposition": f'attachment; filename="{safe_name}_report.md"'
        },
    )


# ==========================================
# Automation Agent Endpoints
# ==========================================
@router.get("/workflows", response_model=List[AutomationWorkflowResponse])
def get_workflows(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return list_workflows(db, current_user.id)


@router.post(
    "/workflows",
    response_model=AutomationWorkflowResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_workflow(
    payload: AutomationWorkflowCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return create_workflow(db, current_user.id, payload)


@router.post("/workflows/{workflow_id}/run", response_model=AutomationWorkflowResponse)
def run_workflow_endpoint(
    workflow_id: int,
    payload: AutomationWorkflowRunRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return execute_workflow(
        db=db,
        user=current_user,
        workflow_id=workflow_id,
        approve_execution=payload.approve_execution,
    )


@router.delete("/workflows/{workflow_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_workflow(
    workflow_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    delete_workflow(db, current_user.id, workflow_id)
