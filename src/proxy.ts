import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname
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

  // Auth pages - redirect to dashboard if already logged in.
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
      url.pathname = '/dashboard'
      url.search = ''
    }
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // Protected pages - redirect to login if not authenticated
  const protectedPaths = ['/dashboard', '/inbox', '/contacts', '/pipelines', '/broadcasts', '/automations', '/settings', '/billing']
  if (!user && protectedPaths.some(path => request.nextUrl.pathname.startsWith(path))) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // Billing gate — trial-expired / unpaid accounts get bounced to
  // /billing instead of the app. /billing itself, auth pages, and
  // API routes are excluded so the redirect target and the login
  // flow always stay reachable. platform-admin is excluded too —
  // Sujon reviewing payments shouldn't be blocked by his own
  // deployment's trial state.
  const billingGatedPaths = ['/dashboard', '/inbox', '/contacts', '/pipelines', '/broadcasts', '/automations', '/settings']
  if (user && billingGatedPaths.some(path => request.nextUrl.pathname.startsWith(path))) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('account_id, accounts(trial_ends_at, subscription_active_until, is_banned, is_paused, message_quota_limit, messages_used_this_period)')
      .eq('user_id', user.id)
      .maybeSingle()

    // profile.accounts comes back as an array from the embed in some
    // supabase-js versions and an object in others — normalize both.
    const accountRow = Array.isArray(profile?.accounts)
      ? profile?.accounts[0]
      : profile?.accounts

    if (accountRow) {
      if (accountRow.is_banned || accountRow.is_paused) {
        const url = request.nextUrl.clone()
        url.pathname = '/billing'
        url.search = ''
        return withRefreshedCookies(NextResponse.redirect(url))
      }

      const now = Date.now()
      const trialActive = now < new Date(accountRow.trial_ends_at).getTime()
      const subscriptionActive =
        !!accountRow.subscription_active_until &&
        now < new Date(accountRow.subscription_active_until).getTime()

      if (!trialActive && !subscriptionActive) {
        const url = request.nextUrl.clone()
        url.pathname = '/billing'
        url.search = ''
        return withRefreshedCookies(NextResponse.redirect(url))
      }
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
    '/((?!_next/static|_next/image|favicon.ico|admin(?:/.*)?|platform-admin(?:/.*)?|api/admin(?:/.*)?|api/platform-admin(?:/.*)?|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
