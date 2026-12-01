import { createClient, getAppProfile } from '@/lib/supabase/server'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Users, Briefcase, Receipt, TrendingUp, Clock, ArrowRight, Zap } from 'lucide-react'
import { formatCurrency, formatFullDate, getMelbourneHour, melbourneDateOnly, formatTime, toMelbourne } from '@/lib/format'
import { melbourneToUtcISO } from '@/lib/recurring'
import { AiInsightsCard } from '@/components/ai/ai-insights-card'
import { computeSpeedToLead, formatSpeedToLead } from '@/lib/speed-to-lead'
import { StatusBadge, EmptyRow, jobStatusStyle, invoiceStatusStyle } from '@/components/dashboard/dashboard-shared'
import { MobileManagerDashboard } from '@/components/dashboard/mobile-manager-dashboard'
import { MobileFieldDashboard, type FieldJob } from '@/components/dashboard/mobile-field-dashboard'
import type { PickerContact } from '@/components/contacts/contact-picker'
import Link from 'next/link'

// UTC instant (as ms) marking the start of the Melbourne calendar month that is
// `offset` months before the current one. offset=0 is the start of this month.
function monthStartMs(base: Date, offset: number): number {
  const d = new Date(base.getFullYear(), base.getMonth() - offset, 1)
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
  return new Date(melbourneToUtcISO(dateStr, '00:00')).getTime()
}

