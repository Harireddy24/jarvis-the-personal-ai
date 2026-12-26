# ZETESIS AI — Autonomous Multi-Agent AI Personal Assistant User Manual

Welcome to **ZETESIS AI**, a full-stack autonomous multi-agent AI personal assistant built with **React + Vite + Tailwind CSS**, **FastAPI + SQLAlchemy**, **OpenAI / Google Gemini**, **Tavily Search**, **PyPDF**, and **Web Speech APIs**.

---

## Table of Contents
1. [Quick Start (Local System)](#1-quick-start-local-system)
2. [Environment Variables & API Keys](#2-environment-variables--api-keys)
3. [Sign In, Account Recovery & Security](#3-sign-in-account-recovery--security)
4. [Dashboard Sections Guide](#4-dashboard-sections-guide)
   - [Home](#41-home)
   - [Multi-Agent Hub](#42-multi-agent-hub)
   - [AI Assistant](#43-ai-assistant)
   - [Voice Commands (Multilingual)](#44-voice-commands-multilingual)
   - [Web Research](#45-web-research)
   - [Language Translator](#46-language-translator)
   - [Document Analysis (PDF)](#47-document-analysis-pdf)
   - [Resume & Job Apply](#48-resume--job-apply)
   - [Locations & Local Assistant](#49-locations--local-assistant)
   - [Emergency SOS](#410-emergency-sos)
   - [My Tasks](#411-my-tasks)
   - [Conversation History & Personal Memory](#412-conversation-history--personal-memory)
   - [Settings & Mobile Access](#413-settings--mobile-access)
5. [Mobile Phone Access (Wi-Fi & PWA)](#5-mobile-phone-access-wi-fi--pwa)
6. [Troubleshooting](#6-troubleshooting)

---

## 1. Quick Start (Local System)

### Option A: One-Click Windows Launcher
Double-click **`start_jarvis.bat`** in the project root (`jarvis/start_jarvis.bat`). It automatically:
1. Starts the FastAPI backend on **`http://localhost:8000`**.
2. Starts the Vite frontend on **`http://localhost:5173`**.
3. Opens **`http://localhost:5173`** in your browser.

*(Alternatively, run `.\start.ps1` in PowerShell.)*

### Option B: Manual Two-Terminal Start
**Terminal 1 — Backend (FastAPI):**
```powershell
cd backend
.venv\Scripts\uvicorn.exe app.main:app --reload --host 0.0.0.0 --port 8000
```

**Terminal 2 — Frontend (React + Vite):**
```powershell
cd frontend
npm.cmd run dev
```

Verify the backend health endpoint anytime at **`http://localhost:8000/api/health`** and Swagger API docs at **`http://localhost:8000/docs`**.

---

## 2. Environment Variables & API Keys

API keys are stored exclusively in **`backend/.env`** (never exposed to the frontend browser).

| Variable | Purpose |
| --- | --- |
| `AI_PROVIDER` | `gemini` or `openai` |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Google Gemini API key and model (default: `gemini-3.5-flash-lite`) |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | OpenAI API key and model (default: `gpt-4o-mini`) |
| `TAVILY_API_KEY` | Tavily Search API key for live web research, job search, and local search |
| `DATABASE_URL` | `sqlite:///./jarvis_local.db` (local default) or `mysql+pymysql://user:pass@host:3306/jarvis_db` |
| `JWT_SECRET_KEY` | Secret used to sign 30-day / 24-hour JWT session tokens |
| `GOOGLE_CLIENT_ID` | Optional Google Cloud OAuth 2.0 Web Client ID for **Continue with Google / Gmail** |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Gmail SMTP settings for emailing 6-digit verification codes (`smtp.gmail.com`, port `587`, 16-char Gmail App Password) |

> **Important:** After editing `backend/.env`, restart the FastAPI backend server so the new values take effect.

---

## 3. Sign In, Account Recovery & Security

- **Create Account / Sign In:** Enter your name, email, and password (minimum 8 characters).
  - Check **Remember me & save login** to stay signed in across browser restarts (issues a 30-day JWT and preserves your session even if the backend restarts briefly).
  - Use the eye icon inside the password box to verify what you typed.
- **Continue with Google / Gmail:** Uses Google Identity Services when `GOOGLE_CLIENT_ID` is configured in `backend/.env`.
- **Direct Sign-In with Gmail / Email Code (No Password):** Requests a 6-digit verification code sent strictly to your Gmail inbox via SMTP, then verifies it to sign in or create an account.
- **Forgot Password?:** Click **Forgot password?** on the Sign In tab. A 6-digit verification code and direct reset link are sent to your Gmail inbox (never displayed inside ZETESIS AI). Enter the code from Gmail to set a new password.
- **Change Password (Settings):** While logged in, go to **Settings → Change Password (Email Verification)**, click **Send Verification Code to Email**, check your Gmail inbox for the 6-digit code, and submit your current password + code + new password.

---

## 4. Dashboard Sections Guide

### 4.1 Home
- Displays live connection diagnostics (**Database**, **AI Engine**, **Tavily Live Search**), counts for pending tasks, uploaded PDFs, approved memories, and conversations, plus **Upcoming Tasks** and quick-launch cards for every module.

### 4.2 Multi-Agent Hub
ZETESIS AI coordinates **1 Master AI Agent** and **7 Specialized Agents**:
- **Mission Control:** Type any complex goal (e.g., *"Research the latest multi-agent AI frameworks and write a Python starter script"*), optionally attach an uploaded CSV/Excel dataset, and click **Launch Mission**.
  - The Master Agent breaks the goal into subtasks, executes independent subtasks in parallel, logs **Agent-to-Agent Communication**, retries recoverable errors (up to 2 retries), validates outputs, and writes a **Master Agent Verified Final Report**.
  - **Human Approval Gate:** Sensitive goals (sending emails, deleting files, purchases, publishing, changing account settings) pause automatically in `awaiting_approval` until you click **Approve & Execute** or **Reject**.
  - **Pause / Resume / Cancel:** Control running missions directly from the Mission Control header.
- **Agents Tab (Agent Management):** Inspect each agent's ID, description, tools, completed/failed counts, and error logs. Use **Activate**, **Deactivate**, **Pause**, or **Resume** on individual specialized agents.
- **Run History Tab:** Filter all past runs (`All`, `Running`, `Awaiting Approval`, `Completed`, `Failed`) and click any run to inspect its subtasks and inter-agent messages.
- **Data Analyst Tab (CSV & Excel):** Upload `.csv` or `.xlsx` files. The Data Analyst Agent removes blank/duplicate rows, computes column statistics (min, max, mean, median, nulls, top categories), renders a bar chart, and lets you click **Download Report** (`.md`).
- **Automations Tab:** Create repeatable workflows (`Daily Productivity Briefing`, `Task Summary Digest`, `Tavily Research Digest`, or `Approved External Webhook` with SSRF protection), optionally set a cron schedule, and run them with explicit approval confirmation.

### 4.3 AI Assistant
- **Gemini & Google Assistant-style Chat:** Start from quick prompt cards or use the global **Ask ZETESIS AI anything...** bar in the top header.
- **Multimodal Composer:**
  - Click **PDF** to attach an uploaded PDF (or upload a new one inline) and ask questions about it inside the chat.
  - Toggle **Search: ON / OFF** to ground answers in live Tavily web results with clickable source pills.
  - Click the **Microphone** icon to dictate directly into the chat input.
  - Click **Listen** on any reply to hear it spoken aloud, or **Copy** to copy it.
  - If you ask to remember a preference or create a task in chat, ZETESIS AI asks for your confirmation before saving.

### 4.4 Voice Commands (Multilingual)
- **Speaking Languages:** Choose your language from the dropdown in **Voice Commands**, **AI Assistant**, or **Settings**:
  - English (`en-US`, `en-IN`), **Telugu (`te-IN` — తెలుగు)**, **Hindi (`hi-IN` — हिन्दी)**, Tamil (`ta-IN`), Kannada (`kn-IN`), Malayalam (`ml-IN`), Spanish (`es-ES`), French (`fr-FR`), and German (`de-DE`).
- **Voice Controls:**
  - Click the glowing microphone orb to start/stop listening (`listening` → `thinking` → `speaking` states).
  - Toggle **Live Loop: ON** for hands-free continuous conversation (automatically listens again after ZETESIS AI finishes speaking).
  - Click **Stop Speaking** anytime to interrupt audio playback.
  - If your browser lacks Web Speech API, ZETESIS AI provides a **text command bar** and **Whisper audio recording fallback**.
- **Voice Navigation & Safety:** Say `"open tasks"`, `"open resume"`, `"open locations"`, `"open agents"`, `"open emergency"`, `"what are my tasks?"`, `"remind me to ..."`, or `"emergency call"`. Voice commands never execute OS shell commands, and state-changing actions always require confirmation.

### 4.5 Web Research
- Enter any research question or product comparison and choose **Standard Search** or **Deep Search**.
- Results clearly separate **Verified Information from Sources** (with clickable URLs and snippets) from **AI-Generated Analysis & Conclusions**.

### 4.6 Language Translator
- Choose **Detect language** or a supported source language, then select the target language and click **Translate**.
- Click **Speak** beside the source text to dictate it using browser speech recognition. Click **Speak** beside the result to hear it read in the selected target language.
- Copy the translated result or swap selected source and target languages. Voice features depend on browser support and installed speech voices.
- Translation requests require sign-in and are not saved as translation history.

### 4.7 Document Analysis (PDF)
- Upload `.pdf` files up to **10 MB** (validated by extension and `%PDF-` signature).
- Click **Generate Summary** for an executive overview, or ask specific questions to receive answers with **Relevant Page References**.

### 4.8 Resume & Job Apply
- **Resume Analyser:** Upload a Resume PDF, optionally add a target role and job description, and run an **ATS Compatibility Report** showing your **ATS Score %**, **Matched Skills**, **Missing Keywords**, **Key Strengths**, **Actionable Improvements**, **Tailored Summary**, and clickable **Recommended Roles**.
- **Live Job Finder:** Search real-time job listings via Tavily (with location and Remote filter) and click **Auto-Prepare Apply** on any posting.
- **Applications Tracker:** Reviews your AI-generated cover letter and tailored resume highlights, lets you copy the cover letter in 1 click, update status (`Ready to Submit`, `Applied`, `Interview`, `Offer`, `Rejected`), and click **Open Portal & Submit** to apply on the employer's website.

### 4.9 Locations & Local Assistant
- Click **Detect My Current Location** (browser GPS permission + OpenStreetMap Nominatim reverse geocoding) or type an address manually to save places (`Home`, `Office`, etc.).
- Star a **Default** location so AI Assistant chats automatically understand your local context.
- Search nearby weather, cafes, restaurants, hospitals, or tech hubs with AI summaries, verified links, and **Open in Google Maps**.

### 4.10 Emergency SOS
- Access from the left sidebar (**Emergency SOS**) or the red **SOS** button in the top header.
- **Verified Helplines:** One-tap dialing cards (`112`, `100` Police, `108` Ambulance, `101` Fire, `1091` Women Helpline, `911`).
- **Personal SOS Contacts:** Save family/doctor phone numbers, mark a **Primary SOS** contact, confirm before opening your device's `tel:` phone dialer, or send **SMS / WhatsApp** SOS messages with your default location & Google Maps link attached.
- **Voice SOS:** Say `"emergency call"` or `"SOS"` in Voice Commands to prepare a confirmed call to your primary emergency contact or `112`.

### 4.11 My Tasks
- Create tasks by typing or clicking the **Microphone** icon to dictate a task title, set due dates and priority (`low`, `medium`, `high`), filter (`All`, `Pending`, `Upcoming`, `Completed`), mark completed, or delete with confirmation.

### 4.12 Conversation History & Personal Memory
- Search past conversation threads and click any thread to reopen it in **AI Assistant**.
- View, add, edit, or delete **Approved Personal Memories**. Sensitive details require explicit consent before saving.

### 4.13 Settings & Mobile Access
- Update display name, auto-speak toggle, speaking language, speech synthesis voice, rate, and pitch, and test audio via **Test Voice**.
- View **System Diagnostics** (Database, OpenAI, Gemini, Tavily, SMTP status), **Access from Mobile Phone** Wi-Fi URL, and **Change Password (Email Verification)**.

---

## 5. Mobile Phone Access (Wi-Fi & PWA)

1. Connect your mobile phone to the **same Wi-Fi network** as your PC.
2. Open **Settings → Access from Mobile Phone (Same Wi-Fi)** to view your LAN URL (for example, `http://192.168.0.104:5173`).
3. Open that URL in Chrome (Android) or Safari (iOS) and tap **Add to Home Screen** to install ZETESIS AI as a standalone mobile app.
4. *(If your phone cannot reach the URL, allow inbound TCP port `5173` in Windows Defender Firewall. Note that mobile browsers may restrict GPS/mic permissions on plain HTTP LAN URLs unless deployed over HTTPS via Vercel/Render.)*

---

## 6. Troubleshooting

- **`Backend server on port 8000 is offline or unreachable`:** Start the backend server via `start_jarvis.bat` or `cd backend && .venv\Scripts\uvicorn.exe app.main:app --reload --port 8000`.
- **`Gmail / SMTP email delivery is not configured` (503):** Add `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER`, and your 16-character Gmail App Password as `SMTP_PASSWORD` in `backend/.env`, then restart the backend.
- **AI or Search returns `503`:** Verify `GEMINI_API_KEY` (or `OPENAI_API_KEY`) and `TAVILY_API_KEY` are set in `backend/.env` and restart the backend.
- **No Telugu/Hindi spoken audio in browser:** Install the Telugu/Hindi Speech language pack in Windows (**Settings → Time & Language → Speech → Add voices**) or use Chrome/Edge natural voices.
