import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'

function parsePrice(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const num = Number(raw)
  if (!Number.isFinite(num) || num < 0) return null
  return Math.round(num * 100) / 100
}

function sanitizeUrl(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim().slice(0, 500)
  if (!trimmed) return ''
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed
  }
  return ''
}

function sanitizeVariants(raw: unknown): { label: string; price: number | null }[] {
  if (!Array.isArray(raw)) return []
  const out: { label: string; price: number | null }[] = []
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const label = typeof rec.label === 'string' ? rec.label.trim().slice(0, 80) : ''
    if (!label) continue
    out.push({ label, price: parsePrice(rec.price) })
  }
  return out
}

const PRODUCT_SELECT =
  'id, name, sku, tag_name, description, price, currency, image_url, is_featured, category, variants, created_at'

/** GET /api/products — list the account's products (any member). */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('products')
      .select(PRODUCT_SELECT)
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
    if (error) {
      return NextResponse.json({ error: 'Failed to load products' }, { status: 500 })
    }
    return NextResponse.json({ products: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** POST /api/products (agent+) */
export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 120) : ''
    if (!name) return NextResponse.json({ error: 'Product name is required' }, { status: 400 })
    const sku = typeof body?.sku === 'string' && body.sku.trim() ? body.sku.trim().slice(0, 60) : null
    const tagName =
      typeof body?.tag_name === 'string' && body.tag_name.trim()
        ? body.tag_name.trim().slice(0, 60)
        : `Bought: ${name}`.slice(0, 60)
    const description =
      typeof body?.description === 'string' ? body.description.trim().slice(0, 1000) : ''
    const price = parsePrice(body?.price)
    const currency =
      typeof body?.currency === 'string' && body.currency.trim()
        ? body.currency.trim().toUpperCase().slice(0, 10)
        : 'BDT'
    const imageUrl = sanitizeUrl(body?.image_url)
    const isFeatured = typeof body?.is_featured === 'boolean' ? body.is_featured : true
    const category =
      typeof body?.category === 'string' ? body.category.trim().slice(0, 60) : ''
    const variants = sanitizeVariants(body?.variants)

    const { data, error } = await supabase
      .from('products')
      .insert({
        account_id: accountId,
        name,
        sku,
        tag_name: tagName,
        description,
        price,
        currency,
        image_url: imageUrl,
        is_featured: isFeatured,
        category,
        variants,
      })
      .select(PRODUCT_SELECT)
      .single()
    if (error) {
      const dup = error.code === '23505'
      return NextResponse.json(
        { error: dup ? 'A product with this name already exists' : 'Failed to create product' },
        { status: dup ? 409 : 500 },
      )
    }
    return NextResponse.json({ product: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
