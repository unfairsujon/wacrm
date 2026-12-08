import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'

/** GET /api/products — list the account's products (any member). */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('products')
      .select('id, name, sku, tag_name, created_at')
      .eq('account_id', accountId)
      .order('name')
    if (error) {
      return NextResponse.json({ error: 'Failed to load products' }, { status: 500 })
    }
    return NextResponse.json({ products: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** POST /api/products { name, sku?, tag_name? } (agent+) */
export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 120) : ''
    if (!name) return NextResponse.json({ error: 'name is required' }, { status: 400 })
    const sku = typeof body?.sku === 'string' && body.sku.trim() ? body.sku.trim().slice(0, 60) : null
    const tagName =
      typeof body?.tag_name === 'string' && body.tag_name.trim()
        ? body.tag_name.trim().slice(0, 60)
        : `Bought: ${name}`.slice(0, 60)

    const { data, error } = await supabase
      .from('products')
      .insert({ account_id: accountId, name, sku, tag_name: tagName })
      .select('id, name, sku, tag_name')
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
