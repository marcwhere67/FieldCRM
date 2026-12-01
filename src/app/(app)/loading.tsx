import { Loader2 } from 'lucide-react'

// Covers every route under (app) that doesn't define its own more specific
// loading.tsx. Without this, Next.js leaves the OLD page frozen on screen
// with zero feedback until the new page's server-side data fetch finishes —
// on the bottom tab bar (Dashboard/Jobs/Map all run real DB queries) that
// reads as "nothing happened when I tapped it". The persistent chrome
// (Topbar, Sidebar, MobileNav in (app)/layout.tsx) stays mounted — only the
// content area swaps to this while the next page loads.
export default function AppLoading() {
  return (
    <div className="flex items-center justify-center h-full min-h-[40vh]">
      <Loader2 className="w-5 h-5 animate-spin" style={{ color: '#76A58F' }} />
    </div>
  )
}
