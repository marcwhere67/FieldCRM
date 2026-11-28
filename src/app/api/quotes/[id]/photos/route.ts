import { NextResponse } from 'next/server'
import { createClient, createServiceClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase
    .from('users').select('id, org_id').eq('supabase_auth_id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: quote } = await supabase
    .from('quotes').select('id, org_id, internal_photos').eq('id', id).single()
  if (!quote || quote.org_id !== profile.org_id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const formData = await req.formData()
  const file = formData.get('file') as File
  if (!file) return NextResponse.json({ error: 'No file provided' }, { status: 400 })

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
  const filename = `${Date.now()}-${safeName}`
  const storagePath = `${profile.org_id}/quotes/${id}/${filename}`

  const serviceClient = createServiceClient()
  const { error: uploadError } = await serviceClient.storage
    .from('job-photos')
    .upload(storagePath, file, { contentType: file.type || undefined })

  if (uploadError) return NextResponse.json({ error: uploadError.message }, { status: 400 })

  const existing = (quote.internal_photos ?? []) as { path: string; name: string; uploaded_at: string }[]
  const updated = [...existing, { path: storagePath, name: file.name, uploaded_at: new Date().toISOString() }]

  const { error } = await supabase.from('quotes').update({ internal_photos: updated }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ photos: updated })
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase
    .from('users').select('id, org_id').eq('supabase_auth_id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: quote } = await supabase
    .from('quotes').select('id, org_id, internal_photos').eq('id', id).single()
  if (!quote || quote.org_id !== profile.org_id) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { path } = await req.json()
  if (!path) return NextResponse.json({ error: 'Missing path' }, { status: 400 })

  const serviceClient = createServiceClient()
  await serviceClient.storage.from('job-photos').remove([path])

  const existing = (quote.internal_photos ?? []) as { path: string; name: string; uploaded_at: string }[]
  const updated = existing.filter(p => p.path !== path)

  const { error } = await supabase.from('quotes').update({ internal_photos: updated }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ photos: updated })
}
