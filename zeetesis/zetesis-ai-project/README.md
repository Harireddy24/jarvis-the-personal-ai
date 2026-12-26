# ZETESIS AI — Personal Assistant

ZETESIS AI is a full-stack, production-ready personal AI assistant built with **React + Vite + Tailwind CSS**, **FastAPI + SQLAlchemy**, **MySQL**, **OpenAI API**, **Tavily Search API**, **PyPDF**, and **Web Speech / SpeechSynthesis APIs**.

> See [USER_MANUAL.md](./USER_MANUAL.md) for the complete end-user guide covering all dashboard modules, multi-agent workflows, voice languages, and troubleshooting.

---

## Folder Structure

```text
jarvis/
├── .env.example
├── .gitignore
├── README.md
├── render.yaml
├── database/
│   └── schema.sql
├── backend/
│   ├── .env.example
│   ├── Procfile
│   ├── requirements.txt
│   ├── uploads/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── database.py
│   │   ├── models.py
│   │   ├── schemas.py
│   │   ├── utils/
│   │   │   ├── __init__.py
│   │   │   └── logger.py
│   │   ├── services/
│   │   │   ├── __init__.py
│   │   │   ├── authentication_service.py
│   │   │   ├── ai_service.py
│   │   │   ├── search_service.py
│   │   │   ├── voice_service.py
│   │   │   ├── memory_service.py
│   │   │   ├── document_service.py
│   │   │   └── task_service.py
│   │   └── routers/
│   │       ├── __init__.py
│   │       ├── auth_router.py
│   │       ├── assistant_router.py
│   │       ├── research_router.py
│   │       ├── voice_router.py
│   │       ├── memory_router.py
│   │       ├── task_router.py
│   │       └── document_router.py
│   └── tests/
│       └── test_api.py
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── postcss.config.js
    ├── tailwind.config.js
    ├── vercel.json
    ├── vite.config.js
    └── src/
        ├── App.jsx
        ├── index.css
        ├── main.jsx
        ├── components/
        │   ├── AuthPage.jsx
        │   ├── ConfirmModal.jsx
        │   ├── Sidebar.jsx
        │   └── VoiceWaveform.jsx
        ├── context/
        │   └── AuthContext.jsx
        ├── hooks/
        │   └── useVoice.js
        ├── pages/
        │   ├── AssistantView.jsx
        │   ├── DocumentsView.jsx
        │   ├── HistoryView.jsx
        │   ├── HomeView.jsx
        │   ├── ResearchView.jsx
        │   ├── SettingsView.jsx
        │   ├── TasksView.jsx
        │   └── VoiceView.jsx
        └── services/
            └── api.js
```

---

## Required API Keys & Environment Variables

| Variable | Location | Purpose |
| --- | --- | --- |
| `JWT_SECRET_KEY` | `backend/.env` | Secret key (32+ random characters) used to sign JWT tokens |
| `GOOGLE_CLIENT_ID` | `backend/.env` | Optional Google OAuth 2.0 Web Client ID for **Login with Google / Gmail** |
| `DATABASE_URL` | `backend/.env` | MySQL SQLAlchemy URL (`mysql+pymysql://user:pass@host:3306/jarvis_db`) |
| `AI_PROVIDER` | `backend/.env` | Preferred chat provider: `openai` or `gemini`; if both keys are set, chat falls back to the other provider on API errors |
| `OPENAI_API_KEY` | `backend/.env` | OpenAI API key for AI chat, summarization, PDF Q&A, and Whisper fallback |
| `OPENAI_MODEL` | `backend/.env` | Chat model name (default: `gpt-4o-mini`) |
| `GEMINI_API_KEY` | `backend/.env` | Google Gemini API key (preferred when `AI_PROVIDER=gemini`, or used as fallback when OpenAI is preferred) |
| `GEMINI_MODEL` | `backend/.env` | Gemini model name (default: `gemini-3.5-flash-lite`) |
| `TAVILY_API_KEY` | `backend/.env` | Tavily API key for real-time internet search |
| `ALLOWED_ORIGINS` | `backend/.env` | Comma-separated CORS origins (e.g., `http://localhost:5173,https://your-app.vercel.app`) |
| `MAX_PDF_SIZE_MB` | `backend/.env` | Max allowed PDF upload size in MB (default: `10`) |
| `VITE_API_BASE_URL` | `frontend/.env` | Backend API base URL (e.g., `http://localhost:8000/api`) |

---

## 1. Database Setup (MySQL)

Run the schema script in MySQL to create `jarvis_db` and all six relational tables (`users`, `conversations`, `messages`, `user_memories`, `tasks`, `uploaded_documents`):

```bash
mysql -u root -p < database/schema.sql
```

*(Note: FastAPI also verifies/creates tables automatically on startup via SQLAlchemy `Base.metadata.create_all()`.)*

---

## 2. Backend Setup & Run

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
# Edit backend/.env with your real DATABASE_URL, JWT_SECRET_KEY, OPENAI_API_KEY, TAVILY_API_KEY

uvicorn app.main:app --reload --port 8000
```

Verify health endpoint:
```bash
curl http://localhost:8000/api/health
```

Run backend tests:
```bash
cd backend
pytest -v
```

---

## 3. Frontend Setup & Run

```bash
cd frontend
npm install
cp .env.example .env
# Edit frontend/.env if backend is not on http://localhost:8000/api

npm run dev
```

Build production bundle:
```bash
npm run build
```

---

## 4. Deployment Guide (GitHub, Render, Hosted MySQL, Vercel)

### Step A: Push to GitHub
```bash
git init
git add .
git commit -m "Initial commit: ZETESIS AI Personal Assistant"
git branch -M main
git remote add origin https://github.com/<your-username>/zetesis-ai.git
git push -u origin main
```

### Step B: Provision Hosted MySQL Database
Create a managed MySQL instance (e.g., **Aiven**, **Railway MySQL**, **AWS RDS**, or **DigitalOcean Managed MySQL**), run `database/schema.sql`, and copy the connection string:
```text
mysql+pymysql://<user>:<password>@<host>:<port>/<dbname>
```

### Step C: Deploy Backend on Render
1. In Render, click **New + -> Blueprint** (uses `render.yaml`) or **Web Service** pointing to `backend/`.
2. Set secret environment variables in Render Dashboard:
   - `DATABASE_URL`
   - `OPENAI_API_KEY`
   - `TAVILY_API_KEY`
   - `JWT_SECRET_KEY`
   - `ALLOWED_ORIGINS` = `https://<your-vercel-domain>.vercel.app`
3. Verify `https://<your-render-service>.onrender.com/api/health`.

### Step D: Deploy Frontend on Vercel
1. Import the GitHub repository in **Vercel**.
2. Set **Root Directory** to `frontend`.
3. Add Environment Variable:
   - `VITE_API_BASE_URL` = `https://<your-render-service>.onrender.com/api`
4. Deploy (`frontend/vercel.json` handles SPA rewrites automatically).
5. Update `ALLOWED_ORIGINS` on Render if your Vercel preview/custom domain changes.
