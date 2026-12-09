import { useEffect, useState } from 'react';
import {
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import ConfirmModal from '../components/ConfirmModal';
import { api } from '../services/api';

const STATUS_BADGES = {
  ready_for_review: 'border-cyan-500/35 bg-cyan-500/15 text-cyan-200',
  applied: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  interview: 'border-blue-500/35 bg-blue-500/15 text-blue-300',
  offer: 'border-violet-500/35 bg-violet-500/15 text-violet-300',
  rejected: 'border-slate-700 bg-slate-800/80 text-slate-400',
};

export default function CareerView() {
  const [tab, setTab] = useState('resume'); // 'resume' | 'jobs' | 'tracker'
  const [documents, setDocuments] = useState([]);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [uploading, setUploading] = useState(false);

  // Resume Analyser state
  const [targetRole, setTargetRole] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [pastAnalyses, setPastAnalyses] = useState([]);

  // Job Search & Auto-Prepare Apply state
  const [jobQuery, setJobQuery] = useState('Python AI Engineer');
  const [location, setLocation] = useState('');
  const [remoteOnly, setRemoteOnly] = useState(true);
  const [searchingJobs, setSearchingJobs] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [preparingUrl, setPreparingUrl] = useState('');
  const [pendingApplyJob, setPendingApplyJob] = useState(null);

  // Application Tracker state
  const [applications, setApplications] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [copiedId, setCopiedId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const loadInitial = async () => {
      try {
        const [docs, analyses, apps] = await Promise.all([
          api.listDocuments().catch(() => []),
          api.listResumeAnalyses().catch(() => []),
          api.listApplications('all').catch(() => []),
        ]);
        setDocuments(docs);
        if (docs.length > 0) setSelectedDocId(String(docs[0].id));
        setPastAnalyses(analyses);
        if (analyses.length > 0) setAnalysis(analyses[0]);
        setApplications(apps);
      } catch (err) {
        setError(err.message);
      }
    };
    loadInitial();
  }, []);

  const handleResumeUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setError('Only PDF resumes (.pdf) are supported.');
      return;
    }
    setUploading(true);
    try {
      const doc = await api.uploadDocument(file);
      setDocuments((prev) => [doc, ...prev]);
      setSelectedDocId(String(doc.id));
      setNotice(`Uploaded resume "${doc.original_filename}".`);
    } catch (err) {
      setError(err.message || 'Resume upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleAnalyzeResume = async (e) => {
    e.preventDefault();
    if (!selectedDocId) {
      setError('Please upload or select a Resume PDF first.');
      return;
    }
    setError('');
    setNotice('');
    setAnalyzing(true);
    try {
      const res = await api.analyzeResume({
        document_id: Number(selectedDocId),
        target_role: targetRole.trim() || null,
        job_description: jobDescription.trim() || null,
      });
      setAnalysis(res);
      setPastAnalyses((prev) => [res, ...prev]);
    } catch (err) {
      setError(err.message || 'Resume analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSearchJobs = async (e, roleOverride) => {
    e?.preventDefault();
    const roleText = (roleOverride ?? jobQuery).trim();
    if (!roleText) return;
    setJobQuery(roleText);
    setError('');
    setNotice('');
    setSearchingJobs(true);
    try {
      const res = await api.searchJobs({
        role: roleText,
        location: location.trim() || null,
        remote_only: remoteOnly,
        max_results: 6,
      });
      setJobs(res.jobs || []);
    } catch (err) {
      setError(err.message || 'Job search failed.');
    } finally {
      setSearchingJobs(false);
    }
  };

  const handleConfirmPrepareApply = async () => {
    if (!pendingApplyJob) return;
    const job = pendingApplyJob;
    setPendingApplyJob(null);
    setError('');
    setNotice('');
    setPreparingUrl(job.url);
    try {
      const created = await api.prepareJobApply({
        document_id: selectedDocId ? Number(selectedDocId) : null,
        job_title: job.title,
        company: job.source_domain || 'Employer',
        job_url: job.url,
        location: location.trim() || (remoteOnly ? 'Remote' : null),
        job_description: job.snippet,
      });
      setApplications((prev) => [created, ...prev]);
      setNotice(
        `Tailored application package ready for "${created.job_title}". Review & submit on the employer portal.`
      );
      setTab('tracker');
    } catch (err) {
      setError(err.message || 'Failed to prepare job application.');
    } finally {
      setPreparingUrl('');
    }
  };

  const handleUpdateStatus = async (appId, nextStatus) => {
    setError('');
    try {
      const updated = await api.updateApplication(appId, { status: nextStatus });
      setApplications((prev) =>
        prev.map((a) => (a.id === appId ? updated : a))
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteApp = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteApplication(deleteTarget.id);
      setApplications((prev) => prev.filter((a) => a.id !== deleteTarget.id));
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleteTarget(null);
    }
  };

  const handleCopy = (id, text) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const filteredApps =
    statusFilter === 'all'
      ? applications
      : applications.filter((a) => a.status === statusFilter);

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="jarvis-card flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600/25 to-cyan-400/25 text-cyan-300">
            <Briefcase className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">
              Resume Analyser &amp; Auto Job Apply Assistant
            </h2>
            <p className="text-xs text-slate-400">
              ATS resume scoring, live job discovery via Tavily, and tailored one-click application preparation.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'resume', label: 'Resume Analyser' },
            { id: 'jobs', label: 'Live Job Finder' },
            { id: 'tracker', label: `Applications (${applications.length})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                tab === t.id
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white'
                  : 'border border-slate-700 bg-slate-900/70 text-slate-300 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB 1: RESUME ANALYSER */}
      {tab === 'resume' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleAnalyzeResume}
            className="jarvis-card space-y-4 rounded-2xl p-6 lg:col-span-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-white">1. Select or Upload Resume</h3>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500">
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>{uploading ? 'Uploading...' : 'Upload Resume PDF'}</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={handleResumeUpload}
                  className="hidden"
                  disabled={uploading}
                />
              </label>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Resume PDF Document
              </label>
              <select
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2.5 text-sm text-slate-200 focus:border-cyan-400 focus:outline-none"
              >
                <option value="">-- Select uploaded PDF --</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.original_filename} ({doc.page_count} pages)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Target Job Role (optional)
              </label>
              <input
                type="text"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g., Full-Stack AI Engineer"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Job Description for ATS Keyword Match (optional)
              </label>
              <textarea
                rows={5}
                value={jobDescription}
                onChange={(e) => setJobDescription(e.target.value)}
                placeholder="Paste the job description to compare keywords and compute ATS compatibility..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 p-3 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={analyzing || !selectedDocId}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 py-2.5 text-sm font-semibold text-white shadow-cyanGlow transition hover:brightness-110 disabled:opacity-50"
            >
              {analyzing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>{analyzing ? 'Analyzing Resume...' : 'Analyze Resume & ATS Score'}</span>
            </button>

            {pastAnalyses.length > 0 && (
              <div className="border-t border-slate-800 pt-3">
                <p className="mb-2 text-xs font-semibold text-slate-400">
                  Recent Analyses
                </p>
                <div className="space-y-1.5">
                  {pastAnalyses.slice(0, 4).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setAnalysis(item)}
                      className="flex w-full items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-1.5 text-left text-xs hover:border-cyan-400/40"
                    >
                      <span className="truncate text-slate-200">
                        {item.target_role || item.filename}
                      </span>
                      <span className="font-semibold text-cyan-300">
                        {item.ats_score}/100
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>

          <div className="jarvis-card rounded-2xl p-6 lg:col-span-7">
            {!analysis ? (
              <div className="flex h-full min-h-[320px] flex-col items-center justify-center text-center">
                <Award className="mb-3 h-10 w-10 text-slate-600" />
                <p className="text-sm font-medium text-slate-300">
                  Upload your Resume PDF and run an ATS Analysis
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  Get an ATS compatibility score, matched skills, missing keywords, actionable improvements, and matching job roles.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
                  <div>
                    <p className="text-xs text-slate-400">
                      {analysis.filename} • {analysis.target_role || 'General Profile'}
                    </p>
                    <h3 className="text-lg font-bold text-white">ATS Compatibility Report</h3>
                  </div>
                  <div className="flex items-center gap-3 rounded-2xl border border-cyan-500/35 bg-cyan-500/10 px-4 py-2">
                    <span className="text-xs uppercase tracking-wider text-cyan-300">
                      ATS Score
                    </span>
                    <span className="text-2xl font-extrabold text-white">
                      {analysis.ats_score}%
                    </span>
                  </div>
                </div>

                {/* Skills Match */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
                      Matched Skills ({analysis.matched_skills.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {analysis.matched_skills.map((skill) => (
                        <span
                          key={skill}
                          className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs text-emerald-200"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-amber-400">
                      Missing / Weak Keywords ({analysis.missing_keywords.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {analysis.missing_keywords.map((kw) => (
                        <span
                          key={kw}
                          className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs text-amber-200"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Tailored Summary */}
                {analysis.tailored_summary && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                    <div className="mb-1.5 flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                        Tailored Resume Summary
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy('summary', analysis.tailored_summary)
                        }
                        className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-cyan-300"
                      >
                        {copiedId === 'summary' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedId === 'summary' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <p className="text-sm leading-relaxed text-slate-200">
                      {analysis.tailored_summary}
                    </p>
                  </div>
                )}

                {/* Strengths & Improvements */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-cyan-400">
                      Key Strengths
                    </p>
                    <ul className="space-y-1.5 text-xs text-slate-300">
                      {analysis.strengths.map((s, i) => (
                        <li
                          key={i}
                          className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5"
                        >
                          {s}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-blue-300">
                      Actionable Improvements
                    </p>
                    <ul className="space-y-1.5 text-xs text-slate-300">
                      {analysis.improvement_suggestions.map((s, i) => (
                        <li
                          key={i}
                          className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5"
                        >
                          {s}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Recommended Roles -> jump straight into Live Job Search */}
                {analysis.recommended_roles?.length > 0 && (
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Recommended Roles (Click to Search Live Jobs)
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {analysis.recommended_roles.map((role) => (
                        <button
                          key={role}
                          type="button"
                          onClick={() => {
                            setTab('jobs');
                            handleSearchJobs(null, role);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/35 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
                        >
                          <Search className="h-3 w-3" />
                          <span>{role}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: LIVE JOB FINDER & AUTO-PREPARE APPLY */}
      {tab === 'jobs' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => handleSearchJobs(e)}
            className="jarvis-card grid grid-cols-1 gap-3 rounded-2xl p-5 md:grid-cols-12"
          >
            <div className="relative md:col-span-5">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <input
                type="text"
                required
                value={jobQuery}
                onChange={(e) => setJobQuery(e.target.value)}
                placeholder="Job title or skills (e.g., React FastAPI Developer)"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div className="relative md:col-span-3">
              <MapPin className="absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Location (optional)"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/80 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <label className="flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 md:col-span-2">
              <input
                type="checkbox"
                checked={remoteOnly}
                onChange={(e) => setRemoteOnly(e.target.checked)}
                className="h-4 w-4 accent-cyan-400"
              />
              <span>Remote</span>
            </label>

            <button
              type="submit"
              disabled={searchingJobs}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50 md:col-span-2"
            >
              {searchingJobs ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Globe className="h-4 w-4" />
              )}
              <span>Find Jobs</span>
            </button>
          </form>

          <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 px-4 py-2.5 text-xs text-cyan-200">
            Active Resume for Tailoring:{' '}
            <strong>
              {documents.find((d) => String(d.id) === selectedDocId)
                ?.original_filename || 'None selected (select one in Resume Analyser tab)'}
            </strong>
            . Click <strong>Auto-Prepare Apply</strong> on any live job below to generate your tailored cover letter &amp; highlights, then confirm before opening the employer portal.
          </div>

          {jobs.length === 0 ? (
            <div className="jarvis-card rounded-2xl p-10 text-center text-sm text-slate-400">
              Search for live job openings above using Tavily real-time web search.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {jobs.map((job, idx) => (
                <div
                  key={idx}
                  className="jarvis-card flex flex-col justify-between gap-4 rounded-2xl p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-semibold text-white">
                        {job.title}
                      </h4>
                      <span className="shrink-0 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[11px] text-cyan-300">
                        {job.source_domain}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-slate-300">
                      {job.snippet}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3">
                    <a
                      href={job.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>View Posting</span>
                    </a>

                    <button
                      type="button"
                      disabled={preparingUrl === job.url}
                      onClick={() => setPendingApplyJob(job)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                    >
                      {preparingUrl === job.url ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>Auto-Prepare Apply</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: APPLICATION TRACKER */}
      {tab === 'tracker' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'all', label: 'All' },
              { id: 'ready_for_review', label: 'Ready to Submit' },
              { id: 'applied', label: 'Applied' },
              { id: 'interview', label: 'Interview' },
              { id: 'offer', label: 'Offer' },
              { id: 'rejected', label: 'Rejected' },
            ].map((st) => (
              <button
                key={st.id}
                onClick={() => setStatusFilter(st.id)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                  statusFilter === st.id
                    ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white'
                    : 'border border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {filteredApps.length === 0 ? (
            <div className="jarvis-card rounded-2xl p-10 text-center text-sm text-slate-400">
              No job applications in this status yet. Use <strong>Live Job Finder</strong> to prepare an application.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredApps.map((appItem) => (
                <div
                  key={appItem.id}
                  className="jarvis-card space-y-4 rounded-2xl p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-white">
                          {appItem.job_title}
                        </h3>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                            STATUS_BADGES[appItem.status] ||
                            STATUS_BADGES.ready_for_review
                          }`}
                        >
                          {appItem.status.replaceAll('_', ' ')}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {appItem.company}
                        {appItem.location ? ` • ${appItem.location}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={appItem.status}
                        onChange={(e) =>
                          handleUpdateStatus(appItem.id, e.target.value)
                        }
                        className="rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-1.5 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
                      >
                        <option value="ready_for_review">Ready to Submit</option>
                        <option value="applied">Applied</option>
                        <option value="interview">Interview</option>
                        <option value="offer">Offer</option>
                        <option value="rejected">Rejected</option>
                      </select>

                      {appItem.job_url && (
                        <a
                          href={appItem.job_url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => {
                            if (appItem.status === 'ready_for_review') {
                              handleUpdateStatus(appItem.id, 'applied');
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Open Portal &amp; Submit</span>
                        </a>
                      )}

                      <button
                        onClick={() => setDeleteTarget(appItem)}
                        className="rounded-xl p-1.5 text-slate-500 hover:bg-red-500/15 hover:text-red-400"
                        aria-label="Delete application"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {appItem.tailored_highlights?.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-400">
                        Tailored Highlights
                      </p>
                      <ul className="space-y-1 text-xs text-slate-300">
                        {appItem.tailored_highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {appItem.cover_letter && (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                          AI-Prepared Cover Letter
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(appItem.id, appItem.cover_letter)
                          }
                          className="inline-flex items-center gap-1 text-xs text-cyan-300 hover:underline"
                        >
                          {copiedId === appItem.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy Cover Letter</span>
                            </>
                          )}
                        </button>
                      </div>
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-200">
                        {appItem.cover_letter}
                      </p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingApplyJob)}
        title="Prepare Tailored Job Application?"
        message={`Generate an AI-tailored cover letter and resume highlights for "${pendingApplyJob?.title}"? You will review the package before opening the external employer portal to submit.`}
        confirmLabel="Generate Application Package"
        onConfirm={handleConfirmPrepareApply}
        onCancel={() => setPendingApplyJob(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Tracked Application?"
        message={`Remove "${deleteTarget?.job_title}" from your application tracker?`}
        confirmLabel="Delete"
        danger
        onConfirm={handleDeleteApp}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
