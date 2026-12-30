import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import {
  getAccountEntitlements,
  type AccountBillingAccess,
} from '@/lib/billing/account-entitlements'
import { getRequiredFeatureForPath } from '@/lib/billing/feature-routes'
import type { PlanFeatureKey } from '@/lib/billing/feature-catalog'

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  if (
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname === '/data-deletion'
  ) {
    return NextResponse.next({ request })
  }

  if (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/platform-admin' ||
    pathname.startsWith('/platform-admin/') ||
    pathname === '/api/admin' ||
    pathname.startsWith('/api/admin/') ||
    pathname === '/api/platform-admin' ||
    pathname.startsWith('/api/platform-admin/')
  ) {
    return NextResponse.next({ request })
  }

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  // getUser() transparently refreshes an expired access token, which
  // ROTATES the refresh token and writes the new cookies onto
  // `supabaseResponse` via setAll() above. Any response we return in
  // place of `supabaseResponse` (every redirect / JSON branch below)
  // is a fresh object that does NOT carry those Set-Cookie headers, so
  // the rotated token never reaches the browser. The next request then
  // replays the old, now-consumed refresh token, the refresh fails, and
  // the session wedges — the user gets a broken reload after idling and
  // can only recover by manually clearing cookies (issue #288). Copy the
  // refreshed cookies onto whatever response we hand back to fix that.
  const withRefreshedCookies = <T extends NextResponse>(response: T): T => {
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      response.cookies.set(cookie)
    })
    return response
  }

  // Auth pages - redirect to Inbox if already logged in.
  // Exception: when an invite token is in the query string we
  // send the already-signed-in user to /join/<token> instead so
  // they can accept the invitation in one click. Without this,
  // a forwarded invite link to someone who's already signed in
  // would silently drop them on /dashboard.
  if (user && (
    request.nextUrl.pathname === '/login' ||
    request.nextUrl.pathname === '/signup' ||
    request.nextUrl.pathname === '/forgot-password'
  )) {
    const url = request.nextUrl.clone()
    const inviteToken = request.nextUrl.searchParams.get('invite')
    if (
      inviteToken &&
      (request.nextUrl.pathname === '/login' ||
        request.nextUrl.pathname === '/signup')
    ) {
      url.pathname = `/join/${encodeURIComponent(inviteToken)}`
      url.search = ''
    } else {
      url.pathname = '/inbox'
      url.search = ''
    }
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // Protected pages - redirect to login if not authenticated
  const protectedPaths = ['/dashboard', '/inbox', '/contacts', '/pipelines', '/broadcasts', '/automations', '/flows', '/agents', '/settings', '/billing']
  if (!user && protectedPaths.some(path => request.nextUrl.pathname.startsWith(path))) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  const requiredFeature = getRequiredFeatureForPath(
    pathname,
    request.nextUrl.searchParams,
  )
  let featureAccountId: string | null = null
  let featureAccountBillingAccess: AccountBillingAccess | null = null
  if (user && requiredFeature) {
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('account_id')
      .eq('user_id', user.id)
      .maybeSingle()

    if (error) {
      console.error('Failed to resolve account for feature access:', error.message)
      return withRefreshedCookies(
        NextResponse.json({ error: 'Unable to verify feature access' }, { status: 500 })
      )
    }

    const entitlements = profile?.account_id
      ? await getAccountEntitlements(supabase, profile.account_id)
      : null
    featureAccountId = profile?.account_id ?? null
    featureAccountBillingAccess = entitlements?.billingAccess ?? null
    const features: PlanFeatureKey[] = entitlements?.features ?? []

    if (!features.includes(requiredFeature)) {
      if (pathname.startsWith('/api/')) {
        return withRefreshedCookies(
          NextResponse.json(
            { error: 'This feature is not included in your active subscription.' },
            { status: 403 }
          )
        )
      }

      const url = request.nextUrl.clone()
      url.pathname = '/billing'
      url.search = ''
      url.searchParams.set('required_feature', requiredFeature)
      return withRefreshedCookies(NextResponse.redirect(url))
    }
  }

  // Billing gate — trial-expired / unpaid accounts get bounced to
  // /billing instead of the app. /billing itself, auth pages, and
  // API routes are excluded so the redirect target and the login
  // flow always stay reachable. platform-admin is excluded too —
  // Sujon reviewing payments shouldn't be blocked by his own
  // deployment's trial state.
  const billingGatedPaths = ['/dashboard', '/inbox', '/contacts', '/pipelines', '/broadcasts', '/automations', '/flows', '/agents', '/settings']
  if (user && billingGatedPaths.some(path => request.nextUrl.pathname.startsWith(path))) {
    let hasActiveAccess: boolean | null = null
    if (featureAccountId && featureAccountBillingAccess) {
      hasActiveAccess = featureAccountBillingAccess.hasActiveAccess
    } else {
      const { data: profile } = await supabase
        .from('profiles')
        .select('account_id, accounts(trial_ends_at, subscription_active_until, is_banned, is_paused)')
        .eq('user_id', user.id)
        .maybeSingle()

      // profile.accounts comes back as an array from the embed in some
      // supabase-js versions and an object in others — normalize both.
      const accountRow = Array.isArray(profile?.accounts)
        ? profile?.accounts[0]
        : profile?.accounts

      if (accountRow) {
        const now = Date.now()
        const trialActive = now < new Date(accountRow.trial_ends_at).getTime()
        const subscriptionActive =
          !!accountRow.subscription_active_until &&
          now < new Date(accountRow.subscription_active_until).getTime()
        hasActiveAccess =
          !accountRow.is_banned &&
          !accountRow.is_paused &&
          (trialActive || subscriptionActive)
      }
    }

    if (hasActiveAccess === false) {
      const url = request.nextUrl.clone()
      url.pathname = '/billing'
      url.search = ''
      return withRefreshedCookies(NextResponse.redirect(url))
    }
  }

  // API routes that need auth (not webhooks)
  if (!user && request.nextUrl.pathname.startsWith('/api/whatsapp/') &&
      !request.nextUrl.pathname.includes('/webhook')) {
    return withRefreshedCookies(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    )
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|admin(?:/.*)?|platform-admin(?:/.*)?|api/admin(?:/.*)?|api/platform-admin(?:/.*)?|privacy(?:/.*)?|terms(?:/.*)?|data-deletion(?:/.*)?|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
