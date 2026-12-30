# wacrm — CRM Template for WhatsApp

> Self-hostable CRM template for WhatsApp® — shared inbox, contacts,
> sales pipelines, broadcasts, and no-code automations. Fork it, brand
> it, host it.

<p align="center">
  <a href="https://www.hostinger.com/web-apps-hosting?REFERRALCODE=WACRMHOST">
    <img src="./.github/assets/hostinger-deploy.png" alt="Ship your Node.js app in one click — Deploy to Hostinger" width="900">
  </a>
</p>

[![License: MIT](https://img.shields.io/badge/License-MIT-violet.svg)](./LICENSE)
[![CI](https://github.com/ArnasDon/wacrm/actions/workflows/ci.yml/badge.svg)](https://github.com/ArnasDon/wacrm/actions/workflows/ci.yml)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)](https://nextjs.org)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth-3ecf8e?logo=supabase)](https://supabase.com)
[![Stars](https://img.shields.io/github/stars/ArnasDon/wacrm?style=social)](https://github.com/ArnasDon/wacrm/stargazers)

The marketing site and self-host docs live in a separate repo:
[ArnasDon/wacrm-site](https://github.com/ArnasDon/wacrm-site)
([wacrm.tech](https://wacrm.tech)). This repo is the product —
clone or fork it to run your own CRM.

## What you get out of the box

- **Shared inbox** on the official WhatsApp Business API — multiple
  agents working one number, per-conversation assignment, status, and
  notes.
- **Contacts + tags + custom fields**, CSV import, deduplication.
- **Sales pipelines** (Kanban) with deals linked to conversations.
- **Broadcasts** with Meta-approved templates, delivery + read
  tracking, per-recipient variable substitution.
- **No-code automations** — triggers on inbound messages, new
  contacts, keywords, or schedule; conditional branches, waits,
  tags, webhooks. Visual builder.
- **AI reply assistant** — bring your own OpenAI or Anthropic key
  (stored encrypted; no per-seat AI fee, your data stays yours).
  One-click AI-drafted replies in the inbox, plus an optional
  auto-reply bot that waits one minute for a human reply before taking
  over unanswered chats, with account-level controls and human handoff.
  Add a **knowledge base** (FAQs, policies, product docs) and it
  answers from your own content — hybrid retrieval (Postgres full-text,
  or semantic pgvector when an embeddings key is set).
- **Real-time dashboard** — response times, daily volume, pipeline
  value, cross-module activity feed.
- **Team accounts** — invite teammates by link, role-based access
  (owner / admin / agent / viewer), ownership transfer. Every install
  is account-scoped, so one shared inbox can be staffed by a whole
  team. Solo use stays single-user with zero setup.
- **Account management** — email, password, avatar, global sign-out.
- **Public REST API** (`/api/v1`) with scoped, revocable API keys —
  build your own automations on top of your CRM. See
  [docs/public-api.md](./docs/public-api.md).
- **MCP server** — drive your CRM from Claude, Cursor, and other AI
  assistants over the [Model Context Protocol](https://modelcontextprotocol.io).
  Read-only by default, opt-in writes. See [docs/mcp.md](./docs/mcp.md)
  (server in [`mcp-server/`](./mcp-server)).

## Why fork this?

This is a **template**, not a product. Forking means you get:

- **Full ownership** — your code, your Supabase project, your domain,
  your data. No SaaS lock-in, no seat pricing, no trust dance.
- **Full customisation** — add the fields your team needs, remove the
  modules you don't, redesign anything. The stack is boring on
  purpose (Next.js + Supabase + Tailwind) so the learning curve is
  short.
- **Zero ops to start** — [Hostinger](https://www.hostinger.com/web-apps-hosting?REFERRALCODE=WACRMHOST)
  Managed Node.js deploys a fork in a few clicks. No Docker, no
  Kubernetes, no infra team needed.
  ([See below ↓](#-deploy-on-hostinger-recommended))
- **Real security primitives** — token encryption (AES-256-GCM), RLS
  on every table, HMAC-verified webhooks, CSP, rate limiting, CI
  typecheck/build on every PR.

Not a framework. Not an SDK. A concrete, working CRM you can stand up
in an afternoon and make yours.

## Quick start

```bash
# Fork on GitHub first: https://github.com/ArnasDon/wacrm → Fork
git clone https://github.com/<your-username>/wacrm.git
cd wacrm
npm install
cp .env.local.example .env.local   # fill in Supabase + Meta creds
npm run dev
```

Open <http://localhost:3000> and sign in; a successful login opens the
Inbox. Already signed-in users can open `/inbox` directly.

Prefer containers? See [docs/docker.md](./docs/docker.md) for the
Dockerfile + Docker Compose setup.

## Deploy on Cloudflare Workers

This project uses the OpenNext Cloudflare adapter to run Next.js on
an isolated Worker named `unfairchart-crm-app`, served publicly at
`https://unfairchart.online`. The custom domain is managed in the
Cloudflare dashboard. For a local Workers-runtime preview, configure
the required values from [`.env.local.example`](./.env.local.example) in a local
`.dev.vars` file, then run:

```bash
npm run cf:preview
```

To deploy from a machine authenticated with Wrangler, run
`npm run cf:deploy`. For Git-based deployment, connect this repository
to Cloudflare Workers Builds and use the OpenNext Cloudflare build/deploy
commands. Add production secrets in Cloudflare—not in Git—including
`SUPABASE_SERVICE_ROLE_KEY`, `ENCRYPTION_KEY`, `META_APP_SECRET`, and
`GEMINI_API_KEY`. The Gemini key is used server-side for Premium and Ultra
accounts; never put it in `NEXT_PUBLIC_*`, client code, or Git. Rotate any
key that has been shared in chat or another public channel before adding it
as a Cloudflare Worker secret.
Set `PLATFORM_OWNER_EMAIL` to the Supabase login email authorized for
platform administration. Public Supabase settings (`NEXT_PUBLIC_*`) must
also be available to the production build.

### Browser and mobile push notifications

Apply `supabase/migrations/056_inbound_push_notifications.sql` before
deploying. Generate a VAPID key pair with
`npx web-push generate-vapid-keys`, then configure `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` in the Worker environment. Keep
the private key server-side. Users can opt in from Notifications in the
CRM; on iPhone/iPad they must first install the web app to the Home Screen
and allow notifications.

### Meta / WhatsApp Embedded Signup

The WhatsApp Embedded Signup flow requires a Meta Developer app with
WhatsApp Product enabled. Configure these values in Cloudflare and the
Supabase/Meta dashboards:

- Public app URL: `https://unfairchart.online`
- OAuth redirect / valid callback:
  `https://unfairchart.online/auth/callback`
- Add this additional valid OAuth redirect URI for one-click Page connection:
  `${NEXT_PUBLIC_SITE_URL}/api/channels/meta/callback`
- WhatsApp webhook:
  `https://unfairchart.online/api/whatsapp/webhook`
- Meta app ID: `META_APP_ID` and `NEXT_PUBLIC_META_APP_ID`
- Embedded Signup configuration ID:
  `NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID`
- Facebook Login for Business Page/Instagram configuration ID:
  `META_PAGES_INSTAGRAM_CONFIG_ID` (configuration `1803009667434110`)
- App secret: `META_APP_SECRET` (Cloudflare secret only)
- Graph API version: `META_GRAPH_VERSION=v23.0`

In Meta App Dashboard:

1. Add WhatsApp as a product.
2. Add `unfairchart.online` as a valid JavaScript SDK domain.
3. Add the callback URL as an allowed OAuth redirect URI.
4. Add Embedded Signup and copy its configuration ID.
5. Add a separate Facebook Login for Business configuration for Page and
   Instagram access; do not reuse the WhatsApp Embedded Signup ID.
   The current configuration ID is `1803009667434110`.
6. Subscribe the app to inbound WhatsApp `messages` and `templates`
   webhook fields.
7. Set the webhook callback URL above and use the app's configured
   webhook verification token.
8. Complete App Review/business verification for production WhatsApp
   sending; test numbers and Development Mode will behave differently.

### Shared inbox channels — Messenger, Instagram, Telegram

Apply `supabase/migrations/057_omnichannel_inbox.sql` before deploying the
channel connections or webhook changes. Account admins can then open
**Settings → Messaging channels**:

- Facebook Messenger and Instagram: choose **Continue with Facebook**. Meta
  authorization discovers the Pages the user can access and their linked
  Instagram professional accounts, then stores each Page token encrypted on
  the   server. The Meta app needs the corresponding Page messaging and Instagram
  messaging/comment permissions, plus App Review/Advanced Access for production
  customer accounts. The current configuration does not include
  `pages_manage_engagement` or `pages_read_user_content`; Facebook Page comment
  management is not ready until Meta makes those permissions available and
  grants the required access. Add
  `${NEXT_PUBLIC_SITE_URL}/api/channels/meta/callback` to the Meta app's valid
  OAuth redirect URIs; this is separate from the webhook URL.
- Manual Page/account ID and token entry remains available as an advanced
  fallback.
- Telegram: paste a bot token from BotFather; the app validates the bot and
  registers a per-connection webhook automatically. Telegram's Bot API cannot
  sign a personal Telegram account into a CRM by QR code. That requires a
  separate MTProto user-client integration and highly privileged account
  session, which is not the bot connection supported here.

Meta connections use the same callback URL as WhatsApp:
`${NEXT_PUBLIC_SITE_URL}/api/whatsapp/webhook`. Set
`META_WEBHOOK_VERIFY_TOKEN` and `META_APP_SECRET` as Worker secrets. In Meta
Developers configure the Page and Instagram webhook objects (message,
comment/feed fields), grant the corresponding messaging permissions, and
complete Meta App Review/business verification before connecting real
customer accounts. The app attempts to subscribe each connected Page or
Instagram account to its webhook fields; missing app-level webhook setup or
permissions is reported when connecting.

Channel credentials are encrypted at rest with `ENCRYPTION_KEY` and are
never returned to the browser. The shared inbox supports text replies. Facebook/Instagram comment replies
require the corresponding Meta permissions and access; the current Login
configuration does not yet provide Facebook Page comment access. When account
AI auto-reply is enabled, new Messenger, Instagram DM, and private Telegram
text messages use the same
business profile, knowledge base, language settings, and per-conversation AI
toggle as WhatsApp; public comments and Telegram groups are not auto-replied
to. Replies are queued with a short human-response grace period and drained
immediately rather than waiting for the minute cron. Browser push notifications
are sent for new inbox messages when VAPID is configured. Deterministic
text-message automations and text-based flow prompts/collection work on these
channels as well. Automation triggers can filter Facebook/Instagram events to
public comments, with an explicit warning that configured comment replies are
public. WhatsApp templates, interactive messages, flow media nodes, and
outbound media remain WhatsApp-only. Telegram webhooks require a publicly
reachable HTTPS deployment URL.

## 🚀 Deploy on Hostinger (recommended)

<p align="center">
  <a href="https://www.hostinger.com/web-apps-hosting?REFERRALCODE=WACRMHOST">
    <img src="./.github/assets/hostinger-deploy.png" alt="Ship your Node.js app in one click — Deploy to Hostinger" width="1000">
  </a>
</p>
<p align="center">
  <a href="https://wacrm.tech/docs/deployment-hostinger">
    <img src="https://img.shields.io/badge/Step--by--step_guide-wacrm.tech%2Fdocs-111?style=for-the-badge" alt="Step-by-step guide" height="44">
  </a>
</p>

**wacrm is built to run on [Hostinger](https://www.hostinger.com/web-apps-hosting?REFERRALCODE=WACRMHOST).**
It's the path we test, document, and recommend — and the fastest way
to get a production-grade CRM live without owning a VPS or a
Kubernetes cluster.

### Why Hostinger?

|                                     |                                                                                                                                                                                                                                                    |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **One-click Git deploy**            | Connect your fork, push to `main`, Hostinger builds and ships it. No SSH, no Docker, no CI to wire up — this repo's own `main` deploys this way.                                                                                                   |
| **Managed Node.js**                 | Next.js 16 (App Router, server actions, ISR) runs out of the box on [Premium, Business, and Cloud](https://www.hostinger.com/web-apps-hosting?REFERRALCODE=WACRMHOST) shared plans. You don't manage Node versions, processes, or reverse proxies. |
| **Free SSL + free domain**          | Automatic Let's Encrypt on your custom domain (or a free one included with annual plans). HTTPS is on by default — required for the WhatsApp Business webhook.                                                                                     |
| **Global CDN + LiteSpeed**          | Static assets cached at the edge, dynamic routes served from LiteSpeed. Snappy dashboards out of the box, no Cloudflare setup required.                                                                                                            |
| **Env vars + logs in hPanel**       | Set `SUPABASE_*`, `WHATSAPP_*`, and `ENCRYPTION_KEY` from the panel — no `.env` on the server. Live application logs in the same UI.                                                                                                               |
| **DDoS protection + daily backups** | Built-in, no add-ons. The webhook endpoint is a public target — having protection at the edge matters.                                                                                                                                             |
| **Cheaper than a VPS**              | Plans start at a few dollars a month — order-of-magnitude less than a comparable managed Node.js host, and you don't pay extra for the database (that's Supabase).                                                                                 |
| **24/7 human support**              | Live chat support in 20+ languages — useful when your CRM is the thing your team relies on to talk to customers.                                                                                                                                   |

### The 60-second version

1. **Fork** this repo on GitHub.
2. In **hPanel → Websites → Create**, pick **Node.js** and connect
   your fork.
3. Paste your Supabase + Meta env vars into hPanel.
4. Push to `main`. Hostinger builds and serves it. Done.

Full walkthrough with screenshots:
**[wacrm.tech/docs/deployment-hostinger](https://wacrm.tech/docs/deployment-hostinger)**.

> _Note: wacrm is MIT-licensed and runs anywhere Node.js does
> (Vercel, Railway, your own VPS). Hostinger is recommended, not
> required._

## Documentation

Full self-host documentation — Supabase migrations, WhatsApp Business
API config, and production deploy — lives at
**[wacrm.tech/docs](https://wacrm.tech/docs)**
(source: [ArnasDon/wacrm-site](https://github.com/ArnasDon/wacrm-site)).

Key pages:

- [Getting started](https://wacrm.tech/docs/getting-started)
- [Supabase setup](https://wacrm.tech/docs/supabase-setup)
- [WhatsApp setup](https://wacrm.tech/docs/whatsapp-setup)
- [Environment variables](https://wacrm.tech/docs/environment-variables)
- [Deploy on Hostinger](https://wacrm.tech/docs/deployment-hostinger)
- [Architecture](https://wacrm.tech/docs/architecture)
- [Troubleshooting](https://wacrm.tech/docs/troubleshooting)

## Stack

- **App** — Next.js 16 (App Router), React 19, TypeScript, Tailwind v4.
- **Data** — Supabase (Postgres + Auth + Storage + RLS).
- **WhatsApp** — Meta Cloud API (official WhatsApp Business API).

## Contributing

This is a template, not a collaborative product — the expected flow is
fork → customise → deploy, **not** upstream contribution. Bug reports
and security issues are welcome; feature PRs often belong in your fork
rather than here. Details in
[`CONTRIBUTING.md`](./CONTRIBUTING.md) and
[`.github/SECURITY.md`](./.github/SECURITY.md).

## License

[MIT](./LICENSE). Fork it, brand it, host it.
