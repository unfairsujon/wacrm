import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  accountHasFeature: vi.fn(),
  checkAccountMessagingAccess: vi.fn(),
  checkRateLimit: vi.fn(),
  decrypt: vi.fn(),
  friendlyMetaError: vi.fn(),
  getWhatsAppConfigForAccount: vi.fn(),
  isRecipientNotAllowedError: vi.fn(),
  isValidE164: vi.fn(),
  phoneVariants: vi.fn(),
  rateLimitResponse: vi.fn(),
  requireRole: vi.fn(),
  resolveAntiBan: vi.fn(),
  resolveTemplateRow: vi.fn(),
  sanitizePhoneForMeta: vi.fn(),
  sendTemplateMessage: vi.fn(),
  shouldAbortBulk: vi.fn(),
  quotaAdmin: {
    rpc: vi.fn(),
  },
  userSupabase: {
    from: vi.fn(),
  },
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: mocks.requireRole,
  toErrorResponse: vi.fn(() =>
    Response.json({ error: 'Internal server error' }, { status: 500 }),
  ),
}))
vi.mock('@/lib/whatsapp/meta-api', () => ({
  sendTemplateMessage: mocks.sendTemplateMessage,
}))
vi.mock('@/lib/whatsapp/anti-ban', () => ({
  classifyMetaError: vi.fn(() => 'other'),
  friendlyMetaError: mocks.friendlyMetaError,
  resolveAntiBan: mocks.resolveAntiBan,
  shouldAbortBulk: mocks.shouldAbortBulk,
}))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: mocks.decrypt }))
vi.mock('@/lib/whatsapp/template-body', () => ({
  resolveTemplateRow: mocks.resolveTemplateRow,
}))
vi.mock('@/lib/whatsapp/phone-utils', () => ({
  sanitizePhoneForMeta: mocks.sanitizePhoneForMeta,
  isValidE164: mocks.isValidE164,
  phoneVariants: mocks.phoneVariants,
  isRecipientNotAllowedError: mocks.isRecipientNotAllowedError,
}))
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: mocks.checkRateLimit,
  rateLimitResponse: mocks.rateLimitResponse,
  RATE_LIMITS: { broadcast: { limit: 1, windowMs: 60_000 } },
}))
vi.mock('@/lib/billing/account-access', () => ({
  checkAccountMessagingAccess: mocks.checkAccountMessagingAccess,
}))
vi.mock('@/lib/billing/account-entitlements', () => ({
  accountHasFeature: mocks.accountHasFeature,
}))
vi.mock('@/lib/whatsapp/account-config', () => ({
  getWhatsAppConfigForAccount: mocks.getWhatsAppConfigForAccount,
}))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => mocks.quotaAdmin,
}))

import { POST } from './route'

function requestWithRecipients(count: number) {
  return new Request('https://example.test/api/whatsapp/broadcast', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      recipients: Array.from({ length: count }, (_, index) => ({
        phone: `+1555123456${index}`,
        params: [],
      })),
      template_name: 'approved_template',
      template_language: 'en_US',
    }),
  })
}

describe('WhatsApp broadcast quota', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireRole.mockResolvedValue({
      supabase: mocks.userSupabase,
      accountId: 'account-1',
      userId: 'user-1',
    })
    mocks.checkAccountMessagingAccess.mockResolvedValue({
      allowed: true,
      message: 'Messaging allowed',
      statusCode: 402,
    })
    mocks.accountHasFeature.mockResolvedValue(true)
    mocks.checkRateLimit.mockReturnValue({ success: true })
    mocks.getWhatsAppConfigForAccount.mockResolvedValue({
      data: {
        phone_number_id: 'phone-number-1',
        access_token: 'encrypted-token',
      },
      error: null,
    })
    mocks.resolveTemplateRow.mockResolvedValue({
      malformed: false,
      row: null,
      language: 'en_US',
    })
    mocks.resolveAntiBan.mockReturnValue({ enabled: false })
    mocks.sanitizePhoneForMeta.mockImplementation((phone: string) => phone)
    mocks.isValidE164.mockReturnValue(true)
    mocks.phoneVariants.mockImplementation((phone: string) => [phone])
    mocks.isRecipientNotAllowedError.mockReturnValue(false)
    mocks.friendlyMetaError.mockReturnValue('Meta send failed')
    mocks.shouldAbortBulk.mockReturnValue(false)
    mocks.decrypt.mockReturnValue('access-token')
    mocks.sendTemplateMessage.mockResolvedValue({ messageId: 'meta-message-1' })
    mocks.quotaAdmin.rpc.mockImplementation(async (name: string) =>
      name === 'reserve_broadcast_message_usage'
        ? { data: 'reservation-1', error: null }
        : { data: true, error: null },
    )
  })

  it('reserves the whole eligible batch before sending and settles successful sends', async () => {
    const response = await POST(requestWithRecipients(2))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.sent).toBe(2)
    expect(mocks.quotaAdmin.rpc).toHaveBeenNthCalledWith(
      1,
      'reserve_broadcast_message_usage',
      { p_account_id: 'account-1', p_user_id: 'user-1', p_message_count: 2 },
    )
    expect(mocks.quotaAdmin.rpc).toHaveBeenNthCalledWith(
      2,
      'settle_broadcast_message_usage',
      { p_reservation_id: 'reservation-1', p_user_id: 'user-1', p_sent_count: 2 },
    )
    expect(mocks.quotaAdmin.rpc.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.sendTemplateMessage.mock.invocationCallOrder[0],
    )
    expect(mocks.userSupabase.from).not.toHaveBeenCalled()
  })

  it('sends nothing when the full batch cannot be reserved', async () => {
    mocks.quotaAdmin.rpc.mockResolvedValueOnce({ data: null, error: null })

    const response = await POST(requestWithRecipients(2))
    const body = await response.json()

    expect(response.status).toBe(402)
    expect(body.sent).toBe(0)
    expect(mocks.sendTemplateMessage).not.toHaveBeenCalled()
    expect(mocks.quotaAdmin.rpc).toHaveBeenCalledTimes(1)
  })

  it('settles only successful sends after a partial Meta failure', async () => {
    mocks.sendTemplateMessage
      .mockRejectedValueOnce(new Error('Meta unavailable'))
      .mockResolvedValueOnce({ messageId: 'meta-message-2' })

    const response = await POST(requestWithRecipients(2))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.sent).toBe(1)
    expect(body.failed).toBe(1)
    expect(mocks.quotaAdmin.rpc).toHaveBeenLastCalledWith(
      'settle_broadcast_message_usage',
      { p_reservation_id: 'reservation-1', p_user_id: 'user-1', p_sent_count: 1 },
    )
  })

  it('reports pending accounting if the settlement RPC cannot confirm completion', async () => {
    mocks.quotaAdmin.rpc.mockImplementation(async (name: string) =>
      name === 'reserve_broadcast_message_usage'
        ? { data: 'reservation-1', error: null }
        : { data: false, error: null },
    )

    const response = await POST(requestWithRecipients(1))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.sent).toBe(1)
    expect(body.quota_accounting_pending).toBe(true)
  })
})
