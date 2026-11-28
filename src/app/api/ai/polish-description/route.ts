import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { anthropic } from '@/lib/anthropic'
import { parseBody } from '@/lib/http'

// Rewrites quote line-item descriptions into polished, professional,
// customer-facing wording. Accuracy-first: the prompt forbids inventing
// services/quantities/prices, so a polish never changes what's being quoted.
const schema = z.object({
  descriptions: z.array(z.string().min(1).max(500)).min(1).max(50),
})

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await parseBody(req, schema)
  if (!parsed.ok) return parsed.response
  const { descriptions } = parsed.data

  const prompt = `You are writing line-item descriptions for a professional cleaning company's customer quote.
Rewrite each description below into polished, professional, customer-facing wording.

Rules:
- Stay accurate: do NOT invent, add, or remove services, quantities, numbers, areas or prices. Only improve the wording of what's given.
- One concise line each, max ~110 characters. Do NOT include any pricing.
- Australian English. Clear and professional — confident, not salesy or flowery.
- Return ONLY a JSON array of strings, the SAME length and order as the input.

Descriptions:
${JSON.stringify(descriptions, null, 0)}`

  let polished: string[]
  try {
    const message = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: Math.min(2048, 80 * descriptions.length + 200),
      messages: [{ role: 'user', content: prompt }],
    })
    const text = message.content[0]?.type === 'text' ? message.content[0].text : '[]'
    const cleaned = text.replace(/```json\n?|```\n?/g, '').trim()
    const result = JSON.parse(cleaned)
    if (!Array.isArray(result) || result.length !== descriptions.length) throw new Error('shape mismatch')
    // Trust the model's text but guard: fall back to the original for any blank.
    polished = result.map((s, i) => (typeof s === 'string' && s.trim() ? s.trim() : descriptions[i]))
  } catch {
    return NextResponse.json({ error: 'Could not polish the wording — try again' }, { status: 502 })
  }

  return NextResponse.json({ polished })
}
