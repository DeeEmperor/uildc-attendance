import { useMemo, useState } from 'react'
import {
  Check,
  Loader2,
  MapPin,
  Search,
  ShieldCheck,
  Unlink,
  UserCheck,
} from 'lucide-react'
import { generateUuid } from '../../lib/device'
import { supabase } from '../../lib/supabase'
import {
  formatMemberLevel,
  type AttendanceRecord,
  type Member,
  type TrainingSession,
} from '../../types/database'

interface LiveRosterProps {
  activeSession: TrainingSession | null
  members: Member[]
  activeAttendance: AttendanceRecord[]
  currentAdminId: string
  onManualOverrideSuccess: () => void
}

function formatTimeShort(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-NG', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

export function LiveRoster({
  activeSession,
  members,
  activeAttendance,
  currentAdminId,
  onManualOverrideSuccess,
}: LiveRosterProps) {
  const [query, setQuery] = useState('')
  const [overridingId, setOverridingId] = useState<string | null>(null)
  const [resettingDeviceId, setResettingDeviceId] = useState<string | null>(
    null,
  )
  const [overrideError, setOverrideError] = useState<string | null>(null)

  const attendanceByMemberId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>()
    for (const record of activeAttendance) {
      map.set(record.member_id, record)
    }
    return map
  }, [activeAttendance])

  const filteredMembers = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    const list = normalized
      ? members.filter(
          (m) =>
            m.full_name.toLowerCase().includes(normalized) ||
            m.identifier.toLowerCase().includes(normalized),
        )
      : members

    // Show checked-in members first when not searching, or keep alphabetical
    return [...list].sort((a, b) => {
      const aChecked = attendanceByMemberId.has(a.id) ? 0 : 1
      const bChecked = attendanceByMemberId.has(b.id) ? 0 : 1
      if (aChecked !== bChecked) return aChecked - bChecked
      return a.full_name.localeCompare(b.full_name)
    })
  }, [members, query, attendanceByMemberId])

  const handleManualOverride = async (memberId: string) => {
    if (!activeSession) return
    setOverrideError(null)
    setOverridingId(memberId)

    try {
      const { error } = await supabase.from('attendance').insert({
        session_id: activeSession.id,
        member_id: memberId,
        device_id: `admin-override-${generateUuid()}`,
        overridden_by: currentAdminId,
      })

      if (error) {
        if (error.code === '23505') {
          // Member checked in just moments ago; refresh state
          onManualOverrideSuccess()
          return
        }
        setOverrideError(error.message)
        return
      }

      onManualOverrideSuccess()
    } catch {
      setOverrideError('Failed to mark member present. Please try again.')
    } finally {
      setOverridingId(null)
    }
  }

  const handleResetDevice = async (memberId: string) => {
    setOverrideError(null)
    setResettingDeviceId(memberId)
    try {
      const { error } = await supabase
        .from('members')
        .update({ bound_device_id: null })
        .eq('id', memberId)

      if (error) {
        setOverrideError(error.message)
        return
      }

      onManualOverrideSuccess()
    } catch {
      setOverrideError('Failed to reset device link. Please try again.')
    } finally {
      setResettingDeviceId(null)
    }
  }

  return (
    <section className="rounded-2xl border border-hairline bg-surface">
      <div className="flex flex-col gap-3 border-b border-hairline p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-ink">
            Live Roster & Manual Override
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
            {activeSession
              ? `${activeAttendance.length} of ${members.length} members checked in`
              : `${members.length} registered members • Start a session to mark attendance`}
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or phone number…"
            className="w-full rounded-xl border border-hairline bg-canvas py-2 pl-9 pr-3 text-sm text-ink placeholder:text-[#AEAEB2] outline-none focus:border-brand-blue focus:bg-surface focus:ring-2 focus:ring-brand-blue/15"
          />
        </div>
      </div>

      {overrideError && (
        <div className="mx-5 mt-4 rounded-xl border border-status-error/25 bg-status-error/5 px-3.5 py-2.5 text-xs font-medium text-status-error">
          {overrideError}
        </div>
      )}

      <div className="divide-y divide-hairline max-h-[420px] overflow-y-auto">
        {filteredMembers.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-ink-muted">
            {members.length === 0
              ? 'No members registered yet.'
              : 'No members match your search.'}
          </div>
        ) : (
          filteredMembers.map((member) => {
            const record = attendanceByMemberId.get(member.id)
            const isManual = Boolean(record?.overridden_by)
            const isOverriding = overridingId === member.id
            const isResettingDevice = resettingDeviceId === member.id
            const hasBoundDevice = Boolean(member.bound_device_id)

            return (
              <div
                key={member.id}
                className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-canvas/50 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-ink">
                      {member.full_name}
                    </span>
                    <span
                      className={[
                        'inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                        member.level === 'Varsity'
                          ? 'border-brand-orange/30 bg-tint-orange text-[#B85E00]'
                          : 'border-brand-blue/20 bg-tint-blue text-brand-blue',
                      ].join(' ')}
                    >
                      {formatMemberLevel(member.level)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-ink-muted tabular-nums">
                    {member.identifier}
                    {record ? ` • ${formatTimeShort(record.checked_in_at)}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {hasBoundDevice && (
                    <button
                      type="button"
                      disabled={isResettingDevice}
                      onClick={() => void handleResetDevice(member.id)}
                      title="Unlink member's phone so they can recover on a new device"
                      className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:border-brand-orange/40 hover:bg-tint-orange hover:text-[#B85E00] active:scale-[0.98] transition-all disabled:opacity-60"
                    >
                      {isResettingDevice ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Unlink className="h-3.5 w-3.5" />
                      )}
                      <span className="hidden sm:inline">Reset Device</span>
                    </button>
                  )}

                  {record ? (
                    isManual ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-tint-orange px-2.5 py-1 text-xs font-semibold text-[#B85E00]">
                        <ShieldCheck className="h-3.5 w-3.5 text-brand-orange" />
                        Manual
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-tint-blue px-2.5 py-1 text-xs font-semibold text-brand-blue">
                        <MapPin className="h-3.5 w-3.5" />
                        GPS
                      </span>
                    )
                  ) : activeSession ? (
                    <button
                      type="button"
                      disabled={isOverriding}
                      onClick={() => void handleManualOverride(member.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand-blue/40 hover:bg-tint-blue hover:text-brand-blue active:scale-[0.98] transition-all disabled:opacity-60"
                    >
                      {isOverriding ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Marking…</span>
                        </>
                      ) : (
                        <>
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>Mark Present</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                      <Check className="h-3.5 w-3.5 opacity-0" />
                      —
                    </span>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>
    </section>
  )
}

