import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { clsx } from 'clsx'
import { motion } from 'framer-motion'
import {
  cleanupPasswordResetTokens,
  getAdminDashboardMetrics,
  getAdminAuditLogById,
  getAdminAuditLogs,
  getSubscriptionUsers,
  setUserSubscription,
} from '../lib/adminApi'
import { useTranslation } from '../lib/i18n'

const CHART_COLORS = ['#34d399', '#38bdf8', '#f59e0b', '#a78bfa', '#fb7185', '#f97316']
const DEFAULT_PAGE_SIZE = 10
const USER_PAGE_SIZE = 5
const DAY_PARTS = [
  { label: '00-06', start: 0, end: 6 },
  { label: '06-12', start: 6, end: 12 },
  { label: '12-18', start: 12, end: 18 },
  { label: '18-24', start: 18, end: 24 },
]
const DEFAULT_FILTERS = {
  limit: DEFAULT_PAGE_SIZE,
  cursor: '',
  action: '',
  actorUserId: '',
  subject: '',
  subjectId: '',
}
const REVEAL = {
  hidden: { opacity: 0, y: 18 },
  visible: (index = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.42, ease: 'easeOut', delay: 0.04 * index },
  }),
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

function matchesSearch(value, needle) {
  return String(value || '')
    .toLowerCase()
    .includes(String(needle || '').toLowerCase())
}

function normalizeFilterQuery(filters) {
  return {
    limit: clamp(Number(filters.limit) || DEFAULT_FILTERS.limit, 1, DEFAULT_PAGE_SIZE),
    cursor: filters.cursor.trim() || undefined,
    action: filters.action.trim() || undefined,
    actorUserId: filters.actorUserId.trim() || undefined,
    subject: filters.subject.trim() || undefined,
    subjectId: filters.subjectId.trim() || undefined,
  }
}

function formatCompactNumber(localeTag, value) {
  return new Intl.NumberFormat(localeTag, {
    notation: 'compact',
    maximumFractionDigits: value >= 100 ? 0 : 1,
  }).format(Number(value) || 0)
}

function formatPercent(localeTag, value) {
  return new Intl.NumberFormat(localeTag, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0)
}

function formatTimestamp(localeTag, value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString(localeTag, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatRelativeTime(localeTag, value) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'

  const diffMs = date.getTime() - Date.now()
  const absMs = Math.abs(diffMs)
  const rtf = new Intl.RelativeTimeFormat(localeTag, { numeric: 'auto' })

  if (absMs < 60 * 1000) return rtf.format(Math.round(diffMs / 1000), 'second')
  if (absMs < 60 * 60 * 1000) return rtf.format(Math.round(diffMs / (60 * 1000)), 'minute')
  if (absMs < 24 * 60 * 60 * 1000) return rtf.format(Math.round(diffMs / (60 * 60 * 1000)), 'hour')
  return rtf.format(Math.round(diffMs / (24 * 60 * 60 * 1000)), 'day')
}

function shortId(value) {
  if (!value) return 'System'
  return String(value).length > 12 ? `${String(value).slice(0, 8)}...` : String(value)
}

function getInitials(value) {
  const source = String(value || '').trim()
  if (!source) return 'AD'
  const words = source.split(/\s+/).filter(Boolean)
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase()
  return source.slice(0, 2).toUpperCase()
}

function countBy(items, getKey) {
  const counts = new Map()
  for (const item of items) {
    const key = getKey(item)
    if (!key) continue
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return counts
}

function buildDistribution(items, getKey, limit = 6) {
  const counts = countBy(items, getKey)
  const rows = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value }))

  if (rows.length <= limit) return rows

  const visible = rows.slice(0, limit - 1)
  const otherValue = rows.slice(limit - 1).reduce((sum, row) => sum + row.value, 0)
  return [...visible, { label: 'Other', value: otherValue }]
}

function buildHourlySeries(logs, localeTag) {
  const slotCount = 12
  const slotMs = 2 * 60 * 60 * 1000
  const now = Date.now()
  const start = now - slotMs * (slotCount - 1)
  const counts = Array.from({ length: slotCount }, () => 0)

  for (const log of logs) {
    const ts = new Date(log?.createdAt).getTime()
    if (Number.isNaN(ts) || ts < start) continue
    const index = Math.min(slotCount - 1, Math.floor((ts - start) / slotMs))
    if (index >= 0) counts[index] += 1
  }

  return counts.map((value, index) => {
    const date = new Date(start + index * slotMs)
    return {
      label: date.toLocaleTimeString(localeTag, { hour: '2-digit', minute: '2-digit' }),
      value,
    }
  })
}

function buildHeatmap(logs, localeTag) {
  const dayStart = new Date()
  dayStart.setHours(0, 0, 0, 0)

  const days = Array.from({ length: 7 }, (_, reverseIndex) => {
    const date = new Date(dayStart)
    date.setDate(dayStart.getDate() - (6 - reverseIndex))
    const key = date.toISOString().slice(0, 10)
    return {
      key,
      label: date.toLocaleDateString(localeTag, { weekday: 'short' }),
    }
  })

  const dayIndexMap = new Map(days.map((day, index) => [day.key, index]))
  const cells = Array.from({ length: DAY_PARTS.length }, () => Array.from({ length: days.length }, () => 0))

  for (const log of logs) {
    const date = new Date(log?.createdAt)
    if (Number.isNaN(date.getTime())) continue
    const dayKey = new Date(date.getFullYear(), date.getMonth(), date.getDate()).toISOString().slice(0, 10)
    const dayIndex = dayIndexMap.get(dayKey)
    if (dayIndex == null) continue
    const hour = date.getHours()
    const partIndex = DAY_PARTS.findIndex((part) => hour >= part.start && hour < part.end)
    if (partIndex >= 0) cells[partIndex][dayIndex] += 1
  }

  return {
    days: days.map((day) => day.label),
    parts: DAY_PARTS.map((part) => part.label),
    cells,
    max: Math.max(...cells.flat(), 0),
  }
}

function formatHourlySeries(localeTag, series) {
  return (series || []).map((item) => ({
    label: new Date(item.bucketStart).toLocaleTimeString(localeTag, { hour: '2-digit', minute: '2-digit' }),
    value: item.value,
  }))
}

function formatHeatmap(localeTag, heatmap) {
  if (!heatmap?.days?.length) return { days: [], parts: heatmap?.parts || [], cells: heatmap?.cells || [], max: heatmap?.max || 0 }

  return {
    days: heatmap.days.map((day) => new Date(day.date || day.key).toLocaleDateString(localeTag, { weekday: 'short' })),
    parts: heatmap.parts || [],
    cells: heatmap.cells || [],
    max: heatmap.max || 0,
  }
}

function attachChartColors(items, offset = 0) {
  return (items || []).map((item, index) => ({
    ...item,
    color: item.color || CHART_COLORS[(index + offset) % CHART_COLORS.length],
  }))
}

function describeAction(action) {
  const value = String(action || '').toLowerCase()
  if (value.includes('login') || value.includes('register')) return 'Access'
  if (value.includes('reset') || value.includes('password')) return 'Security'
  if (value.includes('subscription') || value.includes('billing')) return 'Billing'
  if (value.includes('refresh')) return 'Session'
  return 'System'
}

function actionTone(action) {
  const family = describeAction(action)
  if (family === 'Security') return { chip: 'border-amber-400/30 bg-amber-400/12 text-amber-100', accent: 'bg-amber-400' }
  if (family === 'Billing') return { chip: 'border-sky-400/30 bg-sky-400/12 text-sky-100', accent: 'bg-sky-400' }
  if (family === 'Access') return { chip: 'border-emerald-400/30 bg-emerald-400/12 text-emerald-100', accent: 'bg-emerald-400' }
  return { chip: 'border-white/12 bg-white/[0.04] text-slate-200', accent: 'bg-violet-400' }
}

