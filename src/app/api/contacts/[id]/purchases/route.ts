import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { addContactTagAndDispatch } from '@/lib/contacts/tag-events'
import { ContactTagWriteError } from '@/lib/contacts/tag-write'

const TAG_COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4']

/** GET /api/contacts/:id/purchases */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { id: contactId } = await params
    const { data, error } = await supabase
      .from('contact_purchases')
      .select('id, quantity, purchased_at, note, product:products(id, name, tag_name)')
      .eq('account_id', accountId)
      .eq('contact_id', contactId)
      .order('purchased_at', { ascending: false })
    if (error) {
      return NextResponse.json({ error: 'Failed to load purchases' }, { status: 500 })
    }
    return NextResponse.json({ purchases: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * POST /api/contacts/:id/purchases { product_id, quantity?, note? }
 *
 * Records that the customer bought a product AND tags them with the
 * product's tag (auto-created on first use). The tag goes through the
 * normal tag pipeline, so `tag_added` automations fire as usual.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole('agent')
    const { supabase, accountId, userId } = ctx
    const { id: contactId } = await params
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const productId = typeof body?.product_id === 'string' ? body.product_id : ''
    if (!productId) {
      return NextResponse.json({ error: 'product_id is required' }, { status: 400 })
    }
    const qtyRaw = Number(body?.quantity)
    const quantity = Number.isFinite(qtyRaw) ? Math.min(10_000, Math.max(1, Math.floor(qtyRaw))) : 1
    const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null

    const [{ data: contact }, { data: product }] = await Promise.all([
      supabase.from('contacts').select('id').eq('id', contactId).eq('account_id', accountId).maybeSingle(),
      supabase.from('products').select('id, name, tag_name').eq('id', productId).eq('account_id', accountId).maybeSingle(),
    ])
    if (!contact) return NextResponse.json({ error: 'Contact not found' }, { status: 404 })
    if (!product) return NextResponse.json({ error: 'Product not found' }, { status: 404 })

    const { data: purchase, error: insErr } = await supabase
      .from('contact_purchases')
      .insert({ account_id: accountId, contact_id: contactId, product_id: productId, quantity, note })
      .select('id')
      .single()
    if (insErr) {
      return NextResponse.json({ error: 'Failed to record purchase' }, { status: 500 })
    }

    // Find-or-create the product's tag, then apply it.
    const tagName = (product.tag_name as string | null) || `Bought: ${product.name}`
    let { data: tag } = await supabase
      .from('tags')
      .select('id')
      .eq('account_id', accountId)
      .eq('name', tagName)
      .maybeSingle()
    if (!tag) {
      const color = TAG_COLORS[Math.floor(Math.random() * TAG_COLORS.length)]
      const { data: created } = await supabase
        .from('tags')
        .insert({ account_id: accountId, user_id: userId, name: tagName, color })
        .select('id')
        .single()
      tag = created
    }

    let tagged = false
    if (tag) {
      try {
        await addContactTagAndDispatch({ db: supabase, accountId, contactId, tagId: tag.id })
        tagged = true
      } catch (err) {
        if (!(err instanceof ContactTagWriteError)) throw err
      }
    }

    return NextResponse.json({ ok: true, purchase_id: purchase.id, tag_id: tag?.id ?? null, tagged }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
