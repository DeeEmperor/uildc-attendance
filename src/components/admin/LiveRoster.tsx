import { useMemo, useState, type FormEvent } from 'react'
import {
  Check,
  Loader2,
  MapPin,
  Search,
  ShieldCheck,
  Trash2,
  Unlink,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react'
import { generateUuid } from '../../lib/device'
import { supabase } from '../../lib/supabase'
import {
  formatMemberLevel,
  type AttendanceRecord,
  type Member,
  type MemberLevel,
  type TrainingSession,
} from '../../types/database'

interface LiveRosterProps {
  sessions: TrainingSession[]
  selectedSessionId: string | null
  onSelectSession: (sessionId: string) => void
  members: Member[]
  allAttendance: AttendanceRecord[]
  currentAdminId: string
  onDataChanged: () => void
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

function formatSessionOptionLabel(session: TrainingSession): string {
  const parsed = new Date(`${session.session_date}T00:00:00`)
  const dateLabel = Number.isNaN(parsed.getTime())
    ? session.session_date
    : parsed.toLocaleDateString('en-NG', {
        day: 'numeric',
        month: 'short',
      })
  return `${session.session_type} — ${dateLabel} (${formatTimeShort(session.created_at)})${session.is_active ? ' • Live' : ''}`
}

function normalizePhoneOrPlaceholder(rawPhone: string, fullName: string): string {
  const digits = rawPhone.replace(/\D/g, '')
  if (digits.length === 13 && digits.startsWith('234')) {
    return `0${digits.slice(3)}`
  }
  if (digits.length >= 10) {
    return digits
  }
  const slug = fullName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24)
  return `manual-${slug || 'member'}-${generateUuid().slice(0, 6)}`
}

export function LiveRoster({
  sessions,
  selectedSessionId,
  onSelectSession,
  members,
  allAttendance,
  currentAdminId,
  onDataChanged,
}: LiveRosterProps) {
  const [query, setQuery] = useState('')
  const [overridingId, setOverridingId] = useState<string | null>(null)
  const [resettingDeviceId, setResettingDeviceId] = useState<string | null>(
    null,
  )
  const [deletingMemberId, setDeletingMemberId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Manual "Add Member & Mark Present" inline form
  const [showAddForm, setShowAddForm] = useState(false)
  const [newName, setNewName] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [newLevel, setNewLevel] = useState<MemberLevel>('Novice')
  const [alsoMarkPresent, setAlsoMarkPresent] = useState(true)
  const [addingMember, setAddingMember] = useState(false)

  const targetSession = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  )

  const sessionAttendance = useMemo(() => {
    if (!targetSession) return []
    return allAttendance.filter((a) => a.session_id === targetSession.id)
  }, [allAttendance, targetSession])

  const attendanceByMemberId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>()
    for (const record of sessionAttendance) {
      map.set(record.member_id, record)
    }
    return map
  }, [sessionAttendance])

  const filteredMembers = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    const list = normalized
      ? members.filter(
          (m) =>
            m.full_name.toLowerCase().includes(normalized) ||
            m.identifier.toLowerCase().includes(normalized),
        )
      : members

    return [...list].sort((a, b) => {
      const aChecked = attendanceByMemberId.has(a.id) ? 0 : 1
      const bChecked = attendanceByMemberId.has(b.id) ? 0 : 1
      if (aChecked !== bChecked) return aChecked - bChecked
      return a.full_name.localeCompare(b.full_name)
    })
  }, [members, query, attendanceByMemberId])

  const handleManualOverride = async (memberId: string) => {
    if (!targetSession) return
    setActionError(null)
    setOverridingId(memberId)

    try {
      const { error } = await supabase.from('attendance').insert({
        session_id: targetSession.id,
        member_id: memberId,
        device_id: `admin-override-${generateUuid()}`,
        overridden_by: currentAdminId,
      })

      if (error) {
        if (error.code === '23505') {
          onDataChanged()
          return
        }
        setActionError(error.message)
        return
      }

      onDataChanged()
    } catch {
      setActionError('Failed to mark member present. Please try again.')
    } finally {
      setOverridingId(null)
    }
  }

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault()
    setActionError(null)

    const trimmedName = newName.trim()
    const trimmedPhone = newPhone.trim()
    if (trimmedName.length < 2) {
      setActionError('Enter the member’s full name.')
      return
    }
    if (trimmedPhone.length > 0) {
      const digits = trimmedPhone.replace(/\D/g, '')
      if (digits.length < 10 || digits.length > 15) {
        setActionError(
          'Enter a valid phone number (e.g. 08012345678), or leave it blank if unavailable.',
        )
        return
      }
    }

    setAddingMember(true)
    try {
      const identifier = normalizePhoneOrPlaceholder(trimmedPhone, trimmedName)

      const { data: inserted, error: memberError } = await supabase
        .from('members')
        .insert({
          full_name: trimmedName,
          identifier,
          level: newLevel,
        })
        .select('id')
        .single()

      if (memberError) {
        if (memberError.code === '23505') {
          setActionError(
            'A member with that phone number already exists. Search for them below and click Mark Present.',
          )
          return
        }
        setActionError(memberError.message)
        return
      }

      if (alsoMarkPresent && targetSession && inserted?.id) {
        const { error: attError } = await supabase.from('attendance').insert({
          session_id: targetSession.id,
          member_id: inserted.id,
          device_id: `admin-override-${generateUuid()}`,
          overridden_by: currentAdminId,
        })

        if (attError && attError.code !== '23505') {
          setActionError(
            `Member added, but check-in failed: ${attError.message}`,
          )
          onDataChanged()
          return
        }
      }

      setNewName('')
      setNewPhone('')
      setNewLevel('Novice')
      onDataChanged()
    } catch {
      setActionError('Could not add member. Please try again.')
    } finally {
      setAddingMember(false)
    }
  }

  const handleResetDevice = async (memberId: string) => {
    setActionError(null)
    setResettingDeviceId(memberId)
    try {
      const { error } = await supabase
        .from('members')
        .update({ bound_device_id: null })
        .eq('id', memberId)

      if (error) {
        setActionError(error.message)
        return
      }

      onDataChanged()
    } catch {
      setActionError('Failed to reset device link. Please try again.')
    } finally {
      setResettingDeviceId(null)
    }
  }

  const handleDeleteMember = async (member: Member) => {
    const confirmed = window.confirm(
      `Remove "${member.full_name}" (${member.identifier}) from the roster and delete all their attendance records?`,
    )
    if (!confirmed) return

    setActionError(null)
    setDeletingMemberId(member.id)
    try {
      const { error } = await supabase
        .from('members')
        .delete()
        .eq('id', member.id)

      if (error) {
        setActionError(error.message)
        return
      }

      onDataChanged()
    } catch {
      setActionError('Failed to delete member. Please try again.')
    } finally {
      setDeletingMemberId(null)
    }
  }

  return (
    <section
      id="live-roster"
      className="rounded-2xl border border-hairline bg-surface"
    >
      <div className="space-y-3 border-b border-hairline p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-ink">
              Roster &amp; Manual Check-In
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
              {targetSession
                ? `${sessionAttendance.length} of ${members.length} members checked in for selected session`
                : `${members.length} registered members • Start a session to mark attendance`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAddForm((prev) => !prev)
                setActionError(null)
              }}
              className={[
                'inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98]',
                showAddForm
                  ? 'border border-hairline bg-canvas text-ink'
                  : 'bg-brand-blue text-white hover:bg-brand-blue-hover',
              ].join(' ')}
            >
              {showAddForm ? (
                <>
                  <X className="h-3.5 w-3.5" />
                  <span>Close</span>
                </>
              ) : (
                <>
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Add Member</span>
                </>
              )}
            </button>

            <div className="relative flex-1 sm:w-64 sm:flex-none">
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
        </div>

        {/* Session selector (allows marking members present for live OR past sessions) */}
        {sessions.length > 0 && (
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
            <label
              htmlFor="roster-session-select"
              className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted shrink-0"
            >
              Marking For Session:
            </label>
            <select
              id="roster-session-select"
              value={selectedSessionId ?? ''}
              onChange={(e) => onSelectSession(e.target.value)}
              className="w-full rounded-xl border border-hairline bg-canvas px-3 py-1.5 text-xs font-semibold text-ink outline-none focus:border-brand-blue focus:bg-surface sm:max-w-md"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatSessionOptionLabel(s)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Inline Manual Add & Sign-In Member Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddMember}
          className="border-b border-hairline bg-tint-orange/40 p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#B85E00]">
              Manually Add &amp; Check In Member
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              placeholder="Full Name (e.g. Adeniji Marvellous)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              disabled={addingMember}
              className="rounded-xl border border-hairline bg-surface px-3 py-2 text-sm text-ink placeholder:text-[#AEAEB2] outline-none focus:border-brand-blue"
            />
            <input
              type="tel"
              inputMode="tel"
              placeholder="Phone Number (optional)"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              disabled={addingMember}
              className="rounded-xl border border-hairline bg-surface px-3 py-2 text-sm text-ink tabular-nums placeholder:text-[#AEAEB2] outline-none focus:border-brand-blue"
            />
            <div
              role="radiogroup"
              aria-label="New member level"
              className="grid grid-cols-2 gap-1 rounded-xl border border-hairline bg-surface p-1"
            >
              {(['Novice', 'Varsity'] as const).map((option) => {
                const selected = newLevel === option
                const isOpen = option === 'Varsity'
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={addingMember}
                    onClick={() => setNewLevel(option)}
                    className={[
                      'rounded-lg py-1.5 text-xs font-semibold transition-all',
                      selected
                        ? isOpen
                          ? 'bg-tint-orange text-[#B85E00] border border-brand-orange/35'
                          : 'bg-tint-blue text-brand-blue border border-brand-blue/25'
                        : 'text-ink-muted hover:text-ink border border-transparent',
                    ].join(' ')}
                  >
                    {formatMemberLevel(option)}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {targetSession ? (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={alsoMarkPresent}
                  onChange={(e) => setAlsoMarkPresent(e.target.checked)}
                  className="h-4 w-4 rounded border-hairline accent-brand-blue"
                />
                <span>
                  Also mark present for{' '}
                  <strong>{formatSessionOptionLabel(targetSession)}</strong>
                </span>
              </label>
            ) : (
              <span className="text-xs text-ink-muted">
                Member will be added to the roster.
              </span>
            )}

            <button
              type="submit"
              disabled={addingMember}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover active:scale-[0.98] transition-all disabled:opacity-60"
            >
              {addingMember ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Saving…</span>
                </>
              ) : (
                <>
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>
                    {alsoMarkPresent && targetSession
                      ? 'Add & Mark Present'
                      : 'Add Member'}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {actionError && (
        <div className="mx-5 mt-4 rounded-xl border border-status-error/25 bg-status-error/5 px-3.5 py-2.5 text-xs font-medium text-status-error">
          {actionError}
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
            const isDeletingMember = deletingMemberId === member.id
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
                    {member.identifier.startsWith('manual-')
                      ? 'No phone recorded'
                      : member.identifier}
                    {record ? ` • ${formatTimeShort(record.checked_in_at)}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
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
                      <span className="inline-flex items-center gap-1 rounded-full border border-brand-orange/25 bg-tint-orange px-2.5 py-1 text-xs font-semibold text-[#B85E00]">
                        <ShieldCheck className="h-3.5 w-3.5 text-brand-orange" />
                        Manual
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-brand-blue/20 bg-tint-blue px-2.5 py-1 text-xs font-semibold text-brand-blue">
                        <MapPin className="h-3.5 w-3.5" />
                        GPS
                      </span>
                    )
                  ) : targetSession ? (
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

                  <button
                    type="button"
                    disabled={isDeletingMember}
                    onClick={() => void handleDeleteMember(member)}
                    title={`Delete ${member.full_name}`}
                    className="inline-flex items-center justify-center rounded-lg border border-transparent p-1.5 text-ink-muted hover:border-status-error/30 hover:bg-status-error/5 hover:text-status-error transition-all disabled:opacity-60"
                  >
                    {isDeletingMember ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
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