function familyColor(label) {
  if (label === 'Security') return '#f59e0b'
  if (label === 'Access') return '#34d399'
  if (label === 'Billing') return '#38bdf8'
  return '#a78bfa'
}

function pathForPoints(points) {
  if (points.length === 0) return ''
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')
}

function areaForPoints(points, baseline) {
  if (points.length === 0) return ''
  const start = points[0]
  const end = points[points.length - 1]
  return `M ${start.x} ${baseline} L ${start.x} ${start.y} ${points
    .slice(1)
    .map((point) => `L ${point.x} ${point.y}`)
    .join(' ')} L ${end.x} ${baseline} Z`
}

function SectionCard({ eyebrow, title, description, actions, className, children }) {
  return (
    <div
      className={clsx(
        'relative h-full overflow-hidden rounded-[1.1rem] border border-white/10 bg-[linear-gradient(180deg,rgba(15,23,42,0.86),rgba(2,6,23,0.94))] shadow-[0_32px_80px_-48px_rgba(0,0,0,0.96)] backdrop-blur-xl',
        className,
      )}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(52,211,153,0.10),transparent_32%),radial-gradient(circle_at_bottom_right,rgba(56,189,248,0.10),transparent_24%)]" />
      <div className="pointer-events-none absolute inset-x-5 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.18),transparent)]" />
      <div className="relative z-[1] p-5 sm:p-6">
        {(eyebrow || title || description || actions) && (
          <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              {eyebrow && <p className="text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-slate-400">{eyebrow}</p>}
              {title && <h2 className="mt-1 text-lg font-semibold text-slate-50">{title}</h2>}
              {description && <p className="mt-1 max-w-2xl text-sm text-slate-400">{description}</p>}
            </div>
            {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
          </div>
        )}
        {children}
      </div>
    </div>
  )
}

function StatCard({ label, value, detail, accent, trendLabel, chart, className }) {
  return (
    <div
      className={clsx(
        'relative overflow-hidden rounded-[0.95rem] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.02))] p-4 shadow-[0_20px_50px_-40px_rgba(0,0,0,0.95)]',
        className,
      )}
    >
      <div className="absolute inset-x-0 top-0 h-1 rounded-full" style={{ background: accent }} />
      <div className="relative z-[1]">
        <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-slate-400">{label}</p>
        <div className="mt-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-3xl font-semibold tracking-tight text-slate-50">{value}</p>
            {detail && <p className="mt-1 text-sm text-slate-400">{detail}</p>}
          </div>
          {trendLabel && (
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-slate-300">
              {trendLabel}
            </span>
          )}
        </div>
        {chart && <div className="mt-4">{chart}</div>}
      </div>
    </div>
  )
}

function EmptyChartState({ label }) {
  return (
    <div className="flex h-full min-h-[8rem] items-center justify-center rounded-[0.85rem] border border-dashed border-white/10 bg-black/20 px-4 text-center text-sm text-slate-500">
      {label}
    </div>
  )
}

function SparklineChart({ data, stroke = '#34d399' }) {
  const gradientId = useId()
  if (!data.length) return <EmptyChartState label="No trend data yet." />

  const width = 360
  const height = 110
  const padding = 12
  const maxValue = Math.max(...data.map((item) => item.value), 1)
  const points = data.map((item, index) => {
    const x = padding + (index * (width - padding * 2)) / Math.max(data.length - 1, 1)
    const y = height - padding - ((item.value || 0) / maxValue) * (height - padding * 2)
    return { x, y }
  })

  return (
    <div className="rounded-[0.8rem] border border-white/8 bg-black/20 p-3">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-28 w-full">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.35" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        {data.map((item, index) => {
          const x = padding + (index * (width - padding * 2)) / Math.max(data.length - 1, 1)
          return (
            <line
              key={item.label}
              x1={x}
              y1={padding}
              x2={x}
              y2={height - padding}
              stroke="rgba(255,255,255,0.06)"
              strokeDasharray="2 6"
            />
          )
        })}
        <path d={areaForPoints(points, height - padding)} fill={`url(#${gradientId})`} />
        <path d={pathForPoints(points)} fill="none" stroke={stroke} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((point, index) => (
          <circle key={data[index].label} cx={point.x} cy={point.y} r="3.5" fill={stroke} />
        ))}
      </svg>
      <div className="mt-2 flex items-center justify-between gap-2 overflow-hidden text-[0.68rem] uppercase tracking-[0.16em] text-slate-500">
        <span>{data[0]?.label}</span>
        <span>{data[Math.max(data.length - 1, 0)]?.label}</span>
      </div>
    </div>
  )
}

