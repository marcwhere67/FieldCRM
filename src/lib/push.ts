// Web Push sender. Fans out a browser push notification to every device that
// opted in for an org (see push_subscriptions). Best-effort and never throws
// back into the caller — a push failure must not break lead capture, exactly
// like notify.ts. Runs on the Node runtime only (web-push uses node:crypto).

// web-push is CommonJS — Turbopack won't synthesise a default export, so import
// the named functions directly (tsc's esModuleInterop allowed a default import
// but the production build does not).
import { setVapidDetails, sendNotification } from 'web-push'
import { createServiceClient } from '@/lib/supabase/server'
import { captureError } from '@/lib/monitor'

let configured = false

// Configure VAPID lazily so a missing key simply disables push (never crashes
// the import). Returns false when push isn't set up in this environment.
function ensureConfigured(): boolean {
  if (configured) return true
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!publicKey || !privateKey) return false
  const subject = process.env.VAPID_SUBJECT || 'mailto:hello@saltaircleaning.com.au'
  setVapidDetails(subject, publicKey, privateKey)
  configured = true
  return true
}

export interface PushPayload {
  title: string
  body: string
  url?: string
  tag?: string
}

export interface PushTarget {
  // Only notify devices owned by users with one of these roles (e.g. office
  // staff). Omit to reach every role.
  roles?: string[]
  // Only notify these specific users' devices (e.g. the crew a job is assigned
  // to). Combined with `roles` as an intersection if both are given.
  userIds?: string[]
  // Never notify this user — used to skip the person who performed the action
  // (no "you completed this job" buzz on your own phone).
  excludeUserId?: string
}

// Sends a push to an org's subscribed devices, optionally narrowed by role/user
// (see PushTarget). Silently no-ops if push isn't configured or no devices
// match. Prunes dead subscriptions (410 Gone / 404) so expired endpoints don't
// accumulate.
export async function sendPushToOrg(orgId: string, payload: PushPayload, target: PushTarget = {}): Promise<void> {
  try {
    if (!ensureConfigured()) return

    const supabase = createServiceClient()
    const { data: allSubs } = await supabase
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth, user_id')
      .eq('org_id', orgId)

    if (!allSubs || allSubs.length === 0) return

    // Resolve role targeting to a concrete set of user ids (simple JS filtering
    // avoids fragile embedded-join FK hints — see critical pattern #13).
    let allowedByRole: Set<string> | null = null
    if (target.roles && target.roles.length > 0) {
      const { data: roleUsers } = await supabase
        .from('users').select('id').eq('org_id', orgId).in('role', target.roles)
      allowedByRole = new Set((roleUsers ?? []).map(u => u.id))
    }
    const userIdSet = target.userIds ? new Set(target.userIds) : null

    const subs = allSubs.filter(s => {
      if (target.excludeUserId && s.user_id === target.excludeUserId) return false
      if (allowedByRole && !allowedByRole.has(s.user_id)) return false
      if (userIdSet && !userIdSet.has(s.user_id)) return false
      return true
    })

    if (subs.length === 0) return

    const body = JSON.stringify(payload)
    const dead: string[] = []

    await Promise.all(
      subs.map(async (sub) => {
        try {
          await sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            body,
          )
        } catch (err: unknown) {
          const statusCode = (err as { statusCode?: number })?.statusCode
          // 404/410 => the browser dropped this subscription; stop sending to it.
          if (statusCode === 404 || statusCode === 410) dead.push(sub.id)
        }
      }),
    )

    if (dead.length > 0) {
      await supabase.from('push_subscriptions').delete().in('id', dead)
    }
  } catch (err) {
    // Best-effort — lead is already captured; a failed push is non-fatal.
    await captureError(err, { source: 'lib/push sendPushToOrg', level: 'warning', orgId })
  }
}
