import Link from 'next/link'
import { Clock, Receipt, ArrowRight, Briefcase, Zap, Users } from 'lucide-react'
import { formatCurrency } from '@/lib/format'
import { formatSpeedToLead } from '@/lib/speed-to-lead'
import { C, StatusBadge, EmptyRow, Sparkline, TrendBadge, jobStatusStyle, invoiceStatusStyle } from './dashboard-shared'
import { QuickScheduleButton } from '@/components/jobs/quick-schedule-modal'
import type { PickerContact } from '@/components/contacts/contact-picker'

interface TodayJob { id: string; title: string; status: string; scheduled_start: string | null }
type Contact = { first_name: string; last_name: string }
interface RecentInvoice { id: string; invoice_number: string | null; total: number; status: string; contacts: Contact | Contact[] | null }
interface TeamMember { id: string; full_name: string }

interface Props {
  activeClients: number
  jobsToday: number
  revenueThisMonth: number
  revenueTrendPct: number | null
  revenueSparkline: number[]
  outstanding: number
  overdueCount: number
  speedToLeadMinutes: number | null
  speedToLeadSample: number
  todayJobs: TodayJob[]
  recentInvoices: RecentInvoice[]
  formatTime: (d: string | null | undefined) => string
  orgId: string
  contacts: PickerContact[]
  teamMembers: TeamMember[]
}

