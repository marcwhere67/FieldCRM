'use client'

import { useState, useRef } from 'react'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import Image from 'next/image'
import { toast } from 'sonner'
import { Camera, Trash2, Loader2 } from 'lucide-react'

const C = {
  navy: '#2C3E50', sage: '#76A58F', muted: '#74808B',
  border: 'rgba(44,62,80,0.09)',
}

const labelSt: React.CSSProperties = { color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', display: 'block', marginBottom: 6 }

interface Photo { path: string; name: string; uploaded_at: string }

interface Props {
  quoteId: string
  photos: Photo[]
  onChange: (photos: Photo[]) => void
  readOnly?: boolean
}

export function QuotePhotos({ quoteId, photos, onChange, readOnly }: Props) {
  const [uploading, setUploading] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function handleUpload(files: FileList | null) {
    if (!files?.length) return
    setUploading(true)
    try {
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) { toast.error(`${file.name} is not an image`); continue }
        if (file.size > 10 * 1024 * 1024) { toast.error(`${file.name} is too large (max 10 MB)`); continue }
        const form = new FormData()
        form.append('file', file)
        const res = await fetch(`/api/quotes/${quoteId}/photos`, { method: 'POST', body: form })
        const data = await res.json()
        if (!res.ok) { toast.error(data.error ?? 'Upload failed'); continue }
        onChange(data.photos)
      }
      toast.success(files.length > 1 ? 'Photos uploaded' : 'Photo uploaded')
    } catch {
      toast.error('Upload failed')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function handleDelete(photo: Photo) {
    if (!(await confirmDialog({ message: `Delete "${photo.name}"? This cannot be undone.`, danger: true, confirmText: 'Delete' }))) return
    setDeleting(photo.path)
    try {
      const res = await fetch(`/api/quotes/${quoteId}/photos`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: photo.path }),
      })
      const data = await res.json()
      if (!res.ok) { toast.error(data.error ?? 'Delete failed'); return }
      onChange(data.photos)
      toast.success('Photo deleted')
    } catch {
      toast.error('Delete failed')
    } finally {
      setDeleting(null)
    }
  }

  return (
    <div className="space-y-3">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <label style={labelSt}>Internal photos</label>
        {!readOnly && (
          <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
            style={{ display: 'flex', alignItems: 'center', gap: 5, color: C.sage, fontSize: 11, background: 'none', border: 'none', cursor: uploading ? 'default' : 'pointer', opacity: uploading ? 0.5 : 1 }}
            className="hover:opacity-70 transition-opacity">
            {uploading ? <Loader2 style={{ width: 13, height: 13, animation: 'spin 1s linear infinite' }} /> : <Camera style={{ width: 13, height: 13 }} />}
            {uploading ? 'Uploading…' : 'Add photos'}
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/*" multiple capture="environment"
          style={{ display: 'none' }} onChange={e => handleUpload(e.target.files)} />
      </div>
      <p style={{ color: C.muted, fontSize: 10, lineHeight: 1.4 }}>
        For your team only — never shown to the client or on the PDF.
      </p>
      {photos.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(80px, 1fr))', gap: 8 }}>
          {photos.map(photo => (
            <div key={photo.path} style={{ position: 'relative', aspectRatio: '1', backgroundColor: '#f5f5f3', border: `1px solid ${C.border}`, overflow: 'hidden' }}>
              <Image
                src={`/api/storage/job-photos/${photo.path}`}
                alt={photo.name}
                fill
                sizes="80px"
                style={{ objectFit: 'cover' }}
                unoptimized
              />
              {!readOnly && (
                <button type="button" onClick={() => handleDelete(photo)} disabled={deleting === photo.path}
                  style={{ position: 'absolute', top: 4, right: 4, width: 22, height: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)', border: 'none', cursor: 'pointer', padding: 0 }}
                  className="hover:opacity-80 transition-opacity">
                  <Trash2 style={{ width: 11, height: 11, color: '#fff' }} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
