'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import { Save, KeyRound, Lock, Mail, PenLine } from 'lucide-react'
import { buildSenderSignatureHtml } from '@/lib/emails/signature-format'
import { renderCustomSignatureHtml, SIGNATURE_VARIABLES } from '@/lib/emails/custom-signature'
import { LeadAlertsToggle } from '@/components/settings/lead-alerts-toggle'

const C = {
  navy: '#2C3E50', sage: '#76A58F', cream: '#F5F0EB',
  fg: '#1C2A35', muted: '#74808B', border: 'rgba(44,62,80,0.09)',
  inputBorder: 'rgba(44,62,80,0.15)',
}

const AVATAR_COLORS = [
  { bg: 'rgba(118,165,143,0.15)', color: '#5d8c76' },
  { bg: 'rgba(44,62,80,0.10)',    color: '#2C3E50' },
  { bg: 'rgba(124,58,237,0.08)', color: '#7c3aed' },
]

// Pre-filled starting point when someone switches to "write my own" for the
// first time — a working template, not a blank box, built from the same
// fields the default signature already uses.
const SIGNATURE_STARTER = `Kind regards,

{{full_name}}
{{job_title}}
{{business_name}}
Phone: {{phone}}
Email: {{email}}
Website: {{website}}
Instagram: {{instagram}}

{{logo}}`

interface Profile { id: string; full_name: string; email: string; phone: string | null; role: string; hourly_rate: number | null }
interface Org { name: string; phone: string | null; email: string | null; website?: string | null; instagram_url?: string | null }

