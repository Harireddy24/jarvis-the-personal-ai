"""Pydantic v2 request and response schemas."""

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


# ==========================================
# Auth & User Schemas
# ==========================================
class VoicePreferences(BaseModel):
    auto_speak: bool = True
    rate: float = Field(default=1.0, ge=0.5, le=2.0)
    pitch: float = Field(default=1.0, ge=0.5, le=2.0)
    voice_name: str = ""
    language: str = Field(default="en-US", max_length=20)


class UserRegister(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)
    remember_me: bool = True


class GoogleLoginRequest(BaseModel):
    credential: str = Field(..., min_length=20)
    remember_me: bool = True


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ForgotPasswordResponse(BaseModel):
    message: str
    email_sent: bool = False


class ResetPasswordRequest(BaseModel):
    email: Optional[EmailStr] = None
    token: Optional[str] = Field(default=None, min_length=6, max_length=256)
    verification_code: Optional[str] = Field(default=None, min_length=6, max_length=12)
    new_password: str = Field(..., min_length=8, max_length=128)


class ChangePasswordSendCodeResponse(BaseModel):
    message: str
    email_sent: bool = False


class ChangePasswordRequest(BaseModel):
    verification_code: str = Field(..., min_length=6, max_length=12)
    current_password: Optional[str] = Field(default=None, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class EmailOtpSendRequest(BaseModel):
    email: EmailStr


class EmailOtpSendResponse(BaseModel):
    message: str
    email_sent: bool = False


class EmailOtpVerifyRequest(BaseModel):
    email: EmailStr
    verification_code: str = Field(..., min_length=6, max_length=12)
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    remember_me: bool = True


class FaceEnrollRequest(BaseModel):
    descriptors: List[List[float]] = Field(..., min_length=1, max_length=5)


class FaceLoginRequest(BaseModel):
    descriptor: List[float] = Field(..., min_length=128, max_length=128)
    email: Optional[EmailStr] = None
    remember_me: bool = True


class FaceStatusResponse(BaseModel):
    face_enabled: bool
    message: str


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str
    email: EmailStr
    auth_provider: str = "local"
    avatar_url: Optional[str] = None
    face_enabled: bool = False
    is_active: bool
    voice_preferences: Optional[Dict[str, Any]] = None
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class UserPreferencesUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    voice_preferences: Optional[VoicePreferences] = None


# ==========================================
# Chat & Conversation Schemas
# ==========================================
class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=8000)
    conversation_id: Optional[int] = None
    use_web_search: bool = False
    auto_web_search: bool = False
    speak_mode: bool = False
    document_id: Optional[int] = None
    language: Optional[str] = Field(default=None, max_length=20)


class SearchSource(BaseModel):
    title: str
    url: str
    snippet: str
    score: Optional[float] = None


class MemoryProposal(BaseModel):
    category: Literal["preference", "fact", "workflow", "context"] = "preference"
    content: str
    is_sensitive: bool = False
    reason: str = ""


class TaskProposal(BaseModel):
    title: str
    description: Optional[str] = None
    due_date: Optional[datetime] = None
    priority: Literal["low", "medium", "high"] = "medium"


class MessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    conversation_id: int
    role: str
    content: str
    sources: Optional[List[Dict[str, Any]]] = None
    created_at: datetime


class ConversationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    created_at: datetime
    updated_at: datetime
    message_count: Optional[int] = None


class ConversationDetailResponse(ConversationResponse):
    messages: List[MessageResponse] = []


class ExecutedAction(BaseModel):
    action_type: str
    status: str = "completed"
    summary: str
    data: Dict[str, Any] = {}


class ChatResponse(BaseModel):
    conversation_id: int
    conversation_title: str
    user_message: MessageResponse
    assistant_message: MessageResponse
    sources: List[SearchSource] = []
    verified_facts: List[str] = []
    ai_conclusions: str = ""
    follow_up_suggestions: List[str] = []
    memory_proposal: Optional[MemoryProposal] = None
    task_proposal: Optional[TaskProposal] = None
    executed_actions: List[ExecutedAction] = []
    auto_searched: bool = False


# ==========================================
# Search / Research Schemas
# ==========================================
class WebSearchRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=1000)
    search_depth: Literal["basic", "advanced"] = "basic"
    max_results: int = Field(default=8, ge=1, le=15)
    topic: Literal["general", "news", "finance"] = "general"
    time_range: Optional[Literal["day", "week", "month", "year"]] = None
    include_domains: Optional[List[str]] = None


