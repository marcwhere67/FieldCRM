import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

// Global search across clients + quotes + invoices for the top-bar search.
// Quotes/invoices match on their number OR on a matching client (so
// "the Hendersons" finds their quote), scoped to the caller's org.
export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: profile } = await supabase.from('users').select('org_id').eq('supabase_auth_id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // Strip characters that would break the PostgREST .or() filter grammar.
  const s = (req.nextUrl.searchParams.get('q') ?? '').replace(/[(),%*]/g, ' ').trim()
  if (s.length < 2) return NextResponse.json({ clients: [], quotes: [], invoices: [] })
  const like = `%${s}%`
  const org = profile.org_id

  const { data: contacts } = await supabase
    .from('contacts')
    .select('id, first_name, last_name, email, phone')
    .eq('org_id', org)
    .or(`first_name.ilike.${like},last_name.ilike.${like},email.ilike.${like},phone.ilike.${like}`)
    .limit(6)

  const contactIds = (contacts ?? []).map(c => c.id)
  const inClause = contactIds.length ? `,contact_id.in.(${contactIds.join(',')})` : ''

  const [{ data: quotes }, { data: invoices }] = await Promise.all([
    supabase.from('quotes')
      .select('id, quote_number, total, status, contacts!quotes_contact_id_fkey(first_name, last_name)')
      .eq('org_id', org).or(`quote_number.ilike.${like}${inClause}`)
      .order('created_at', { ascending: false }).limit(6),
    supabase.from('invoices')
      .select('id, invoice_number, total, status, contacts!invoices_contact_id_fkey(first_name, last_name)')
      .eq('org_id', org).or(`invoice_number.ilike.${like}${inClause}`)
      .order('created_at', { ascending: false }).limit(6),
  ])

  const nameOf = (c: unknown) => {
    const x = Array.isArray(c) ? c[0] : c as { first_name?: string; last_name?: string } | null
    return x ? `${x.first_name ?? ''} ${x.last_name ?? ''}`.trim() : ''
  }

  return NextResponse.json({
    clients: (contacts ?? []).map(c => ({ id: c.id, label: `${c.first_name} ${c.last_name}`.trim(), sub: c.email || c.phone || '', href: `/contacts/${c.id}` })),
    quotes: (quotes ?? []).map(q => ({ id: q.id, label: q.quote_number, sub: nameOf(q.contacts), href: `/quotes/${q.id}` })),
    invoices: (invoices ?? []).map(i => ({ id: i.id, label: i.invoice_number ?? 'Draft', sub: nameOf(i.contacts), href: `/invoices/${i.id}` })),
  })
}
