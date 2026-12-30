import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { sendTemplateMessage } from '@/lib/whatsapp/meta-api'
import {
  classifyMetaError,
  friendlyMetaError,
  resolveAntiBan,
  shouldAbortBulk,
} from '@/lib/whatsapp/anti-ban'
import { decrypt } from '@/lib/whatsapp/encryption'
import type { SendTimeParams } from '@/lib/whatsapp/template-send-builder'
import { resolveTemplateRow } from '@/lib/whatsapp/template-body'
import {
  sanitizePhoneForMeta,
  isValidE164,
  phoneVariants,
  isRecipientNotAllowedError,
} from '@/lib/whatsapp/phone-utils'
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit'
import { checkAccountMessagingAccess } from '@/lib/billing/account-access'
import { accountHasFeature } from '@/lib/billing/account-entitlements'
import { getWhatsAppConfigForAccount } from '@/lib/whatsapp/account-config'
import { supabaseAdmin } from '@/lib/flows/admin-client'

interface BroadcastResult {
  phone: string
  status: 'sent' | 'failed'
  whatsapp_message_id?: string
  error?: string
}

/**
 * Two input shapes are accepted:
 *
 *   NEW (preferred — supports per-recipient variable substitution):
 *     {
 *       recipients: Array<{ phone: string; params: string[] }>,
 *       template_name, template_language
 *     }
 *
 *   LEGACY (all phones receive the same params — kept so existing
 *   callers don't break):
 *     {
 *       phone_numbers: string[],
 *       template_params: string[],
 *       template_name, template_language
 *     }
 *
 * Previous implementation only supported the legacy shape, and the
 * sending hook was forced to ship every batch with `templateParams[0]`
 * — meaning every recipient got contact-0's personalization. The new
 * shape is what actually fixes that.
 */
interface NewRecipient {
  phone: string
  /** Body variable values, one per {{N}}. Legacy field. */
  params?: string[]
  /**
   * Structured per-send values (header text variable, media URL
   * override, URL/COPY_CODE button values). When set, takes
   * precedence over `params` for the body too — see
   * sendTemplateMessage for the merge rules.
   */
  messageParams?: SendTimeParams
}

