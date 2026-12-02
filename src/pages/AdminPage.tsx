import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import {
  AlertCircle,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
} from 'lucide-react'
import { AnalyticsTable } from '../components/admin/AnalyticsTable'
import { LiveRoster } from '../components/admin/LiveRoster'
import { SessionController } from '../components/admin/SessionController'
import { SessionHistory } from '../components/admin/SessionHistory'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import type {
  AdminProfile,
  AttendanceRecord,
  Member,
  TrainingSession,
} from '../types/database'

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'object' && err !== null) {
    const e = err as {
      code?: string
      message?: string
      details?: string
      hint?: string
    }
    const parts = [
      e.code ? `[${e.code}]` : null,
      e.message,
      e.details,
      e.hint,
    ].filter(Boolean)
    if (parts.length > 0) return parts.join(' — ')
  }
  return 'Failed to load dashboard data. Please refresh.'
}

export function AdminPage() {
  const [authSession, setAuthSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured)

  // Login form state
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)

  // Dashboard data state
  const [admins, setAdmins] = useState<AdminProfile[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [sessions, setSessions] = useState<TrainingSession[]>([])
  const [allAttendance, setAllAttendance] = useState<AttendanceRecord[]>([])
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  )
  const [dataLoading, setDataLoading] = useState(false)
  const [dataError, setDataError] = useState<string | null>(null)

  useEffect(() => {
    if (!isSupabaseConfigured) {
      return
    }

    let mounted = true
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return
      setAuthSession(data.session)
      setAuthLoading(false)
    })

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setAuthSession(nextSession)
      },
    )

    return () => {
      mounted = false
      listener.subscription.unsubscribe()
    }
  }, [])

  const fetchAllTables = useCallback(async () => {
    const [adminsRes, membersRes, sessionsRes, attendanceRes] =
      await Promise.all([
        supabase.from('admins').select('*'),
        supabase
          .from('members')
          .select('*')
          .order('full_name', { ascending: true }),
        supabase
          .from('sessions')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('attendance')
          .select('*')
          .order('checked_in_at', { ascending: false }),
      ])

    if (adminsRes.error) throw adminsRes.error
    if (membersRes.error) throw membersRes.error
    if (sessionsRes.error) throw sessionsRes.error
    if (attendanceRes.error) throw attendanceRes.error

    return {
      admins: (adminsRes.data ?? []) as AdminProfile[],
      members: (membersRes.data ?? []) as Member[],
      sessions: (sessionsRes.data ?? []) as TrainingSession[],
      attendance: (attendanceRes.data ?? []) as AttendanceRecord[],
    }
  }, [])

  const loadDashboardData = useCallback(async () => {
    if (!authSession) return
    setDataLoading(true)
    setDataError(null)
    try {
      const result = await fetchAllTables()
      setAdmins(result.admins)
      setMembers(result.members)
      setSessions(result.sessions)
      setAllAttendance(result.attendance)
    } catch (err) {
      console.error('Admin dashboard load error:', err)
      setDataError(formatError(err))
    } finally {
      setDataLoading(false)
    }
  }, [authSession, fetchAllTables])

  useEffect(() => {
    if (!authSession) return
    let cancelled = false

    const syncData = async () => {
      try {
        const result = await fetchAllTables()
        if (cancelled) return
        setAdmins(result.admins)
        setMembers(result.members)
        setSessions(result.sessions)
        setAllAttendance(result.attendance)
        setDataError(null)
      } catch (err) {
        if (cancelled) return
        console.error('Admin dashboard sync error:', err)
        setDataError(formatError(err))
      }
    }

    void syncData()

    const channel = supabase
      .channel('uidc-admin-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sessions' },
        () => {
          void syncData()
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance' },
        () => {
          void syncData()
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'members' },
        () => {
          void syncData()
        },
      )
      .subscribe()

    return () => {
      cancelled = true
      void supabase.removeChannel(channel)
    }
  }, [authSession, fetchAllTables])

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault()
    setAuthError(null)
    if (!email.trim() || !password) {
      setAuthError('Enter your executive email and password.')
      return
    }

    setSigningIn(true)
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (error) {
        setAuthError(error.message)
      }
    } catch {
      setAuthError('Unable to sign in. Check your network and try again.')
    } finally {
      setSigningIn(false)
    }
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    setAdmins([])
    setMembers([])
    setSessions([])
    setAllAttendance([])
  }

  const adminNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const a of admins) {
      map.set(a.id, a.display_name)
    }
    return map
  }, [admins])

  const activeSession = useMemo(
    () => sessions.find((s) => s.is_active) ?? null,
    [sessions],
  )

  const effectiveSelectedSessionId = useMemo(() => {
    if (
      selectedSessionId &&
      sessions.some((s) => s.id === selectedSessionId)
    ) {
      return selectedSessionId
    }
    return activeSession?.id ?? sessions[0]?.id ?? null
  }, [selectedSessionId, sessions, activeSession])

  const activeAttendance = useMemo(() => {
    if (!activeSession) return []
    return allAttendance.filter((a) => a.session_id === activeSession.id)
  }, [allAttendance, activeSession])

  const currentAdminName = useMemo(() => {
    const userId = authSession?.user.id
    if (userId && adminNameById.has(userId)) {
      return adminNameById.get(userId)!
    }
    return authSession?.user.email?.split('@')[0] ?? 'Executive'
  }, [authSession, adminNameById])

  const startedByName = useMemo(() => {
    if (!activeSession?.created_by) return 'Executive'
    if (adminNameById.has(activeSession.created_by)) {
      return adminNameById.get(activeSession.created_by)!
    }
    if (activeSession.created_by === authSession?.user.id) {
      return currentAdminName
    }
    return 'Executive'
  }, [activeSession, adminNameById, authSession, currentAdminName])

  if (!isSupabaseConfigured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
        <div className="max-w-md rounded-2xl border border-hairline bg-surface p-6 space-y-2">
          <h1 className="text-base font-semibold text-ink">
            Supabase Not Configured
          </h1>
          <p className="text-sm text-ink-muted">
            Add <code className="text-ink">VITE_SUPABASE_URL</code> and{' '}
            <code className="text-ink">VITE_SUPABASE_ANON_KEY</code> to{' '}
            <code className="text-ink">.env.local</code> to access the Executive
            Dashboard.
          </p>
        </div>
      </div>
    )
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <Loader2 className="h-6 w-6 animate-spin text-brand-blue" />
      </div>
    )
  }

  // Executive Login Gate (No public sign-up)
  if (!authSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex flex-col items-center text-center space-y-3">
            <img
              src="/LOGO.png"
              alt="University of Ilorin Debate Community"
              className="h-12 w-12 rounded-xl border border-hairline bg-surface object-contain p-1"
            />
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-ink">
                Executive Sign In
              </h1>
              <p className="mt-1 text-xs text-ink-muted">
                University of Ilorin Debate Community
              </p>
            </div>
          </div>

          <form onSubmit={handleSignIn} className="space-y-4">
            <div className="overflow-hidden rounded-2xl border border-hairline bg-surface divide-y divide-hairline">
              <div className="px-4 py-3">
                <label
                  htmlFor="admin-email"
                  className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted"
                >
                  Executive Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  autoComplete="email"
                  placeholder="executive@uildc.org"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={signingIn}
                  className="mt-1 w-full bg-transparent text-[15px] text-ink placeholder:text-[#AEAEB2] outline-none"
                />
              </div>

              <div className="px-4 py-3">
                <label
                  htmlFor="admin-password"
                  className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted"
                >
                  Password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={signingIn}
                  className="mt-1 w-full bg-transparent text-[15px] text-ink placeholder:text-[#AEAEB2] outline-none"
                />
              </div>
            </div>

            {authError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-status-error/25 bg-status-error/5 px-3.5 py-2.5 text-xs font-medium text-status-error"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={signingIn}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-blue px-4 py-3 text-sm font-semibold text-white transition-all hover:bg-brand-blue-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {signingIn ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Signing In…</span>
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" />
                  <span>Sign In</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-canvas">
      {/* Top Executive Bar */}
      <header className="sticky top-0 z-20 border-b border-hairline bg-surface/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/LOGO.png"
              alt="UILDC"
              className="h-8 w-8 shrink-0 rounded-lg border border-hairline bg-surface object-contain p-0.5"
            />
            <div className="min-w-0 leading-tight">
              <h1 className="text-sm font-semibold tracking-tight text-ink truncate">
                UILDC Executive Dashboard
              </h1>
              <p className="text-[11px] font-medium text-ink-muted truncate">
                Signed in as {currentAdminName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadDashboardData()}
              disabled={dataLoading}
              aria-label="Refresh dashboard"
              className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas active:scale-[0.98] transition-all"
            >
              <RefreshCw
                className={[
                  'h-3.5 w-3.5',
                  dataLoading ? 'animate-spin text-brand-blue' : '',
                ].join(' ')}
              />
              <span className="hidden sm:inline">Sync</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-1.5 text-xs font-semibold text-ink-muted hover:text-ink hover:bg-canvas active:scale-[0.98] transition-all"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {dataError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-status-error/25 bg-status-error/5 px-4 py-3 text-sm font-medium text-status-error"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{dataError}</span>
          </div>
        )}

        <SessionController
          activeSession={activeSession}
          checkedInCount={activeAttendance.length}
          startedByName={startedByName}
          onSessionChanged={() => void loadDashboardData()}
        />

        <LiveRoster
          sessions={sessions}
          selectedSessionId={effectiveSelectedSessionId}
          onSelectSession={setSelectedSessionId}
          members={members}
          allAttendance={allAttendance}
          currentAdminId={authSession.user.id}
          onDataChanged={() => void loadDashboardData()}
        />

        <AnalyticsTable
          members={members}
          sessions={sessions}
          allAttendance={allAttendance}
        />

        <SessionHistory
          sessions={sessions}
          allAttendance={allAttendance}
          selectedSessionId={effectiveSelectedSessionId}
          onSelectSession={setSelectedSessionId}
          onSessionDeleted={() => void loadDashboardData()}
        />
      </main>
    </div>
  )
}
