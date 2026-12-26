import { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Briefcase,
  CheckSquare,
  Cpu,
  FileText,
  Globe,
  Languages,
  MapPin,
  Mic,
  PhoneCall,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { api } from '../services/api';

export default function HomeView({ user, onNavigate }) {
  const [health, setHealth] = useState(null);
  const [stats, setStats] = useState({
    pendingTasks: 0,
    documents: 0,
    memories: 0,
    conversations: 0,
  });
  const [upcomingTasks, setUpcomingTasks] = useState([]);

  useEffect(() => {
    const loadDashboard = async () => {
      try {
        const [h, tasks, docs, mems, convs] = await Promise.all([
          api.health().catch(() => null),
          api.listTasks('pending', false).catch(() => []),
          api.listDocuments().catch(() => []),
          api.listMemories().catch(() => []),
          api.listConversations().catch(() => []),
        ]);
        setHealth(h);
        setUpcomingTasks(tasks.slice(0, 4));
        setStats({
          pendingTasks: tasks.length,
          documents: docs.length,
          memories: mems.length,
          conversations: convs.length,
        });
      } catch {
        // handled individually
      }
    };
    loadDashboard();
    window.addEventListener('jarvis:backend-online', loadDashboard);
    return () => window.removeEventListener('jarvis:backend-online', loadDashboard);
  }, []);

  const quickActions = [
    {
      id: 'agents',
      title: 'Multi-Agent Hub',
      desc: 'Master Agent delegating across 7 specialized agents.',
      icon: Cpu,
      accent: 'from-cyan-500/25 to-indigo-600/25 text-cyan-300',
    },
    {
      id: 'voice',
      title: 'Voice HUD',
      desc: 'Speak naturally & hear real-time AI responses.',
      icon: Mic,
      accent: 'from-cyan-500/20 to-blue-600/20 text-cyan-300',
    },
    {
      id: 'translator',
      title: 'Language Translator',
      desc: 'Translate text across supported languages.',
      icon: Languages,
      accent: 'from-teal-500/20 to-cyan-600/20 text-teal-300',
    },
    {
      id: 'assistant',
      title: 'AI Chat',
      desc: 'Context-aware chat with memory & web toggle.',
      icon: Bot,
      accent: 'from-blue-500/20 to-indigo-600/20 text-blue-300',
    },
    {
      id: 'research',
      title: 'Web Research',
      desc: 'Live Tavily search with verified citations.',
      icon: Globe,
      accent: 'from-emerald-500/20 to-cyan-600/20 text-emerald-300',
    },
    {
      id: 'documents',
      title: 'PDF Analysis',
      desc: 'Upload PDFs for summaries & page-cited Q&A.',
      icon: FileText,
      accent: 'from-violet-500/20 to-blue-600/20 text-violet-300',
    },
    {
      id: 'career',
      title: 'Resume & Job Apply',
      desc: 'ATS resume scoring, live jobs & tailored applications.',
      icon: Briefcase,
      accent: 'from-amber-500/20 to-cyan-600/20 text-amber-300',
    },
    {
      id: 'locations',
      title: 'Locations & Places',
      desc: 'Saved places, GPS detection & nearby search.',
      icon: MapPin,
      accent: 'from-emerald-500/20 to-teal-600/20 text-emerald-300',
    },
    {
      id: 'emergency',
      title: 'Emergency SOS',
      desc: 'One-tap helpline dialing & SOS location share.',
      icon: PhoneCall,
      accent: 'from-red-500/20 to-rose-600/20 text-red-400',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="jarvis-card rounded-3xl p-6 md:p-8">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" />
              <span>ZETESIS AI Command Center</span>
            </div>
            <h2 className="mt-3 text-2xl font-bold text-white md:text-3xl">
              Welcome back, {user?.full_name}
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Your voice assistant, live research engine, PDF analyst, and personal task hub are online.
            </p>
          </div>
          <button
            onClick={() => onNavigate('voice')}
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-3 text-sm font-semibold text-white shadow-cyanGlow transition hover:brightness-110"
          >
            <Mic className="h-4 w-4" />
            <span>Launch Voice Assistant</span>
          </button>
        </div>

        {/* System Status Strip */}
        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <Activity
              className={`h-4 w-4 ${
                health?.database_connected ? 'text-emerald-400' : 'text-amber-400'
              }`}
            />
            <div>
              <p className="text-xs text-slate-400">Database &amp; API</p>
              <p className="text-sm font-semibold text-white">
                {health?.database_connected ? 'Connected' : 'Checking...'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <Bot
              className={`h-4 w-4 ${
                health?.openai_configured || health?.gemini_configured
                  ? 'text-cyan-400'
                  : 'text-amber-400'
              }`}
            />
            <div>
              <p className="text-xs text-slate-400">
                AI Engine ({health?.ai_provider || 'openai'})
              </p>
              <p className="text-sm font-semibold text-white">
                {health?.openai_configured || health?.gemini_configured
                  ? 'Configured'
                  : 'API Key Required'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <Globe
              className={`h-4 w-4 ${
                health?.tavily_configured ? 'text-cyan-400' : 'text-amber-400'
              }`}
            />
            <div>
              <p className="text-xs text-slate-400">Tavily Live Search</p>
              <p className="text-sm font-semibold text-white">
                {health?.tavily_configured ? 'Configured' : 'API Key Required'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: 'Pending Tasks', value: stats.pendingTasks, nav: 'tasks' },
          { label: 'Uploaded PDFs', value: stats.documents, nav: 'documents' },
          { label: 'Approved Memories', value: stats.memories, nav: 'history' },
          { label: 'Conversations', value: stats.conversations, nav: 'history' },
        ].map((card) => (
          <button
            key={card.label}
            onClick={() => onNavigate(card.nav)}
            className="jarvis-card rounded-2xl p-5 text-left transition hover:border-cyan-400/45"
          >
            <p className="text-xs font-medium text-slate-400">{card.label}</p>
            <p className="mt-2 text-3xl font-bold text-cyan-300">{card.value}</p>
          </button>
        ))}
      </div>

      {/* Quick Launch */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {quickActions.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className="jarvis-card group rounded-2xl p-5 text-left transition hover:-translate-y-0.5 hover:border-cyan-400/50"
            >
              <div
                className={`mb-4 inline-flex rounded-xl bg-gradient-to-br p-3 ${item.accent}`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="font-semibold text-white group-hover:text-cyan-300">
                {item.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {item.desc}
              </p>
            </button>
          );
        })}
      </div>

      {/* Upcoming Tasks & Security Posture */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="jarvis-card rounded-2xl p-6">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckSquare className="h-5 w-5 text-cyan-400" />
              <h3 className="font-semibold text-white">Upcoming Tasks</h3>
            </div>
            <button
              onClick={() => onNavigate('tasks')}
              className="text-xs font-medium text-cyan-400 hover:underline"
            >
              Manage all
            </button>
          </div>
          {upcomingTasks.length === 0 ? (
            <p className="text-sm text-slate-400">
              No pending tasks. Create one using voice or in My Tasks.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {upcomingTasks.map((t) => (
                <li
                  key={t.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5"
                >
                  <div>
                    <p className="text-sm font-medium text-slate-100">{t.title}</p>
                    {t.due_date && (
                      <p className="text-xs text-slate-400">
                        Due {new Date(t.due_date).toLocaleString()}
                      </p>
                    )}
                  </div>
                  <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] uppercase text-cyan-300">
                    {t.priority}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="jarvis-card rounded-2xl p-6">
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-cyan-400" />
            <h3 className="font-semibold text-white">Privacy &amp; Safety Architecture</h3>
          </div>
          <ul className="space-y-2 text-sm text-slate-300">
            <li className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2">
              API keys remain strictly on the FastAPI backend—never exposed to the browser.
            </li>
            <li className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2">
              Memories and voice-initiated actions require explicit user confirmation.
            </li>
            <li className="rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2">
              Voice commands never execute OS or shell commands.
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
