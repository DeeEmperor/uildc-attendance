import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Download } from 'lucide-react'
import { exportAnalyticsToCsv, type AnalyticsRow } from '../../lib/csv'
import {
  formatMemberLevel,
  type AttendanceRecord,
  type Member,
  type MemberLevel,
  type TrainingSession,
} from '../../types/database'

interface AnalyticsTableProps {
  members: Member[]
  sessions: TrainingSession[]
  allAttendance: AttendanceRecord[]
}

type LevelFilter = 'All' | MemberLevel
type SortKey =
  | 'fullName'
  | 'level'
  | 'wedCount'
  | 'friCount'
  | 'satCount'
  | 'totalCount'
  | 'attendancePercent'

export function AnalyticsTable({
  members,
  sessions,
  allAttendance,
}: AnalyticsTableProps) {
  const [levelFilter, setLevelFilter] = useState<LevelFilter>('All')
  const [sortKey, setSortKey] = useState<SortKey>('attendancePercent')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')

  const { rows, totalWedSessions, totalFriSessions, totalSatSessions } =
    useMemo(() => {
      const sessionTypeById = new Map<string, TrainingSession['session_type']>()
      let wedTotal = 0
      let friTotal = 0
      let satTotal = 0

      for (const s of sessions) {
        sessionTypeById.set(s.id, s.session_type)
        if (s.session_type === 'Wednesday Theory') wedTotal += 1
        if (s.session_type === 'Friday PS') friTotal += 1
        if (s.session_type === 'Saturday Spar') satTotal += 1
      }

      const totalSessions = wedTotal + friTotal + satTotal
      const countsByMember = new Map<
        string,
        { wed: number; fri: number; sat: number }
      >()

      for (const record of allAttendance) {
        const sType = sessionTypeById.get(record.session_id)
        if (!sType) continue
        const existing = countsByMember.get(record.member_id) ?? {
          wed: 0,
          fri: 0,
          sat: 0,
        }
        if (sType === 'Wednesday Theory') existing.wed += 1
        if (sType === 'Friday PS') existing.fri += 1
        if (sType === 'Saturday Spar') existing.sat += 1
        countsByMember.set(record.member_id, existing)
      }

      const computed: AnalyticsRow[] = members.map((member) => {
        const counts = countsByMember.get(member.id) ?? {
          wed: 0,
          fri: 0,
          sat: 0,
        }
        const total = counts.wed + counts.fri + counts.sat
        const pct = totalSessions > 0 ? (total / totalSessions) * 100 : 0
        return {
          memberId: member.id,
          fullName: member.full_name,
          identifier: member.identifier,
          level: member.level,
          wedCount: counts.wed,
          friCount: counts.fri,
          satCount: counts.sat,
          totalCount: total,
          attendancePercent: pct,
        }
      })

      return {
        rows: computed,
        totalWedSessions: wedTotal,
        totalFriSessions: friTotal,
        totalSatSessions: satTotal,
      }
    }, [members, sessions, allAttendance])

  const visibleRows = useMemo(() => {
    const filtered =
      levelFilter === 'All'
        ? rows
        : rows.filter((r) => r.level === levelFilter)

    return [...filtered].sort((a, b) => {
      const factor = sortDir === 'asc' ? 1 : -1
      if (sortKey === 'fullName' || sortKey === 'level') {
        return a[sortKey].localeCompare(b[sortKey]) * factor
      }
      const diff = a[sortKey] - b[sortKey]
      if (diff !== 0) return diff * factor
      return a.fullName.localeCompare(b.fullName)
    })
  }, [rows, levelFilter, sortKey, sortDir])

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir(key === 'fullName' || key === 'level' ? 'asc' : 'desc')
    }
  }

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-[#AEAEB2]" />
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-brand-blue" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-brand-blue" />
    )
  }

  return (
    <section className="rounded-2xl border border-hairline bg-surface">
      <div className="flex flex-col gap-3 border-b border-hairline p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-ink">
            Attendance Analytics
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
            {totalWedSessions} Wed Theory • {totalFriSessions} Fri PS •{' '}
            {totalSatSessions} Sat Spar •{' '}
            {totalWedSessions + totalFriSessions + totalSatSessions} Total
            Sessions
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter by debate level"
            className="inline-flex rounded-xl border border-hairline bg-canvas p-1"
          >
            {(['All', 'Novice', 'Varsity'] as const).map((option) => {
              const selected = levelFilter === option
              const isOpen = option === 'Varsity'
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => setLevelFilter(option)}
                  className={[
                    'rounded-lg px-3 py-1 text-xs font-semibold transition-all',
                    selected
                      ? isOpen
                        ? 'bg-tint-orange text-[#B85E00] border border-brand-orange/35'
                        : 'bg-tint-blue text-brand-blue border border-brand-blue/25'
                      : 'text-ink-muted hover:text-ink border border-transparent',
                  ].join(' ')}
                >
                  {option === 'All' ? 'All' : formatMemberLevel(option)}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            disabled={visibleRows.length === 0}
            onClick={() =>
              exportAnalyticsToCsv(
                visibleRows,
                totalWedSessions,
                totalFriSessions,
                totalSatSessions,
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-blue px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover active:scale-[0.98] transition-all disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-hairline bg-canvas/60 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <th className="px-5 py-3">
                <button
                  type="button"
                  onClick={() => handleSort('fullName')}
                  className="inline-flex items-center gap-1 hover:text-ink"
                >
                  Name {renderSortIcon('fullName')}
                </button>
              </th>
              <th className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => handleSort('level')}
                  className="inline-flex items-center gap-1 hover:text-ink"
                >
                  Level {renderSortIcon('level')}
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => handleSort('wedCount')}
                  className="inline-flex items-center gap-1 hover:text-ink"
                >
                  Wed (Theory) {renderSortIcon('wedCount')}
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => handleSort('friCount')}
                  className="inline-flex items-center gap-1 hover:text-ink"
                >
                  Fri (PS) {renderSortIcon('friCount')}
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => handleSort('satCount')}
                  className="inline-flex items-center gap-1 hover:text-ink"
                >
                  Sat (Spar) {renderSortIcon('satCount')}
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => handleSort('totalCount')}
                  className="inline-flex items-center gap-1 hover:text-ink"
                >
                  Total {renderSortIcon('totalCount')}
                </button>
              </th>
              <th className="px-5 py-3 text-right">
                <button
                  type="button"
                  onClick={() => handleSort('attendancePercent')}
                  className="inline-flex items-center gap-1 hover:text-ink"
                >
                  Attendance % {renderSortIcon('attendancePercent')}
                </button>
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-hairline text-sm">
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-5 py-10 text-center text-sm text-ink-muted"
                >
                  No attendance data available for this filter.
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => (
                <tr
                  key={row.memberId}
                  className="hover:bg-canvas/50 transition-colors"
                >
                  <td className="px-5 py-3">
                    <div className="font-semibold text-ink">{row.fullName}</div>
                    <div className="text-xs text-ink-muted tabular-nums">
                      {row.identifier.startsWith('manual-')
                        ? 'No phone recorded'
                        : row.identifier}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={[
                        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                        row.level === 'Varsity'
                          ? 'border-brand-orange/30 bg-tint-orange text-[#B85E00]'
                          : 'border-brand-blue/20 bg-tint-blue text-brand-blue',
                      ].join(' ')}
                    >
                      {formatMemberLevel(row.level)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-ink tabular-nums">
                    {row.wedCount}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-ink tabular-nums">
                    {row.friCount}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-ink tabular-nums">
                    {row.satCount}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-ink tabular-nums">
                    {row.totalCount}
                  </td>
                  <td className="px-5 py-3 text-right font-semibold text-ink tabular-nums">
                    {row.attendancePercent.toFixed(0)}%
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