function BarChart({ items, color = '#38bdf8', compact = false }) {
  if (!items.length) return <EmptyChartState label="No ranked activity in the current window." />
  const maxValue = Math.max(...items.map((item) => item.value), 1)

  return (
    <div className={clsx('space-y-3', compact && 'space-y-2')}>
      {items.map((item, index) => {
        const width = `${Math.max((item.value / maxValue) * 100, 6)}%`
        const chipColor = item.color || color
        return (
          <div key={`${item.label}-${index}`}>
            <div className="mb-1 flex items-center justify-between gap-3 text-sm">
              <span className="truncate text-slate-200">{item.label}</span>
              <span className="shrink-0 text-slate-400">{item.value}</span>
            </div>
            <div className="h-2.5 rounded-full bg-white/[0.06]">
              <div
                className="h-full rounded-full shadow-[0_0_24px_-10px_rgba(255,255,255,0.85)]"
                style={{
                  width,
                  background: `linear-gradient(90deg, ${chipColor}, rgba(255,255,255,0.9))`,
                }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function RankedActorList({ items, page, pageCount, onPrev, onNext }) {
  if (!items.length) return <EmptyChartState label="No actor activity in the current window." />
  const maxValue = Math.max(...items.map((item) => item.value), 1)

  return (
    <div className="space-y-3">
      {items.map((item, index) => {
        const width = `${Math.max((item.value / maxValue) * 100, 8)}%`
        return (
          <div key={`${item.label}-${index}`} className="rounded-[0.85rem] border border-white/8 bg-black/20 p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-100">
                  {item.rank}. {item.label}
                </p>
                <p className="mt-1 text-xs uppercase tracking-[0.16em] text-slate-500">Actor load</p>
              </div>
              <span className="shrink-0 text-sm text-slate-400">{item.value}</span>
            </div>
            <div className="h-2.5 rounded-full bg-white/[0.06]">
              <div
                className="h-full rounded-full shadow-[0_0_24px_-10px_rgba(255,255,255,0.85)]"
                style={{
                  width,
                  background: `linear-gradient(90deg, ${item.color || '#38bdf8'}, rgba(255,255,255,0.9))`,
                }}
              />
            </div>
          </div>
        )
      })}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[0.8rem] border border-white/8 bg-black/20 px-4 py-3 text-sm text-slate-400">
        <p>
          Page {page} / {pageCount}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onPrev}
            disabled={page <= 1}
            className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
          >
            Prev
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={page >= pageCount}
            className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  )
}

function DonutChart({ items, total }) {
  const gradientId = useId()
  if (!items.length || total <= 0) return <EmptyChartState label="Subject mix will appear after audit traffic is loaded." />

  const radius = 54
  const strokeWidth = 18
  const circumference = 2 * Math.PI * radius
  let offset = 0

  return (
    <div className="grid gap-4 md:grid-cols-[11rem_minmax(0,1fr)] md:items-center">
      <div className="relative mx-auto flex h-44 w-44 items-center justify-center">
        <svg viewBox="0 0 160 160" className="h-40 w-40 -rotate-90">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="rgba(255,255,255,0.92)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0.25)" />
            </linearGradient>
          </defs>
          <circle cx="80" cy="80" r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={strokeWidth} />
          {items.map((item) => {
            const fraction = item.value / total
            const dash = fraction * circumference
            const circle = (
              <circle
                key={item.label}
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke={item.color}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
              />
            )
            offset += dash
            return circle
          })}
          <circle cx="80" cy="80" r="34" fill="rgba(2,6,23,0.92)" stroke={`url(#${gradientId})`} strokeWidth="1.5" />
        </svg>
        <div className="pointer-events-none absolute text-center">
          <p className="text-3xl font-semibold text-slate-50">{total}</p>
        </div>
      </div>
      <div className="space-y-3">
        {items.map((item) => (
          <div key={item.label} className="flex items-center justify-between gap-3 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2">
            <div className="flex min-w-0 items-center gap-3">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
              <span className="truncate text-sm text-slate-200">{item.label}</span>
            </div>
            <span className="shrink-0 text-sm text-slate-400">{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function HeatmapChart({ days, parts, cells, max }) {
  if (!days.length || !parts.length) return <EmptyChartState label="No heatmap data." />

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[34rem]">
        <div className="grid grid-cols-[5rem_repeat(7,minmax(0,1fr))] gap-2">
          <div />
          {days.map((day) => (
            <div key={day} className="text-center text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-slate-500">
              {day}
            </div>
          ))}
          {parts.map((part, rowIndex) => [
            <div key={`${part}-label`} className="flex items-center text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-slate-500">
              {part}
            </div>,
            ...days.map((day, columnIndex) => {
              const value = cells[rowIndex][columnIndex]
              const intensity = max > 0 ? value / max : 0
              return (
                <div
                  key={`${day}-${part}`}
                  className="flex h-14 items-end justify-end rounded-lg border border-white/8 p-2 text-xs text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]"
                  style={{
                    background:
                      intensity === 0
                        ? 'rgba(255,255,255,0.03)'
                        : `linear-gradient(180deg, rgba(52,211,153,${0.2 + intensity * 0.45}), rgba(56,189,248,${0.12 + intensity * 0.3}))`,
                  }}
                  title={`${part}: ${value}`}
                >
                  <span className={clsx('font-semibold', value === 0 && 'text-slate-500')}>{value || '-'}</span>
                </div>
              )
            }),
          ])}
        </div>
      </div>
    </div>
  )
}

function SegmentedMeter({ items, total, label }) {
  if (!items.length || total <= 0) return <EmptyChartState label="No composition data available." />

  return (
    <div className="space-y-4">
      <div>
        <div className="flex h-3 overflow-hidden rounded-full bg-white/[0.06]">
          {items.map((item) => (
            <div
              key={item.label}
              className="h-full"
              style={{
                width: `${(item.value / total) * 100}%`,
                background: item.color,
              }}
            />
          ))}
        </div>
        {label && <p className="mt-2 text-sm text-slate-400">{label}</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {items.map((item) => (
          <div key={item.label} className="rounded-lg border border-white/8 bg-white/[0.03] px-3 py-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: item.color }} />
              <p className="text-sm font-medium text-slate-200">{item.label}</p>
            </div>
            <p className="mt-2 text-2xl font-semibold text-slate-50">{item.value}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function UserCard({ user, localeTag, busy, onToggle }) {
  const status = user?.subscription?.status === 'active' ? 'active' : 'inactive'
  const roles = Array.isArray(user?.roles) ? user.roles : []
  const admin = roles.includes('admin')
  const subadmin = roles.includes('subadmin')
  const accent = admin ? 'from-sky-400/30 to-indigo-400/20' : subadmin ? 'from-emerald-400/30 to-cyan-400/20' : 'from-white/10 to-white/[0.03]'

  return (
    <div className={clsx('rounded-[0.9rem] border border-white/8 bg-gradient-to-br p-4', accent)}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-black/20 text-sm font-semibold text-slate-100">
            {getInitials(user?.username || user?.email)}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-50">{user?.username || 'Unknown user'}</p>
            <p className="truncate text-sm text-slate-400">{user?.email || '-'}</p>
            <p className="mt-1 text-xs text-slate-500">Joined {formatRelativeTime(localeTag, user?.createdAt)}</p>
          </div>
        </div>
        <span
          className={clsx(
            'rounded-full border px-2.5 py-1 text-[0.62rem] font-semibold uppercase tracking-[0.16em]',
            status === 'active'
              ? 'border-emerald-400/30 bg-emerald-400/12 text-emerald-100'
              : 'border-white/12 bg-white/[0.04] text-slate-300',
          )}
        >
          {status}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {roles.length === 0 ? (
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[0.62rem] uppercase tracking-[0.16em] text-slate-400">
            no roles
          </span>
        ) : (
          roles.map((role) => (
            <span
              key={`${user.id}-${role}`}
              className={clsx(
                'rounded-full border px-2.5 py-1 text-[0.62rem] font-semibold uppercase tracking-[0.16em]',
                role === 'admin'
                  ? 'border-sky-400/30 bg-sky-400/12 text-sky-100'
                  : role === 'subadmin'
                    ? 'border-emerald-400/30 bg-emerald-400/12 text-emerald-100'
                    : 'border-white/10 bg-white/[0.04] text-slate-300',
              )}
            >
              {role}
            </span>
          ))
        )}
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.65rem] uppercase tracking-[0.18em] text-slate-500">Subscription</p>
          <p className="mt-1 text-sm text-slate-300">{status === 'active' ? 'Active access' : 'Access disabled'}</p>
        </div>
        <button
          type="button"
          onClick={() => onToggle(user)}
          disabled={busy}
          className={clsx(
            'rounded-lg border px-4 py-2 text-[0.68rem] font-semibold uppercase tracking-[0.16em] transition',
            status === 'active'
              ? 'border-white/12 bg-white/[0.04] text-slate-200 hover:border-white/20 hover:text-white'
              : 'border-emerald-400/30 bg-emerald-400/12 text-emerald-100 hover:border-emerald-300/40 hover:bg-emerald-400/18',
            busy && 'cursor-wait opacity-60',
          )}
        >
          {busy ? 'Working...' : status === 'active' ? 'Disable' : 'Enable'}
        </button>
      </div>
    </div>
  )
}

export function AdminDashboardPage() {
  const { t, language, localeTag } = useTranslation()
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [query, setQuery] = useState(() => normalizeFilterQuery(DEFAULT_FILTERS))
  const [logs, setLogs] = useState([])
  const [auditSearch, setAuditSearch] = useState('')
  const [auditPage, setAuditPage] = useState(1)
  const [auditPageCursors, setAuditPageCursors] = useState([null])
  const [nextCursor, setNextCursor] = useState(null)
  const [loading, setLoading] = useState(false)
  const [cleanupLoading, setCleanupLoading] = useState(false)
  const [error, setError] = useState('')
  const [cleanupResult, setCleanupResult] = useState('')
  const [selectedLogId, setSelectedLogId] = useState('')
  const [selectedLog, setSelectedLog] = useState(null)
  const [selectedLogLoading, setSelectedLogLoading] = useState(false)
  const [actorPage, setActorPage] = useState(1)
  const [userQuery, setUserQuery] = useState('')
  const [userSearch, setUserSearch] = useState('')
  const [userPage, setUserPage] = useState(1)
  const [userTotal, setUserTotal] = useState(0)
  const [userRows, setUserRows] = useState([])
  const [usersLoading, setUsersLoading] = useState(false)
  const [dashboardMetrics, setDashboardMetrics] = useState(null)
  const [subLoadingByUserId, setSubLoadingByUserId] = useState(() => new Map())

  const copy = useMemo(
    () => ({
      heroEyebrow: 'Admin Pulse',
      heroLead:
        language === 'mn'
          ? 'Audit, subscriptions, bolon access signal-uudiig neg command deck deer haruulna.'
          : 'Audit pressure, subscription state, and access signals in one command deck.',
      heroNote:
        language === 'mn'
          ? 'Charts bolon monitoring ni odoo current filter deer taarsan aggregate metrics deer undeslenez.'
          : 'Charts and monitoring are derived from aggregate metrics that match the current filters.',
      liveLabel: 'Live audit view',
      windowLabel: 'last 24h',
      filtersTitle: 'Filter stack',
      filtersLead: 'Apply a tighter query when you need to zoom in on a single actor, subject, or incident.',
      applyFilters: 'Apply filters',
      clearFilters: 'Reset stack',
      quickOpsTitle: 'Quick ops',
      quickOpsLead: 'Maintenance and export actions stay in reach without leaving the dashboard.',
      volumeTitle: 'Audit volume',
      volumeLead: 'Rolling event pressure across the last 24 hours.',
      actionsTitle: 'Action pressure',
      actionsLead: 'The busiest actions in the currently loaded feed.',
      subjectsTitle: 'Subject mix',
      subjectsLead: 'How the loaded audit traffic spreads across protected domains.',
      heatmapTitle: 'Activity heatmap',
      heatmapLead: 'Seven day density split by time-of-day bands.',
      accessTitle: 'Access composition',
      rosterTitle: 'User roster',
      rosterLead: 'Admin and subadmin visibility, styled to feel close to the rest of the product shell.',
      explorerTitle: 'Audit explorer',
      explorerLead: 'Open any row to inspect the raw metadata payload and timing details.',
      noUsersHint: 'No users loaded for the current search.',
      insightLive: 'Signals update when the feed or roster refreshes.',
      detailFields: 'Event fields',
      detailMeta: 'Metadata',
      topActors: 'Top actors',
      securityShare: 'Security actions',
      activeSubs: 'Active subscriptions',
      adminCoverage: 'Admin coverage',
      loadedUsers: 'Loaded users',
      filteredFeed: 'Filtered feed',
      noLogsHint: 'No audit rows yet for the current filters.',
      activeFilters: 'Active filters',
      noFilters: 'No filter constraints. You are looking at the broad operational view.',
    }),
    [language],
  )

  const userLimit = USER_PAGE_SIZE

  const fetchDashboardMetrics = useCallback(async () => {
    setError('')
    try {
      const payload = await getAdminDashboardMetrics({ ...query, q: userSearch || undefined })
      setDashboardMetrics(payload || null)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.failedAuditLogs'))
      setDashboardMetrics(null)
    }
  }, [query, t, userSearch])

  const fetchLogs = useCallback(async (cursor = undefined) => {
    setLoading(true)
    setError('')
    setCleanupResult('')
    try {
      const payload = await getAdminAuditLogs({ ...query, cursor })
      setLogs(Array.isArray(payload?.logs) ? payload.logs : [])
      setNextCursor(payload?.nextCursor ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.failedAuditLogs'))
      setLogs([])
      setNextCursor(null)
    } finally {
      setLoading(false)
    }
  }, [query, t])

  const fetchUsers = useCallback(async () => {
    setUsersLoading(true)
    setError('')
    setCleanupResult('')
    try {
      const payload = await getSubscriptionUsers({ limit: userLimit, page: userPage, q: userSearch || undefined })
      setUserRows(Array.isArray(payload?.users) ? payload.users : [])
      setUserTotal(Number(payload?.total) || 0)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.failedUsers'))
      setUserRows([])
      setUserTotal(0)
    } finally {
      setUsersLoading(false)
    }
  }, [t, userLimit, userPage, userSearch])

  useEffect(() => {
    setAuditPage(1)
    setAuditPageCursors([null])
    void fetchLogs()
  }, [fetchLogs])

  useEffect(() => {
    void fetchUsers()
  }, [fetchUsers])

  useEffect(() => {
    void fetchDashboardMetrics()
  }, [fetchDashboardMetrics])

  useEffect(() => {
    setActorPage(1)
  }, [dashboardMetrics, logs])

  const goToAuditPage = useCallback(async (targetPage) => {
    if (targetPage < 1) return
    if (targetPage > auditPage && !nextCursor) return
    const targetCursor = auditPageCursors[targetPage - 1]

    setError('')
    setCleanupResult('')
    try {
      setLoading(true)
      const cursor = targetPage > auditPage ? nextCursor : targetCursor
      const payload = await getAdminAuditLogs({ ...query, cursor: cursor || undefined })
      setLogs(Array.isArray(payload?.logs) ? payload.logs : [])
      setNextCursor(payload?.nextCursor ?? null)
      setAuditPage(targetPage)
      setAuditPageCursors((prev) => {
        if (targetPage <= prev.length) return prev
        return [...prev, cursor || null]
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.failedAuditLogs'))
    } finally {
      setLoading(false)
    }
  }, [auditPage, auditPageCursors, nextCursor, query, t])

  const runCleanup = useCallback(async () => {
    setCleanupLoading(true)
    setError('')
    setCleanupResult('')
    try {
      const payload = await cleanupPasswordResetTokens()
      setCleanupResult(t('admin.cleanupOk', { count: payload?.deletedCount ?? 0 }))
    } catch (err) {
      setError(err instanceof Error ? err.message : t('admin.cleanupFailed'))
    } finally {
      setCleanupLoading(false)
    }
  }, [t])

  const openLogDetails = useCallback(
    async (row) => {
      const id = row?.id
      if (!id) return
      setSelectedLogId(id)
      setSelectedLog(row)
      setSelectedLogLoading(true)
      setError('')
      try {
        const payload = await getAdminAuditLogById(id)
        setSelectedLog(payload?.log ?? row)
      } catch (err) {
        setError(err instanceof Error ? err.message : t('admin.failedLogDetail'))
      } finally {
        setSelectedLogLoading(false)
      }
    },
    [t],
  )

  const exportJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `audit-logs-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    anchor.click()
    URL.revokeObjectURL(url)
  }, [logs])

  const exportCsv = useCallback(() => {
    const header = ['createdAt', 'action', 'subject', 'subjectId', 'actorUserId', 'id']
    const lines = [header.join(',')]
    for (const row of logs) {
      const cells = [row?.createdAt ?? '', row?.action ?? '', row?.subject ?? '', row?.subjectId ?? '', row?.actorUserId ?? '', row?.id ?? ''].map(
        (value) => `"${String(value).replaceAll('"', '""')}"`,
      )
      lines.push(cells.join(','))
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `audit-logs-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }, [logs])

  const toggleSubscription = useCallback(
    async (user) => {
      if (!user?.id) return
      setSubLoadingByUserId((prev) => {
        const next = new Map(prev)
        next.set(user.id, true)
        return next
      })
      setError('')
      setCleanupResult('')
      try {
        const currentStatus = user?.subscription?.status || 'inactive'
        const nextStatus = currentStatus === 'active' ? 'inactive' : 'active'
        await setUserSubscription({ userId: user.id, status: nextStatus, expiresAt: null })
        await Promise.all([fetchUsers(), fetchDashboardMetrics()])
      } catch (err) {
        setError(err instanceof Error ? err.message : t('admin.failedSubscription'))
      } finally {
        setSubLoadingByUserId((prev) => {
          const next = new Map(prev)
          next.delete(user.id)
          return next
        })
      }
    },
    [fetchDashboardMetrics, fetchUsers, t],
  )

  const activeFilterEntries = useMemo(
    () =>
      [
        query.action ? ['Action', query.action] : null,
        query.actorUserId ? ['Actor', query.actorUserId] : null,
        query.subject ? ['Subject', query.subject] : null,
        query.subjectId ? ['Subject ID', query.subjectId] : null,
        query.cursor ? ['Cursor', query.cursor] : null,
      ].filter(Boolean),
    [query],
  )

  const chartData = useMemo(() => {
    if (dashboardMetrics?.audit?.hourlySeries) {
      return formatHourlySeries(localeTag, dashboardMetrics.audit.hourlySeries)
    }
    return buildHourlySeries(logs, localeTag)
  }, [dashboardMetrics, logs, localeTag])

  const heatmap = useMemo(() => {
    if (dashboardMetrics?.audit?.heatmap) {
      return formatHeatmap(localeTag, dashboardMetrics.audit.heatmap)
    }
    return buildHeatmap(logs, localeTag)
  }, [dashboardMetrics, logs, localeTag])

  const topActions = useMemo(() => {
    if (dashboardMetrics?.audit?.topActions) {
      return attachChartColors(dashboardMetrics.audit.topActions)
    }
    return attachChartColors(buildDistribution(logs, (row) => row?.action || 'Unknown', 6))
  }, [dashboardMetrics, logs])

  const subjectMix = useMemo(() => {
    if (dashboardMetrics?.audit?.subjectMix) {
      return attachChartColors(dashboardMetrics.audit.subjectMix)
    }
    return attachChartColors(buildDistribution(logs, (row) => row?.subject || 'Unknown', 5))
  }, [dashboardMetrics, logs])

  const actorLabels = useMemo(() => {
    const map = new Map()
    for (const user of userRows) {
      map.set(user.id, user.username || user.email || shortId(user.id))
    }
    return map
  }, [userRows])

  const actorRanking = useMemo(() => {
    if (dashboardMetrics?.audit?.topActors) {
      return attachChartColors(
        dashboardMetrics.audit.topActors.map((item, index) => ({
          ...item,
          rank: item.rank ?? index + 1,
        })),
        1,
      )
    }

    return [...countBy(logs, (row) => actorLabels.get(row?.actorUserId) || shortId(row?.actorUserId)).entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([label, value], index) => ({
        label,
        value,
        rank: index + 1,
        color: CHART_COLORS[(index + 1) % CHART_COLORS.length],
      }))
  }, [actorLabels, dashboardMetrics, logs])

  const stats = useMemo(() => {
    const localUniqueActors = new Set(logs.map((row) => row?.actorUserId).filter(Boolean)).size
    const localActionTypes = new Set(logs.map((row) => row?.action).filter(Boolean)).size
    const localSecurityEvents = logs.filter((row) => describeAction(row?.action) === 'Security').length
    const localActiveSubs = userRows.filter((user) => user?.subscription?.status === 'active').length
    const localAdminUsers = userRows.filter((user) => (user?.roles || []).includes('admin')).length
    const localSubadminUsers = userRows.filter((user) => !(user?.roles || []).includes('admin') && (user?.roles || []).includes('subadmin')).length
    const totalUsers = dashboardMetrics?.users?.totalUsers ?? userTotal ?? userRows.length
    const adminUsers = dashboardMetrics?.users?.adminUsers ?? localAdminUsers
    const subadminUsers = dashboardMetrics?.users?.subadminUsers ?? localSubadminUsers
    const activeSubs = dashboardMetrics?.users?.activeSubs ?? localActiveSubs
    const memberUsers = dashboardMetrics?.users?.memberUsers ?? Math.max(totalUsers - adminUsers - subadminUsers, 0)
    const totalLogs = dashboardMetrics?.audit?.totalLogs ?? logs.length
    const uniqueActors = dashboardMetrics?.audit?.uniqueActors ?? localUniqueActors
    const actionTypes = dashboardMetrics?.audit?.actionTypes ?? localActionTypes
    const securityEvents = dashboardMetrics?.audit?.securityEvents ?? localSecurityEvents

    return {
      totalLogs,
      totalUsers,
      uniqueActors,
      actionTypes,
      securityEvents,
      activeSubs,
      adminUsers,
      subadminUsers,
      accessSegments: [
        { label: 'Admin', value: adminUsers, color: '#38bdf8' },
        { label: 'Subadmin', value: subadminUsers, color: '#34d399' },
        { label: 'Member', value: memberUsers, color: '#94a3b8' },
      ].filter((item) => item.value > 0),
      subscriptionSegments: [
        { label: 'Active', value: activeSubs, color: '#34d399' },
        { label: 'Inactive', value: Math.max(totalUsers - activeSubs, 0), color: '#475569' },
      ],
      activeSubsRatio: totalUsers > 0 ? activeSubs / totalUsers : 0,
      adminCoverageRatio: totalUsers > 0 ? adminUsers / totalUsers : 0,
    }
  }, [dashboardMetrics, logs, userRows, userTotal])

  const feedFamilyMix = useMemo(() => {
    if (dashboardMetrics?.audit?.familyMix) {
      return dashboardMetrics.audit.familyMix.map((item) => ({
        ...item,
        color: familyColor(item.label),
      }))
    }

    return [
      { label: 'Security', value: stats.securityEvents, color: '#f59e0b' },
      { label: 'Access', value: logs.filter((row) => describeAction(row?.action) === 'Access').length, color: '#34d399' },
      { label: 'Billing', value: logs.filter((row) => describeAction(row?.action) === 'Billing').length, color: '#38bdf8' },
      {
        label: 'System',
        value: logs.filter((row) => ['System', 'Session'].includes(describeAction(row?.action))).length,
        color: '#a78bfa',
      },
    ].filter((item) => item.value > 0)
  }, [dashboardMetrics, logs, stats.securityEvents])

  const handleFilterChange = useCallback((field, value) => {
    setFilters((prev) => ({ ...prev, [field]: value }))
  }, [])

  const handleApplyFilters = useCallback(() => {
    setQuery(normalizeFilterQuery(filters))
  }, [filters])

  const handleResetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS)
    setQuery(normalizeFilterQuery(DEFAULT_FILTERS))
  }, [])

  const selectedMetadata = selectedLog?.metadata ?? null

  const auditRows = useMemo(() => {
    const needle = auditSearch.trim()
    if (!needle) return logs
    return logs.filter((row) =>
      [row?.action, row?.subject, row?.subjectId, row?.actorUserId, row?.id, actorLabels.get(row?.actorUserId)].some((value) =>
        matchesSearch(value, needle),
      ),
    )
  }, [actorLabels, auditSearch, logs])

  const userPageCount = useMemo(() => Math.max(1, Math.ceil(userTotal / userLimit)), [userLimit, userTotal])
  const actorPageCount = useMemo(() => Math.max(1, Math.ceil(actorRanking.length / DEFAULT_PAGE_SIZE)), [actorRanking.length])
  const currentActorPage = Math.min(actorPage, actorPageCount)
  const actorRows = useMemo(
    () => actorRanking.slice((currentActorPage - 1) * DEFAULT_PAGE_SIZE, currentActorPage * DEFAULT_PAGE_SIZE),
    [actorRanking, currentActorPage],
  )

  return (
    <div className="min-w-0 px-4 py-6 sm:px-6">
      <div className="mx-auto w-full max-w-[96rem] space-y-6">
        <motion.section
          custom={0}
          initial="hidden"
          animate="visible"
          variants={REVEAL}
          className="relative overflow-hidden rounded-[1.15rem] border border-white/10 bg-[linear-gradient(135deg,rgba(8,47,73,0.72),rgba(15,23,42,0.92)_48%,rgba(2,6,23,0.98))] p-6 shadow-[0_34px_90px_-46px_rgba(0,0,0,0.98)] sm:p-7"
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(52,211,153,0.16),transparent_30%),radial-gradient(circle_at_bottom_right,rgba(56,189,248,0.15),transparent_26%),linear-gradient(180deg,rgba(255,255,255,0.02),transparent_32%)]" />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-[34rem] bg-[radial-gradient(circle_at_center,rgba(56,189,248,0.16),transparent_54%)]" />
          <div className="relative z-[1] grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_24rem]">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-emerald-400/30 bg-emerald-400/12 px-3 py-1 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-emerald-100">
                  {copy.liveLabel}
                </span>
                <span className="rounded-full border border-white/12 bg-white/[0.04] px-3 py-1 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-slate-300">
                  {copy.windowLabel}
                </span>
              </div>
              <p className="mt-4 text-[0.72rem] font-semibold uppercase tracking-[0.24em] text-slate-400">{copy.heroEyebrow}</p>
              <h1 className="mt-2 max-w-3xl text-3xl font-semibold tracking-tight text-slate-50 sm:text-[2.6rem]">{t('admin.auditTitle')}</h1>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300 sm:text-base">{copy.heroLead}</p>
              <p className="mt-2 max-w-3xl text-sm text-slate-400">{copy.heroNote}</p>

              <div className="mt-6 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void Promise.all([fetchLogs(), fetchDashboardMetrics()])
                  }}
                  disabled={loading}
                  className="rounded-lg border border-emerald-300/35 bg-emerald-400/14 px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-50 transition hover:border-emerald-200/50 hover:bg-emerald-400/20 disabled:opacity-60"
                >
                  {loading ? t('admin.loading') : t('admin.refreshLogs')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void Promise.all([fetchUsers(), fetchDashboardMetrics()])
                  }}
                  disabled={usersLoading}
                  className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
                >
                  {usersLoading ? t('admin.loading') : t('admin.loadUsers')}
                </button>
                <button
                  type="button"
                  onClick={() => exportJson()}
                  disabled={logs.length === 0}
                  className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
                >
                  {t('admin.exportJson')}
                </button>
                <button
                  type="button"
                  onClick={() => exportCsv()}
                  disabled={logs.length === 0}
                  className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
                >
                  {t('admin.exportCsv')}
                </button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
              <div className="rounded-[0.95rem] border border-white/12 bg-black/20 p-4">
                <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-slate-400">{copy.filteredFeed}</p>
                <p className="mt-2 text-4xl font-semibold text-slate-50">{formatCompactNumber(localeTag, stats.totalLogs)}</p>
                <p className="mt-2 text-sm text-slate-400">{copy.insightLive}</p>
              </div>
              <div className="rounded-[0.95rem] border border-white/12 bg-black/20 p-4">
                <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-slate-400">{copy.loadedUsers}</p>
                <p className="mt-2 text-4xl font-semibold text-slate-50">{formatCompactNumber(localeTag, stats.totalUsers)}</p>
                <p className="mt-2 text-sm text-slate-400">
                  {t('admin.colRoles')}: {formatCompactNumber(localeTag, stats.adminUsers + stats.subadminUsers)}
                </p>
              </div>
            </div>
          </div>
        </motion.section>

        {(error || cleanupResult) && (
          <motion.div custom={1} initial="hidden" animate="visible" variants={REVEAL} className="grid gap-3">
            {error && <div className="rounded-[0.9rem] border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div>}
            {cleanupResult && (
              <div className="rounded-[0.9rem] border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100">{cleanupResult}</div>
            )}
          </motion.div>
        )}

        <div className="grid gap-4 xl:grid-cols-12">
          <motion.div custom={2} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-4">
            <StatCard
              label={copy.activeSubs}
              value={formatCompactNumber(localeTag, stats.activeSubs)}
              detail={`${formatPercent(localeTag, stats.activeSubsRatio)} of matching users have active access`}
              trendLabel="roster"
              accent="linear-gradient(90deg,#38bdf8,#7dd3fc)"
            />
          </motion.div>
          <motion.div custom={3} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-4">
            <StatCard
              label={copy.adminCoverage}
              value={formatCompactNumber(localeTag, stats.adminUsers)}
              detail={`${formatPercent(localeTag, stats.adminCoverageRatio)} of matching users are full admins`}
              trendLabel="privilege"
              accent="linear-gradient(90deg,#a78bfa,#c4b5fd)"
            />
          </motion.div>
          <motion.div custom={4} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-4">
            <StatCard
              label="Unique actors"
              value={formatCompactNumber(localeTag, stats.uniqueActors)}
              detail={`${formatCompactNumber(localeTag, stats.securityEvents)} security-leaning events in the filtered feed`}
              trendLabel="identities"
              accent="linear-gradient(90deg,#f59e0b,#fbbf24)"
            />
          </motion.div>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <motion.div custom={5} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-6 h-full">
            <SectionCard eyebrow="Signal chart" title={copy.volumeTitle} description={copy.volumeLead} className="h-full">
              {stats.totalLogs === 0 ? (
                <EmptyChartState label={copy.noLogsHint} />
              ) : (
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_18rem]">
                  <SparklineChart data={chartData} stroke="#38bdf8" />
                  <div className="space-y-3">
                    <div className="rounded-[0.85rem] border border-white/8 bg-black/20 p-4">
                      <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-slate-500">{copy.securityShare}</p>
                      <p className="mt-2 text-3xl font-semibold text-slate-50">
                        {formatPercent(localeTag, stats.totalLogs > 0 ? stats.securityEvents / stats.totalLogs : 0)}
                      </p>
                      <p className="mt-2 text-sm text-slate-400">{stats.securityEvents} security-related actions in the filtered feed.</p>
                    </div>
                    <div className="rounded-[0.85rem] border border-white/8 bg-black/20 p-4">
                      <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-slate-500">Family mix</p>
                      <BarChart items={feedFamilyMix} compact color="#34d399" />
                    </div>
                  </div>
                </div>
              )}
            </SectionCard>
          </motion.div>

          <motion.div custom={6} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-6 h-full">
            <SectionCard eyebrow="Composition" title={copy.subjectsTitle} description={copy.subjectsLead} className="h-full">
              <DonutChart items={subjectMix} total={subjectMix.reduce((sum, item) => sum + item.value, 0)} />
            </SectionCard>
          </motion.div>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <motion.div custom={7} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-6 h-full">
            <SectionCard eyebrow="Pressure map" title={copy.heatmapTitle} description={copy.heatmapLead} className="h-full">
              {stats.totalLogs === 0 ? <EmptyChartState label={copy.noLogsHint} /> : <HeatmapChart {...heatmap} />}
            </SectionCard>
          </motion.div>

          <motion.div custom={8} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-6 h-full">
            <SectionCard eyebrow="Ranking" title={copy.actionsTitle} description={copy.actionsLead} className="h-full">
              <BarChart items={topActions} color="#34d399" />
            </SectionCard>
          </motion.div>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <motion.div custom={9} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-4 h-full">
            <SectionCard
              eyebrow="Ops"
              title={copy.quickOpsTitle}
              description={copy.quickOpsLead}
              className="h-full"
              actions={
                <button
                  type="button"
                  onClick={() => runCleanup()}
                  disabled={cleanupLoading}
                  className="rounded-lg border border-emerald-400/30 bg-emerald-400/12 px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100 transition hover:border-emerald-300/40 hover:bg-emerald-400/18 disabled:opacity-60"
                >
                  {cleanupLoading ? t('admin.cleaning') : t('admin.cleanupTokens')}
                </button>
              }
            >
              <div className="grid gap-4">
                <div className="rounded-[0.9rem] border border-white/8 bg-black/20 p-4">
                  <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-slate-500">{copy.accessTitle}</p>
                  <div className="mt-3">
                    <SegmentedMeter
                      items={stats.accessSegments}
                      total={Math.max(stats.totalUsers, 1)}
                      label={`${formatCompactNumber(localeTag, stats.adminUsers + stats.subadminUsers)} elevated users matched`}
                    />
                  </div>
                </div>
                <div className="rounded-[0.9rem] border border-white/8 bg-black/20 p-4">
                  <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-slate-500">{copy.activeSubs}</p>
                  <div className="mt-3">
                    <SegmentedMeter
                      items={stats.subscriptionSegments}
                      total={Math.max(stats.totalUsers, 1)}
                      label={`${formatPercent(localeTag, stats.activeSubsRatio)} activation across the matching roster`}
                    />
                  </div>
                </div>
              </div>
            </SectionCard>
          </motion.div>

          <motion.div custom={10} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-4 h-full">
            <SectionCard eyebrow="Filters" title={copy.filtersTitle} description={copy.filtersLead} className="h-full">
              <div className="grid grid-cols-1 gap-3">
                <label className="rounded-lg border border-white/8 bg-black/20 px-3 py-2">
                  <span className="text-[0.64rem] font-semibold uppercase tracking-[0.18em] text-slate-500">{t('admin.filterAction')}</span>
                  <input
                    value={filters.action}
                    onChange={(event) => handleFilterChange('action', event.target.value)}
                    placeholder={t('admin.phAction')}
                    className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-600"
                  />
                </label>
                <label className="rounded-lg border border-white/8 bg-black/20 px-3 py-2">
                  <span className="text-[0.64rem] font-semibold uppercase tracking-[0.18em] text-slate-500">{t('admin.filterActor')}</span>
                  <input
                    value={filters.actorUserId}
                    onChange={(event) => handleFilterChange('actorUserId', event.target.value)}
                    placeholder={t('admin.phUuid')}
                    className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-600"
                  />
                </label>
                <label className="rounded-lg border border-white/8 bg-black/20 px-3 py-2">
                  <span className="text-[0.64rem] font-semibold uppercase tracking-[0.18em] text-slate-500">{t('admin.filterSubject')}</span>
                  <input
                    value={filters.subject}
                    onChange={(event) => handleFilterChange('subject', event.target.value)}
                    placeholder={t('admin.phSubject')}
                    className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-600"
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="rounded-lg border border-white/8 bg-black/20 px-3 py-2">
                    <span className="text-[0.64rem] font-semibold uppercase tracking-[0.18em] text-slate-500">{t('admin.filterSubjectId')}</span>
                    <input
                      value={filters.subjectId}
                      onChange={(event) => handleFilterChange('subjectId', event.target.value)}
                      placeholder={t('admin.phId')}
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-600"
                    />
                  </label>
                  <label className="rounded-lg border border-white/8 bg-black/20 px-3 py-2">
                    <span className="text-[0.64rem] font-semibold uppercase tracking-[0.18em] text-slate-500">{t('admin.filterLimit')}</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={filters.limit}
                      onChange={(event) => handleFilterChange('limit', event.target.value)}
                      className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none"
                    />
                  </label>
                </div>
                <label className="rounded-lg border border-white/8 bg-black/20 px-3 py-2">
                  <span className="text-[0.64rem] font-semibold uppercase tracking-[0.18em] text-slate-500">{t('admin.filterCursor')}</span>
                  <input
                    value={filters.cursor}
                    onChange={(event) => handleFilterChange('cursor', event.target.value)}
                    placeholder={t('admin.phCursor')}
                    className="mt-1 w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-600"
                  />
                </label>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleApplyFilters}
                    className="rounded-lg border border-emerald-400/30 bg-emerald-400/12 px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100 transition hover:border-emerald-300/40 hover:bg-emerald-400/18"
                  >
                    {copy.applyFilters}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white"
                  >
                    {copy.clearFilters}
                  </button>
                </div>
              </div>
            </SectionCard>
          </motion.div>

          <motion.div custom={11} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-4 h-full">
            <SectionCard eyebrow="Scope" title={copy.activeFilters} description={copy.insightLive} className="h-full">
              {activeFilterEntries.length === 0 ? (
                <p className="rounded-[0.85rem] border border-dashed border-white/10 bg-black/20 px-4 py-4 text-sm text-slate-400">{copy.noFilters}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {activeFilterEntries.map(([label, value]) => (
                    <span
                      key={`${label}-${value}`}
                      className="rounded-full border border-sky-400/20 bg-sky-400/10 px-3 py-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-sky-100"
                    >
                      {label}: {String(value)}
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-5 rounded-[0.85rem] border border-white/8 bg-black/20 p-4">
                <p className="text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-slate-500">Feed posture</p>
                <div className="mt-3 space-y-3">
                  {logs.slice(0, 3).map((row) => {
                    const tone = actionTone(row?.action)
                    return (
                      <div key={row.id} className="flex items-start gap-3 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-3">
                        <span className={clsx('mt-1 h-2.5 w-2.5 rounded-full', tone.accent)} />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-100">{row?.action || 'Unknown action'}</p>
                          <p className="mt-1 text-xs text-slate-400">
                            {row?.subject || 'Unknown subject'} {row?.subjectId ? `- ${shortId(row.subjectId)}` : ''}
                          </p>
                        </div>
                      </div>
                    )
                  })}
                  {logs.length === 0 && <p className="text-sm text-slate-500">{copy.noLogsHint}</p>}
                </div>
              </div>
            </SectionCard>
          </motion.div>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <motion.div custom={12} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-12">
            <SectionCard eyebrow="People" title={copy.topActors} description="The busiest identities across the current audit filters.">
              <RankedActorList
                items={actorRows}
                page={currentActorPage}
                pageCount={actorPageCount}
                onPrev={() => setActorPage((page) => Math.max(1, page - 1))}
                onNext={() => setActorPage((page) => Math.min(actorPageCount, page + 1))}
              />
            </SectionCard>
          </motion.div>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <motion.div custom={13} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-5 h-full">
            <SectionCard eyebrow="Roster" title={copy.rosterTitle} description={copy.rosterLead} className="h-full">
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  setUserPage(1)
                  setUserSearch(userQuery.trim())
                }}
                className="mb-4 flex flex-col gap-2 sm:flex-row"
              >
                <input
                  value={userQuery}
                  onChange={(event) => setUserQuery(event.target.value)}
                  placeholder={t('admin.searchPlaceholder')}
                  className="w-full rounded-lg border border-white/10 bg-black/20 px-4 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-600"
                />
                <button
                  type="submit"
                  disabled={usersLoading}
                  className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
                >
                  {usersLoading ? t('admin.loading') : t('admin.loadUsers')}
                </button>
              </form>

              <div className="grid grid-cols-3 gap-3">
                <div className="flex items-center justify-between gap-3 rounded-[0.8rem] border border-white/8 bg-black/20 px-4 py-3">
                  <p className="min-w-0 text-[0.64rem] uppercase tracking-[0.18em] text-slate-500">{copy.loadedUsers}</p>
                  <p className="shrink-0 text-2xl font-semibold text-slate-50">{stats.totalUsers}</p>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-[0.8rem] border border-white/8 bg-black/20 px-4 py-3">
                  <p className="min-w-0 text-[0.64rem] uppercase tracking-[0.18em] text-slate-500">{copy.adminCoverage}</p>
                  <p className="shrink-0 text-2xl font-semibold text-slate-50">{stats.adminUsers}</p>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-[0.8rem] border border-white/8 bg-black/20 px-4 py-3">
                  <p className="min-w-0 text-[0.64rem] uppercase tracking-[0.18em] text-slate-500">{copy.activeSubs}</p>
                  <p className="shrink-0 text-2xl font-semibold text-slate-50">{stats.activeSubs}</p>
                </div>
              </div>

              <div className="mt-4 space-y-3">
                {usersLoading ? (
                  <EmptyChartState label={t('admin.loading')} />
                ) : userRows.length === 0 ? (
                  <EmptyChartState label={copy.noUsersHint} />
                ) : (
                  userRows.map((user) => (
                    <UserCard
                      key={user.id}
                      user={user}
                      localeTag={localeTag}
                      busy={subLoadingByUserId.get(user.id) === true}
                      onToggle={toggleSubscription}
                    />
                  ))
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[0.8rem] border border-white/8 bg-black/20 px-4 py-3 text-sm text-slate-400">
                <p>
                  Page {userPage} / {userPageCount} | {userTotal} users
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setUserPage((page) => Math.max(1, page - 1))}
                    disabled={userPage <= 1 || usersLoading}
                    className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => setUserPage((page) => Math.min(userPageCount, page + 1))}
                    disabled={userPage >= userPageCount || usersLoading}
                    className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
                  >
                    Next
                  </button>
                </div>
              </div>
            </SectionCard>
          </motion.div>

          <motion.div custom={14} initial="hidden" animate="visible" variants={REVEAL} className="xl:col-span-7 h-full">
            <SectionCard
              eyebrow="Explorer"
              title={copy.explorerTitle}
              description={copy.explorerLead}
              className="h-full"
              actions={
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => goToAuditPage(auditPage - 1)}
                    disabled={auditPage <= 1 || loading}
                    className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => goToAuditPage(auditPage + 1)}
                    disabled={!nextCursor || loading}
                    className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white disabled:opacity-60"
                  >
                    Next
                  </button>
                </div>
              }
            >
              <div className="mb-4 flex flex-col gap-2 sm:flex-row">
                <input
                  value={auditSearch}
                  onChange={(event) => setAuditSearch(event.target.value)}
                  placeholder="Search action, subject, actor, id"
                  className="w-full rounded-lg border border-white/10 bg-black/20 px-4 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-600"
                />
              </div>

              <div className="overflow-hidden rounded-[0.95rem] border border-white/10 bg-black/20">
                <div className="grid grid-cols-12 gap-2 border-b border-white/8 px-4 py-3 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-slate-500">
                  <div className="col-span-3">{t('admin.colTime')}</div>
                  <div className="col-span-4">{t('admin.colActionName')}</div>
                  <div className="col-span-2">{t('admin.colSubject')}</div>
                  <div className="col-span-3">{t('admin.colActor')}</div>
                </div>

                <div>
                  {loading ? (
                    <div className="px-4 py-10 text-sm text-slate-400">{t('admin.loading')}</div>
                  ) : auditRows.length === 0 ? (
                    <div className="px-4 py-10 text-sm text-slate-400">{copy.noLogsHint}</div>
                  ) : (
                    auditRows.map((row) => {
                      const tone = actionTone(row?.action)
                      return (
                        <button
                          key={row.id}
                          type="button"
                          onClick={() => openLogDetails(row)}
                          className="grid w-full grid-cols-12 gap-2 border-b border-white/6 px-4 py-3 text-left transition hover:bg-white/[0.04]"
                        >
                          <div className="col-span-3 min-w-0">
                            <p className="truncate text-sm font-medium text-slate-100">{formatTimestamp(localeTag, row?.createdAt)}</p>
                            <p className="mt-1 text-xs text-slate-500">{formatRelativeTime(localeTag, row?.createdAt)}</p>
                          </div>
                          <div className="col-span-4 min-w-0">
                            <span className={clsx('inline-flex rounded-full border px-2.5 py-1 text-[0.62rem] font-semibold uppercase tracking-[0.16em]', tone.chip)}>
                              {describeAction(row?.action)}
                            </span>
                            <p className="mt-2 truncate text-sm text-slate-100">{row?.action || 'Unknown action'}</p>
                          </div>
                          <div className="col-span-2 min-w-0">
                            <p className="truncate text-sm text-slate-300">{row?.subject || '-'}</p>
                            <p className="mt-1 truncate text-xs text-slate-500">{row?.subjectId ? shortId(row.subjectId) : 'No subject id'}</p>
                          </div>
                          <div className="col-span-3 min-w-0">
                            <p className="truncate text-sm text-slate-300">{actorLabels.get(row?.actorUserId) || shortId(row?.actorUserId)}</p>
                            <p className="mt-1 truncate text-xs text-slate-500">{row?.id}</p>
                          </div>
                        </button>
                      )
                    })
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[0.8rem] border border-white/8 bg-black/20 px-4 py-3 text-sm text-slate-400">
                <p>
                  Page {auditPage} | showing {auditRows.length} rows
                </p>
                <p>{nextCursor ? t('admin.moreAvailable', { cursor: nextCursor }) : t('admin.endOfResults')}</p>
              </div>
            </SectionCard>
          </motion.div>
        </div>

        <motion.div custom={15} initial="hidden" animate="visible" variants={REVEAL}>
          <div className="rounded-[0.95rem] border border-white/8 bg-black/20 px-4 py-3 text-xs text-slate-400">{t('admin.footerNote')}</div>
        </motion.div>
      </div>

      {selectedLogId && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 md:items-center">
          <div className="w-full max-w-4xl overflow-hidden rounded-[1.15rem] border border-white/10 bg-[linear-gradient(180deg,rgba(15,23,42,0.96),rgba(2,6,23,0.98))] shadow-[0_42px_120px_-48px_rgba(0,0,0,1)]">
            <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-4">
              <div className="min-w-0">
                <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-slate-500">{t('admin.logDetail')}</p>
                <p className="mt-2 truncate text-lg font-semibold text-slate-50">{selectedLog?.action || selectedLogId}</p>
                <p className="mt-1 text-sm text-slate-400">{formatTimestamp(localeTag, selectedLog?.createdAt)}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedLogId('')
                  setSelectedLog(null)
                }}
                className="rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white"
              >
                {t('admin.close')}
              </button>
            </div>

            <div className="grid gap-4 px-5 py-5 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
              <div className="rounded-[0.95rem] border border-white/10 bg-white/[0.03] p-4">
                <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-slate-500">{copy.detailFields}</p>
                <div className="mt-4 space-y-3 text-sm">
                  {[
                    ['id', selectedLog?.id],
                    ['actorUserId', selectedLog?.actorUserId || '-'],
                    ['subject', selectedLog?.subject || '-'],
                    ['subjectId', selectedLog?.subjectId || '-'],
                    ['createdAt', String(selectedLog?.createdAt || '-')],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-start justify-between gap-4 border-b border-white/6 pb-3 last:border-b-0 last:pb-0">
                      <span className="shrink-0 text-slate-500">{label}</span>
                      <span className="min-w-0 text-right text-slate-100">{value}</span>
                    </div>
                  ))}
                </div>
                {selectedLogLoading && <p className="mt-4 text-xs text-slate-500">{t('admin.loadingDetails')}</p>}
              </div>

              <div className="rounded-[0.95rem] border border-white/10 bg-white/[0.03] p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-slate-500">{copy.detailMeta}</p>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(JSON.stringify(selectedMetadata, null, 2))}
                    className="rounded-md border border-white/12 bg-white/[0.04] px-3 py-2 text-[0.62rem] font-semibold uppercase tracking-[0.16em] text-slate-200 transition hover:border-white/20 hover:text-white"
                  >
                    {t('admin.copyJson')}
                  </button>
                </div>
                <pre className="mt-4 max-h-[60vh] overflow-auto rounded-[0.75rem] border border-white/10 bg-black/30 p-3 text-[0.74rem] leading-relaxed text-slate-200">
{JSON.stringify(selectedMetadata, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