export async function POST(request: Request) {
  try {
    // Requires the 'agent' role — `canSendMessages` in lib/auth/roles is
    // explicit that running broadcasts is a write operation and that
    // viewers are read-only.
    //
    // The route sends directly through Meta, so role and quota checks
    // must happen before any external message is sent.
    const { supabase, accountId, userId } = await requireRole('agent')

    const access = await checkAccountMessagingAccess(supabase, accountId)
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.message },
        { status: access.statusCode },
      )
    }

    if (!(await accountHasFeature(supabase, accountId, 'broadcasts'))) {
      return NextResponse.json(
        { error: 'Broadcast campaigns are not included in your current package. Upgrade to Standard or higher.' },
        { status: 402 },
      )
    }

    // Per-user broadcast budget limits how often a campaign can start.
    const limit = checkRateLimit(`broadcast:${userId}`, RATE_LIMITS.broadcast)
    if (!limit.success) {
      return rateLimitResponse(limit)
    }

    const body = await request.json()
    const {
      recipients: newRecipients,
      phone_numbers,
      template_name,
      template_language,
      template_params,
    } = body

    // Normalize to a list of {phone, params} regardless of shape.
    let recipients: NewRecipient[]
    if (Array.isArray(newRecipients) && newRecipients.length > 0) {
      recipients = newRecipients
    } else if (Array.isArray(phone_numbers) && phone_numbers.length > 0) {
      const shared: string[] = Array.isArray(template_params)
        ? template_params
        : []
      recipients = phone_numbers.map((phone: string) => ({
        phone,
        params: shared,
      }))
    } else {
      return NextResponse.json(
        {
          error:
            'Provide either `recipients` (preferred) or `phone_numbers` — must be a non-empty array',
        },
        { status: 400 }
      )
    }

    if (!template_name) {
      return NextResponse.json(
        { error: 'template_name is required' },
        { status: 400 }
      )
    }

    const { data: config, error: configError } =
      await getWhatsAppConfigForAccount(supabase, accountId)

    if (configError || !config) {
      return NextResponse.json(
        {
          error:
            'WhatsApp not configured. Please set up your WhatsApp integration first.',
        },
        { status: 400 }
      )
    }

    const accessToken = decrypt(config.access_token)

    // Load the template row once so sendTemplateMessage can build
    // header + button components on each iteration. Loading inside
    // the loop would N+1 against Supabase for every recipient.
    // Guard against a malformed local row crashing every send in
    // the loop with the same opaque TypeError — fail loudly once.
    const resolvedTemplate = await resolveTemplateRow(
      supabase,
      accountId,
      template_name,
      template_language,
    )
    if (resolvedTemplate.malformed) {
      return NextResponse.json(
        {
          error:
            'Template row is malformed locally — run "Sync from Meta" in Settings to repair it before broadcasting.',
        },
        { status: 500 },
      )
    }
    const templateRow = resolvedTemplate.row

    const results: BroadcastResult[] = recipients.map((recipient) => ({
      phone: recipient.phone,
      status: 'failed',
      error: 'Not sent: message quota could not be reserved',
    }))
    let sentCount = 0

    // Anti-ban: never message opted-out customers; stop the run if Meta
    // starts signalling spam / throughput limits.
    const guard = resolveAntiBan(config as Record<string, unknown>)
    const optedOut = new Set<string>()
    if (guard.enabled) {
      const { data: optRows } = await supabase
        .from('contacts')
        .select('phone')
        .eq('account_id', accountId)
        .eq('opted_out', true)
      for (const r of (optRows ?? []) as { phone: string }[]) {
        optedOut.add(sanitizePhoneForMeta(r.phone))
      }
    }

    const sendCandidates: Array<{ recipient: NewRecipient; index: number }> = []
    recipients.forEach((recipient, index) => {
      const sanitized = sanitizePhoneForMeta(recipient.phone)

      if (guard.enabled && optedOut.has(sanitized)) {
        results[index] = {
          phone: recipient.phone,
          status: 'failed',
          error: 'Skipped: contact opted out',
        }
        return
      }

      if (!isValidE164(sanitized)) {
        results[index] = {
          phone: recipient.phone,
          status: 'failed',
          error: 'Invalid phone number format',
        }
        return
      }

      sendCandidates.push({ recipient, index })
    })

    if (sendCandidates.length === 0) {
      return NextResponse.json({
        success: true,
        total: recipients.length,
        sent: 0,
        failed: results.length,
        results,
      })
    }

    const quotaAdmin = supabaseAdmin()
    const { data: reservationId, error: reservationError } = await quotaAdmin.rpc(
      'reserve_broadcast_message_usage',
      {
        p_account_id: accountId,
        p_user_id: userId,
        p_message_count: sendCandidates.length,
      },
    )
    if (reservationError) {
      console.error('Failed to reserve broadcast message quota:', reservationError)
      return NextResponse.json(
        { error: 'Could not reserve message quota. No messages were sent.' },
        { status: 503 },
      )
    }
    if (typeof reservationId !== 'string' || reservationId.length === 0) {
      for (const { recipient, index } of sendCandidates) {
        results[index] = {
          phone: recipient.phone,
          status: 'failed',
          error: 'Not sent: account status or remaining message quota does not permit this broadcast.',
        }
      }
      return NextResponse.json(
        {
          success: false,
          error: 'Account status or remaining message quota does not permit this broadcast. No messages were sent.',
          total: recipients.length,
          sent: 0,
          failed: results.length,
          results,
        },
        { status: 402 },
      )
    }

    let aborted = false

    for (const { recipient, index } of sendCandidates) {
      const sanitized = sanitizePhoneForMeta(recipient.phone)

      if (aborted) {
        results[index] = {
          phone: recipient.phone,
          status: 'failed',
          error: 'Not sent: stopped by anti-ban protection after a WhatsApp rate/spam signal. Retry later.',
        }
        continue
      }

      // Retry with phone variants on "not in allowed list" so numbers
      // that differ only in a trunk-prefix 0 still reach recipients.
      const variants = phoneVariants(sanitized)
      let sentMessageId: string | null = null
      let lastError: string | null = null

      for (const variant of variants) {
        try {
          const result = await sendTemplateMessage({
            phoneNumberId: config.phone_number_id,
            accessToken,
            to: variant,
            templateName: template_name,
            language: resolvedTemplate.language,
            template: templateRow ?? undefined,
            messageParams: recipient.messageParams,
            params: recipient.params ?? [],
          })
          sentMessageId = result.messageId
          lastError = null
          break
        } catch (error) {
          const errorMessage =
            error instanceof Error ? error.message : 'Unknown error'
          if (!isRecipientNotAllowedError(errorMessage)) {
            lastError = errorMessage
            break
          }
          lastError = errorMessage
          // retry with next variant
        }
      }

      if (sentMessageId) {
        results[index] = {
          phone: recipient.phone,
          status: 'sent',
          whatsapp_message_id: sentMessageId,
        }
        sentCount++
      } else {
        console.error(
          `Failed to send broadcast to ${recipient.phone}:`,
          lastError
        )
        if (guard.enabled && shouldAbortBulk(classifyMetaError(lastError || ''))) {
          aborted = true
        }
        results[index] = {
          phone: recipient.phone,
          status: 'failed',
          error: friendlyMetaError(lastError || 'Unknown error'),
        }
      }
    }

    let quotaAccountingPending = false
    try {
      const { data: settled, error: settlementError } = await quotaAdmin.rpc(
        'settle_broadcast_message_usage',
        {
          p_reservation_id: reservationId,
          p_user_id: userId,
          p_sent_count: sentCount,
        },
      )
      if (settlementError) {
        throw settlementError
      }
      if (settled !== true) {
        throw new Error('Broadcast quota reservation was not settled')
      }
    } catch (error) {
      console.error('Failed to settle broadcast message quota reservation:', error)
      quotaAccountingPending = true
    }

    const failedCount = results.filter((result) => result.status === 'failed').length
    return NextResponse.json({
      success: true,
      total: recipients.length,
      sent: sentCount,
      failed: failedCount,
      results,
      quota_accounting_pending: quotaAccountingPending,
    })
  } catch (error) {
    // requireRole throws Unauthorized/Forbidden; toErrorResponse maps
    // those to 401/403 and collapses anything else to a generic 500.
    console.error('Error in WhatsApp broadcast POST:', error)
    return toErrorResponse(error)
  }
}