export default async function DashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const profile = await getAppProfile(user!.id)
  const orgId = profile?.org_id

  // 7 boundaries -> 6 trailing calendar months (Melbourne), the oldest first.
  const nowMelbourne = toMelbourne(new Date())
  const monthBoundaries = Array.from({ length: 7 }, (_, i) => monthStartMs(nowMelbourne, 5 - i))

  const [
    { count: activeClients },
    { data: todayJobsRaw },
    { data: outstandingInvoices },
    { data: recentInvoices },
    { data: payments },
    speedToLead,
  ] = await Promise.all([
    supabase.from('contacts').select('*', { count: 'exact', head: true })
      .eq('org_id', orgId).eq('status', 'active'),
    supabase.from('jobs').select(`
      id, job_number, title, status, scheduled_start, scheduled_end, assigned_users,
      contacts!jobs_contact_id_fkey(first_name, last_name),
      properties!jobs_property_id_fkey(address_line1, suburb, state, lat, lng)
    `)
      .eq('org_id', orgId)
      .gte('scheduled_start', melbourneDateOnly())
      .lt('scheduled_start', melbourneDateOnly(new Date(Date.now() + 86400000)))
      .order('scheduled_start'),
    supabase.from('invoices').select('total, amount_paid, status')
      .eq('org_id', orgId)
      .in('status', ['sent', 'viewed', 'partial', 'overdue']),
    supabase.from('invoices').select('id, invoice_number, total, status, contact_id, contacts(first_name, last_name)')
      .eq('org_id', orgId)
      .order('created_at', { ascending: false })
      .limit(5),
    supabase.from('payments').select('amount, recorded_at')
      .eq('org_id', orgId)
      .gte('recorded_at', new Date(monthBoundaries[0]).toISOString())
      .lt('recorded_at', new Date(monthBoundaries[6]).toISOString()),
    orgId ? computeSpeedToLead(supabase, orgId) : Promise.resolve({ medianMinutes: null, sampleSize: 0 }),
  ])

  const outstanding = outstandingInvoices?.reduce((sum, inv) => sum + (inv.total - inv.amount_paid), 0) ?? 0
  const overdueCount = outstandingInvoices?.filter(inv => inv.status === 'overdue').length ?? 0

  // Bucket payments into the 6 trailing calendar months for the revenue sparkline + MTD figure.
  const revenueSparkline = Array.from({ length: 6 }, (_, j) =>
    (payments ?? [])
      .filter(p => {
        const t = new Date(p.recorded_at).getTime()
        return t >= monthBoundaries[j] && t < monthBoundaries[j + 1]
      })
      .reduce((sum, p) => sum + p.amount, 0)
  )
  const revenueThisMonth = revenueSparkline[5]
  const revenueLastMonth = revenueSparkline[4]
  const revenueTrendPct = revenueLastMonth > 0
    ? ((revenueThisMonth - revenueLastMonth) / revenueLastMonth) * 100
    : (revenueThisMonth > 0 ? null : 0)

  // Normalise joins (Supabase returns arrays for to-one FK joins).
  const todayJobs = (todayJobsRaw ?? []).map(job => ({
    ...job,
    contacts: Array.isArray(job.contacts) ? job.contacts[0] ?? null : job.contacts,
    properties: Array.isArray(job.properties) ? job.properties[0] ?? null : job.properties,
  }))

  const firstName = profile?.full_name?.split(' ')[0] ?? 'there'
  const hour = getMelbourneHour()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  // --- Field-role derived data (computed client-side from the same today-jobs
  // fetch above, filtered to jobs assigned to this user — no extra query) ---
  let fieldData: {
    nextJob: FieldJob | null
    remainingJobs: FieldJob[]
    completedToday: number
    totalToday: number
    activeTimesheet: { id: string; clocked_in_at: string } | null
  } | null = null

  if (profile?.role === 'field') {
    const myJobs: FieldJob[] = todayJobs
      .filter(job => (job.assigned_users ?? []).includes(profile.id))
      .map(job => ({
        id: job.id,
        title: job.title,
        status: job.status,
        scheduled_start: job.scheduled_start,
        scheduled_end: job.scheduled_end,
        contact: job.contacts,
        property: job.properties,
      }))

    const nextJob = myJobs.find(j => j.status === 'in_progress') ?? myJobs.find(j => j.status === 'scheduled') ?? null
    const remainingJobs = myJobs.filter(j => j.id !== nextJob?.id && ['scheduled', 'in_progress'].includes(j.status))
    const completedToday = myJobs.filter(j => ['completed', 'invoiced', 'paid'].includes(j.status)).length

    const { data: myActive } = await supabase
      .from('timesheets')
      .select('id, clocked_in_at')
      .eq('user_id', profile.id)
      .is('clocked_out_at', null)
      .order('clocked_in_at', { ascending: false })
      .limit(1)
      .single()

    fieldData = { nextJob, remainingJobs, completedToday, totalToday: myJobs.length, activeTimesheet: myActive ?? null }
  }

  // Contacts + team list for the mobile "Schedule Job" quick-add — only
  // needed off the manager dashboard, so skip the fetch for field users.
  let quickScheduleData: { contacts: PickerContact[]; teamMembers: { id: string; full_name: string }[] } | null = null
  if (profile?.role !== 'field') {
    const [{ data: contactsList }, { data: teamMembersList }] = await Promise.all([
      supabase.from('contacts').select('id, first_name, last_name, email, phone').eq('org_id', orgId).order('first_name'),
      supabase.from('users').select('id, full_name').eq('org_id', orgId).eq('is_active', true),
    ])
    quickScheduleData = { contacts: contactsList ?? [], teamMembers: teamMembersList ?? [] }
  }

  return (
    <div className="space-y-8 max-w-7xl">

      {/* Page header */}
      <div style={{ borderBottom: '1px solid rgba(44,62,80,0.1)' }} className="pb-6">
        <p style={{ color: '#76A58F', letterSpacing: '0.2em' }} className="text-[10px] uppercase mb-1">{greeting}</p>
        <h1 style={{ fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", color: '#2C3E50' }} className="text-4xl font-light">{firstName}</h1>
        <p style={{ color: '#74808B' }} className="text-sm mt-1">
          {formatFullDate()}
        </p>
      </div>

      {/* Mobile dashboard — role-specific */}
      <div className="md:hidden">
        {profile?.role === 'field' && fieldData ? (
          <MobileFieldDashboard
            nextJob={fieldData.nextJob}
            remainingJobs={fieldData.remainingJobs}
            completedToday={fieldData.completedToday}
            totalToday={fieldData.totalToday}
            activeTimesheet={fieldData.activeTimesheet}
            formatTime={formatTime}
          />
        ) : (
          <MobileManagerDashboard
            activeClients={activeClients ?? 0}
            jobsToday={todayJobs.length}
            revenueThisMonth={revenueThisMonth}
            revenueTrendPct={revenueTrendPct}
            revenueSparkline={revenueSparkline}
            outstanding={outstanding}
            overdueCount={overdueCount}
            speedToLeadMinutes={speedToLead.medianMinutes}
            speedToLeadSample={speedToLead.sampleSize}
            todayJobs={todayJobs}
            recentInvoices={recentInvoices ?? []}
            formatTime={formatTime}
            orgId={orgId ?? ''}
            contacts={quickScheduleData?.contacts ?? []}
            teamMembers={quickScheduleData?.teamMembers ?? []}
          />
        )}
      </div>

      {/* Desktop dashboard */}
      <div className="hidden md:block space-y-8">
        {/* Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <MetricCard
            icon={<Users className="w-4 h-4" style={{ color: '#76A58F' }} />}
            label="Active Clients"
            value={String(activeClients ?? 0)}
            sub="total clients"
            accent="#76A58F"
          />
          <MetricCard
            icon={<Briefcase className="w-4 h-4" style={{ color: '#2C3E50' }} />}
            label="Jobs Today"
            value={String(todayJobs.length)}
            sub="scheduled"
            accent="#2C3E50"
          />
          <MetricCard
            icon={<Receipt className="w-4 h-4" style={{ color: '#b45309' }} />}
            label="Outstanding"
            value={formatCurrency(outstanding)}
            sub="unpaid invoices"
            accent="#b45309"
          />
          <MetricCard
            icon={<TrendingUp className="w-4 h-4" style={{ color: '#76A58F' }} />}
            label="MTD Revenue"
            value={formatCurrency(revenueThisMonth)}
            sub="this month"
            accent="#76A58F"
          />
          <MetricCard
            icon={<Zap className="w-4 h-4" style={{ color: '#2563eb' }} />}
            label="Speed to Lead"
            value={formatSpeedToLead(speedToLead.medianMinutes)}
            sub={speedToLead.sampleSize > 0 ? `median · last ${speedToLead.sampleSize} leads` : 'no leads responded to yet'}
            accent="#2563eb"
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Today's Schedule */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2" style={{ color: '#2C3E50', fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", fontSize: '18px', fontWeight: 400 }}>
                  <Clock className="w-4 h-4" style={{ color: '#76A58F' }} />
                  Today&apos;s Schedule
                </CardTitle>
                <Link href="/schedule" style={{ color: '#76A58F' }} className="flex items-center gap-1 text-xs hover:opacity-70 transition-opacity">
                  View all <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            </CardHeader>
            <CardContent className="space-y-1 pb-4">
              {todayJobs.length > 0 ? todayJobs.map((job, i) => (
                <div
                  key={job.id}
                  style={{
                    backgroundColor: i % 2 === 0 ? '#fff' : '#F5F0EB',
                    borderBottom: '1px solid rgba(44,62,80,0.06)',
                  }}
                  className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-[#EDE8E2] group"
                >
                  <div className="flex-1 min-w-0">
                    <p style={{ color: '#1C2A35' }} className="text-sm truncate group-hover:text-[#2C3E50]">{job.title}</p>
                    <p style={{ color: '#74808B' }} className="text-xs">
                      {job.scheduled_start ? formatTime(job.scheduled_start) : 'No time set'}
                    </p>
                  </div>
                  <StatusBadge info={jobStatusStyle[job.status] ?? { variant: 'secondary', label: job.status }} />
                </div>
              )) : (
                <EmptyRow icon={<Clock className="w-5 h-5" />} message="No jobs scheduled today" />
              )}
            </CardContent>
          </Card>

          {/* Recent Invoices */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2" style={{ color: '#2C3E50', fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", fontSize: '18px', fontWeight: 400 }}>
                  <Receipt className="w-4 h-4" style={{ color: '#76A58F' }} />
                  Recent Invoices
                </CardTitle>
                <Link href="/invoices" style={{ color: '#76A58F' }} className="flex items-center gap-1 text-xs hover:opacity-70 transition-opacity">
                  View all <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            </CardHeader>
            <CardContent className="space-y-1 pb-4">
              {recentInvoices && recentInvoices.length > 0 ? recentInvoices.map((inv, i) => {
                const contact = Array.isArray(inv.contacts) ? inv.contacts[0] : inv.contacts
                return (
                  <div
                    key={inv.id}
                    style={{
                      backgroundColor: i % 2 === 0 ? '#fff' : '#F5F0EB',
                      borderBottom: '1px solid rgba(44,62,80,0.06)',
                    }}
                    className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-[#EDE8E2]"
                  >
                    <div className="flex-1 min-w-0">
                      <p style={{ color: '#1C2A35' }} className="text-sm font-medium">{inv.invoice_number ?? 'Draft'}</p>
                      <p style={{ color: '#74808B' }} className="text-xs">
                        {contact ? `${contact.first_name} ${contact.last_name}` : 'Unknown'}
                      </p>
                    </div>
                    <div className="text-right space-y-1">
                      <p style={{ color: '#1C2A35', fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)" }} className="text-base font-normal">{formatCurrency(inv.total)}</p>
                      <StatusBadge info={invoiceStatusStyle[inv.status] ?? { variant: 'secondary', label: inv.status }} />
                    </div>
                  </div>
                )
              }) : (
                <EmptyRow icon={<Receipt className="w-5 h-5" />} message="No invoices yet" />
              )}
            </CardContent>
          </Card>
        </div>

        {/* Quick Actions */}
        <div>
          <p style={{ color: '#74808B', letterSpacing: '0.2em' }} className="text-[10px] uppercase mb-3">Quick Actions</p>
          <div className="flex flex-wrap gap-2">
            {[
              { label: 'New Job',     href: '/jobs/new',     primary: true },
              { label: 'New Quote',   href: '/quotes/new',   primary: false },
              { label: 'New Contact', href: '/contacts/new', primary: false },
              { label: 'Clock In',    href: '/clock',     primary: false },
              { label: 'Field Map',   href: '/field-map', primary: false },
            ].map(action => (
              <a
                key={action.label}
                href={action.href}
                style={action.primary
                  ? { backgroundColor: '#2C3E50', color: '#fff', letterSpacing: '0.1em' }
                  : { backgroundColor: '#fff', color: '#2C3E50', border: '1px solid rgba(44,62,80,0.15)', letterSpacing: '0.1em' }
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs uppercase font-normal transition-all hover:opacity-80 active:scale-[0.98]"
              >
                {action.label}
              </a>
            ))}
          </div>
        </div>
      </div>

      {/* AI Insights — one shared instance for both breakpoints: it's a client
          component that fetches on mount regardless of CSS visibility, so two
          copies (one per breakpoint) would fire /api/ai/insights twice on
          every load. That's a live ~3.5-4.5s LLM call, so duplicating it was
          a real chunk of "the app feels slow" — not worth a tidier ordering
          on desktop. */}
      <AiInsightsCard />
    </div>
  )
}

function MetricCard({ icon, label, value, sub, accent }: { icon: React.ReactNode; label: string; value: string; sub: string; accent: string }) {
  return (
    <Card>
      <CardContent className="p-5">
        <div style={{ borderTop: `2px solid ${accent}` }} className="pt-4">
          <div className="flex items-start justify-between mb-3">
            <p style={{ color: '#74808B', letterSpacing: '0.15em' }} className="text-[9px] uppercase">{label}</p>
            <div style={{ color: accent }} className="opacity-70">{icon}</div>
          </div>
          <p style={{ fontFamily: "var(--font-cormorant, 'Cormorant Garamond', Georgia, serif)", color: '#2C3E50', lineHeight: 1 }} className="text-4xl font-light">{value}</p>
          <p style={{ color: '#74808B' }} className="text-xs mt-2">{sub}</p>
        </div>
      </CardContent>
    </Card>
  )
}
