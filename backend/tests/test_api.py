"""Integration tests for ZETESIS AI FastAPI backend."""

import os
from types import SimpleNamespace
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

# Configure isolated SQLite test database before importing app
TEST_DB_PATH = Path(__file__).resolve().parent / "test_jarvis.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH}"
os.environ["JWT_SECRET_KEY"] = "test-secret-key-with-more-than-32-characters"
os.environ["UPLOAD_DIR"] = str(Path(__file__).resolve().parent / "test_uploads")

from app.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.schemas import SearchSource  # noqa: E402


def build_minimal_pdf(text: str = "Hello ZETESIS AI PDF document") -> bytes:
    """Construct a valid single-page PDF byte payload containing selectable text."""
    stream_content = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode("latin-1")
    objects = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
        ),
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        (
            f"5 0 obj\n<< /Length {len(stream_content)} >>\nstream\n".encode("latin-1")
            + stream_content
            + b"\nendstream\nendobj\n"
        ),
    ]
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = []
    for obj in objects:
        offsets.append(len(pdf))
        pdf.extend(obj)
    xref_pos = len(pdf)
    pdf.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("latin-1"))
    for offset in offsets:
        pdf.extend(f"{offset:010d} 00000 n \n".encode("latin-1"))
    pdf.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "latin-1"
        )
    )
    return bytes(pdf)


@pytest.fixture(autouse=True)
def reset_database():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def register_and_get_headers(client: TestClient, email: str = "tony@stark.dev") -> dict:
    resp = client.post(
        "/api/auth/register",
        json={
            "full_name": "Tony Stark",
            "email": email,
            "password": "StrongPassword123!",
        },
    )
    assert resp.status_code == 201, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_health_endpoint(client: TestClient):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["database_connected"] is True
    assert "openai_configured" in body
    assert "gemini_configured" in body
    assert "tavily_configured" in body


def test_translation_requires_auth_and_returns_translation(client: TestClient):
    payload = {
        "text": "Good morning",
        "source_language": "en-US",
        "target_language": "hi-IN",
    }
    assert client.post("/api/translation", json=payload).status_code == 401

    headers = register_and_get_headers(client)
    with patch(
        "app.services.translation_service.generate_chat_completion",
        return_value="सुप्रभात",
    ) as generate:
        response = client.post("/api/translation", headers=headers, json=payload)

    assert response.status_code == 200
    assert response.json() == {
        "translated_text": "सुप्रभात",
        "source_language": "en-US",
        "target_language": "hi-IN",
    }
    assert "Target language: Hindi (हिन्दी)" in generate.call_args.args[0][1]["content"]


def test_translation_rejects_blank_text_and_unsupported_languages(client: TestClient):
    headers = register_and_get_headers(client)
    endpoint = "/api/translation"
    base_payload = {
        "text": "Hello",
        "source_language": "en-US",
        "target_language": "hi-IN",
    }

    blank = client.post(
        endpoint,
        headers=headers,
        json={**base_payload, "text": "   "},
    )
    unsupported = client.post(
        endpoint,
        headers=headers,
        json={**base_payload, "target_language": "xx-XX"},
    )

    assert blank.status_code == 422
    assert unsupported.status_code == 422


def test_auth_and_authorization_isolation(client: TestClient):
    # Unauthenticated request rejected
    assert client.get("/api/tasks").status_code == 401

    headers_a = register_and_get_headers(client, "usera@example.com")
    headers_b = register_and_get_headers(client, "userb@example.com")

    # User A creates task
    created = client.post(
        "/api/tasks",
        headers=headers_a,
        json={"title": "Private Task A", "priority": "high", "created_via": "text"},
    )
    assert created.status_code == 201
    task_id = created.json()["id"]

    # User B cannot access or delete User A's task
    assert client.get("/api/tasks", headers=headers_b).json() == []
    assert client.delete(f"/api/tasks/{task_id}", headers=headers_b).status_code == 404


def test_memory_requires_consent_for_sensitive_data(client: TestClient):
    headers = register_and_get_headers(client)

    # Sensitive text without explicit consent is blocked
    blocked = client.post(
        "/api/memories",
        headers=headers,
        json={
            "category": "fact",
            "content": "My password is secret-value-999",
            "is_approved": True,
            "is_sensitive": False,
            "explicit_consent": False,
        },
    )
    assert blocked.status_code == 400

    # Normal preference succeeds
    ok = client.post(
        "/api/memories",
        headers=headers,
        json={
            "category": "preference",
            "content": "I prefer concise technical explanations.",
            "is_approved": True,
            "is_sensitive": False,
            "explicit_consent": False,
        },
    )
    assert ok.status_code == 201
    mem_id = ok.json()["id"]

    # Update & delete
    updated = client.put(
        f"/api/memories/{mem_id}",
        headers=headers,
        json={"content": "I prefer concise FastAPI examples."},
    )
    assert updated.status_code == 200
    assert "FastAPI" in updated.json()["content"]
    assert client.delete(f"/api/memories/{mem_id}", headers=headers).status_code == 204