export function MobileManagerDashboard({
  activeClients, jobsToday, revenueThisMonth, revenueTrendPct, revenueSparkline,
  outstanding, overdueCount, speedToLeadMinutes, speedToLeadSample, todayJobs, recentInvoices, formatTime,
  orgId, contacts, teamMembers,
}: Props) {
  return (
    <div className="space-y-6">
      {/* Swipeable hero stats */}
      <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory -mx-4 px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
        <HeroCard accent={C.sage} label="Revenue" sub="this month">
          <p style={{ fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", color: C.navy }} className="text-3xl font-light leading-none">
            {formatCurrency(revenueThisMonth)}
          </p>
          <div className="flex items-center gap-2 mt-2">
            {revenueTrendPct === null && revenueThisMonth > 0
              ? <span style={{ color: C.sage, fontSize: 11, fontWeight: 600 }}>New</span>
              : <TrendBadge pct={revenueTrendPct} />}
            <Sparkline values={revenueSparkline} color={C.sage} />
          </div>
        </HeroCard>

        <HeroCard accent={C.amber} label="Outstanding" sub={overdueCount > 0 ? `${overdueCount} overdue` : 'unpaid invoices'}>
          <p style={{ fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", color: overdueCount > 0 ? C.red : C.navy }} className="text-3xl font-light leading-none">
            {formatCurrency(outstanding)}
          </p>
          <Link href="/finances" style={{ color: C.muted }} className="text-[11px] mt-2 inline-flex items-center gap-1 hover:opacity-70">
            Review <ArrowRight className="w-3 h-3" />
          </Link>
        </HeroCard>

        <HeroCard accent={C.navy} label="Jobs Today" sub="scheduled" icon={<Briefcase className="w-3.5 h-3.5" style={{ color: C.navy }} />}>
          <p style={{ fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", color: C.navy }} className="text-3xl font-light leading-none">
            {jobsToday}
          </p>
          <Link href="/schedule" style={{ color: C.muted }} className="text-[11px] mt-2 inline-flex items-center gap-1 hover:opacity-70">
            View schedule <ArrowRight className="w-3 h-3" />
          </Link>
        </HeroCard>

        <HeroCard accent="#2563eb" label="Speed to Lead" sub={speedToLeadSample > 0 ? `last ${speedToLeadSample} leads` : 'no data yet'} icon={<Zap className="w-3.5 h-3.5" style={{ color: '#2563eb' }} />}>
          <p style={{ fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", color: C.navy }} className="text-3xl font-light leading-none">
            {formatSpeedToLead(speedToLeadMinutes)}
          </p>
          <p style={{ color: C.muted }} className="text-[11px] mt-2">median response</p>
        </HeroCard>

        <HeroCard accent="#76A58F" label="Active Clients" sub="total clients" icon={<Users className="w-3.5 h-3.5" style={{ color: C.sage }} />}>
          <p style={{ fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", color: C.navy }} className="text-3xl font-light leading-none">
            {activeClients}
          </p>
          <Link href="/contacts" style={{ color: C.muted }} className="text-[11px] mt-2 inline-flex items-center gap-1 hover:opacity-70">
            View contacts <ArrowRight className="w-3 h-3" />
          </Link>
        </HeroCard>
      </div>

      {/* Today's Schedule (condensed) */}
      <Section title="Today's Schedule" icon={<Clock className="w-4 h-4" style={{ color: C.sage }} />} href="/schedule">
        {todayJobs.length > 0 ? todayJobs.slice(0, 4).map((job, i) => (
          <Row key={job.id} i={i}>
            <div className="flex-1 min-w-0">
              <p style={{ color: '#1C2A35' }} className="text-sm truncate">{job.title}</p>
              <p style={{ color: C.muted }} className="text-xs">{job.scheduled_start ? formatTime(job.scheduled_start) : 'No time set'}</p>
            </div>
            <StatusBadge info={jobStatusStyle[job.status] ?? { variant: 'secondary', label: job.status }} />
          </Row>
        )) : <EmptyRow icon={<Clock className="w-5 h-5" />} message="No jobs scheduled today" />}
      </Section>

      {/* Recent Invoices (condensed) */}
      <Section title="Recent Invoices" icon={<Receipt className="w-4 h-4" style={{ color: C.sage }} />} href="/invoices">
        {recentInvoices.length > 0 ? recentInvoices.slice(0, 4).map((inv, i) => {
          const contact = Array.isArray(inv.contacts) ? inv.contacts[0] ?? null : inv.contacts
          return (
            <Row key={inv.id} i={i}>
              <div className="flex-1 min-w-0">
                <p style={{ color: '#1C2A35' }} className="text-sm font-medium">{inv.invoice_number ?? 'Draft'}</p>
                <p style={{ color: C.muted }} className="text-xs">{contact ? `${contact.first_name} ${contact.last_name}` : 'Unknown'}</p>
              </div>
              <div className="text-right space-y-1">
                <p style={{ color: '#1C2A35', fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)" }} className="text-base font-normal">{formatCurrency(inv.total)}</p>
                <StatusBadge info={invoiceStatusStyle[inv.status] ?? { variant: 'secondary', label: inv.status }} />
              </div>
            </Row>
          )
        }) : <EmptyRow icon={<Receipt className="w-5 h-5" />} message="No invoices yet" />}
      </Section>

      {/* Quick Actions — trimmed to actions NOT already in the bottom tab bar */}
      <div>
        <p style={{ color: C.muted, letterSpacing: '0.2em' }} className="text-[10px] uppercase mb-3">Quick Actions</p>
        <div className="flex flex-wrap gap-2">
          <QuickScheduleButton orgId={orgId} contacts={contacts} teamMembers={teamMembers} />
          {[
            { label: 'New Job',     href: '/jobs/new',     primary: false },
            { label: 'New Quote',   href: '/quotes/new',   primary: false },
            { label: 'New Contact', href: '/contacts/new', primary: false },
            { label: 'Reports',     href: '/reports',      primary: false },
          ].map(action => (
            <a key={action.label} href={action.href}
              style={action.primary
                ? { backgroundColor: C.navy, color: '#fff', letterSpacing: '0.1em' }
                : { backgroundColor: '#fff', color: C.navy, border: '1px solid rgba(44,62,80,0.15)', letterSpacing: '0.1em' }}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs uppercase font-normal transition-all hover:opacity-80 active:scale-[0.98]">
              {action.label}
            </a>
          ))}
        </div>
      </div>
    </div>
  )
}

function HeroCard({ accent, label, sub, icon, children }: { accent: string; label: string; sub: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div
      style={{ backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.09)', borderTop: `3px solid ${accent}` }}
      className="snap-center shrink-0 w-[72%] p-4"
    >
      <div className="flex items-center justify-between mb-2">
        <p style={{ color: C.muted, letterSpacing: '0.15em' }} className="text-[9px] uppercase">{label}</p>
        {icon}
      </div>
      {children}
      <p style={{ color: C.muted }} className="text-[10px] mt-1">{sub}</p>
    </div>
  )
}

function Section({ title, icon, href, children }: { title: string; icon: React.ReactNode; href: string; children: React.ReactNode }) {
  return (
    <div style={{ backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.09)' }}>
      <div className="flex items-center justify-between px-4 pt-4 pb-2">
        <p className="flex items-center gap-2" style={{ color: C.navy, fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", fontSize: 17 }}>
          {icon}{title}
        </p>
        <Link href={href} style={{ color: C.sage }} className="flex items-center gap-1 text-xs hover:opacity-70 transition-opacity">
          View all <ArrowRight className="w-3 h-3" />
        </Link>
      </div>
      <div className="pb-2">{children}</div>
    </div>
  )
}

function Row({ i, children }: { i: number; children: React.ReactNode }) {
  return (
    <div
      style={{ backgroundColor: i % 2 === 0 ? '#fff' : '#F5F0EB', borderBottom: '1px solid rgba(44,62,80,0.06)' }}
      className="flex items-center gap-3 px-4 py-2.5"
    >
      {children}
    </div>
  )
}
