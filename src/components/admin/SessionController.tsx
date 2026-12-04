import { useState } from 'react'
import {
  AlertCircle,
  Crosshair,
  Loader2,
  MapPin,
  Maximize2,
  Play,
  Square,
  Users,
  X,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { getCurrentLocation } from '../../lib/location'
import { supabase } from '../../lib/supabase'
import type { SessionType, TrainingSession } from '../../types/database'

interface SessionControllerProps {
  activeSession: TrainingSession | null
  checkedInCount: number
  startedByName: string
  onSessionChanged: () => void
}

const RADIUS_OPTIONS = [
  { value: 100, label: '100m (Strict)' },
  { value: 150, label: '150m (Indoor Hall)' },
  { value: 200, label: '200m (Large Venue)' },
] as const

function getDefaultSessionType(): SessionType {
  const day = new Date().getDay()
  if (day === 5) return 'Friday PS'
  if (day === 6) return 'Saturday Spar'
  return 'Wednesday Theory'
}

function generateFourDigitPin(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    return String(1000 + (buf[0] % 9000))
  }
  return String(Math.floor(1000 + Math.random() * 9000))
}

function formatStartTime(isoString: string): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-NG', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

export function SessionController({
  activeSession,
  checkedInCount,
  startedByName,
  onSessionChanged,
}: SessionControllerProps) {
  const [sessionType, setSessionType] = useState<SessionType>(getDefaultSessionType)
  const [radiusMeters, setRadiusMeters] = useState<number>(150)
  const [starting, setStarting] = useState(false)
  const [reanchoring, setReanchoring] = useState(false)
  const [closing, setClosing] = useState(false)
  const [liveAccuracy, setLiveAccuracy] = useState<number | null>(null)
  const [anchorNotice, setAnchorNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showProjection, setShowProjection] = useState(false)

  const handleStartSession = async () => {
    setError(null)
    setAnchorNotice(null)
    setLiveAccuracy(null)
    setStarting(true)
    try {
      const coords = await getCurrentLocation({
        targetAccuracy: 20,
        maxWaitMs: 7000,
        onReading: (reading) => {
          setLiveAccuracy(Math.round(reading.accuracy))
        },
      })
      const pinCode = generateFourDigitPin()

      const { error: insertError } = await supabase.from('sessions').insert({
        session_type: sessionType,
        pin_code: pinCode,
        venue_lat: coords.lat,
        venue_lng: coords.lng,
        radius_meters: radiusMeters,
        is_active: true,
      })

      if (insertError) {
        if (insertError.code === '23505') {
          setError(
            'Another executive just started an active session. Syncing live session…',
          )
          onSessionChanged()
          return
        }
        setError(insertError.message)
        return
      }

      const acc = Math.round(coords.accuracy)
      setAnchorNotice(
        acc > 50
          ? `Venue anchored with ±${acc}m indoor accuracy. If members see distance errors, step near a door/window and tap Re-anchor GPS.`
          : `Venue GPS anchored cleanly (±${acc}m accuracy).`,
      )
      onSessionChanged()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not start session. Ensure location permission is enabled.',
      )
    } finally {
      setStarting(false)
      setLiveAccuracy(null)
    }
  }

  const handleReanchorGps = async () => {
    if (!activeSession) return
    setError(null)
    setAnchorNotice(null)
    setLiveAccuracy(null)
    setReanchoring(true)
    try {
      const coords = await getCurrentLocation({
        targetAccuracy: 18,
        maxWaitMs: 7000,
        onReading: (reading) => {
          setLiveAccuracy(Math.round(reading.accuracy))
        },
      })

      const { error: updateError } = await supabase
        .from('sessions')
        .update({
          venue_lat: coords.lat,
          venue_lng: coords.lng,
        })
        .eq('id', activeSession.id)

      if (updateError) {
        setError(updateError.message)
        return
      }

      const acc = Math.round(coords.accuracy)
      setAnchorNotice(`Venue GPS updated (±${acc}m accuracy).`)
      onSessionChanged()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not update venue GPS. Check browser location permissions.',
      )
    } finally {
      setReanchoring(false)
      setLiveAccuracy(null)
    }
  }

  const handleCloseSession = async () => {
    if (!activeSession) return
    setError(null)
    setAnchorNotice(null)
    setClosing(true)
    try {
      const { error: updateError } = await supabase
        .from('sessions')
        .update({ is_active: false })
        .eq('id', activeSession.id)

      if (updateError) {
        setError(updateError.message)
        return
      }

      setShowProjection(false)
      onSessionChanged()
    } catch {
      setError('Failed to close session. Please try again.')
    } finally {
      setClosing(false)
    }
  }

  const checkInUrl =
    typeof window !== 'undefined' ? window.location.origin : ''

  return (
    <>
      <section
        className={[
          'rounded-2xl border border-hairline bg-surface p-5 sm:p-6',
          activeSession ? 'border-t-4 border-t-brand-orange' : '',
        ].join(' ')}
      >
        {!activeSession ? (
          <div className="space-y-5">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-ink">
                  Start Training Session
                </h2>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted">
                  <MapPin className="h-3.5 w-3.5 text-brand-blue shrink-0" />
                  <span className="tabular-nums">
                    {radiusMeters}m GPS fence anchored to your current phone
                    location
                  </span>
                </p>
              </div>
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-hairline bg-canvas px-2.5 py-1 text-xs font-medium text-ink-muted">
                <span className="h-2 w-2 rounded-full bg-[#C7C7CC]" />
                No Active Session
              </span>
            </div>

            <div className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div
                  role="radiogroup"
                  aria-label="Training session type"
                  className="grid flex-1 grid-cols-1 gap-1 rounded-xl border border-hairline bg-canvas p-1 sm:grid-cols-3"
                >
                  {(
                    ['Wednesday Theory', 'Friday PS', 'Saturday Spar'] as const
                  ).map((type) => {
                      const selected = sessionType === type
                      return (
                        <button
                          key={type}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={starting}
                          onClick={() => setSessionType(type)}
                          className={[
                            'rounded-lg px-3 py-2.5 text-sm font-semibold transition-all active:scale-[0.98]',
                            selected
                              ? 'bg-tint-blue text-brand-blue border border-brand-blue/25'
                              : 'text-ink-muted hover:text-ink border border-transparent',
                          ].join(' ')}
                        >
                          {type}
                        </button>
                      )
                    },
                  )}
                </div>

                <button
                  type="button"
                  disabled={starting}
                  onClick={() => void handleStartSession()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-blue px-5 py-3 text-sm font-semibold text-white transition-all hover:bg-brand-blue-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  {starting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span className="tabular-nums">
                        {liveAccuracy !== null
                          ? `Locking GPS (±${liveAccuracy}m)…`
                          : 'Locking Venue GPS…'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-current" />
                      <span>Start Session</span>
                    </>
                  )}
                </button>
              </div>

              {/* Venue Radius Selector */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  Fence Radius:
                </span>
                <div
                  role="radiogroup"
                  aria-label="Venue GPS fence radius"
                  className="inline-flex flex-wrap gap-1.5"
                >
                  {RADIUS_OPTIONS.map((opt) => {
                    const selected = radiusMeters === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={starting}
                        onClick={() => setRadiusMeters(opt.value)}
                        className={[
                          'rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums transition-all',
                          selected
                            ? 'border-brand-blue/30 bg-tint-blue text-brand-blue'
                            : 'border-hairline bg-canvas text-ink-muted hover:text-ink',
                        ].join(' ')}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-status-error/25 bg-status-error/5 px-4 py-3 text-sm font-medium text-status-error"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F5820D]/25 bg-tint-orange px-2.5 py-0.5 text-xs font-semibold text-[#B85E00]">
                    <span className="h-2 w-2 rounded-full bg-brand-orange animate-live-dot" />
                    Live Session
                  </span>
                  <h2 className="text-lg font-semibold tracking-tight text-ink">
                    {activeSession.session_type}
                  </h2>
                </div>
                <p className="text-xs text-ink-muted tabular-nums">
                  Started by {startedByName} •{' '}
                  {formatStartTime(activeSession.created_at)} •{' '}
                  {activeSession.radius_meters}m GPS fence
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={reanchoring}
                  onClick={() => void handleReanchorGps()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-canvas active:scale-[0.98] transition-all disabled:opacity-60"
                >
                  {reanchoring ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-blue" />
                      <span className="tabular-nums">
                        {liveAccuracy !== null
                          ? `Locking (±${liveAccuracy}m)…`
                          : 'Locking GPS…'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Crosshair className="h-3.5 w-3.5 text-brand-blue" />
                      <span>Re-anchor GPS</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowProjection(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-canvas active:scale-[0.98] transition-all"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-brand-blue" />
                  Project QR / PIN
                </button>
                <button
                  type="button"
                  disabled={closing}
                  onClick={() => void handleCloseSession()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-status-error/30 bg-status-error/5 px-3 py-2 text-xs font-semibold text-status-error hover:bg-status-error/10 active:scale-[0.98] transition-all disabled:opacity-60"
                >
                  {closing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Square className="h-3.5 w-3.5 fill-current" />
                  )}
                  Close Session
                </button>
              </div>
            </div>

            {anchorNotice && (
              <div className="flex items-center gap-2 rounded-xl border border-brand-blue/20 bg-tint-blue px-3.5 py-2.5 text-xs font-medium text-brand-blue">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span>{anchorNotice}</span>
              </div>
            )}

            {/* Massive Lecture-Hall PIN + Live Headcount */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-brand-orange/25 bg-tint-orange/65 px-5 py-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B85E00]">
                  4-Digit Session PIN
                </p>
                <p className="mt-1 text-5xl font-bold tracking-[0.18em] text-ink tabular-nums sm:text-6xl">
                  {activeSession.pin_code}
                </p>
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-hairline bg-canvas px-5 py-4">
                <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  Live Attendance
                </p>
                <div className="mt-2 flex items-baseline gap-2.5">
                  <span className="text-4xl font-bold tracking-tight text-ink tabular-nums sm:text-5xl">
                    {checkedInCount}
                  </span>
                  <span className="inline-flex items-center gap-1 text-sm font-medium text-ink-muted">
                    <Users className="h-4 w-4 text-brand-blue" />
                    checked in
                  </span>
                </div>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-status-error/25 bg-status-error/5 px-4 py-3 text-sm font-medium text-status-error"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Full-Screen QR / PIN Lecture-Hall Projection Modal */}
      {showProjection && activeSession && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Session PIN and QR Projection"
          className="fixed inset-0 z-50 flex items-center justify-center bg-canvas p-6"
        >
          <button
            type="button"
            onClick={() => setShowProjection(false)}
            aria-label="Close projection view"
            className="fixed right-6 top-6 inline-flex items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3.5 py-2 text-sm font-semibold text-ink hover:bg-canvas active:scale-[0.98]"
          >
            <X className="h-4 w-4" />
            Close
          </button>

          <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-8 rounded-3xl border border-hairline bg-surface p-8 text-center sm:p-12">
            <div className="flex items-center gap-3">
              <img
                src="/LOGO.png"
                alt="UILDC"
                className="h-11 w-11 rounded-xl border border-hairline object-contain p-1"
              />
              <div className="text-left">
                <p className="text-sm font-semibold text-ink">
                  University of Ilorin Debate Community
                </p>
                <p className="text-xs font-medium text-brand-orange">
                  {activeSession.session_type} • Live Check-In
                </p>
              </div>
            </div>

            <div className="grid w-full items-center gap-8 sm:grid-cols-2">
              <div className="flex flex-col items-center justify-center rounded-2xl border border-hairline bg-white p-6">
                <QRCodeSVG
                  value={checkInUrl}
                  size={220}
                  bgColor="#FFFFFF"
                  fgColor="#1D1D1F"
                  level="M"
                />
                <p className="mt-3 text-xs font-medium text-ink-muted">
                  Scan to open check-in page
                </p>
              </div>

              <div className="flex flex-col items-center justify-center space-y-3">
                <p className="text-xs font-semibold uppercase tracking-widest text-ink-muted">
                  Session PIN
                </p>
                <p className="text-7xl font-bold tracking-[0.2em] text-ink tabular-nums sm:text-8xl">
                  {activeSession.pin_code}
                </p>
                <p className="text-sm font-semibold text-brand-blue tabular-nums">
                  {checkedInCount} checked in
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
