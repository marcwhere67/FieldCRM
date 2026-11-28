import { redirect } from 'next/navigation'
import { createClient, getAppProfile } from '@/lib/supabase/server'
import { QuoteCalculator } from '@/components/quotes/quote-calculator'

export default async function QuoteCalculatorPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const profile = await getAppProfile(user!.id)
  if (!profile) return redirect('/login')

  const { data: contacts } = await supabase
    .from('contacts')
    .select('id, first_name, last_name, email, phone')
    .eq('org_id', profile.org_id)
    .order('first_name')

  return <QuoteCalculator contacts={contacts ?? []} orgId={profile.org_id} />
}
