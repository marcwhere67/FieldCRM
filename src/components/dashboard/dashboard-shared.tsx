// Shared between the desktop dashboard (page.tsx) and the two mobile dashboard
// variants (mobile-manager-dashboard.tsx, mobile-field-dashboard.tsx) so the
// status-colour conventions and small building blocks stay in one place.

export const C = { navy: '#2C3E50', sage: '#76A58F', muted: '#74808B', cream: '#F5F0EB', amber: '#b45309', red: '#dc2626' }

export const jobStatusStyle: Record<string, { variant: string; label: string }> = {
  draft:       { variant: 'secondary', label: 'Draft' },
  scheduled:   { variant: 'blue',     label: 'Scheduled' },
  in_progress: { variant: 'amber',    label: 'In Progress' },
  completed:   { variant: 'sage',     label: 'Completed' },
  cancelled:   { variant: 'red',      label: 'Cancelled' },
  invoiced:    { variant: 'purple',   label: 'Invoiced' },
  paid:        { variant: 'sage',     label: 'Paid' },
}

export const invoiceStatusStyle: Record<string, { variant: string; label: string }> = {
  draft:   { variant: 'secondary', label: 'Draft' },
  sent:    { variant: 'blue',      label: 'Sent' },
  viewed:  { variant: 'navy',      label: 'Viewed' },
  partial: { variant: 'amber',     label: 'Partial' },
  paid:    { variant: 'sage',      label: 'Paid' },
  overdue: { variant: 'red',       label: 'Overdue' },
  void:    { variant: 'secondary', label: 'Void' },
}

export function StatusBadge({ info }: { info: { variant: string; label: string } }) {
  const styles: Record<string, { bg: string; color: string; border: string }> = {
    secondary: { bg: '#EDE8E2',                  color: '#4A5A65', border: 'transparent' },
    sage:      { bg: 'rgba(118,165,143,0.12)',    color: '#5d8c76', border: 'rgba(118,165,143,0.3)' },
    navy:      { bg: 'rgba(44,62,80,0.08)',       color: '#2C3E50', border: 'rgba(44,62,80,0.15)' },
    amber:     { bg: 'rgba(217,119,6,0.08)',      color: '#b45309', border: 'rgba(217,119,6,0.2)' },
    red:       { bg: 'rgba(220,38,38,0.08)',      color: '#dc2626', border: 'rgba(220,38,38,0.2)' },
    blue:      { bg: 'rgba(37,99,235,0.08)',      color: '#2563eb', border: 'rgba(37,99,235,0.2)' },
    purple:    { bg: 'rgba(124,58,237,0.08)',     color: '#7c3aed', border: 'rgba(124,58,237,0.2)' },
  }
  const s = styles[info.variant] ?? styles.secondary
  return (
    <span
      style={{ backgroundColor: s.bg, color: s.color, border: `1px solid ${s.border}`, letterSpacing: '0.08em' }}
      className="inline-flex items-center px-2 py-0.5 text-[9px] uppercase font-normal shrink-0"
    >
      {info.label}
    </span>
  )
}

export function EmptyRow({ icon, message }: { icon: React.ReactNode; message: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-10 gap-3" style={{ color: C.muted }}>
      <div style={{ color: 'rgba(44,62,80,0.15)' }} className="w-10 h-10 flex items-center justify-center">
        {icon}
      </div>
      <p className="text-xs">{message}</p>
    </div>
  )
}

/** Tiny area+line sparkline. Pure SVG, no client JS or charting lib needed for 4-8 points. */
export function Sparkline({ values, color, height = 28, width = 72 }: { values: number[]; color: string; height?: number; width?: number }) {
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const step = width / (values.length - 1)
  const points = values.map((v, i) => {
    const x = i * step
    const y = height - ((v - min) / range) * (height - 4) - 2
    return [x, y]
  })
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const area = `0,${height} ${line} ${width},${height}`
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0">
      <polygon points={area} fill={color} opacity={0.12} />
      <polyline points={line} fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** ▲12% / ▼4% style delta, coloured by whether the change is favourable. */
export function TrendBadge({ pct, goodWhenUp = true }: { pct: number | null; goodWhenUp?: boolean }) {
  if (pct === null || !Number.isFinite(pct)) return null
  const up = pct >= 0
  const favourable = up === goodWhenUp
  const color = pct === 0 ? C.muted : favourable ? C.sage : C.red
  return (
    <span style={{ color, fontSize: 11, fontWeight: 600 }} className="inline-flex items-center gap-0.5">
      {pct !== 0 && (up ? '▲' : '▼')} {Math.abs(pct).toFixed(0)}%
    </span>
  )
}
