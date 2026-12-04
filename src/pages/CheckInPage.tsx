import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CalendarClock,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
} from 'lucide-react'
import { AttendancePass } from '../components/AttendancePass'
import { BrandHeader } from '../components/BrandHeader'
import { PinInput } from '../components/PinInput'
import { RegistrationForm } from '../components/RegistrationForm'
import { getPersistentDeviceId } from '../lib/device'
import {
  detectMobilePlatform,
  getCurrentLocation,
  getLocationPermissionState,
  isInAppBrowser,
  LocationError,
  startLocationRefinement,
  type GeoCoordinates,
} from '../lib/location'
import {
  clearStoredMemberProfile,
  getStoredAttendancePass,
  getStoredMemberProfile,
  setStoredAttendancePass,
  setStoredMemberProfile,
} from '../lib/storage'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import {
  formatMemberLevel,
  type ActiveSessionStatus,
  type AttendancePassData,
  type CheckInRpcResult,
  type MemberActiveAttendanceResult,
  type MemberLevel,
  type MemberProfile,
} from '../types/database'

type GpsState =
  | { status: 'checking' }
  | { status: 'needs_prompt' }
  | { status: 'loading' }
  | { status: 'ready'; coords: GeoCoordinates; refining?: boolean }
  | { status: 'denied'; message: string }
  | { status: 'error'; message: string }

