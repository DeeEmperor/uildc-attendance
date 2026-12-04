import { formatMemberLevel, type MemberLevel } from '../types/database'

export interface AnalyticsRow {
  memberId: string
  fullName: string
  identifier: string
  level: MemberLevel
  wedCount: number
  friCount: number
  satCount: number
  totalCount: number
  attendancePercent: number
}

function escapeCsvCell(value: string | number): string {
  const str = String(value)
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function exportAnalyticsToCsv(
  rows: AnalyticsRow[],
  totalWedSessions: number,
  totalFriSessions: number,
  totalSatSessions: number,
): void {
  const totalSessions = totalWedSessions + totalFriSessions + totalSatSessions
  const headers = [
    'Full Name',
    'Phone Number',
    'Level',
    `Wednesday Theory (/${totalWedSessions})`,
    `Friday PS (/${totalFriSessions})`,
    `Saturday Spar (/${totalSatSessions})`,
    `Total Attended (/${totalSessions})`,
    'Attendance %',
  ]

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) =>
      [
        row.fullName,
        row.identifier.startsWith('manual-') ? '' : row.identifier,
        formatMemberLevel(row.level),
        row.wedCount,
        row.friCount,
        row.satCount,
        row.totalCount,
        `${row.attendancePercent.toFixed(1)}%`,
      ]
        .map(escapeCsvCell)
        .join(','),
    ),
  ]

  const csvContent = '\uFEFF' + lines.join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)

  const today = new Date().toISOString().slice(0, 10)
  const link = document.createElement('a')
  link.href = url
  link.download = `uildc-attendance-${today}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