export function ProfileSettings({ profile, org, jobTitle, initialSignatureTemplate }: { profile: Profile; org: Org; jobTitle: string | null; initialSignatureTemplate: string | null }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [saving, setSaving] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [form, setForm] = useState({ full_name: profile.full_name, phone: profile.phone ?? '' })
  const [useCustomSignature, setUseCustomSignature] = useState(!!initialSignatureTemplate?.trim())
  const [signatureTemplate, setSignatureTemplate] = useState(initialSignatureTemplate ?? '')
  const [showPasswordForm, setShowPasswordForm] = useState(false)
  const [changingPassword, setChangingPassword] = useState(false)
  const [pwForm, setPwForm] = useState({ current: '', next: '', confirm: '' })
  const [gmailConnecting, setGmailConnecting] = useState(false)
  const [gmailStatus, setGmailStatus] = useState<'loading' | 'connected' | 'disconnected'>('loading')
  const [gmailLastSync, setGmailLastSync] = useState<string | null>(null)
  const [gmailSyncing, setGmailSyncing] = useState(false)

  // Handle Gmail callback result
  useEffect(() => {
    if (searchParams.get('gmail_connected')) {
      toast.success('Gmail connected successfully!')
      router.replace('/settings')
    } else if (searchParams.get('gmail_error')) {
      toast.error(`Gmail connection failed: ${searchParams.get('gmail_error')}`)
      router.replace('/settings')
    }
  }, [searchParams, router])

  // Check Gmail connection status
  useEffect(() => {
    fetch('/api/gmail/emails?limit=1')
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        setGmailStatus(data?.connected ? 'connected' : 'disconnected')
        setGmailLastSync(data?.syncState?.last_sync_at ?? null)
      })
      .catch(() => setGmailStatus('disconnected'))
  }, [])

  async function handleGmailSync() {
    setGmailSyncing(true)
    try {
      const res = await fetch('/api/gmail/sync', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      toast.success(`Synced ${data.emailsSync} emails from Gmail`)
      setGmailLastSync(new Date().toISOString())
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Sync failed') }
    finally { setGmailSyncing(false) }
  }

  function setPw(field: string, value: string) { setPwForm(f => ({ ...f, [field]: value })) }

  function set(field: string, value: string) { setForm(f => ({ ...f, [field]: value })) }

  const ROLE_LABELS: Record<string, string> = { admin: 'Admin', manager: 'Manager', field: 'Field Staff' }
  const avatarColor = AVATAR_COLORS[profile.full_name.charCodeAt(0) % AVATAR_COLORS.length]

  async function handleSave() {
    if (!form.full_name.trim()) { toast.error('Name is required'); return }
    setSaving(true)
    try {
      const body = {
        ...form,
        email_signature_template: useCustomSignature && signatureTemplate.trim() ? signatureTemplate : null,
      }
      const res = await fetch('/api/settings/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      toast.success('Profile updated')
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Failed to save') }
    finally { setSaving(false) }
  }

  async function handlePasswordReset() {
    setResetting(true)
    try {
      const supabase = createClient()
      const { error } = await supabase.auth.resetPasswordForEmail(profile.email, { redirectTo: `${window.location.origin}/auth/update-password` })
      if (error) throw error
      toast.success('Password reset email sent — check your inbox')
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Failed to send reset email') }
    finally { setResetting(false) }
  }

  async function handleChangePassword() {
    if (!pwForm.current) { toast.error('Enter your current password'); return }
    if (pwForm.next.length < 8) { toast.error('New password must be at least 8 characters'); return }
    if (pwForm.next !== pwForm.confirm) { toast.error('New passwords do not match'); return }

    setChangingPassword(true)
    try {
      const supabase = createClient()
      const { error: verifyError } = await supabase.auth.signInWithPassword({ email: profile.email, password: pwForm.current })
      if (verifyError) throw new Error('Current password is incorrect')

      const { error: updateError } = await supabase.auth.updateUser({ password: pwForm.next })
      if (updateError) throw updateError

      toast.success('Password changed — please sign in again')
      await supabase.auth.signOut()
      router.push('/login')
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Failed to change password') }
    finally { setChangingPassword(false) }
  }

  const inputStyle = { backgroundColor: '#fff', border: `1px solid ${C.inputBorder}`, borderRadius: 0, color: C.fg, fontSize: 13, height: 36, width: '100%', padding: '0 10px', outline: 'none' }
  const labelStyle = { color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase' as const, marginBottom: 6, display: 'block' }

  return (
    <div style={{ maxWidth: 560 }} className="space-y-6">
      <div>
        <h2 style={{ color: C.navy, fontSize: 16, fontWeight: 500 }}>My Profile</h2>
        <p style={{ color: C.muted, fontSize: 13, marginTop: 3 }}>Update your name and contact details</p>
      </div>

      {/* Avatar row */}
      <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 20 }} className="flex items-center gap-4">
        <div style={{ width: 52, height: 52, backgroundColor: avatarColor.bg, color: avatarColor.color, fontSize: 20, fontWeight: 500, flexShrink: 0 }} className="flex items-center justify-center">
          {profile.full_name[0].toUpperCase()}
        </div>
        <div>
          <p style={{ color: C.navy, fontSize: 15, fontWeight: 500 }}>{profile.full_name}</p>
          <p style={{ color: C.muted, fontSize: 12, marginTop: 2 }}>{ROLE_LABELS[profile.role] ?? profile.role}</p>
        </div>
      </div>

      <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 20 }} className="space-y-4">
        <div>
          <label style={labelStyle}>Full Name</label>
          <input value={form.full_name} onChange={e => set('full_name', e.target.value)} style={inputStyle} className="focus:border-[#76A58F]" />
        </div>
        <div>
          <label style={labelStyle}>Email <span style={{ color: C.muted, fontSize: 10, letterSpacing: 0, textTransform: 'none' }}>(cannot be changed here)</span></label>
          <input value={profile.email} disabled style={{ ...inputStyle, backgroundColor: 'rgba(44,62,80,0.04)', color: C.muted, cursor: 'not-allowed' }} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label style={labelStyle}>Phone</label>
            <input value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="0400 000 000" style={inputStyle} className="focus:border-[#76A58F]" />
          </div>
          {profile.hourly_rate !== null && (
            <div>
              <label style={labelStyle}>Hourly Rate</label>
              <input value={`$${profile.hourly_rate}/hr`} disabled style={{ ...inputStyle, backgroundColor: 'rgba(44,62,80,0.04)', color: C.muted, cursor: 'not-allowed' }} />
            </div>
          )}
        </div>
      </div>

      {/* Email signature */}
      <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 20 }}>
        <div className="flex items-center gap-2" style={{ marginBottom: 4 }}>
          <PenLine className="w-3.5 h-3.5" style={{ color: C.sage }} />
          <h3 style={{ color: C.navy, fontSize: 13, fontWeight: 500 }}>Email Signature</h3>
        </div>
        <p style={{ color: C.muted, fontSize: 11, marginBottom: 14 }}>
          This appears on quotes, invoices and receipts you send. It shows correctly no matter who
          sends from the shared{org.email ? ` ${org.email}` : ' business'} inbox.
        </p>

        <div className="flex" style={{ border: `1px solid ${C.border}`, marginBottom: 14 }}>
          {([
            { val: false, label: 'Default (built for you)' },
            { val: true, label: 'Write my own' },
          ] as const).map(opt => (
            <button key={String(opt.val)} type="button"
              onClick={() => {
                if (opt.val && !signatureTemplate.trim()) setSignatureTemplate(SIGNATURE_STARTER)
                setUseCustomSignature(opt.val)
              }}
              style={{
                flex: 1, padding: '8px 0', fontSize: 11, letterSpacing: '0.06em', border: 'none',
                backgroundColor: useCustomSignature === opt.val ? C.navy : '#fff',
                color: useCustomSignature === opt.val ? '#fff' : C.muted, cursor: 'pointer',
              }}
              className="uppercase">
              {opt.label}
            </button>
          ))}
        </div>

        {useCustomSignature && (
          <div className="space-y-3" style={{ marginBottom: 14 }}>
            <div>
              <label style={labelStyle}>Your signature template</label>
              <textarea value={signatureTemplate} onChange={e => setSignatureTemplate(e.target.value)} rows={9}
                placeholder={SIGNATURE_STARTER}
                style={{ ...inputStyle, height: 'auto', padding: '10px 12px', resize: 'vertical', lineHeight: 1.6, fontFamily: 'inherit' }}
                className="focus:border-[#76A58F]" />
            </div>
            <div>
              <label style={labelStyle}>Insert</label>
              <div className="flex flex-wrap gap-1.5">
                {SIGNATURE_VARIABLES.map(v => (
                  <button key={v.key} type="button" onClick={() => setSignatureTemplate(t => `${t}{{${v.key}}}`)} title={v.label}
                    style={{ backgroundColor: C.cream, border: `1px solid ${C.border}`, color: '#4A5A65', fontSize: 10, padding: '3px 8px' }}
                    className="hover:opacity-80 transition-opacity">
                    {'{{'}{v.key}{'}}'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <p style={{ color: C.muted, fontSize: 10, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 6 }}>Preview</p>
        <div
          style={{ border: `1px solid ${C.border}`, backgroundColor: C.cream, padding: '14px 16px', fontSize: 13, color: C.fg }}
          dangerouslySetInnerHTML={{
            __html: useCustomSignature && signatureTemplate.trim()
              ? renderCustomSignatureHtml(signatureTemplate, {
                  fullName: form.full_name || profile.full_name, jobTitle, phone: form.phone || org.phone,
                  businessName: org.name, email: org.email ?? '', website: org.website ?? null, instagramUrl: org.instagram_url ?? null,
                  logoUrl: '/salt-air-logo.png',
                })
              : buildSenderSignatureHtml(
                  { fullName: form.full_name || profile.full_name, jobTitle, phone: form.phone },
                  { name: org.name, phone: org.phone, email: org.email ?? '', website: org.website, instagramUrl: org.instagram_url, logoUrl: '/salt-air-logo.png' },
                ),
          }}
        />
        <p style={{ color: C.muted, fontSize: 11, marginTop: 10 }}>
          Job title is set by an admin in Settings → Team.
        </p>
      </div>

      {/* Security */}
      <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 20 }}>
        <h3 style={{ color: C.navy, fontSize: 13, fontWeight: 500, marginBottom: 14 }}>Security</h3>

        <div style={{ border: `1px solid ${C.border}` }}>
          <div style={{ padding: '14px 16px' }} className="flex items-center justify-between">
            <div>
              <p style={{ color: C.navy, fontSize: 13, fontWeight: 500 }}>Change Password</p>
              <p style={{ color: C.muted, fontSize: 11, marginTop: 2 }}>Update your password directly</p>
            </div>
            <button onClick={() => setShowPasswordForm(s => !s)}
              style={{ border: `1px solid rgba(44,62,80,0.15)`, backgroundColor: showPasswordForm ? '#fff' : C.cream, color: '#4A5A65', padding: '6px 14px', fontSize: 11, letterSpacing: '0.08em' }}
              className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity">
              <Lock className="w-3.5 h-3.5" />{showPasswordForm ? 'Cancel' : 'Change Password'}
            </button>
          </div>

          {showPasswordForm && (
            <div style={{ borderTop: `1px solid ${C.border}`, padding: 16 }} className="space-y-3">
              <div>
                <label style={labelStyle}>Current Password</label>
                <input type="password" value={pwForm.current} onChange={e => setPw('current', e.target.value)} style={inputStyle} className="focus:border-[#76A58F]" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label style={labelStyle}>New Password</label>
                  <input type="password" value={pwForm.next} onChange={e => setPw('next', e.target.value)} style={inputStyle} className="focus:border-[#76A58F]" />
                </div>
                <div>
                  <label style={labelStyle}>Confirm New Password</label>
                  <input type="password" value={pwForm.confirm} onChange={e => setPw('confirm', e.target.value)} style={inputStyle} className="focus:border-[#76A58F]" />
                </div>
              </div>
              <div className="flex justify-end">
                <button onClick={handleChangePassword} disabled={changingPassword}
                  style={{ backgroundColor: C.navy, color: '#fff', padding: '7px 16px', fontSize: 11, letterSpacing: '0.1em' }}
                  className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
                  <Lock className="w-3.5 h-3.5" />{changingPassword ? 'Updating…' : 'Update Password'}
                </button>
              </div>
            </div>
          )}
        </div>

        <div style={{ border: `1px solid ${C.border}`, borderTop: 'none', padding: '14px 16px' }} className="flex items-center justify-between">
          <div>
            <p style={{ color: C.navy, fontSize: 13, fontWeight: 500 }}>Forgot Password</p>
            <p style={{ color: C.muted, fontSize: 11, marginTop: 2 }}>Send a reset link to {profile.email}</p>
          </div>
          <button onClick={handlePasswordReset} disabled={resetting}
            style={{ border: `1px solid rgba(44,62,80,0.15)`, backgroundColor: C.cream, color: '#4A5A65', padding: '6px 14px', fontSize: 11, letterSpacing: '0.08em' }}
            className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
            <KeyRound className="w-3.5 h-3.5" />{resetting ? 'Sending…' : 'Reset Password'}
          </button>
        </div>
      </div>

      {/* Integrations */}
      <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 20 }}>
        <h3 style={{ color: C.navy, fontSize: 13, fontWeight: 500, marginBottom: 14 }}>Integrations</h3>

        <div className="mb-3">
          <LeadAlertsToggle />
        </div>

        <div style={{ border: `1px solid ${C.border}`, padding: '14px 16px' }} className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <p style={{ color: C.navy, fontSize: 13, fontWeight: 500 }}>Gmail</p>
              {gmailStatus === 'connected' && (
                <span style={{ color: '#5d8c76', backgroundColor: 'rgba(118,165,143,0.12)', fontSize: 9, letterSpacing: '0.12em', padding: '2px 8px' }} className="uppercase">Connected</span>
              )}
            </div>
            <p style={{ color: C.muted, fontSize: 11, marginTop: 2 }}>
              {gmailStatus === 'connected'
                ? (gmailLastSync ? `Last synced ${new Date(gmailLastSync).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'Connected — not synced yet')
                : 'Connect your Gmail account to sync emails'}
            </p>
          </div>
          {gmailStatus === 'connected' ? (
            <div className="inline-flex items-center gap-2">
              <button onClick={handleGmailSync} disabled={gmailSyncing}
                style={{ border: `1px solid rgba(118,165,143,0.3)`, backgroundColor: C.cream, color: '#5d8c76', padding: '6px 14px', fontSize: 11, letterSpacing: '0.08em' }}
                className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
                <Mail className="w-3.5 h-3.5" />{gmailSyncing ? 'Syncing…' : 'Sync Now'}
              </button>
              <button onClick={() => { setGmailConnecting(true); window.location.href = '/api/auth/gmail/connect' }}
                disabled={gmailConnecting}
                title="Re-authorise Gmail to refresh permissions (e.g. to enable sending quotes)"
                style={{ border: `1px solid rgba(44,62,80,0.15)`, backgroundColor: C.cream, color: '#4A5A65', padding: '6px 14px', fontSize: 11, letterSpacing: '0.08em' }}
                className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
                {gmailConnecting ? 'Connecting…' : 'Reconnect'}
              </button>
            </div>
          ) : (
            <button onClick={() => { setGmailConnecting(true); window.location.href = '/api/auth/gmail/connect' }}
              disabled={gmailConnecting || gmailStatus === 'loading'}
              style={{ border: `1px solid rgba(44,62,80,0.15)`, backgroundColor: C.cream, color: '#4A5A65', padding: '6px 14px', fontSize: 11, letterSpacing: '0.08em' }}
              className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
              <Mail className="w-3.5 h-3.5" />{gmailConnecting ? 'Connecting…' : 'Connect'}
            </button>
          )}
        </div>
      </div>

      <div className="flex justify-end">
        <button onClick={handleSave} disabled={saving}
          style={{ backgroundColor: C.navy, color: '#fff', padding: '8px 18px', fontSize: 11, letterSpacing: '0.1em' }}
          className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
          <Save className="w-3.5 h-3.5" />{saving ? 'Saving…' : 'Save Changes'}
        </button>
      </div>
    </div>
  )
}
