// Canonical brand palette — the single source of truth for FieldCRM's colours.
//
// Historically each component declared its own local `const C = {...}` with the
// same hexes inline. That's consistent only by discipline and makes per-tenant
// theming impossible. New components should import `BRAND` (or the matching CSS
// variables in globals.css, e.g. `var(--brand-navy)`) instead of re-declaring
// the palette, and existing local `C` objects should migrate to it over time.
export const BRAND = {
  cream: '#F5F0EB',   // app/page background
  navy: '#2C3E50',    // primary ink / buttons / headings
  sage: '#76A58F',    // accent / success / brand highlight
  sageInk: '#5d8c76', // sage text on light (meets contrast)
  fg: '#1C2A35',      // body text
  muted: '#74808B',   // secondary text (WCAG AA on white/cream)
  border: 'rgba(44,62,80,0.09)',
  inputBorder: 'rgba(44,62,80,0.15)',
  danger: '#dc2626',
  warning: '#b45309',
  serif: "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)",
} as const

export type Brand = typeof BRAND
