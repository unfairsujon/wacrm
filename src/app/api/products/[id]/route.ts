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

/** PATCH /api/products/:id (agent+) */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const { id } = await params
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const updates: Record<string, unknown> = {}
    if (typeof body.name === 'string' && body.name.trim()) {
      updates.name = body.name.trim().slice(0, 120)
    }
    if (typeof body.description === 'string') {
      updates.description = body.description.trim().slice(0, 1000)
    }
    if ('price' in body) {
      updates.price = parsePrice(body.price)
    }
    if (typeof body.currency === 'string' && body.currency.trim()) {
      updates.currency = body.currency.trim().toUpperCase().slice(0, 10)
    }
    if ('image_url' in body) {
      updates.image_url = sanitizeUrl(body.image_url)
    }
    if (typeof body.is_featured === 'boolean') {
      updates.is_featured = body.is_featured
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'No fields to update' }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('products')
      .update(updates)
      .eq('id', id)
      .eq('account_id', accountId)
      .select('id, name, sku, tag_name, description, price, currency, image_url, is_featured, created_at')
      .maybeSingle()

    if (error) {
      const dup = error.code === '23505'
      return NextResponse.json(
        { error: dup ? 'A product with this name already exists' : 'Failed to update product' },
        { status: dup ? 409 : 500 },
      )
    }
    if (!data) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    }
    return NextResponse.json({ product: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** DELETE /api/products/:id (admin+). Existing contact tags are kept. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { id } = await params
    const { error } = await supabase
      .from('products')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) {
      return NextResponse.json({ error: 'Failed to delete product' }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
