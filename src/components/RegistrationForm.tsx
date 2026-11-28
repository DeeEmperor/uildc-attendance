import { useState, type FormEvent } from 'react'
import { Loader2, UserCheck, UserPlus } from 'lucide-react'
import { getPersistentDeviceId } from '../lib/device'
import { supabase } from '../lib/supabase'
import {
  formatMemberLevel,
  type MemberLevel,
  type MemberProfile,
} from '../types/database'

interface RegistrationFormProps {
  onSuccess: (profile: MemberProfile) => void
}

export function RegistrationForm({ onSuccess }: RegistrationFormProps) {
  const [mode, setMode] = useState<'register' | 'recover'>('register')
  const [fullName, setFullName] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [level, setLevel] = useState<MemberLevel>('Novice')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)

    const trimmedId = identifier.trim()
    const digitsOnly = trimmedId.replace(/\D/g, '')
    const trimmedName = fullName.trim()

    if (!trimmedId) {
      setError('Enter your phone number.')
      return
    }
    if (digitsOnly.length < 10 || digitsOnly.length > 15) {
      setError('Enter a valid phone number (e.g. 08012345678).')
      return
    }
    if (mode === 'register' && trimmedName.length < 2) {
      setError('Enter your full name.')
      return
    }

    setSubmitting(true)
    try {
      const deviceId = await getPersistentDeviceId()

      let { data, error: rpcError } = await supabase.rpc(
        'register_or_recover_member',
        {
          p_full_name: mode === 'register' ? trimmedName : null,
          p_identifier: trimmedId,
          p_level: mode === 'register' ? level : null,
          p_device_id: deviceId,
        },
      )

      // Backwards-compatible fallback if DB hasn't been updated to 4-arg RPC yet
      if (rpcError && rpcError.code === 'PGRST202') {
        const fallback = await supabase.rpc('register_or_recover_member', {
          p_full_name: mode === 'register' ? trimmedName : null,
          p_identifier: trimmedId,
          p_level: mode === 'register' ? level : null,
        })
        data = fallback.data
        rpcError = fallback.error
      }

      if (rpcError) {
        setError(rpcError.message)
        return
      }

      const row = Array.isArray(data) ? data[0] : data
      if (!row || !row.id) {
        setError('Unable to load your member profile. Please try again.')
        return
      }

      onSuccess({
        id: row.id,
        full_name: row.full_name,
        identifier: row.identifier,
        level: row.level as MemberLevel,
      })
    } catch {
      setError('Network error. Check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          {mode === 'register' ? 'Member Registration' : 'Recover Profile'}
        </h1>
        <p className="text-sm text-ink-muted">
          {mode === 'register'
            ? 'Set up your profile once for 3-second training check-ins.'
            : 'Enter the phone number you registered with.'}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* iOS-Style Grouped Input Card */}
        <div className="overflow-hidden rounded-2xl border border-hairline bg-surface divide-y divide-hairline">
          {mode === 'register' && (
            <div className="px-4 py-3">
              <label
                htmlFor="member-full-name"
                className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted"
              >
                Full Name
              </label>
              <input
                id="member-full-name"
                type="text"
                autoComplete="name"
                placeholder="e.g. Amina Yusuf"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={submitting}
                className="mt-1 w-full bg-transparent text-[15px] text-ink placeholder:text-[#AEAEB2] outline-none"
              />
            </div>
          )}

          <div className="px-4 py-3">
            <label
              htmlFor="member-identifier"
              className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted"
            >
              Phone Number
            </label>
            <input
              id="member-identifier"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="e.g. 08012345678"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              disabled={submitting}
              className="mt-1 w-full bg-transparent text-[15px] text-ink tabular-nums placeholder:text-[#AEAEB2] outline-none"
            />
          </div>

          {mode === 'register' && (
            <div className="px-4 py-3.5">
              <span className="block text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                Debate Level
              </span>
              <div
                role="radiogroup"
                aria-label="Debate level"
                className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-canvas p-1 border border-hairline"
              >
                {(['Novice', 'Varsity'] as const).map((option) => {
                  const selected = level === option
                  const isOpen = option === 'Varsity'
                  return (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={submitting}
                      onClick={() => setLevel(option)}
                      className={[
                        'rounded-lg py-2 text-sm font-semibold transition-all active:scale-[0.98]',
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
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-status-error/25 bg-status-error/5 px-4 py-3 text-sm font-medium text-status-error"
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-blue px-4 py-3.5 text-[15px] font-semibold text-white transition-all hover:bg-brand-blue-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{mode === 'register' ? 'Saving Profile…' : 'Recovering…'}</span>
            </>
          ) : mode === 'register' ? (
            <>
              <UserPlus className="h-4 w-4" />
              <span>Save & Continue</span>
            </>
          ) : (
            <>
              <UserCheck className="h-4 w-4" />
              <span>Recover Profile</span>
            </>
          )}
        </button>
      </form>

      <div className="text-center">
        {mode === 'register' ? (
          <button
            type="button"
            onClick={() => {
              setMode('recover')
              setError(null)
            }}
            className="text-sm font-medium text-brand-blue hover:underline underline-offset-4"
          >
            Already registered on another device? Recover profile
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMode('register')
              setError(null)
            }}
            className="text-sm font-medium text-brand-blue hover:underline underline-offset-4"
          >
            New member? Register here
          </button>
        )}
      </div>
    </section>
  )
}

