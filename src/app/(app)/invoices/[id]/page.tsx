import { redirect } from 'next/navigation'
import { createClient, getAppProfile } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import { InvoiceDetail } from '@/components/invoices/invoice-detail'

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  const profile = await getAppProfile(user!.id)
  if (!profile) return redirect('/login')

  const { data: invoice } = await supabase
    .from('invoices')
    .select(`
      *,
      contacts!invoices_contact_id_fkey(id, first_name, last_name, email, invoice_email, cc_email, phone, address_line1, address_line2, suburb, state, postcode, tac_claim_number, date_of_birth, tac_date_of_accident),
      jobs!invoices_job_id_fkey(id, title),
      quotes!invoices_quote_id_fkey(id, quote_number)
    `)
    .eq('id', id)
    .eq('org_id', profile!.org_id)
    .single()

  if (!invoice) notFound()

  const { data: org } = await supabase
    .from('organisations')
    .select('name, abn, email, phone, address, logo_url, default_payment_terms_days, provider_name, provider_type, provider_medicare_stem, tac_invoice_email')
    .eq('id', profile!.org_id)
    .single()

  // Payments recorded against this invoice (for history + receipt downloads)
  const { data: payments } = await supabase
    .from('payments')
    .select('id, receipt_number, amount, method, recorded_at, reference')
    .eq('invoice_id', id)
    .order('recorded_at', { ascending: false })

  // If this is a final invoice, find the deposit invoice for this job
  let depositInvoice = null
  if (invoice.job_id && invoice.invoice_type === 'final') {
    const { data } = await supabase
      .from('invoices')
      .select('id, invoice_number, total, status, paid_at')
      .eq('job_id', invoice.job_id)
      .eq('invoice_type', 'deposit')
      .single()
    depositInvoice = data
  }

  return (
    <InvoiceDetail
      invoice={invoice}
      org={org}
      orgId={profile!.org_id}
      depositInvoice={depositInvoice}
      payments={payments ?? []}
    />
  )
}
