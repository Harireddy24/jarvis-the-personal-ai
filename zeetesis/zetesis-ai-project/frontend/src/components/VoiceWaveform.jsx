import { Mic, MicOff, Volume2, Loader2 } from 'lucide-react';

const BAR_DELAYS = [
  '0ms',
  '120ms',
  '240ms',
  '360ms',
  '180ms',
  '60ms',
  '300ms',
  '420ms',
  '150ms',
  '270ms',
  '90ms',
  '210ms',
];

export default function VoiceWaveform({
  state = 'idle', // 'idle' | 'listening' | 'thinking' | 'speaking'
  onToggleMic,
  disabled = false,
}) {
  const isActive = state === 'listening' || state === 'speaking';

  const statusMeta = {
    idle: { label: 'Ready for Voice Command', ring: 'border-cyan-500/40', glow: '' },
    listening: {
      label: 'Listening...',
      ring: 'border-cyan-400 shadow-cyanGlow',
      glow: 'animate-ping',
    },
    thinking: {
      label: 'Thinking...',
      ring: 'border-blue-400 shadow-blueGlow',
      glow: '',
    },
    speaking: {
      label: 'Speaking Response...',
      ring: 'border-emerald-400 shadow-cyanGlow',
      glow: '',
    },
  }[state] || { label: 'Ready', ring: 'border-cyan-500/40', glow: '' };

  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative flex items-center justify-center">
        {state === 'listening' && (
          <span className="absolute h-36 w-36 rounded-full border border-cyan-400/50 animate-ping" />
        )}
        <span
          className={`absolute h-32 w-32 rounded-full border-2 border-dashed transition-all duration-500 ${
            state === 'thinking' ? 'animate-spin border-blue-400/70' : 'border-cyan-500/25'
          }`}
        />

        <button
          type="button"
          disabled={disabled || state === 'thinking'}
          onClick={onToggleMic}
          className={`relative z-10 flex h-24 w-24 items-center justify-center rounded-full border-2 bg-gradient-to-br from-slate-900 via-[#0a1938] to-slate-950 transition-all duration-300 ${statusMeta.ring} hover:scale-105 disabled:cursor-not-allowed disabled:opacity-60`}
          aria-label={state === 'listening' ? 'Stop listening' : 'Start listening'}
        >
          {state === 'thinking' ? (
            <Loader2 className="h-9 w-9 animate-spin text-blue-400" />
          ) : state === 'listening' ? (
            <Mic className="h-9 w-9 text-cyan-300" />
          ) : state === 'speaking' ? (
            <Volume2 className="h-9 w-9 text-emerald-300" />
          ) : disabled ? (
            <MicOff className="h-9 w-9 text-slate-500" />
          ) : (
            <Mic className="h-9 w-9 text-cyan-400" />
          )}
        </button>
      </div>

      {/* Animated Waveform */}
      <div className="flex h-10 items-center justify-center gap-1.5">
        {BAR_DELAYS.map((delay, idx) => (
          <span
            key={idx}
            style={{ animationDelay: delay }}
            className={`w-1.5 rounded-full transition-all duration-300 ${
              isActive
                ? 'h-8 bg-gradient-to-t from-blue-500 to-cyan-300 wave-bar'
                : state === 'thinking'
                ? 'h-4 bg-blue-400/70 animate-pulse'
                : 'h-2 bg-slate-700'
            }`}
          />
        ))}
      </div>

      <span className="rounded-full border border-cyan-500/25 bg-slate-900/80 px-4 py-1 text-xs font-medium tracking-wider text-cyan-300 uppercase">
        {statusMeta.label}
      </span>
    </div>
  );
}
