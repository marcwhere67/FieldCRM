import { createClient, getAppProfile } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { CatalogueView } from '@/components/catalogue/catalogue-view'

export default async function CataloguePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const profile = await getAppProfile(user!.id)

  if (!profile) redirect('/login')

  const { data: products } = await supabase
    .from('products')
    .select('*')
    .eq('org_id', profile.org_id)
    .order('type')
    .order('name')

  // The TAC item library ships in 2026-12-05_tac_insurer_billing.sql; an
  // environment without that migration should still render the catalogue.
  const { data: tacItems } = await supabase
    .from('tac_items')
    .select('id, code, description, rate, unit, tax_treatment, active, notes')
    .eq('org_id', profile.org_id)
    .order('code')

  return (
    <CatalogueView
      initialProducts={products ?? []}
      initialTacItems={tacItems ?? []}
      canManage={['admin', 'manager'].includes(profile.role)}
    />
  )
}