class WebSearchResponse(BaseModel):
    query: str
    verified_sources: List[SearchSource]
    verified_summary_points: List[str]
    ai_analysis_and_conclusions: str
    sub_queries_used: List[str] = []
    follow_up_questions: List[str] = []
    distinction_notice: str = (
        "Verified source excerpts come directly from retrieved web pages; "
        "AI Analysis & Conclusions are synthesized by the language model."
    )


class WorkspaceSearchHit(BaseModel):
    item_type: Literal["task", "memory", "conversation", "document", "location", "agent_run"]
    item_id: int
    title: str
    snippet: str
    section: str
    updated_at: Optional[datetime] = None


class WorkspaceSearchResponse(BaseModel):
    query: str
    total_hits: int
    hits: List[WorkspaceSearchHit]


class TranslationRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    source_language: str = Field(..., min_length=2, max_length=50)
    target_language: str = Field(..., min_length=2, max_length=50)

    @field_validator("text")
    @classmethod
    def text_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Text must contain at least one non-whitespace character.")
        return value


class TranslationResponse(BaseModel):
    translated_text: str
    source_language: str
    target_language: str


# ==========================================
# Memory Schemas
# ==========================================
class MemoryCreate(BaseModel):
    category: Literal["preference", "fact", "workflow", "context"] = "preference"
    content: str = Field(..., min_length=2, max_length=2000)
    is_approved: bool = True
    is_sensitive: bool = False
    explicit_consent: bool = False


class MemoryUpdate(BaseModel):
    category: Optional[Literal["preference", "fact", "workflow", "context"]] = None
    content: Optional[str] = Field(default=None, min_length=2, max_length=2000)
    is_approved: Optional[bool] = None


class MemoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    category: str
    content: str
    is_approved: bool
    is_sensitive: bool
    created_at: datetime
    updated_at: datetime


# ==========================================
# Task Schemas
# ==========================================
class TaskCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = Field(default=None, max_length=2000)
    due_date: Optional[datetime] = None
    priority: Literal["low", "medium", "high"] = "medium"
    created_via: Literal["text", "voice"] = "text"


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    description: Optional[str] = Field(default=None, max_length=2000)
    due_date: Optional[datetime] = None
    priority: Optional[Literal["low", "medium", "high"]] = None
    is_completed: Optional[bool] = None


class TaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: Optional[str]
    due_date: Optional[datetime]
    priority: str
    is_completed: bool
    created_via: str
    ai_result: Optional[str] = None
    executed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime


class TaskExecuteRequest(BaseModel):
    instructions: Optional[str] = Field(default=None, max_length=2000)
    use_web_search: bool = True
    auto_complete: bool = True


class TaskExecuteResponse(BaseModel):
    task: TaskResponse
    output: str
    sources: List[SearchSource] = []


# ==========================================
# Document / PDF Schemas
# ==========================================
class DocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    original_filename: str
    file_size_bytes: int
    page_count: int
    summary: Optional[str] = None
    created_at: datetime


class DocumentQuestionRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=2000)


class DocumentPageCitation(BaseModel):
    page: int
    excerpt: str


# ==========================================
# MINDVAULT Knowledge Library & Semantic Search Schemas
# ==========================================
class DocumentChunkResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    chunk_index: int
    page_or_section: Optional[str] = None
    chunk_text: str
    token_estimate: int
    vector_id: Optional[int] = None


class KnowledgeDocumentResponse(BaseModel):
    id: int
    title: str
    original_filename: str
    file_format: str
    file_size_bytes: int
    content_hash: str
    version: int
    category_name: Optional[str] = None
    tags: List[str] = []
    keywords: List[str] = []
    summary: Optional[str] = None
    metadata: Dict[str, Any] = {}
    page_count: int
    word_count: int
    chunk_count: int
    created_at: datetime
    updated_at: Optional[datetime] = None


class KnowledgeDocumentDetailResponse(KnowledgeDocumentResponse):
    extracted_text: str
    chunks: List[DocumentChunkResponse] = []


class SemanticSearchRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=1000)
    top_k: int = Field(default=8, ge=1, le=30)
    document_id: Optional[int] = None
    category: Optional[str] = Field(default=None, max_length=80)
    date_from: Optional[datetime] = None
    date_to: Optional[datetime] = None


class SemanticSearchHitResponse(BaseModel):
    chunk_id: int
    document_id: int
    document_title: str
    filename: str
    file_format: str
    category: Optional[str] = None
    page_or_section: Optional[str] = None
    similarity_score: float
    highlighted_snippet: str
    chunk_text: str
    created_at: Optional[datetime] = None


class SemanticSearchResponse(BaseModel):
    query: str
    expanded_terms: List[str] = []
    total_hits: int
    hits: List[SemanticSearchHitResponse]


class SearchHistoryItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    query: str
    search_type: str
    filters_json: Optional[Dict[str, Any]] = None
    result_count: int
    top_document_id: Optional[int] = None
    created_at: datetime


class DocumentAnswerResponse(BaseModel):
    document_id: int
    filename: str
    question: str
    answer: str
    page_references: List[DocumentPageCitation]


# ==========================================
# Resume Analyser & Job Apply Schemas
# ==========================================
class ResumeAnalyzeRequest(BaseModel):
    document_id: int
    target_role: Optional[str] = Field(default=None, max_length=255)
    job_description: Optional[str] = Field(default=None, max_length=8000)


class ResumeAnalysisResponse(BaseModel):
    id: int
    document_id: int
    filename: str
    target_role: Optional[str] = None
    ats_score: int
    matched_skills: List[str]
    missing_keywords: List[str]
    strengths: List[str]
    improvement_suggestions: List[str]
    tailored_summary: str
    recommended_roles: List[str]
    created_at: datetime


class JobSearchRequest(BaseModel):
    role: str = Field(..., min_length=2, max_length=200)
    location: Optional[str] = Field(default=None, max_length=120)
    remote_only: bool = False
    max_results: int = Field(default=6, ge=1, le=10)


class JobListing(BaseModel):
    title: str
    url: str
    snippet: str
    source_domain: str


class JobSearchResponse(BaseModel):
    query: str
    jobs: List[JobListing]


class PrepareJobApplyRequest(BaseModel):
    document_id: Optional[int] = None
    job_title: str = Field(..., min_length=2, max_length=255)
    company: str = Field(default="Employer", min_length=1, max_length=255)
    job_url: Optional[str] = Field(default=None, max_length=1024)
    location: Optional[str] = Field(default=None, max_length=255)
    job_description: Optional[str] = Field(default=None, max_length=6000)


class JobApplicationUpdate(BaseModel):
    status: Optional[
        Literal["ready_for_review", "applied", "interview", "offer", "rejected"]
    ] = None
    notes: Optional[str] = Field(default=None, max_length=2000)
    cover_letter: Optional[str] = Field(default=None, max_length=8000)


class JobApplicationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    document_id: Optional[int] = None
    job_title: str
    company: str
    job_url: Optional[str] = None
    location: Optional[str] = None
    status: str
    cover_letter: Optional[str] = None
    tailored_highlights: Optional[List[str]] = None
    notes: Optional[str] = None
    applied_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime


# ==========================================
# Locations & Local Search Schemas
# ==========================================
class LocationCreate(BaseModel):
    label: str = Field(..., min_length=1, max_length=80)
    address: str = Field(..., min_length=2, max_length=512)
    city: Optional[str] = Field(default=None, max_length=120)
    country: Optional[str] = Field(default=None, max_length=120)
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    is_default: bool = False
    notes: Optional[str] = Field(default=None, max_length=1000)


class LocationUpdate(BaseModel):
    label: Optional[str] = Field(default=None, min_length=1, max_length=80)
    address: Optional[str] = Field(default=None, min_length=2, max_length=512)
    city: Optional[str] = Field(default=None, max_length=120)
    country: Optional[str] = Field(default=None, max_length=120)
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    is_default: Optional[bool] = None
    notes: Optional[str] = Field(default=None, max_length=1000)


class LocationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    label: str
    address: str
    city: Optional[str] = None
    country: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    is_default: bool
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime


# ==========================================
# Multi-Agent System Schemas
# ==========================================
class AgentControlRequest(BaseModel):
    action: Literal["activate", "deactivate", "pause", "resume"]


class AgentSubtaskSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    run_id: int
    step_index: int
    agent_id: str
    title: str
    instructions: str
    depends_on_step: Optional[int] = None
    status: str
    output_text: Optional[str] = None
    artifacts_json: Optional[Dict[str, Any]] = None
    error_log: Optional[str] = None
    attempt_count: int
    requires_approval: bool
    approval_granted: bool
    created_at: datetime
    completed_at: Optional[datetime] = None


class AgentMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    run_id: int
    from_agent_id: str
    to_agent_id: str
    message_type: str
    content: str
    payload_json: Optional[Dict[str, Any]] = None
    created_at: datetime


class AgentConfigResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    agent_id: str
    name: str
    description: str
    responsibilities: List[str]
    system_instructions: str
    available_tools: List[str]
    status: str
    execution_state: str
    last_error: Optional[str] = None
    tasks_completed: int
    tasks_failed: int
    updated_at: datetime
    recent_subtasks: List[AgentSubtaskSummary] = []


class AgentRunCreateRequest(BaseModel):
    goal: str = Field(..., min_length=3, max_length=4000)
    run_in_background: bool = True
    max_retries: int = Field(default=2, ge=0, le=3)
    dataset_id: Optional[int] = None
    scheduled_for: Optional[datetime] = None
    cron_expression: Optional[str] = Field(default=None, max_length=64)


class AgentRunApprovalRequest(BaseModel):
    approve: bool
    note: Optional[str] = Field(default=None, max_length=500)


class AgentRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    goal: str
    status: str
    plan_json: Optional[List[Dict[str, Any]]] = None
    final_report: Optional[str] = None
    error_message: Optional[str] = None
    retry_count: int
    max_retries: int
    approval_reason: Optional[str] = None
    scheduled_for: Optional[datetime] = None
    cron_expression: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    completed_at: Optional[datetime] = None


class AgentRunDetailResponse(AgentRunResponse):
    subtasks: List[AgentSubtaskSummary] = []
    messages: List[AgentMessageResponse] = []


class DatasetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    filename: str
    row_count: int
    columns_json: List[str]
    summary_stats_json: Dict[str, Any]
    chart_data_json: List[Dict[str, Any]]
    cleaned_preview_json: List[Dict[str, Any]]
    report_text: Optional[str] = None
    created_at: datetime


class AutomationWorkflowCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    description: Optional[str] = Field(default=None, max_length=1000)
    action_type: Literal[
        "daily_briefing",
        "task_summary",
        "research_digest",
        "approved_webhook",
    ]
    config_json: Optional[Dict[str, Any]] = None
    schedule_cron: Optional[str] = Field(default=None, max_length=64)
    requires_approval: bool = True


class AutomationWorkflowRunRequest(BaseModel):
    approve_execution: bool = False


class AutomationWorkflowResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: Optional[str] = None
    action_type: str
    config_json: Optional[Dict[str, Any]] = None
    schedule_cron: Optional[str] = None
    is_enabled: bool
    requires_approval: bool
    last_run_at: Optional[datetime] = None
    last_status: Optional[str] = None
    last_output: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class ReverseGeocodeRequest(BaseModel):
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)


class ReverseGeocodeResponse(BaseModel):
    latitude: float
    longitude: float
    address: str
    city: Optional[str] = None
    country: Optional[str] = None


class LocalSearchRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=500)
    location_id: Optional[int] = None
    area_override: Optional[str] = Field(default=None, max_length=255)
    latitude: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    longitude: Optional[float] = Field(default=None, ge=-180.0, le=180.0)


class LocalSearchResponse(BaseModel):
    resolved_location: str
    query: str
    maps_url: str
    summary: str
    sources: List[SearchSource]


# ==========================================
# Emergency Contacts Schemas
# ==========================================
class EmergencyContactCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    relationship_label: str = Field(default="Family", min_length=1, max_length=80)
    phone_number: str = Field(..., min_length=3, max_length=32)
    is_primary: bool = False
    notes: Optional[str] = Field(default=None, max_length=500)


class EmergencyContactUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    relationship_label: Optional[str] = Field(default=None, min_length=1, max_length=80)
    phone_number: Optional[str] = Field(default=None, min_length=3, max_length=32)
    is_primary: Optional[bool] = None
    notes: Optional[str] = Field(default=None, max_length=500)


class EmergencyContactResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    relationship_label: str
    phone_number: str
    is_primary: bool
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime


# ==========================================
# Multi-Agent System Schemas
# ==========================================
class AgentControlRequest(BaseModel):
    action: Literal["activate", "deactivate", "pause", "resume"]


class AgentSubtaskSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    run_id: int
    step_index: int
    agent_id: str
    title: str
    instructions: str
    depends_on_step: Optional[int] = None
    status: str
    output_text: Optional[str] = None
    artifacts_json: Optional[Dict[str, Any]] = None
    error_log: Optional[str] = None
    attempt_count: int
    requires_approval: bool
    approval_granted: bool
    created_at: datetime
    completed_at: Optional[datetime] = None


class AgentMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    run_id: int
    from_agent_id: str
    to_agent_id: str
    message_type: str
    content: str
    payload_json: Optional[Dict[str, Any]] = None
    created_at: datetime


class AgentConfigResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    agent_id: str
    name: str
    description: str
    responsibilities: List[str]
    system_instructions: str
    available_tools: List[str]
    status: str
    execution_state: str
    last_error: Optional[str] = None
    tasks_completed: int
    tasks_failed: int
    updated_at: datetime
    recent_subtasks: List[AgentSubtaskSummary] = []


class AgentRunCreateRequest(BaseModel):
    goal: str = Field(..., min_length=3, max_length=4000)
    run_in_background: bool = True
    max_retries: int = Field(default=2, ge=0, le=3)
    dataset_id: Optional[int] = None
    scheduled_for: Optional[datetime] = None
    cron_expression: Optional[str] = Field(default=None, max_length=64)


class AgentRunApprovalRequest(BaseModel):
    approve: bool
    note: Optional[str] = Field(default=None, max_length=500)


class AgentRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    goal: str
    status: str
    plan_json: Optional[List[Dict[str, Any]]] = None
    final_report: Optional[str] = None
    error_message: Optional[str] = None
    retry_count: int
    max_retries: int
    approval_reason: Optional[str] = None
    scheduled_for: Optional[datetime] = None
    cron_expression: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    completed_at: Optional[datetime] = None


class AgentRunDetailResponse(AgentRunResponse):
    subtasks: List[AgentSubtaskSummary] = []
    messages: List[AgentMessageResponse] = []


class DatasetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    filename: str
    row_count: int
    columns_json: List[str]
    summary_stats_json: Dict[str, Any]
    chart_data_json: List[Dict[str, Any]]
    cleaned_preview_json: List[Dict[str, Any]]
    report_text: Optional[str] = None
    created_at: datetime


class AutomationWorkflowCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=160)
    description: Optional[str] = Field(default=None, max_length=1000)
    action_type: Literal[
        "daily_briefing",
        "task_summary",
        "research_digest",
        "approved_webhook",
    ]
    config_json: Optional[Dict[str, Any]] = None
    schedule_cron: Optional[str] = Field(default=None, max_length=64)
    requires_approval: bool = True


class AutomationWorkflowRunRequest(BaseModel):
    approve_execution: bool = False


class AutomationWorkflowResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: Optional[str] = None
    action_type: str
    config_json: Optional[Dict[str, Any]] = None
    schedule_cron: Optional[str] = None
    is_enabled: bool
    requires_approval: bool
    last_run_at: Optional[datetime] = None
    last_status: Optional[str] = None
    last_output: Optional[str] = None
    created_at: datetime
    updated_at: datetime


# ==========================================
# Voice Command Schemas
# ==========================================
class VoiceCommandRequest(BaseModel):
    transcript: str = Field(..., min_length=1, max_length=4000)
    conversation_id: Optional[int] = None
    language: Optional[str] = Field(default=None, max_length=20)


class VoiceCommandResponse(BaseModel):
    transcript: str
    language: str = "en-US"
    detected_intent: Literal[
        "chat",
        "web_search",
        "create_task_proposal",
        "list_tasks",
        "save_memory_proposal",
        "emergency_call_proposal",
        "navigate",
        "execute_task",
        "complete_task",
        "workspace_search",
    ]
    requires_confirmation: bool
    confirmation_prompt: Optional[str] = None
    proposed_action: Optional[Dict[str, Any]] = None
    spoken_response: str
    conversation_id: Optional[int] = None
    sources: List[SearchSource] = []