def test_pdf_validation_upload_and_qa(client: TestClient):
    headers = register_and_get_headers(client)

    # Reject non-PDF
    bad = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("notes.txt", b"plain text", "text/plain")},
    )
    assert bad.status_code == 400

    # Reject spoofed PDF extension without %PDF- signature
    spoof = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("fake.pdf", b"NOT_A_PDF_HEADER", "application/pdf")},
    )
    assert spoof.status_code == 400

    # Upload real minimal PDF
    pdf_bytes = build_minimal_pdf("ZETESIS AI project architecture uses FastAPI and MySQL.")
    upload = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("architecture.pdf", pdf_bytes, "application/pdf")},
    )
    assert upload.status_code == 201, upload.text
    doc_id = upload.json()["id"]
    assert upload.json()["page_count"] == 1

    # Mock OpenAI completion for PDF Q&A
    with patch(
        "app.services.document_service.generate_chat_completion",
        return_value="The architecture uses FastAPI and MySQL (Page 1).",
    ):
        qa = client.post(
            f"/api/documents/{doc_id}/ask",
            headers=headers,
            json={"question": "Which stack does it use?"},
        )
        assert qa.status_code == 200
        data = qa.json()
        assert "FastAPI" in data["answer"]
        assert data["page_references"][0]["page"] == 1


def test_voice_command_safety_and_chat_with_mocked_ai_and_search(client: TestClient):
    headers = register_and_get_headers(client)

    # Task creation via voice returns confirmation proposal instead of auto-mutating
    voice_task = client.post(
        "/api/voice/command",
        headers=headers,
        json={"transcript": "Remind me to deploy the backend tomorrow"},
    )
    assert voice_task.status_code == 200
    vt_body = voice_task.json()
    assert vt_body["detected_intent"] == "create_task_proposal"
    assert vt_body["requires_confirmation"] is True
    assert client.get("/api/tasks", headers=headers).json() == []

    # Navigation intent works safely
    nav = client.post(
        "/api/voice/command",
        headers=headers,
        json={"transcript": "open research"},
    )
    assert nav.status_code == 200
    assert nav.json()["detected_intent"] == "navigate"
    assert nav.json()["proposed_action"]["section"] == "research"

    # Web-grounded chat (mocking external OpenAI & Tavily calls in unit test)
    mock_sources = [
        SearchSource(
            title="FastAPI Official Docs",
            url="https://fastapi.tiangolo.com/",
            snippet="FastAPI is a modern, fast web framework for building APIs with Python.",
            score=0.98,
        )
    ]
    with (
        patch("app.routers.assistant_router.search_web", return_value=mock_sources),
        patch(
            "app.services.ai_service.generate_chat_completion",
            return_value="Verified Information from Sources: FastAPI builds Python APIs [1].",
        ),
    ):
        chat_resp = client.post(
            "/api/assistant/chat",
            headers=headers,
            json={"message": "What is FastAPI?", "use_web_search": True},
        )
        assert chat_resp.status_code == 200
        chat_data = chat_resp.json()
        assert len(chat_data["sources"]) == 1
        assert chat_data["sources"][0]["url"] == "https://fastapi.tiangolo.com/"
        assert len(chat_data["follow_up_suggestions"]) > 0


