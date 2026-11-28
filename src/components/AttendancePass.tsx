import { CheckCircle2, MapPin, ShieldCheck } from 'lucide-react'
import { formatMemberLevel, type AttendancePassData } from '../types/database'

interface AttendancePassProps {
  pass: AttendancePassData
  onSwitchAccount?: () => void
}

function formatSessionDate(dateStr: string): string {
  const parsed = new Date(`${dateStr}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return dateStr
  return parsed.toLocaleDateString('en-NG', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function formatCheckInTime(isoString: string): string {
  const parsed = new Date(isoString)
  if (Number.isNaN(parsed.getTime())) return isoString
  return parsed.toLocaleTimeString('en-NG', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })
}

export function AttendancePass({ pass, onSwitchAccount }: AttendancePassProps) {
  const isOpen = pass.level === 'Varsity'

  return (
    <section aria-label="Digital Attendance Pass" className="space-y-4">
      <div className="overflow-hidden rounded-2xl border border-hairline bg-surface">
        {/* Dual-tone Brand Top Accent Strip (Blue + subtle UILDC Orange) */}
        <div className="flex h-1.5 w-full" aria-hidden="true">
          <div className="w-3/4 bg-brand-blue" />
          <div className="w-1/4 bg-brand-orange" />
        </div>

        {/* Top Confirmation Banner */}
        <div className="flex items-center justify-between border-b border-hairline px-5 py-4">
          <div className="flex items-center gap-2.5">
            <CheckCircle2
              className="h-6 w-6 text-status-success shrink-0"
              strokeWidth={2.25}
            />
            <div>
              <h1 className="text-base font-semibold text-ink leading-tight">
                Checked In
              </h1>
              <p className="text-xs text-ink-muted">
                Digital Attendance Pass
              </p>
            </div>
          </div>

          <span
            className={[
              'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
              isOpen
                ? 'border-brand-orange/30 bg-tint-orange text-[#B85E00]'
                : 'border-brand-blue/20 bg-tint-blue text-brand-blue',
            ].join(' ')}
          >
            {formatMemberLevel(pass.level)}
          </span>
        </div>

        {/* Pass Body */}
        <div className="space-y-5 px-5 py-5">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Member
            </p>
            <p className="mt-1 text-xl font-semibold tracking-tight text-ink">
              {pass.full_name}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 border-t border-hairline pt-4">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                Session
              </p>
              <p className="mt-1 text-sm font-semibold text-ink">
                {pass.session_type}
              </p>
            </div>

            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                Check-In Time
              </p>
              <p className="mt-1 text-sm font-semibold text-ink tabular-nums">
                {formatCheckInTime(pass.checked_in_at)}
              </p>
            </div>

            <div className="col-span-2">
              <p className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                Date
              </p>
              <p className="mt-1 text-sm font-medium text-ink tabular-nums">
                {formatSessionDate(pass.session_date)}
              </p>
            </div>
          </div>
        </div>

        {/* Footer Verification Strip */}
        <div className="flex items-center justify-between border-t border-brand-orange/15 bg-tint-orange/60 px-5 py-3 text-xs text-ink-muted">
          {pass.is_manual_override ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-[#B85E00]">
              <ShieldCheck className="h-3.5 w-3.5 text-brand-orange" />
              Verified by Executive Override
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-brand-blue">
              <MapPin className="h-3.5 w-3.5" />
              {typeof pass.distance_meters === 'number' ? (
                <span className="tabular-nums">
                  GPS Verified ({Math.round(pass.distance_meters)}m from venue)
                </span>
              ) : (
                'GPS Verified at Venue'
              )}
            </span>
          )}
          <span className="font-semibold text-[#B85E00]">UILDC</span>
        </div>
      </div>

      {onSwitchAccount && (
        <div className="text-center">
          <button
            type="button"
            onClick={onSwitchAccount}
            className="text-xs font-medium text-ink-muted underline-offset-4 hover:text-ink hover:underline"
          >
            Not {pass.full_name.split(' ')[0]}? Switch account
          </button>
        </div>
      )}
    </section>
  )
}

