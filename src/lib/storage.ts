import type { AttendancePassData, MemberProfile } from '../types/database'

const PROFILE_KEY = 'debate_member_profile'
const PASS_PREFIX = 'uidc_attendance_pass_'

export function getStoredMemberProfile(): MemberProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<MemberProfile>
    if (
      typeof parsed.id === 'string' &&
      typeof parsed.full_name === 'string' &&
      typeof parsed.identifier === 'string' &&
      (parsed.level === 'Novice' || parsed.level === 'Varsity')
    ) {
      return parsed as MemberProfile
    }
    return null
  } catch {
    return null
  }
}

export function setStoredMemberProfile(profile: MemberProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
  } catch {
    // Ignore storage quota errors
  }
}

export function clearStoredMemberProfile(): void {
  try {
    localStorage.removeItem(PROFILE_KEY)
  } catch {
    // Ignore
  }
}

export function getStoredAttendancePass(
  sessionId: string,
  memberId: string,
): AttendancePassData | null {
  try {
    const raw = localStorage.getItem(`${PASS_PREFIX}${sessionId}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as AttendancePassData
    if (parsed.session_id === sessionId && parsed.member_id === memberId) {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

export function setStoredAttendancePass(pass: AttendancePassData): void {
  try {
    localStorage.setItem(`${PASS_PREFIX}${pass.session_id}`, JSON.stringify(pass))
  } catch {
    // Ignore storage quota errors
  }
}

