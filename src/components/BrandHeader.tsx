import type { ActiveSessionStatus } from '../types/database'

interface BrandHeaderProps {
  activeSession: ActiveSessionStatus | null
  loading?: boolean
}

export function BrandHeader({ activeSession, loading = false }: BrandHeaderProps) {
  return (
    <header className="flex items-center justify-between gap-3 py-5">
      <div className="flex items-center gap-2.5 min-w-0">
        <img
          src="/LOGO.png"
          alt="University of Ilorin Debate Community"
          className="h-9 w-9 shrink-0 rounded-lg object-contain bg-surface border border-hairline p-0.5"
        />
        <div className="min-w-0 leading-tight">
          <div className="text-sm font-semibold tracking-tight text-ink truncate">
            UILDC
          </div>
          <div className="text-[11px] font-medium text-ink-muted truncate">
            Unilorin Debate Community
          </div>
        </div>
      </div>

      {loading ? (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-2.5 py-1 text-xs font-medium text-ink-muted shrink-0">
          <span className="h-2 w-2 rounded-full bg-hairline" />
          Checking…
        </span>
      ) : activeSession ? (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F5820D]/25 bg-tint-orange px-2.5 py-1 text-xs font-medium text-[#B85E00] shrink-0">
          <span
            className="h-2 w-2 rounded-full bg-brand-orange animate-live-dot"
            aria-hidden="true"
          />
          <span>{activeSession.session_type} • Live</span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-2.5 py-1 text-xs font-medium text-ink-muted shrink-0">
          <span className="h-2 w-2 rounded-full bg-[#C7C7CC]" aria-hidden="true" />
          <span>No Active Session</span>
        </span>
      )}
    </header>
  )
}

