import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Menu, Mic, PhoneCall, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import AuthPage from './components/AuthPage';
import Sidebar, { NAV_ITEMS } from './components/Sidebar';
import { AuthProvider, useAuth } from './context/AuthContext';
import AgentsView from './pages/AgentsView';
import AssistantView from './pages/AssistantView';
import CareerView from './pages/CareerView';
import DocumentsView from './pages/DocumentsView';
import EmergencyView from './pages/EmergencyView';
import HistoryView from './pages/HistoryView';
import HomeView from './pages/HomeView';
import LocationsView from './pages/LocationsView';
import ResearchView from './pages/ResearchView';
import SettingsView from './pages/SettingsView';
import TasksView from './pages/TasksView';
import TranslatorView from './pages/TranslatorView';
import VoiceView from './pages/VoiceView';
import { api } from './services/api';

function JarvisWorkspace() {
  const { user, setUser, loading, logout } = useAuth();
  const [activeSection, setActiveSection] = useState('home');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [quickQuery, setQuickQuery] = useState('');
  const [queuedPrompt, setQueuedPrompt] = useState('');
  const [backendOfflineMsg, setBackendOfflineMsg] = useState('');

  useEffect(() => {
    const onOffline = (e) => setBackendOfflineMsg(e.detail || 'Reconnecting to backend port 8000...');
    const onOnline = () => setBackendOfflineMsg('');
    window.addEventListener('jarvis:backend-offline', onOffline);
    window.addEventListener('jarvis:backend-online', onOnline);
    return () => {
      window.removeEventListener('jarvis:backend-offline', onOffline);
      window.removeEventListener('jarvis:backend-online', onOnline);
    };
  }, []);

  useEffect(() => {
    if (!backendOfflineMsg) return;
    const timer = setInterval(() => {
      api.health().then(() => setBackendOfflineMsg('')).catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, [backendOfflineMsg]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#030712]">
        <div className="flex items-center gap-3 text-cyan-300">
          <Loader2 className="h-6 w-6 animate-spin" />
          <span className="text-sm font-medium tracking-wider">
            INITIALIZING ZETESIS AI...
          </span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  const currentLabel =
    NAV_ITEMS.find((item) => item.id === activeSection)?.label || 'Home';

  const handleOpenConversation = (convId) => {
    setActiveConversationId(convId);
    setActiveSection('assistant');
  };

  const handleQuickAsk = (e) => {
    e.preventDefault();
    const clean = quickQuery.trim();
    if (!clean) return;
    setActiveConversationId(null);
    setQueuedPrompt(clean);
    setQuickQuery('');
    setActiveSection('assistant');
  };

  return (
    <div className="jarvis-grid-bg flex min-h-screen bg-[#030712]">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        user={user}
        onLogout={logout}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-cyan-500/15 bg-[#050b1a]/90 px-4 py-3 backdrop-blur-md lg:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-xl border border-slate-800 p-2 text-slate-300 hover:bg-slate-800 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h2 className="text-base font-semibold text-white">{currentLabel}</h2>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                Google Assistant &amp; Gemini-inspired AI Workspace
              </p>
            </div>
          </div>

          {/* Global Google Assistant-style Quick Bar */}
          <form
            onSubmit={handleQuickAsk}
            className="hidden max-w-md flex-1 items-center gap-2 rounded-full border border-cyan-500/25 bg-slate-950/80 px-3.5 py-1.5 md:flex"
          >
            <Search className="h-3.5 w-3.5 text-cyan-400" />
            <input
              type="text"
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder="Ask ZETESIS AI anything..."
              className="flex-1 bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setActiveSection('voice')}
              title="Open Voice Assistant"
              className="rounded-full p-1 text-cyan-300 hover:bg-cyan-500/15"
            >
              <Mic className="h-3.5 w-3.5" />
            </button>
          </form>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveSection('emergency')}
              className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/15 px-3 py-1 text-xs font-semibold text-red-300 transition hover:bg-red-500/25"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              <span>SOS</span>
            </button>
            <div className="hidden items-center gap-2 rounded-full border border-cyan-500/25 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-300 sm:flex">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>JWT Protected</span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 lg:p-8">
          {backendOfflineMsg && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>{backendOfflineMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => api.health().then(() => setBackendOfflineMsg('')).catch(() => {})}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/20 px-3 py-1 font-semibold text-amber-100 hover:bg-amber-500/30"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry Now</span>
              </button>
            </div>
          )}
          {activeSection === 'home' && (
            <HomeView user={user} onNavigate={setActiveSection} />
          )}
          {activeSection === 'agents' && <AgentsView />}
          {activeSection === 'assistant' && (
            <AssistantView
              user={user}
              activeConversationId={activeConversationId}
              onConversationChange={setActiveConversationId}
              initialPrompt={queuedPrompt}
              onConsumeInitialPrompt={() => setQueuedPrompt('')}
            />
          )}
          {activeSection === 'voice' && (
            <VoiceView
              user={user}
              onUserUpdated={setUser}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'translator' && <TranslatorView user={user} />}
          {activeSection === 'research' && (
            <ResearchView
              onNavigate={setActiveSection}
              onOpenConversation={handleOpenConversation}
            />
          )}
          {activeSection === 'documents' && <DocumentsView />}
          {activeSection === 'career' && <CareerView />}
          {activeSection === 'locations' && <LocationsView />}
          {activeSection === 'emergency' && <EmergencyView />}
          {activeSection === 'tasks' && <TasksView user={user} />}
          {activeSection === 'history' && (
            <HistoryView onOpenConversation={handleOpenConversation} />
          )}
          {activeSection === 'settings' && (
            <SettingsView user={user} onUserUpdated={setUser} />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <JarvisWorkspace />
    </AuthProvider>
  );
}