def test_google_gmail_login_and_account_linking(client: TestClient, monkeypatch):
    from app.config import get_settings

    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-google-client-id.apps.googleusercontent.com")
    get_settings.cache_clear()

    cfg = client.get("/api/auth/google/config")
    assert cfg.status_code == 200
    assert cfg.json()["enabled"] is True

    fake_google_claims = {
        "iss": "https://accounts.google.com",
        "sub": "google-oauth-sub-12345",
        "email": "jarvis.user@gmail.com",
        "email_verified": True,
        "name": "ZETESIS AI Gmail User",
        "picture": "https://example.com/avatar.png",
    }
    with patch(
        "app.services.authentication_service.google_id_token.verify_oauth2_token",
        return_value=fake_google_claims,
    ):
        resp = client.post(
            "/api/auth/google",
            json={"credential": "mock-google-id-token-string-over-20-chars"},
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data["user"]["email"] == "jarvis.user@gmail.com"
        assert data["user"]["auth_provider"] == "google"
        assert data["access_token"]

    # Password login for a Google-only account returns helpful error instead of 500
    pw_attempt = client.post(
        "/api/auth/login",
        json={"email": "jarvis.user@gmail.com", "password": "anypassword"},
    )
    assert pw_attempt.status_code == 400
    assert "Google Sign-In" in pw_attempt.json()["detail"]

    get_settings.cache_clear()


def test_forgot_and_reset_password_flow(client: TestClient, monkeypatch):
    import re
    from app.config import get_settings

    # Without SMTP configured, returns 503 instead of exposing codes on screen
    monkeypatch.setenv("SMTP_HOST", "")
    monkeypatch.setenv("SMTP_USER", "")
    monkeypatch.setenv("SMTP_PASSWORD", "")
    get_settings.cache_clear()
    register_and_get_headers(client, "resetuser@example.com")

    unconfigured = client.post(
        "/api/auth/forgot-password",
        json={"email": "resetuser@example.com"},
    )
    assert unconfigured.status_code == 503

    # Configure SMTP and capture dispatched email
    monkeypatch.setenv("SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_USER", "sender@gmail.com")
    monkeypatch.setenv("SMTP_PASSWORD", "app-password")
    get_settings.cache_clear()

    sent_bodies = []

    class FakeSMTP:
        def __init__(self, *_args, **_kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def starttls(self):
            pass

        def login(self, *_args):
            pass

        def send_message(self, msg):
            sent_bodies.append(msg.get_content())

    with patch("app.services.authentication_service.smtplib.SMTP", FakeSMTP):
        # Unknown email returns generic 200 without sending email
        unknown = client.post(
            "/api/auth/forgot-password",
            json={"email": "nobody@example.com"},
        )
        assert unknown.status_code == 200
        assert len(sent_bodies) == 0

        # Known email sends email via SMTP and never leaks token/code in JSON
        req = client.post(
            "/api/auth/forgot-password",
            json={"email": "resetuser@example.com"},
        )
        assert req.status_code == 200
        req_json = req.json()
        assert req_json["email_sent"] is True
        assert "dev_reset_token" not in req_json
        assert "dev_verification_code" not in req_json
        assert len(sent_bodies) == 1

    match = re.search(r"full reset token:\s*([A-Za-z0-9_\-]+)", sent_bodies[0])
    assert match
    token = match.group(1)

    # Reset password using emailed token
    reset = client.post(
        "/api/auth/reset-password",
        json={"token": token, "new_password": "BrandNewPassword123!"},
    )
    assert reset.status_code == 200

    # Reusing the same token must fail
    reuse = client.post(
        "/api/auth/reset-password",
        json={"token": token, "new_password": "AnotherPassword123!"},
    )
    assert reuse.status_code == 400

    # Old password fails, new password works
    old_login = client.post(
        "/api/auth/login",
        json={"email": "resetuser@example.com", "password": "StrongPassword123!"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        "/api/auth/login",
        json={"email": "resetuser@example.com", "password": "BrandNewPassword123!"},
    )
    assert new_login.status_code == 200
    assert new_login.json()["access_token"]

    get_settings.cache_clear()


def test_email_verification_otp_for_forgot_and_change_password(
    client: TestClient, monkeypatch
):
    import re
    from app.config import get_settings

    monkeypatch.setenv("SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_USER", "sender@gmail.com")
    monkeypatch.setenv("SMTP_PASSWORD", "app-password")
    get_settings.cache_clear()

    headers = register_and_get_headers(client, "otpuser@example.com")
    sent_bodies = []

    class FakeSMTP:
        def __init__(self, *_args, **_kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def starttls(self):
            pass

        def login(self, *_args):
            pass

        def send_message(self, msg):
            sent_bodies.append(msg.get_content())

    with patch("app.services.authentication_service.smtplib.SMTP", FakeSMTP):
        # 1. Forgot password via 6-digit email verification code sent to Gmail
        forgot = client.post(
            "/api/auth/forgot-password",
            json={"email": "otpuser@example.com"},
        )
        assert forgot.status_code == 200
        assert "dev_verification_code" not in forgot.json()
        otp_match = re.search(r"verification code.*?:\s*(\d{6})", sent_bodies[-1])
        assert otp_match
        otp_code = otp_match.group(1)

        reset = client.post(
            "/api/auth/reset-password",
            json={
                "email": "otpuser@example.com",
                "verification_code": otp_code,
                "new_password": "OtpResetPassword123!",
            },
        )
        assert reset.status_code == 200

        # 2. Authenticated change password with 6-digit code sent to Gmail
        send_code = client.post("/api/auth/change-password/send-code", headers=headers)
        assert send_code.status_code == 200
        assert send_code.json()["email_sent"] is True
        assert "dev_verification_code" not in send_code.json()
        change_match = re.search(r"verification code.*?:\s*(\d{6})", sent_bodies[-1])
        assert change_match
        change_otp = change_match.group(1)

    # Wrong current password rejected
    bad_pw = client.post(
        "/api/auth/change-password",
        headers=headers,
        json={
            "verification_code": change_otp,
            "current_password": "WrongPassword123!",
            "new_password": "FinalPassword123!",
        },
    )
    assert bad_pw.status_code == 401

    # Valid current password + emailed code succeeds
    ok_change = client.post(
        "/api/auth/change-password",
        headers=headers,
        json={
            "verification_code": change_otp,
            "current_password": "OtpResetPassword123!",
            "new_password": "FinalPassword123!",
        },
    )
    assert ok_change.status_code == 200

    # Verify login works with final password
    login_resp = client.post(
        "/api/auth/login",
        json={"email": "otpuser@example.com", "password": "FinalPassword123!"},
    )
    assert login_resp.status_code == 200

    get_settings.cache_clear()


def test_direct_email_gmail_otp_login(client: TestClient, monkeypatch):
    import re
    from app.config import get_settings

    monkeypatch.setenv("SMTP_HOST", "smtp.gmail.com")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_USER", "sender@gmail.com")
    monkeypatch.setenv("SMTP_PASSWORD", "app-password")
    get_settings.cache_clear()

    sent_bodies = []

    class FakeSMTP:
        def __init__(self, *_args, **_kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def starttls(self):
            pass

        def login(self, *_args):
            pass

        def send_message(self, msg):
            sent_bodies.append(msg.get_content())

    with patch("app.services.authentication_service.smtplib.SMTP", FakeSMTP):
        send = client.post(
            "/api/auth/email-otp/send",
            json={"email": "direct.gmail.user@gmail.com"},
        )
        assert send.status_code == 200
        assert send.json()["email_sent"] is True
        assert "dev_verification_code" not in send.json()

    code_match = re.search(r"verification code.*?:\s*(\d{6})", sent_bodies[-1])
    assert code_match
    code = code_match.group(1)

    # Wrong code rejected
    bad = client.post(
        "/api/auth/email-otp/verify",
        json={"email": "direct.gmail.user@gmail.com", "verification_code": "000000"},
    )
    assert bad.status_code == 400

    # Valid emailed code signs in and provisions account
    ok = client.post(
        "/api/auth/email-otp/verify",
        json={
            "email": "direct.gmail.user@gmail.com",
            "verification_code": code,
            "full_name": "Direct Gmail User",
        },
    )
    assert ok.status_code == 200, ok.text
    body = ok.json()
    assert body["user"]["email"] == "direct.gmail.user@gmail.com"
    assert body["user"]["auth_provider"] == "email_otp"
    assert body["access_token"]

    # Reusing same code rejected
    reuse = client.post(
        "/api/auth/email-otp/verify",
        json={"email": "direct.gmail.user@gmail.com", "verification_code": code},
    )
    assert reuse.status_code == 400

    get_settings.cache_clear()


def test_resume_analyser_and_job_apply_flow(client: TestClient):
    headers = register_and_get_headers(client, "career.user@example.com")
    other_headers = register_and_get_headers(client, "other.career@example.com")

    # Upload resume PDF
    pdf_bytes = build_minimal_pdf(
        "Senior Python FastAPI React Engineer with SQL and Docker skills."
    )
    upload = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("resume.pdf", pdf_bytes, "application/pdf")},
    )
    assert upload.status_code == 201
    doc_id = upload.json()["id"]

    # Analyze resume (mocked LLM JSON)
    mock_analysis_json = (
        '{"ats_score": 88, "matched_skills": ["Python", "FastAPI", "React"], '
        '"missing_keywords": ["Kubernetes"], "strengths": ["Strong full-stack background"], '
        '"improvement_suggestions": ["Add quantified metrics"], '
        '"tailored_summary": "Experienced Python and React engineer.", '
        '"recommended_roles": ["Full-Stack AI Engineer"]}'
    )
    with patch(
        "app.services.career_service.generate_chat_completion",
        return_value=mock_analysis_json,
    ):
        analyzed = client.post(
            "/api/career/resume/analyze",
            headers=headers,
            json={
                "document_id": doc_id,
                "target_role": "Full-Stack AI Engineer",
                "job_description": "Looking for Python FastAPI React Kubernetes developer.",
            },
        )
        assert analyzed.status_code == 200, analyzed.text
        res_data = analyzed.json()
        assert res_data["ats_score"] == 88
        assert "Python" in res_data["matched_skills"]

    assert len(client.get("/api/career/resume/analyses", headers=headers).json()) == 1

    # Search live jobs (mocked Tavily)
    mock_job_sources = [
        SearchSource(
            title="AI Engineer at ExampleCorp",
            url="https://careers.example.com/jobs/ai-engineer",
            snippet="Build FastAPI and React AI tools remotely.",
        )
    ]
    with patch("app.services.career_service.search_web", return_value=mock_job_sources):
        jobs_resp = client.post(
            "/api/career/jobs/search",
            headers=headers,
            json={"role": "AI Engineer", "remote_only": True},
        )
        assert jobs_resp.status_code == 200
        assert len(jobs_resp.json()["jobs"]) == 1

    # Prepare tailored application package
    mock_apply_json = (
        '{"cover_letter": "Dear Hiring Team, I am excited to apply.", '
        '"tailored_highlights": ["Built FastAPI + React AI apps"]}'
    )
    with patch(
        "app.services.career_service.generate_chat_completion",
        return_value=mock_apply_json,
    ):
        prep = client.post(
            "/api/career/jobs/prepare-apply",
            headers=headers,
            json={
                "document_id": doc_id,
                "job_title": "AI Engineer at ExampleCorp",
                "company": "ExampleCorp",
                "job_url": "https://careers.example.com/jobs/ai-engineer",
                "location": "Remote",
            },
        )
        assert prep.status_code == 201, prep.text
        app_id = prep.json()["id"]
        assert prep.json()["status"] == "ready_for_review"

    # Cross-user isolation
    assert client.get("/api/career/applications", headers=other_headers).json() == []
    assert (
        client.delete(f"/api/career/applications/{app_id}", headers=other_headers).status_code
        == 404
    )

    # Mark applied -> applied_at populated
    patched = client.patch(
        f"/api/career/applications/{app_id}",
        headers=headers,
        json={"status": "applied"},
    )
    assert patched.status_code == 200
    assert patched.json()["status"] == "applied"
    assert patched.json()["applied_at"] is not None

    # Delete application
    assert (
        client.delete(f"/api/career/applications/{app_id}", headers=headers).status_code
        == 204
    )


def test_multilingual_voice_and_chat_languages(client: TestClient):
    headers = register_and_get_headers(client, "multilang@example.com")

    # Save preferred language in user voice preferences
    pref_resp = client.put(
        "/api/auth/preferences",
        headers=headers,
        json={
            "voice_preferences": {
                "auto_speak": True,
                "rate": 1.0,
                "pitch": 1.0,
                "voice_name": "",
                "language": "te-IN",
            }
        },
    )
    assert pref_resp.status_code == 200
    assert pref_resp.json()["voice_preferences"]["language"] == "te-IN"

    # Built-in voice navigation responds in Telugu script when language=te-IN
    nav_te = client.post(
        "/api/voice/command",
        headers=headers,
        json={"transcript": "open tasks", "language": "te-IN"},
    )
    assert nav_te.status_code == 200
    assert nav_te.json()["language"] == "te-IN"
    assert "విభాగాన్ని" in nav_te.json()["spoken_response"]

    # Built-in voice task list responds in Hindi Devanagari when language=hi-IN
    tasks_hi = client.post(
        "/api/voice/command",
        headers=headers,
        json={"transcript": "what are my tasks", "language": "hi-IN"},
    )
    assert tasks_hi.status_code == 200
    assert tasks_hi.json()["language"] == "hi-IN"
    assert "लंबित कार्य" in tasks_hi.json()["spoken_response"]

    # Chat injects Telugu language instruction into system prompt
    captured_prompts = []

    def fake_completion(messages, **_kwargs):
        captured_prompts.append(messages[0]["content"])
        return "నమస్కారం! నేను మీకు సహాయం చేయడానికి సిద్ధంగా ఉన్నాను."

    with patch(
        "app.services.ai_service.generate_chat_completion",
        side_effect=fake_completion,
    ):
        chat_resp = client.post(
            "/api/assistant/chat",
            headers=headers,
            json={"message": "Hello ZETESIS AI", "language": "te-IN"},
        )
        assert chat_resp.status_code == 200
        assert "Telugu" in captured_prompts[0]
        assert "te-IN" in captured_prompts[0]


def test_locations_and_local_search(client: TestClient):
    headers = register_and_get_headers(client, "loc.user@example.com")
    other_headers = register_and_get_headers(client, "loc.other@example.com")

    # Save Home location as default
    home = client.post(
        "/api/locations",
        headers=headers,
        json={
            "label": "Home",
            "address": "HITEC City",
            "city": "Hyderabad",
            "country": "India",
            "latitude": 17.4435,
            "longitude": 78.3772,
            "is_default": True,
        },
    )
    assert home.status_code == 201, home.text
    home_id = home.json()["id"]
    assert home.json()["is_default"] is True

    # Cross-user isolation
    assert client.get("/api/locations", headers=other_headers).json() == []
    assert client.delete(f"/api/locations/{home_id}", headers=other_headers).status_code == 404

    # Local search using default saved location (mocked Tavily + LLM)
    mock_local_sources = [
        SearchSource(
            title="Best Cafes in HITEC City",
            url="https://example.com/cafes-hitec",
            snippet="Popular work-friendly cafes in HITEC City, Hyderabad.",
        )
    ]
    with (
        patch("app.services.location_service.search_web", return_value=mock_local_sources),
        patch(
            "app.services.location_service.generate_chat_completion",
            return_value="Recommended cafes in HITEC City, Hyderabad [1].",
        ),
    ):
        local = client.post(
            "/api/locations/local-search",
            headers=headers,
            json={"query": "Best cafes with Wi-Fi"},
        )
        assert local.status_code == 200, local.text
        data = local.json()
        assert "Hyderabad" in data["resolved_location"]
        assert "google.com/maps/search" in data["maps_url"]
        assert len(data["sources"]) == 1

    # Local search using live GPS coordinates directly (without location_id/area_override)
    with (
        patch(
            "app.services.location_service.reverse_geocode_coords",
            return_value=type(
                "Geo",
                (),
                {"address": "HITEC City, Hyderabad", "city": "Hyderabad", "country": "India"},
            )(),
        ),
        patch("app.services.location_service.search_web", return_value=mock_local_sources),
        patch(
            "app.services.location_service.generate_chat_completion",
            return_value="Nearby pharmacies in Hyderabad [1].",
        ),
    ):
        gps_search = client.post(
            "/api/locations/local-search",
            headers=headers,
            json={
                "query": "Nearby pharmacies",
                "latitude": 17.4435,
                "longitude": 78.3772,
            },
        )
        assert gps_search.status_code == 200
        assert "Hyderabad" in gps_search.json()["resolved_location"]

    # Delete location
    assert client.delete(f"/api/locations/{home_id}", headers=headers).status_code == 204


def test_persistent_remember_me_jwt_lifetime(client: TestClient):
    import jwt as pyjwt
    from app.config import get_settings

    settings = get_settings()
    register_and_get_headers(client, "stay.signed.in@example.com")

    # Remember Me = True -> 30-day token
    long_login = client.post(
        "/api/auth/login",
        json={
            "email": "stay.signed.in@example.com",
            "password": "StrongPassword123!",
            "remember_me": True,
        },
    )
    assert long_login.status_code == 200
    long_claims = pyjwt.decode(
        long_login.json()["access_token"],
        settings.JWT_SECRET_KEY,
        algorithms=[settings.JWT_ALGORITHM],
    )
    assert (long_claims["exp"] - long_claims["iat"]) >= 29 * 86400

    # Remember Me = False -> 24-hour token
    short_login = client.post(
        "/api/auth/login",
        json={
            "email": "stay.signed.in@example.com",
            "password": "StrongPassword123!",
            "remember_me": False,
        },
    )
    assert short_login.status_code == 200
    short_claims = pyjwt.decode(
        short_login.json()["access_token"],
        settings.JWT_SECRET_KEY,
        algorithms=[settings.JWT_ALGORITHM],
    )
    assert (short_claims["exp"] - short_claims["iat"]) <= 2 * 86400


def test_emergency_contacts_voice_sos_and_mobile_access(client: TestClient):
    headers = register_and_get_headers(client, "sos.user@example.com")
    other_headers = register_and_get_headers(client, "sos.other@example.com")

    # Helplines & Mobile Access info
    hl = client.get("/api/emergency/helplines")
    assert hl.status_code == 200
    assert any(item["number"] == "112" for item in hl.json()["helplines"])

    mob = client.get("/api/system/mobile-access")
    assert mob.status_code == 200
    assert "primary_mobile_url" in mob.json()

    # Add primary emergency contact
    added = client.post(
        "/api/emergency/contacts",
        headers=headers,
        json={
            "name": "Mom",
            "relationship_label": "Mother",
            "phone_number": "+91 9876543210",
            "is_primary": True,
        },
    )
    assert added.status_code == 201, added.text
    cid = added.json()["id"]

    # Cross-user isolation
    assert client.get("/api/emergency/contacts", headers=other_headers).json() == []
    assert client.delete(f"/api/emergency/contacts/{cid}", headers=other_headers).status_code == 404

    # Voice SOS returns confirmation proposal (never auto-dials silently)
    voice_sos = client.post(
        "/api/voice/command",
        headers=headers,
        json={"transcript": "emergency call", "language": "en-US"},
    )
    assert voice_sos.status_code == 200
    body = voice_sos.json()
    assert body["detected_intent"] == "emergency_call_proposal"
    assert body["requires_confirmation"] is True
    assert body["proposed_action"]["phone_number"] == "+91 9876543210"

    assert client.delete(f"/api/emergency/contacts/{cid}", headers=headers).status_code == 204


def test_multi_agent_system_delegation_approval_data_and_automation(client: TestClient):
    headers = register_and_get_headers(client, "multiagent@example.com")

    # 1. All 8 agents auto-provisioned
    agents_resp = client.get("/api/agents", headers=headers)
    assert agents_resp.status_code == 200
    agent_ids = {a["agent_id"] for a in agents_resp.json()}
    assert agent_ids == {
        "master-agent",
        "research-agent",
        "coding-agent",
        "voice-agent",
        "personal-assistant-agent",
        "data-analyst-agent",
        "automation-agent",
        "memory-agent",
    }

    # 2. Agent lifecycle controls (pause / resume / deactivate / activate)
    paused = client.post(
        "/api/agents/voice-agent/control",
        headers=headers,
        json={"action": "pause"},
    )
    assert paused.status_code == 200
    assert paused.json()["status"] == "paused"

    resumed = client.post(
        "/api/agents/voice-agent/control",
        headers=headers,
        json={"action": "resume"},
    )
    assert resumed.status_code == 200
    assert resumed.json()["status"] == "active"

    # Cannot deactivate Master Agent
    assert (
        client.post(
            "/api/agents/master-agent/control",
            headers=headers,
            json={"action": "deactivate"},
        ).status_code
        == 400
    )

    # 3. Data Analyst Agent: CSV upload, cleaning, stats, chart, and downloadable report
    csv_bytes = (
        b"Department,Revenue,Headcount\n"
        b"Engineering,120000,10\n"
        b"Engineering,120000,10\n"
        b"AI Research,180000,6\n"
    )
    ds_resp = client.post(
        "/api/agents/data/upload",
        headers=headers,
        files={"file": ("metrics.csv", csv_bytes, "text/csv")},
    )
    assert ds_resp.status_code == 201, ds_resp.text
    ds_data = ds_resp.json()
    assert ds_data["row_count"] == 2  # duplicate row cleaned
    assert ds_data["summary_stats_json"]["duplicates_removed"] == 1
    assert len(ds_data["chart_data_json"]) >= 2

    report_dl = client.get(
        f"/api/agents/data/{ds_data['id']}/report", headers=headers
    )
    assert report_dl.status_code == 200
    assert "Data Analysis Report: metrics.csv" in report_dl.text

    # 4. Automation Agent: SSRF protection + explicit approval gate + execution
    ssrf = client.post(
        "/api/agents/workflows",
        headers=headers,
        json={
            "name": "Bad Local Webhook",
            "action_type": "approved_webhook",
            "config_json": {"url": "http://127.0.0.1:8000/api/health"},
        },
    )
    assert ssrf.status_code == 400

    wf = client.post(
        "/api/agents/workflows",
        headers=headers,
        json={
            "name": "Daily Task Briefing",
            "action_type": "daily_briefing",
            "requires_approval": True,
        },
    )
    assert wf.status_code == 201
    wf_id = wf.json()["id"]

    # Unapproved execution blocked
    assert (
        client.post(
            f"/api/agents/workflows/{wf_id}/run",
            headers=headers,
            json={"approve_execution": False},
        ).status_code
        == 403
    )

    # Approved execution succeeds
    wf_ok = client.post(
        f"/api/agents/workflows/{wf_id}/run",
        headers=headers,
        json={"approve_execution": True},
    )
    assert wf_ok.status_code == 200
    assert wf_ok.json()["last_status"] == "completed"

    # 5. Master Agent autonomous delegation + parallel execution + agent communication
    mock_plan = (
        '{"subtasks": ['
        '{"step_index": 1, "agent_id": "memory-agent", "title": "Fetch memory", "instructions": "Check memory", "depends_on_step": null},'
        '{"step_index": 2, "agent_id": "research-agent", "title": "Research FastAPI", "instructions": "FastAPI multi agent", "depends_on_step": null},'
        '{"step_index": 3, "agent_id": "coding-agent", "title": "Generate code", "instructions": "Write Python handler", "depends_on_step": 2}'
        ']}'
    )
    with (
        patch(
            "app.agents.master_agent.generate_chat_completion",
            side_effect=[mock_plan, "Final Master Report: All 3 subtasks validated."],
        ),
        patch(
            "app.agents.specialized_agents.research_topic",
            return_value=type(
                "MockRes",
                (),
                {
                    "verified_summary_points": ["FastAPI supports async tasks [1]"],
                    "verified_sources": [
                        SearchSource(
                            title="FastAPI",
                            url="https://fastapi.tiangolo.com",
                            snippet="Async Python framework",
                        )
                    ],
                    "ai_analysis_and_conclusions": "Ideal for multi-agent backends.",
                },
            )(),
        ),
        patch(
            "app.agents.specialized_agents.generate_chat_completion",
            return_value="def run():\n    return 'ok'",
        ),
    ):
        run_resp = client.post(
            "/api/agents/runs",
            headers=headers,
            json={
                "goal": "Research FastAPI and generate a Python starter script",
                "run_in_background": False,
            },
        )
        assert run_resp.status_code == 201, run_resp.text
        run_body = run_resp.json()
        assert run_body["status"] == "completed"
        assert len(run_body["subtasks"]) == 3
        assert all(s["status"] == "completed" for s in run_body["subtasks"])
        assert len(run_body["messages"]) >= 4
        assert "Final Master Report" in run_body["final_report"]

    # 6. Human approval gate blocks sensitive goals until explicitly approved
    with patch(
        "app.agents.master_agent.generate_chat_completion",
        return_value=mock_plan,
    ):
        sensitive = client.post(
            "/api/agents/runs",
            headers=headers,
            json={
                "goal": "Send email to boss@example.com with project update",
                "run_in_background": False,
            },
        )
        assert sensitive.status_code == 201
        sens_body = sensitive.json()
        assert sens_body["status"] == "awaiting_approval"
        assert sens_body["approval_reason"]

        rejected = client.post(
            f"/api/agents/runs/{sens_body['id']}/approve",
            headers=headers,
            json={"approve": False, "note": "Not ready"},
        )
        assert rejected.status_code == 200
        assert rejected.json()["status"] == "cancelled"


def test_face_recognition_enroll_login_and_disable(client: TestClient):
    headers = register_and_get_headers(client, "faceuser@stark.dev")

    base_vec = [0.05 if i % 2 == 0 else -0.05 for i in range(128)]
    sample_2 = [v + (0.002 if idx % 3 == 0 else -0.001) for idx, v in enumerate(base_vec)]
    sample_3 = [v + (-0.002 if idx % 5 == 0 else 0.001) for idx, v in enumerate(base_vec)]

    # 1. Enroll Face ID
    enroll = client.post(
        "/api/auth/face/enroll",
        headers=headers,
        json={"descriptors": [base_vec, sample_2, sample_3]},
    )
    assert enroll.status_code == 200, enroll.text
    assert enroll.json()["face_enabled"] is True

    # 2. Match without email (auto-identify) and with email
    match_auto = client.post(
        "/api/auth/face/login",
        json={"descriptor": sample_2, "remember_me": True},
    )
    assert match_auto.status_code == 200, match_auto.text
    assert match_auto.json()["user"]["email"] == "faceuser@stark.dev"
    assert match_auto.json()["access_token"]

    match_email = client.post(
        "/api/auth/face/login",
        json={"email": "faceuser@stark.dev", "descriptor": base_vec},
    )
    assert match_email.status_code == 200, match_email.text

    # 3. Stranger face vector rejected with 401
    stranger_vec = [-v for v in base_vec]
    rejected = client.post(
        "/api/auth/face/login",
        json={"descriptor": stranger_vec},
    )
    assert rejected.status_code == 401

    # 4. Disable Face ID and confirm login fails cleanly
    removed = client.delete("/api/auth/face", headers=headers)
    assert removed.status_code == 200
    assert removed.json()["face_enabled"] is False

    after_remove = client.post(
        "/api/auth/face/login",
        json={"email": "faceuser@stark.dev", "descriptor": base_vec},
    )
    assert after_remove.status_code == 404


def test_deep_multi_query_search_and_workspace_search(client: TestClient):
    headers = register_and_get_headers(client, "searcher@stark.dev")

    # Seed workspace items
    t_resp = client.post(
        "/api/tasks",
        headers=headers,
        json={"title": "Benchmark Qdrant vs pgvector", "description": "Vector search latency test"},
    )
    assert t_resp.status_code == 201

    m_resp = client.post(
        "/api/memories",
        headers=headers,
        json={"category": "preference", "content": "Prefer Qdrant for vector search demos.", "is_approved": True},
    )
    assert m_resp.status_code == 201

    # 1. Workspace search returns categorized hits across tasks & memories
    ws = client.get("/api/research/workspace?q=Qdrant", headers=headers)
    assert ws.status_code == 200, ws.text
    ws_data = ws.json()
    assert ws_data["total_hits"] >= 2
    hit_types = {h["item_type"] for h in ws_data["hits"]}
    assert "task" in hit_types and "memory" in hit_types

    # 2. Deep multi-query search merges & deduplicates results across sub-queries
    fake_tavily_results = {
        "results": [
            {
                "title": "Qdrant Official Docs",
                "url": "https://qdrant.tech/documentation/",
                "content": "Qdrant is a high-performance vector database written in Rust.",
                "raw_content": "Qdrant is a high-performance vector database written in Rust. " * 60,
                "score": 0.94,
            },
            {
                "title": "pgvector GitHub",
                "url": "https://github.com/pgvector/pgvector",
                "content": "Open-source vector similarity search for Postgres.",
                "raw_content": "Open-source vector similarity search for Postgres. " * 60,
                "score": 0.91,
            },
        ]
    }

    class FakeTavilyClient:
        def __init__(self):
            self.search_calls = []

        def search(self, **kwargs):
            self.search_calls.append(kwargs)
            return fake_tavily_results

    fake_tavily_client = FakeTavilyClient()
    with (
        patch("app.services.search_service.get_tavily_client", return_value=fake_tavily_client),
        patch(
            "app.services.search_service.generate_chat_completion",
            side_effect=[
                '{"queries": ["Qdrant vs pgvector benchmark", "Qdrant key features"]}',
                '{"verified_summary_points": ["[1] Qdrant is written in Rust.", "[2] pgvector runs on Postgres."], "ai_analysis_and_conclusions": "Both excel depending on scale.", "follow_up_questions": ["Qdrant memory usage?"]}',
            ],
        ) as generate,
    ):
        res = client.post(
            "/api/research/search",
            headers=headers,
            json={
                "query": "Compare Qdrant vs pgvector",
                "search_depth": "advanced",
                "topic": "general",
                "time_range": "month",
                "max_results": 8,
            },
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert len(body["sub_queries_used"]) >= 2
        assert len(body["verified_sources"]) == 2
        assert body["follow_up_questions"] == ["Qdrant memory usage?"]
        assert all(call["include_raw_content"] is True for call in fake_tavily_client.search_calls)
        assert max(len(source["snippet"]) for source in body["verified_sources"]) == 2600
        assert generate.call_args_list[0].kwargs["max_tokens"] == 320
        assert generate.call_args_list[1].kwargs["max_tokens"] == 2800


def test_jarvis_performs_tasks_from_tasks_view_chat_and_voice(client: TestClient):
    headers = register_and_get_headers(client, "executor@stark.dev")

    # 1. Create a task and execute it via /api/tasks/{id}/execute
    created = client.post(
        "/api/tasks",
        headers=headers,
        json={"title": "Draft investor status update email", "priority": "high"},
    )
    assert created.status_code == 201
    task_id = created.json()["id"]

    with (
        patch("app.services.search_service.is_tavily_configured", return_value=False),
        patch(
            "app.services.ai_service.generate_chat_completion",
            return_value="Subject: Weekly Milestone Update\n\nHi Team, all Q4 deliverables are on track.",
        ),
    ):
        exec_resp = client.post(
            f"/api/tasks/{task_id}/execute",
            headers=headers,
            json={"use_web_search": True, "auto_complete": True},
        )
        assert exec_resp.status_code == 200, exec_resp.text
        exec_body = exec_resp.json()
        assert exec_body["task"]["is_completed"] is True
        assert "Weekly Milestone Update" in exec_body["task"]["ai_result"]
        assert exec_body["task"]["executed_at"] is not None

    # 2. Create, perform, break down, and complete tasks directly through AI Chat
    with (
        patch("app.services.search_service.is_tavily_configured", return_value=False),
        patch(
            "app.services.ai_service.generate_chat_completion",
            return_value="Task completed and verified!",
        ),
    ):
        chat_create = client.post(
            "/api/assistant/chat",
            headers=headers,
            json={"message": "Create a high priority task to finalize slides tomorrow"},
        )
        assert chat_create.status_code == 200, chat_create.text
        c_data = chat_create.json()
        assert any(a["action_type"] == "task_created" for a in c_data["executed_actions"])

        new_tid = c_data["executed_actions"][0]["data"]["task_id"]

        chat_exec = client.post(
            "/api/assistant/chat",
            headers=headers,
            json={"message": f"Perform task #{new_tid}"},
        )
        assert chat_exec.status_code == 200, chat_exec.text
        assert any(a["action_type"] == "task_executed" for a in chat_exec.json()["executed_actions"])

    # 3. Perform and search workspace via Voice
    voice_create = client.post(
        "/api/tasks",
        headers=headers,
        json={"title": "Prepare demo script", "priority": "medium"},
    )
    assert voice_create.status_code == 201
    v_tid = voice_create.json()["id"]

    with patch(
        "app.services.ai_service.generate_chat_completion",
        return_value="Demo Script Ready: Welcome to ZETESIS AI.",
    ):
        v_exec = client.post(
            "/api/voice/command",
            headers=headers,
            json={"transcript": f"Perform task #{v_tid}"},
        )
        assert v_exec.status_code == 200, v_exec.text
        assert v_exec.json()["detected_intent"] == "execute_task"
        assert "Completed task" in v_exec.json()["spoken_response"]

    v_ws = client.post(
        "/api/voice/command",
        headers=headers,
        json={"transcript": "Search workspace for investor"},
    )
    assert v_ws.status_code == 200, v_ws.text
    assert v_ws.json()["detected_intent"] == "workspace_search"
    assert v_ws.json()["proposed_action"]["count"] >= 1
