import Link from 'next/link'
import { MapPin, Clock, ArrowRight, ExternalLink, ListChecks } from 'lucide-react'
import { ClockWidget } from '@/components/timeclock/clock-widget'
import { C, StatusBadge, EmptyRow, jobStatusStyle } from './dashboard-shared'

interface JobContact { first_name: string; last_name: string }
interface JobProperty { address_line1: string; suburb: string; state: string; lat: number | null; lng: number | null }
export interface FieldJob {
  id: string
  title: string
  status: string
  scheduled_start: string | null
  scheduled_end: string | null
  contact: JobContact | null
  property: JobProperty | null
}

interface Props {
  nextJob: FieldJob | null
  remainingJobs: FieldJob[]
  completedToday: number
  totalToday: number
  activeTimesheet: { id: string; clocked_in_at: string } | null
  formatTime: (d: string | null | undefined) => string
}

export function MobileFieldDashboard({ nextJob, remainingJobs, completedToday, totalToday, activeTimesheet, formatTime }: Props) {
  const progressPct = totalToday > 0 ? Math.round((completedToday / totalToday) * 100) : 0

  return (
    <div className="space-y-6">
      {/* Next job hero */}
      <div style={{ backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.09)', borderTop: `3px solid ${C.sage}` }} className="p-4">
        <p style={{ color: C.muted, letterSpacing: '0.15em' }} className="text-[9px] uppercase mb-2">
          {nextJob?.status === 'in_progress' ? 'Current Job' : 'Next Job'}
        </p>
        {nextJob ? (
          <>
            <div className="flex items-start justify-between gap-2">
              <p style={{ fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", color: C.navy }} className="text-2xl font-light leading-tight">
                {nextJob.title}
              </p>
              <StatusBadge info={jobStatusStyle[nextJob.status] ?? { variant: 'secondary', label: nextJob.status }} />
            </div>
            <p style={{ color: C.muted }} className="text-sm mt-1">
              {nextJob.scheduled_start ? formatTime(nextJob.scheduled_start) : 'No time set'}
              {nextJob.scheduled_end ? ` – ${formatTime(nextJob.scheduled_end)}` : ''}
              {nextJob.contact ? ` · ${nextJob.contact.first_name} ${nextJob.contact.last_name}` : ''}
            </p>

            {nextJob.property && (
              <div className="flex items-start gap-2 mt-3">
                <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" style={{ color: C.sage }} />
                <p style={{ color: '#1C2A35' }} className="text-xs">
                  {nextJob.property.address_line1}, {nextJob.property.suburb} {nextJob.property.state}
                </p>
              </div>
            )}

            <div className="flex items-center gap-4 mt-3">
              <Link href={`/jobs/${nextJob.id}`} style={{ color: C.navy }} className="text-xs uppercase tracking-wide flex items-center gap-1 hover:opacity-70">
                View Job <ArrowRight className="w-3 h-3" />
              </Link>
              {nextJob.property?.lat && nextJob.property?.lng && (
                <a href={`https://maps.google.com/?q=${nextJob.property.lat},${nextJob.property.lng}`} target="_blank" rel="noopener noreferrer"
                  style={{ color: C.sage }} className="text-xs uppercase tracking-wide flex items-center gap-1 hover:opacity-70">
                  Navigate <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </>
        ) : (
          <p style={{ color: C.muted }} className="text-sm py-2">No jobs left scheduled today</p>
        )}
      </div>

      {/* Clock in/out */}
      <ClockWidget jobId={nextJob?.id} jobTitle={nextJob?.title} activeTimesheet={activeTimesheet} />

      {/* Today's progress */}
      {totalToday > 0 && (
        <div style={{ backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.09)' }} className="p-4">
          <div className="flex items-center justify-between mb-2">
            <p style={{ color: C.navy, fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", fontSize: 17 }} className="flex items-center gap-2">
              <ListChecks className="w-4 h-4" style={{ color: C.sage }} />Today&apos;s Progress
            </p>
            <p style={{ color: C.muted }} className="text-xs">{completedToday} of {totalToday} done</p>
          </div>
          <div style={{ backgroundColor: '#EDE8E2', height: 6 }}>
            <div style={{ backgroundColor: C.sage, height: 6, width: `${progressPct}%`, transition: 'width 0.3s' }} />
          </div>
        </div>
      )}

      {/* Rest of today */}
      <div style={{ backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.09)' }}>
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <p className="flex items-center gap-2" style={{ color: C.navy, fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", fontSize: 17 }}>
            <Clock className="w-4 h-4" style={{ color: C.sage }} />Later Today
          </p>
          <Link href="/schedule" style={{ color: C.sage }} className="flex items-center gap-1 text-xs hover:opacity-70 transition-opacity">
            Full schedule <ArrowRight className="w-3 h-3" />
          </Link>
        </div>
        <div className="pb-2">
          {remainingJobs.length > 0 ? remainingJobs.slice(0, 4).map((job, i) => (
            <div key={job.id}
              style={{ backgroundColor: i % 2 === 0 ? '#fff' : '#F5F0EB', borderBottom: '1px solid rgba(44,62,80,0.06)' }}
              className="flex items-center gap-3 px-4 py-2.5">
              <div className="flex-1 min-w-0">
                <p style={{ color: '#1C2A35' }} className="text-sm truncate">{job.title}</p>
                <p style={{ color: C.muted }} className="text-xs">{job.scheduled_start ? formatTime(job.scheduled_start) : 'No time set'}</p>
              </div>
              <StatusBadge info={jobStatusStyle[job.status] ?? { variant: 'secondary', label: job.status }} />
            </div>
          )) : <EmptyRow icon={<Clock className="w-5 h-5" />} message="Nothing else scheduled today" />}
        </div>
      </div>
    </div>
  )
}
