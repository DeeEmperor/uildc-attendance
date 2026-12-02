import { useMemo, useState } from 'react'
import { Calendar, CheckCircle2, Loader2, Trash2, Users } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { AttendanceRecord, TrainingSession } from '../../types/database'

interface SessionHistoryProps {
  sessions: TrainingSession[]
  allAttendance: AttendanceRecord[]
  selectedSessionId: string | null
  onSelectSession: (sessionId: string) => void
  onSessionDeleted: () => void
}

function formatSessionDate(dateStr: string): string {
  const parsed = new Date(`${dateStr}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return dateStr
  return parsed.toLocaleDateString('en-NG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function formatTime(iso: string): string {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  return parsed.toLocaleTimeString('en-NG', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

export function SessionHistory({
  sessions,
  allAttendance,
  selectedSessionId,
  onSelectSession,
  onSessionDeleted,
}: SessionHistoryProps) {
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const countBySessionId = useMemo(() => {
    const map = new Map<string, number>()
    for (const a of allAttendance) {
      map.set(a.session_id, (map.get(a.session_id) ?? 0) + 1)
    }
    return map
  }, [allAttendance])

  const handleDelete = async (session: TrainingSession) => {
    const count = countBySessionId.get(session.id) ?? 0
    const confirmed = window.confirm(
      `Delete "${session.session_type}" from ${formatSessionDate(session.session_date)} (${count} check-in${count === 1 ? '' : 's'})?\n\nDeleting test sessions removes them from the total session count and recalculates everyone's Attendance %.`,
    )
    if (!confirmed) return

    setError(null)
    setDeletingId(session.id)
    try {
      const { error: deleteError } = await supabase
        .from('sessions')
        .delete()
        .eq('id', session.id)

      if (deleteError) {
        setError(deleteError.message)
        return
      }

      onSessionDeleted()
    } catch {
      setError('Failed to delete session. Please try again.')
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <section
      id="session-history"
      className="rounded-2xl border border-hairline bg-surface"
    >
      <div className="border-b border-hairline p-5">
        <h2 className="text-base font-semibold tracking-tight text-ink">
          Session History &amp; Cleanup
        </h2>
        <p className="mt-0.5 text-xs text-ink-muted">
          Delete test or accidental sessions to keep Attendance % accurate, or
          select a past session to mark members present retroactively.
        </p>
      </div>

      {error && (
        <div className="mx-5 mt-4 rounded-xl border border-status-error/25 bg-status-error/5 px-3.5 py-2.5 text-xs font-medium text-status-error">
          {error}
        </div>
      )}

      <div className="divide-y divide-hairline max-h-[360px] overflow-y-auto">
        {sessions.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-ink-muted">
            No training sessions recorded yet.
          </div>
        ) : (
          sessions.map((session) => {
            const count = countBySessionId.get(session.id) ?? 0
            const isSelected = session.id === selectedSessionId
            const isDeleting = deletingId === session.id

            return (
              <div
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-canvas/50 transition-colors"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-ink">
                      {session.session_type}
                    </span>
                    {session.is_active ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-brand-orange/30 bg-tint-orange px-2 py-0.5 text-[11px] font-semibold text-[#B85E00]">
                        <span className="h-1.5 w-1.5 rounded-full bg-brand-orange animate-live-dot" />
                        Live
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                        Closed
                      </span>
                    )}
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-brand-blue/25 bg-tint-blue px-2 py-0.5 text-[11px] font-semibold text-brand-blue">
                        <CheckCircle2 className="h-3 w-3" />
                        Selected in Roster
                      </span>
                    )}
                  </div>

                  <p className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-ink-muted tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {formatSessionDate(session.session_date)} •{' '}
                      {formatTime(session.created_at)}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-ink">
                      <Users className="h-3 w-3 text-brand-blue" />
                      {count} checked in
                    </span>
                    <span>PIN: {session.pin_code}</span>
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isSelected && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSession(session.id)
                        document
                          .getElementById('live-roster')
                          ?.scrollIntoView({ behavior: 'smooth' })
                      }}
                      className="inline-flex items-center rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-brand-blue/40 hover:bg-tint-blue hover:text-brand-blue active:scale-[0.98] transition-all"
                    >
                      Open Roster
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => void handleDelete(session)}
                    title="Delete session"
                    className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink-muted hover:border-status-error/40 hover:bg-status-error/5 hover:text-status-error active:scale-[0.98] transition-all disabled:opacity-60"
                  >
                    {isDeleting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>
    </section>
  )
}
