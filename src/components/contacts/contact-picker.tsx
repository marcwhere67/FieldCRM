'use client'

import { useEffect, useRef, useState } from 'react'
import { Search, ChevronDown } from 'lucide-react'

export interface PickerContact {
  id: string
  first_name: string
  last_name?: string | null
  email?: string | null
  phone?: string | null
  company_name?: string | null
}

const C = {
  navy: '#2C3E50', fg: '#1C2A35', muted: '#74808B',
  border: 'rgba(44,62,80,0.09)', cream: '#F5F0EB',
}

// Same palette + hashing as contacts-table.tsx / pipeline-board.tsx, so a
// contact's avatar colour is consistent everywhere it appears in the app.
const AVATAR_COLORS = [
  { bg: 'rgba(118,165,143,0.15)', color: '#5d8c76' },
  { bg: 'rgba(44,62,80,0.10)', color: '#2C3E50' },
  { bg: 'rgba(124,58,237,0.08)', color: '#7c3aed' },
  { bg: 'rgba(37,99,235,0.08)', color: '#2563eb' },
  { bg: 'rgba(217,119,6,0.08)', color: '#b45309' },
]

function nameOf(c: PickerContact) {
  return [c.first_name, c.last_name].filter(Boolean).join(' ')
}
function initialsOf(c: PickerContact) {
  const initials = `${c.first_name?.[0] ?? ''}${c.last_name?.[0] ?? ''}`.toUpperCase()
  return initials || '?'
}
function avatarColorFor(c: PickerContact) {
  const name = nameOf(c)
  return AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length]
}
function secondaryLineOf(c: PickerContact) {
  return [c.email, c.phone].filter(Boolean).join(' · ') || c.company_name || ''
}

const inputStyle: React.CSSProperties = {
  backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.15)',
  borderRadius: 0, color: C.fg, fontSize: 13, padding: '7px 10px', outline: 'none', width: '100%',
}

// Searchable client picker — avatar + name + email/phone, replaces the plain
// native <select> that just listed "First Last — email" as text options.
export function ContactPicker({
  contacts, value, onChange, placeholder = 'Search clients by name, email or phone…', disabled,
}: {
  contacts: PickerContact[]
  value: string
  onChange: (id: string) => void
  placeholder?: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlighted, setHighlighted] = useState(0)
  const wrapRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const selected = contacts.find(c => c.id === value) ?? null

  const filtered = (() => {
    const q = query.trim().toLowerCase()
    if (!q) return contacts
    return contacts.filter(c =>
      nameOf(c).toLowerCase().includes(q)
      || (c.email ?? '').toLowerCase().includes(q)
      || (c.phone ?? '').toLowerCase().includes(q)
      || (c.company_name ?? '').toLowerCase().includes(q))
  })()

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocMouseDown)
    return () => document.removeEventListener('mousedown', onDocMouseDown)
  }, [])

  function openPicker() {
    if (disabled) return
    setOpen(true)
    setQuery('')
    setHighlighted(0)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  function select(c: PickerContact) {
    onChange(c.id)
    setOpen(false)
    setQuery('')
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlighted(h => Math.min(h + 1, filtered.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlighted(h => Math.max(h - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (filtered[highlighted]) select(filtered[highlighted]) }
    else if (e.key === 'Escape') { setOpen(false) }
  }

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      {!open && selected ? (
        <button type="button" onClick={openPicker} disabled={disabled}
          style={{ ...inputStyle, display: 'flex', alignItems: 'center', gap: 10, cursor: disabled ? 'default' : 'pointer', textAlign: 'left' }}
          className={disabled ? '' : 'hover:border-[rgba(44,62,80,0.3)] transition-colors'}>
          <span style={{
            width: 28, height: 28, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 11, fontWeight: 600, backgroundColor: avatarColorFor(selected).bg, color: avatarColorFor(selected).color,
          }}>{initialsOf(selected)}</span>
          <span style={{ minWidth: 0, flex: 1 }}>
            <span style={{ display: 'block', color: C.navy, fontSize: 13, fontWeight: 500 }} className="truncate">{nameOf(selected)}</span>
            {secondaryLineOf(selected) && <span style={{ display: 'block', color: C.muted, fontSize: 11 }} className="truncate">{secondaryLineOf(selected)}</span>}
          </span>
          {!disabled && <ChevronDown style={{ width: 14, height: 14, color: C.muted, flexShrink: 0 }} />}
        </button>
      ) : (
        <div style={{ position: 'relative' }}>
          <Search style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', width: 13, height: 13, color: C.muted, pointerEvents: 'none' }} />
          <input ref={inputRef} value={query} disabled={disabled}
            onChange={e => { setQuery(e.target.value); setOpen(true); setHighlighted(0) }}
            onFocus={() => { setOpen(true); setHighlighted(0) }}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            style={{ ...inputStyle, paddingLeft: 30 }} />
        </div>
      )}

      {open && !disabled && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, marginTop: 2,
          backgroundColor: '#fff', border: `1px solid ${C.border}`, boxShadow: '0 4px 20px rgba(44,62,80,0.12)',
          maxHeight: 280, overflowY: 'auto',
        }}>
          {filtered.length === 0 ? (
            <div style={{ padding: '16px 14px', color: C.muted, fontSize: 12, textAlign: 'center' }}>No clients found</div>
          ) : (
            filtered.map((c, i) => (
              <button key={c.id} type="button" onClick={() => select(c)} onMouseEnter={() => setHighlighted(i)}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px',
                  backgroundColor: i === highlighted ? C.cream : 'transparent', border: 'none', borderBottom: `1px solid ${C.border}`,
                  cursor: 'pointer', textAlign: 'left',
                }}>
                <span style={{
                  width: 26, height: 26, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 10, fontWeight: 600, backgroundColor: avatarColorFor(c).bg, color: avatarColorFor(c).color,
                }}>{initialsOf(c)}</span>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: 'block', color: C.navy, fontSize: 13 }} className="truncate">{nameOf(c)}</span>
                  {secondaryLineOf(c) && <span style={{ display: 'block', color: C.muted, fontSize: 11 }} className="truncate">{secondaryLineOf(c)}</span>}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
