export type MemberLevel = 'Novice' | 'Varsity'

export function formatMemberLevel(level: MemberLevel): 'Novice' | 'Open' {
  return level === 'Varsity' ? 'Open' : 'Novice'
}

export type SessionType = 'Wednesday Theory' | 'Friday PS' | 'Saturday Spar'

export interface AdminProfile {
  id: string
  display_name: string
  created_at: string
}

export interface Member {
  id: string
  full_name: string
  identifier: string
  level: MemberLevel
  bound_device_id?: string | null
  created_at: string
}

export interface TrainingSession {
  id: string
  session_date: string
  session_type: SessionType
  pin_code: string
  venue_lat: number
  venue_lng: number
  radius_meters: number
  is_active: boolean
  created_by: string | null
  created_at: string
}

export interface AttendanceRecord {
  id: string
  session_id: string
  member_id: string
  device_id: string
  overridden_by: string | null
  checked_in_at: string
}

export interface ActiveSessionStatus {
  is_active: boolean
  session_id: string
  session_type: SessionType
  session_date: string
}

export interface MemberProfile {
  id: string
  full_name: string
  identifier: string
  level: MemberLevel
}

export interface CheckInRpcResult {
  success: boolean
  session_id: string
  session_type: SessionType
  session_date: string
  checked_in_at: string
  distance_meters: number
}

export interface MemberActiveAttendanceResult {
  session_id: string
  session_type: SessionType
  session_date: string
  checked_in_at: string
  is_manual_override: boolean
}

export interface AttendancePassData {
  session_id: string
  member_id: string
  full_name: string
  level: MemberLevel
  session_type: SessionType
  session_date: string
  checked_in_at: string
  distance_meters?: number
  is_manual_override?: boolean
}

