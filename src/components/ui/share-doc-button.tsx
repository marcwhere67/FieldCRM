'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Share2, Download, Loader2 } from 'lucide-react'

const C = {
  border: 'rgba(44,62,80,0.09)',
}

interface ShareDocButtonProps {
  /** Same-origin URL that streams the PDF (e.g. /api/quotes/123/pdf). */
  pdfUrl: string
  /** File name saved/shared to the device, without extension (e.g. "Q-0128"). */
  filename: string
  /** Title/text shown in the native share sheet. */
  shareTitle: string
  shareText?: string
}

/**
 * "Share / Save to device" button.
 * On iPhone (and macOS Safari) it opens the native share sheet with the PDF
 * attached — so the doc can be sent straight into WhatsApp / Messages / Files.
 * On browsers without file-share support it falls back to a normal download.
 */
export function ShareDocButton({ pdfUrl, filename, shareTitle, shareText }: ShareDocButtonProps) {
  const [busy, setBusy] = useState(false)

  async function handleShare() {
    if (busy) return
    setBusy(true)
    try {
      const res = await fetch(pdfUrl)
      if (!res.ok) throw new Error(`Could not generate the PDF (${res.status})`)
      const blob = await res.blob()
      const name = `${filename}.pdf`
      const file = new File([blob], name, { type: 'application/pdf' })

      // Web Share API (Level 2) — iPhone + macOS Safari can share the file itself.
      const nav = navigator as Navigator & { canShare?: (d?: ShareData) => boolean }
      if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
        try {
          await nav.share({ files: [file], title: shareTitle, text: shareText })
          return
        } catch (err) {
          // User tapped "cancel" on the share sheet — not an error.
          if (err instanceof DOMException && err.name === 'AbortError') return
          throw err
        }
      }

      // Fallback: download the file (desktop browsers without file sharing).
      const objectUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = objectUrl
      a.download = name
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(objectUrl)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save the document')
    } finally {
      setBusy(false)
    }
  }

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  return (
    <button onClick={handleShare} disabled={busy}
      style={{ border: `1px solid ${C.border}`, color: '#4A5A65', backgroundColor: '#fff', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }}
      className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
      {busy
        ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
        : canNativeShare ? <Share2 className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
      {busy ? 'Preparing…' : 'Share'}
    </button>
  )
}
