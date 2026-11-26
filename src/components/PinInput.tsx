import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react'

interface PinInputProps {
  value: string
  onChange: (pin: string) => void
  onComplete?: (pin: string) => void
  disabled?: boolean
  hasError?: boolean
}

export function PinInput({
  value,
  onChange,
  onComplete,
  disabled = false,
  hasError = false,
}: PinInputProps) {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([])
  const digits = Array.from({ length: 4 }, (_, index) => value[index] ?? '')

  const focusBox = (index: number) => {
    const target = inputsRef.current[index]
    if (target) {
      target.focus()
      target.select()
    }
  }

  const updateDigit = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '')
    if (!cleaned) {
      const next = digits.slice()
      next[index] = ''
      onChange(next.join(''))
      return
    }

    // Handle multi-digit paste or fast autofill into a single input
    if (cleaned.length > 1) {
      const pasted = cleaned.slice(0, 4)
      onChange(pasted)
      const focusIdx = Math.min(pasted.length, 3)
      focusBox(focusIdx)
      if (pasted.length === 4 && onComplete) {
        onComplete(pasted)
      }
      return
    }

    const next = digits.slice()
    next[index] = cleaned
    const joined = next.join('')
    onChange(joined)

    if (index < 3) {
      focusBox(index + 1)
    }
    if (joined.length === 4 && !next.includes('') && onComplete) {
      onComplete(joined)
    }
  }

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        const next = digits.slice()
        next[index] = ''
        onChange(next.join(''))
      } else if (index > 0) {
        const next = digits.slice()
        next[index - 1] = ''
        onChange(next.join(''))
        focusBox(index - 1)
      }
      e.preventDefault()
    } else if (e.key === 'ArrowLeft' && index > 0) {
      focusBox(index - 1)
      e.preventDefault()
    } else if (e.key === 'ArrowRight' && index < 3) {
      focusBox(index + 1)
      e.preventDefault()
    }
  }

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault()
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4)
    if (!pasted) return
    onChange(pasted)
    focusBox(Math.min(pasted.length, 3))
    if (pasted.length === 4 && onComplete) {
      onComplete(pasted)
    }
  }

  return (
    <div
      className="grid grid-cols-4 gap-3"
      role="group"
      aria-label="4-digit session PIN"
    >
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            inputsRef.current[index] = el
          }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          maxLength={4}
          disabled={disabled}
          value={digit}
          aria-label={`PIN digit ${index + 1}`}
          onChange={(e) => updateDigit(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={handlePaste}
          className={[
            'h-16 w-full rounded-xl border bg-surface text-center text-2xl font-semibold tracking-tight text-ink tabular-nums outline-none transition-all',
            disabled
              ? 'cursor-not-allowed border-hairline bg-canvas text-ink-muted opacity-60'
              : hasError
                ? 'border-status-error focus:border-status-error focus:ring-2 focus:ring-status-error/20'
                : 'border-hairline focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/20',
          ].join(' ')}
        />
      ))}
    </div>
  )
}