export function CheckInPage() {
  const [profile, setProfile] = useState<MemberProfile | null>(() =>
    getStoredMemberProfile(),
  )
  const [activeSession, setActiveSession] = useState<ActiveSessionStatus | null>(
    null,
  )
  const [sessionLoading, setSessionLoading] = useState(isSupabaseConfigured)
  const [pass, setPass] = useState<AttendancePassData | null>(null)
  const [pin, setPin] = useState('')
  const [gps, setGps] = useState<GpsState>({ status: 'checking' })
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const submittingRef = useRef(false)
  const stopRefineRef = useRef<(() => void) | null>(null)
  const platform = detectMobilePlatform()
  const inAppBrowser = isInAppBrowser()

  const stopBackgroundRefinement = useCallback(() => {
    if (stopRefineRef.current) {
      stopRefineRef.current()
      stopRefineRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      stopBackgroundRefinement()
    }
  }, [stopBackgroundRefinement])

  const beginRefiningLocation = useCallback(() => {
    stopBackgroundRefinement()
    setGps({ status: 'loading' })

    stopRefineRef.current = startLocationRefinement(
      (coords) => {
        setGps({
          status: 'ready',
          coords,
          refining: coords.accuracy > 18,
        })
      },
      (err) => {
        if (err.code === 'PERMISSION_DENIED') {
          setGps({ status: 'denied', message: err.message })
        } else {
          setGps({ status: 'error', message: err.message })
        }
      },
      18,
    )
  }, [stopBackgroundRefinement])

  const queryActiveSession = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_active_session_status')
    if (error) return null
    const row = (Array.isArray(data) ? data[0] : data) as
      | ActiveSessionStatus
      | undefined
    return row && row.is_active ? row : null
  }, [])

  const fetchActiveSession = useCallback(async () => {
    if (!isSupabaseConfigured) return null
    setSessionLoading(true)
    try {
      const resolved = await queryActiveSession()
      setActiveSession(resolved)
      return resolved
    } catch {
      setActiveSession(null)
      return null
    } finally {
      setSessionLoading(false)
    }
  }, [queryActiveSession])

  const acquireFreshBestGps = useCallback(async (): Promise<GeoCoordinates | null> => {
    stopBackgroundRefinement()
    setGps({ status: 'loading' })
    try {
      const coords = await getCurrentLocation({
        targetAccuracy: 20,
        maxWaitMs: 6000,
        onReading: (reading) => {
          setGps({
            status: 'ready',
            coords: reading,
            refining: reading.accuracy > 20,
          })
        },
      })
      setGps({ status: 'ready', coords, refining: false })
      return coords
    } catch (err) {
      if (err instanceof LocationError && err.code === 'PERMISSION_DENIED') {
        setGps({ status: 'denied', message: err.message })
      } else {
        const message =
          err instanceof Error
            ? err.message
            : 'Could not read your location. Please try again.'
        setGps({ status: 'error', message })
      }
      return null
    }
  }, [stopBackgroundRefinement])

  // Sync persistent device_id (localStorage + Cookie + IndexedDB) with server binding:
  // - Restores the bound owner even if localStorage was cleared.
  // - Automatically unlocks the browser if an executive clicked "Reset Device".
  useEffect(() => {
    if (!isSupabaseConfigured) return
    let cancelled = false

    const syncDeviceBinding = async () => {
      try {
        const deviceId = await getPersistentDeviceId()
        if (cancelled) return

        const { data, error } = await supabase.rpc('get_device_bound_member', {
          p_device_id: deviceId,
        })
        if (cancelled || error) return

        const row = (Array.isArray(data) ? data[0] : data) as
          | {
              id: string
              full_name: string
              identifier: string
              level: MemberLevel
            }
          | undefined

        if (row && row.id) {
          const boundProfile: MemberProfile = {
            id: row.id,
            full_name: row.full_name,
            identifier: row.identifier,
            level: row.level,
          }
          setStoredMemberProfile(boundProfile)
          setProfile(boundProfile)
        } else {
          // Device is unbound (either brand new or reset by an executive)
          clearStoredMemberProfile()
          setProfile(null)
          setPass(null)
        }
      } catch {
        // Ignore transient network errors; keep cached profile
      }
    }

    void syncDeviceBinding()
    return () => {
      cancelled = true
    }
  }, [])

  // Initial load & refresh when tab becomes visible
  useEffect(() => {
    if (!isSupabaseConfigured) return
    let cancelled = false

    const syncSession = async () => {
      try {
        const resolved = await queryActiveSession()
        if (cancelled) return
        setActiveSession(resolved)
      } catch {
        if (cancelled) return
        setActiveSession(null)
      } finally {
        if (!cancelled) setSessionLoading(false)
      }
    }

    void syncSession()

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncSession()
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [queryActiveSession])

  // Derive active pass from state or localStorage for the current active session
  const activePass: AttendancePassData | null =
    profile && activeSession
      ? (pass &&
        pass.session_id === activeSession.session_id &&
        pass.member_id === profile.id
          ? pass
          : getStoredAttendancePass(activeSession.session_id, profile.id))
      : null

  // Sync with server in case an executive manually marked this member present
  useEffect(() => {
    if (!profile || !activeSession || activePass) return

    let cancelled = false
    const checkServerAttendance = async () => {
      const { data, error } = await supabase.rpc(
        'get_member_active_attendance',
        {
          p_member_id: profile.id,
        },
      )
      if (cancelled || error) return
      const row = (Array.isArray(data) ? data[0] : data) as
        | MemberActiveAttendanceResult
        | undefined
      if (row && row.session_id === activeSession.session_id) {
        const syncedPass: AttendancePassData = {
          session_id: row.session_id,
          member_id: profile.id,
          full_name: profile.full_name,
          level: profile.level,
          session_type: row.session_type,
          session_date: row.session_date,
          checked_in_at: row.checked_in_at,
          is_manual_override: row.is_manual_override,
        }
        setStoredAttendancePass(syncedPass)
        setPass(syncedPass)
      }
    }

    void checkServerAttendance()
    return () => {
      cancelled = true
    }
  }, [profile, activeSession, activePass])

  // Check geolocation permission first:
  // - If already granted, start continuous background GPS refinement immediately.
  // - If not yet granted ('prompt'/'unknown'), wait for a user tap (avoids iOS Safari auto-blocks).
  // - If denied, show clear iPhone / Android instructions immediately.
  useEffect(() => {
    if (!profile || !activeSession || activePass || gps.status !== 'checking') {
      return
    }

    let cancelled = false

    const initLocation = async () => {
      const perm = await getLocationPermissionState()
      if (cancelled) return

      if (perm === 'granted') {
        stopBackgroundRefinement()
        stopRefineRef.current = startLocationRefinement(
          (coords) => {
            if (!cancelled) {
              setGps({
                status: 'ready',
                coords,
                refining: coords.accuracy > 18,
              })
            }
          },
          (err) => {
            if (cancelled) return
            if (err.code === 'PERMISSION_DENIED') {
              setGps({ status: 'denied', message: err.message })
            } else {
              setGps({ status: 'error', message: err.message })
            }
          },
          18,
        )
      } else if (perm === 'denied') {
        setGps({
          status: 'denied',
          message: 'Location access is blocked for this browser.',
        })
      } else {
        setGps({ status: 'needs_prompt' })
      }
    }

    void initLocation()

    return () => {
      cancelled = true
    }
  }, [profile, activeSession, activePass, gps.status, stopBackgroundRefinement])

  const submitCheckIn = useCallback(
    async (pinValue: string) => {
      if (!profile || !activeSession) return
      if (submittingRef.current) return
      if (pinValue.length !== 4) {
        setSubmitError('Enter the 4-digit session PIN.')
        return
      }

      submittingRef.current = true
      setSubmitting(true)
      setSubmitError(null)

      try {
        let coords: GeoCoordinates | null =
          gps.status === 'ready' ? gps.coords : null

        // If no fix yet or fix is still coarse (> 40m), do a brief high-accuracy lock
        if (!coords || coords.accuracy > 40) {
          const improved = await acquireFreshBestGps()
          if (improved) {
            coords =
              !coords || improved.accuracy <= coords.accuracy
                ? improved
                : coords
          }
        }
        if (!coords) {
          return
        }

        const deviceId = await getPersistentDeviceId()

        let { data, error } = await supabase.rpc('check_in_member', {
          p_member_id: profile.id,
          p_pin: pinValue,
          p_lat: coords.lat,
          p_lng: coords.lng,
          p_device_id: deviceId,
          p_accuracy: coords.accuracy,
        })

        // Backwards-compatible fallback if DB hasn't been updated to 6-arg RPC yet
        if (error && error.code === 'PGRST202') {
          const fallback = await supabase.rpc('check_in_member', {
            p_member_id: profile.id,
            p_pin: pinValue,
            p_lat: coords.lat,
            p_lng: coords.lng,
            p_device_id: deviceId,
          })
          data = fallback.data
          error = fallback.error
        }

        if (error) {
          setSubmitError(error.message)
          return
        }

        const result = (Array.isArray(data) ? data[0] : data) as
          | CheckInRpcResult
          | undefined

        if (!result || !result.success) {
          setSubmitError('Check-in could not be completed. Please try again.')
          return
        }

        stopBackgroundRefinement()

        const newPass: AttendancePassData = {
          session_id: result.session_id || activeSession.session_id,
          member_id: profile.id,
          full_name: profile.full_name,
          level: profile.level,
          session_type: result.session_type,
          session_date: result.session_date,
          checked_in_at: result.checked_in_at,
          distance_meters: result.distance_meters,
          is_manual_override: false,
        }

        setStoredAttendancePass(newPass)
        setPass(newPass)
        setPin('')
      } catch {
        setSubmitError('Network error. Check your connection and try again.')
      } finally {
        submittingRef.current = false
        setSubmitting(false)
      }
    },
    [profile, activeSession, gps, acquireFreshBestGps, stopBackgroundRefinement],
  )

  const handleProfileSaved = (saved: MemberProfile) => {
    setStoredMemberProfile(saved)
    setProfile(saved)
    setSubmitError(null)
    setPin('')
    setGps({ status: 'checking' })
  }

  const firstName = profile?.full_name.trim().split(/\s+/)[0] ?? ''

  return (
    <div className="min-h-screen bg-canvas pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto max-w-md px-4 pb-12">
        <BrandHeader activeSession={activeSession} loading={sessionLoading} />

        {inAppBrowser && (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-[#F5820D]/25 bg-tint-orange px-3.5 py-2.5 text-xs text-[#9A4E00]">
            <ExternalLink className="h-3.5 w-3.5 shrink-0 mt-0.5 text-brand-orange" />
            <span>
              For reliable GPS check-in, tap the menu (<strong>⋯</strong>) and
              choose{' '}
              <strong>
                Open in {platform === 'ios' ? 'Safari' : 'Chrome'}
              </strong>
              .
            </span>
          </div>
        )}

        {!isSupabaseConfigured ? (
          <div className="mt-4 rounded-2xl border border-hairline bg-surface p-5 space-y-2">
            <h1 className="text-base font-semibold text-ink">
              Supabase Not Configured
            </h1>
            <p className="text-sm text-ink-muted">
              Copy <code className="text-ink">.env.example</code> to{' '}
              <code className="text-ink">.env.local</code>, add your{' '}
              <code className="text-ink">VITE_SUPABASE_URL</code> and{' '}
              <code className="text-ink">VITE_SUPABASE_ANON_KEY</code>, and run{' '}
              <code className="text-ink">supabase/schema.sql</code> in the
              Supabase SQL Editor.
            </p>
          </div>
        ) : !profile ? (
          <div className="mt-4">
            <RegistrationForm onSuccess={handleProfileSaved} />
          </div>
        ) : activePass ? (
          <div className="mt-4">
            <AttendancePass pass={activePass} />
          </div>
        ) : (
          <main className="mt-4 space-y-5">
            {/* Quiet Greeting */}
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-ink">
                Welcome back, {firstName}
              </h1>
              <p className="mt-0.5 text-sm text-ink-muted">
                {activeSession
                  ? `Enter the 4-digit PIN for ${activeSession.session_type}.`
                  : 'Training check-in is currently closed.'}
              </p>
            </div>

            {/* Check-In Card */}
            <div
              className={[
                'rounded-2xl border border-hairline bg-surface p-5 space-y-5',
                activeSession ? 'border-t-[3px] border-t-brand-orange' : '',
              ].join(' ')}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                    Session PIN
                  </span>
                  <span
                    className={[
                      'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                      profile.level === 'Varsity'
                        ? 'border-brand-orange/30 bg-tint-orange text-[#B85E00]'
                        : 'border-brand-blue/20 bg-tint-blue text-brand-blue',
                    ].join(' ')}
                  >
                    {formatMemberLevel(profile.level)}
                  </span>
                </div>

                <PinInput
                  value={pin}
                  onChange={(nextPin) => {
                    setPin(nextPin)
                    if (submitError) setSubmitError(null)
                  }}
                  onComplete={(completedPin) => {
                    if (
                      activeSession &&
                      gps.status === 'ready' &&
                      gps.coords.accuracy <= 40
                    ) {
                      void submitCheckIn(completedPin)
                    }
                  }}
                  disabled={!activeSession || submitting}
                  hasError={Boolean(submitError)}
                />
              </div>

              {/* Inline GPS Status Bar */}
              {activeSession ? (
                <div className="space-y-3">
                  {gps.status === 'checking' || gps.status === 'loading' ? (
                    <div className="flex items-center gap-2 rounded-xl border border-hairline bg-canvas px-3.5 py-2.5 text-xs font-medium text-ink-muted">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-blue shrink-0" />
                      <span>Locking high-accuracy venue GPS…</span>
                    </div>
                  ) : gps.status === 'needs_prompt' ? (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-blue/20 bg-tint-blue px-3.5 py-2.5 text-xs">
                      <span className="inline-flex items-center gap-2 font-medium text-brand-blue min-w-0">
                        <Navigation className="h-3.5 w-3.5 shrink-0" />
                        <span>Tap to allow venue GPS check</span>
                      </span>
                      <button
                        type="button"
                        onClick={beginRefiningLocation}
                        disabled={submitting}
                        className="shrink-0 rounded-lg bg-brand-blue px-2.5 py-1 text-xs font-semibold text-white hover:bg-brand-blue-hover active:scale-[0.98] transition-transform"
                      >
                        Allow GPS
                      </button>
                    </div>
                  ) : gps.status === 'ready' ? (
                    <div
                      className={[
                        'flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium',
                        gps.coords.accuracy > 50
                          ? 'border-[#F5820D]/30 bg-tint-orange text-[#9A4E00]'
                          : 'border-brand-blue/20 bg-tint-blue text-brand-blue',
                      ].join(' ')}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        {gps.refining ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate tabular-nums">
                          {gps.coords.accuracy > 50
                            ? `Refining weak GPS (±${Math.round(gps.coords.accuracy)}m)`
                            : `GPS locked (±${Math.round(gps.coords.accuracy)}m)`}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={beginRefiningLocation}
                        disabled={submitting}
                        className="shrink-0 text-[11px] font-semibold underline-offset-2 hover:underline"
                      >
                        Refresh
                      </button>
                    </div>
                  ) : gps.status === 'denied' ? (
                    <div className="rounded-xl border border-status-error/25 bg-status-error/5 px-3.5 py-3 text-xs text-status-error space-y-2.5">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                        <div className="space-y-1.5">
                          <p className="font-semibold">
                            Location access is blocked
                          </p>
                          {platform === 'ios' ? (
                            <ol className="list-decimal pl-4 space-y-1 text-[#8E1C16] leading-relaxed">
                              <li>
                                Tap the page icon in Safari&apos;s address bar →{' '}
                                <strong>Website Settings</strong> →{' '}
                                <strong>Location → Allow</strong>.
                              </li>
                              <li>
                                Open{' '}
                                <strong>
                                  iPhone Settings → Privacy &amp; Security →
                                  Location Services → Safari Websites
                                </strong>{' '}
                                → <strong>While Using</strong> (enable{' '}
                                <strong>Precise Location</strong>).
                              </li>
                            </ol>
                          ) : platform === 'android' ? (
                            <ol className="list-decimal pl-4 space-y-1 text-[#8E1C16] leading-relaxed">
                              <li>
                                Tap the settings/lock icon next to the address
                                bar → <strong>Permissions</strong> →{' '}
                                <strong>Location → Allow</strong>.
                              </li>
                              <li>
                                Make sure your phone&apos;s{' '}
                                <strong>Location (GPS)</strong> is turned on in
                                Quick Settings.
                              </li>
                            </ol>
                          ) : (
                            <p className="text-[#8E1C16] leading-relaxed">
                              Enable Location permission for this site in your
                              browser&apos;s address bar, or ask an executive
                              for a manual check-in.
                            </p>
                          )}
                          <p className="text-[#8E1C16]">
                            Still stuck? Ask an executive for a 1-click manual
                            check-in.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={beginRefiningLocation}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-surface border border-status-error/30 px-2.5 py-1.5 text-xs font-semibold text-status-error hover:bg-status-error/10 active:scale-[0.98] transition-transform"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Retry Location
                        </button>
                        <button
                          type="button"
                          onClick={() => window.location.reload()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-canvas active:scale-[0.98] transition-transform"
                        >
                          Reload Page
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-status-error/25 bg-status-error/5 px-3.5 py-3 text-xs text-status-error space-y-2">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                        <p className="leading-relaxed font-medium">
                          {gps.message}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={beginRefiningLocation}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-surface border border-status-error/30 px-2.5 py-1 text-xs font-semibold text-status-error hover:bg-status-error/10 active:scale-[0.98] transition-transform"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Retry Location
                      </button>
                    </div>
                  )}

                  {submitError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-status-error/25 bg-status-error/5 px-3.5 py-3 text-sm font-medium text-status-error"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting || pin.length !== 4}
                    onClick={() => void submitCheckIn(pin)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-blue px-4 py-3.5 text-[15px] font-semibold text-white transition-all hover:bg-brand-blue-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Verifying Check-In…</span>
                      </>
                    ) : (
                      <span>Check In</span>
                    )}
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-hairline bg-canvas px-4 py-4 text-center space-y-2.5">
                  <CalendarClock className="mx-auto h-5 w-5 text-ink-muted" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-ink">
                      No Active Training Session
                    </p>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      Check-in opens when an executive starts{' '}
                      <strong className="font-medium text-ink">
                        Wednesday Theory
                      </strong>
                      ,{' '}
                      <strong className="font-medium text-ink">
                        Friday PS
                      </strong>
                      , or{' '}
                      <strong className="font-medium text-ink">
                        Saturday Spar
                      </strong>
                      .
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void fetchActiveSession()}
                    disabled={sessionLoading}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas active:scale-[0.98] transition-transform"
                  >
                    <RefreshCw
                      className={[
                        'h-3.5 w-3.5',
                        sessionLoading ? 'animate-spin' : '',
                      ].join(' ')}
                    />
                    Refresh Status
                  </button>
                </div>
              )}
            </div>

            <p className="text-center text-xs text-ink-muted">
              This device is linked to your profile. Changed phones? Ask an
              executive to reset your device link.
            </p>
          </main>
        )}
      </div>
    </div>
  )
}
