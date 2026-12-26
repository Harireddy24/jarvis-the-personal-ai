import {
  Bot,
  Briefcase,
  CheckSquare,
  Cpu,
  FileText,
  Globe,
  History,
  Home,
  Languages,
  LogOut,
  MapPin,
  Mic,
  PhoneCall,
  Settings,
  X,
} from 'lucide-react';

export const NAV_ITEMS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'agents', label: 'Multi-Agent Hub', icon: Cpu },
  { id: 'assistant', label: 'AI Assistant', icon: Bot },
  { id: 'voice', label: 'Voice Commands', icon: Mic },
  { id: 'translator', label: 'Language Translator', icon: Languages },
  { id: 'research', label: 'Web Research', icon: Globe },
  { id: 'documents', label: 'Document Analysis', icon: FileText },
  { id: 'career', label: 'Resume & Job Apply', icon: Briefcase },
  { id: 'locations', label: 'Locations', icon: MapPin },
  { id: 'emergency', label: 'Emergency SOS', icon: PhoneCall },
  { id: 'tasks', label: 'My Tasks', icon: CheckSquare },
  { id: 'history', label: 'Conversation History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function Sidebar({
  activeSection,
  onSelectSection,
  user,
  onLogout,
  mobileOpen,
  onCloseMobile,
}) {
  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-cyan-500/15 bg-[#060c1d]/95 backdrop-blur-xl transition-transform duration-300 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-cyan-500/15 px-5 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-cyan-400 shadow-cyanGlow">
              <Cpu className="h-5 w-5 text-slate-950" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-[0.2em] text-white">
                ZETESIS AI
              </h1>
              <p className="text-[11px] text-cyan-400/80">AI Personal Assistant</p>
            </div>
          </div>
          <button
            onClick={onCloseMobile}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onSelectSection(item.id);
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-all ${
                  active
                    ? 'border border-cyan-400/35 bg-gradient-to-r from-blue-600/25 to-cyan-500/15 text-cyan-200 shadow-sm'
                    : 'border border-transparent text-slate-400 hover:bg-slate-900/80 hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${active ? 'text-cyan-300' : 'text-slate-500'}`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-cyan-500/15 p-4">
          <div className="mb-3 flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2.5">
            {user?.avatar_url && (
              <img
                src={user.avatar_url}
                alt={user.full_name}
                className="h-8 w-8 rounded-full border border-cyan-400/40 object-cover"
              />
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">
                {user?.full_name}
              </p>
              <p className="truncate text-xs text-slate-400">{user?.email}</p>
            </div>
          </div>
          <button
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700/80 px-3 py-2 text-sm font-medium text-slate-300 transition hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
