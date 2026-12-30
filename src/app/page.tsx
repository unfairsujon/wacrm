import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  Bot,
  GitBranch,
  MessageSquareText,
  Radio,
  UsersRound,
} from 'lucide-react';
import { InstallAppButton } from '@/components/pwa/install-app-button';

export const metadata: Metadata = {
  title: 'WhatsApp CRM for teams',
  description:
    'Manage WhatsApp conversations, contacts, campaigns, and automations in one responsive workspace.',
  robots: {
    index: true,
    follow: true,
  },
};

const features = [
  {
    icon: MessageSquareText,
    title: 'Shared inbox',
    description:
      'Keep customer conversations together and help your team reply with context.',
  },
  {
    icon: UsersRound,
    title: 'Customer workspace',
    description:
      'Organize contacts, teams, and customer activity from one place.',
  },
  {
    icon: Radio,
    title: 'Campaigns and broadcasts',
    description:
      'Manage approved WhatsApp campaigns with clear delivery and usage tracking.',
  },
  {
    icon: GitBranch,
    title: 'Pipelines and automations',
    description:
      'Move work forward with visual pipelines and repeatable workflows.',
  },
];

const workspaceAreas = [
  { icon: MessageSquareText, label: 'Inbox' },
  { icon: Radio, label: 'Campaigns' },
  { icon: Bot, label: 'Automation' },
];

export default function HomePage() {
  return (
    <main className="bg-background text-foreground min-h-dvh min-h-screen overflow-hidden">
      <header className="border-border/70 bg-background/85 sticky top-0 z-20 border-b backdrop-blur-xl">
        <nav
          aria-label="Main navigation"
          className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8"
        >
          <Link href="/" className="flex min-w-0 items-center gap-3">
            <Image
              src="/logo.jpg"
              alt=""
              width={40}
              height={40}
              className="size-10 rounded-xl object-cover"
              priority
            />
            <span className="truncate text-sm font-bold tracking-wide sm:text-base">
              UNFAIR CHART
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <Link
              href="/login"
              className="text-muted-foreground hover:bg-muted hover:text-foreground rounded-lg px-3 py-2 text-sm font-medium transition"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg px-3 py-2 text-sm font-semibold transition sm:px-4"
            >
              <span className="hidden sm:inline">Create account</span>
              <span className="sm:hidden">Get started</span>
            </Link>
          </div>
        </nav>
      </header>

      <section className="relative mx-auto grid max-w-7xl gap-12 px-4 pt-14 pb-20 sm:px-6 sm:pt-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:px-8 lg:pt-24 lg:pb-28">
        <div className="relative z-10">
          <div className="border-primary/25 bg-primary/10 text-primary mb-6 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold">
            <span className="bg-primary size-2 rounded-full" />
            WhatsApp operations, in one workspace
          </div>
          <h1 className="max-w-3xl text-4xl leading-[1.08] font-bold tracking-tight sm:text-5xl lg:text-6xl">
            Customer conversations,
            <span className="text-primary mt-1 block">kept in motion.</span>
          </h1>
          <p className="text-muted-foreground mt-6 max-w-xl text-base leading-7 sm:text-lg sm:leading-8">
            Bring your WhatsApp inbox, contacts, campaigns, and workflows
            together. Work comfortably on desktop, tablet, or mobile.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/signup"
              className="bg-primary text-primary-foreground hover:bg-primary/90 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold transition"
            >
              Create your account <ArrowRight className="size-4" />
            </Link>
            <InstallAppButton className="min-h-12 rounded-xl px-5 py-3" />
          </div>
          <p className="text-muted-foreground mt-4 text-xs leading-5">
            Install the web app on iPhone, Android, or desktop. No app-store
            download is required.
          </p>
        </div>

        <div className="relative mx-auto w-full max-w-xl lg:ml-auto">
          <div
            aria-hidden="true"
            className="bg-primary/10 absolute -inset-8 rounded-[2.5rem] blur-3xl"
          />
          <div className="border-border bg-card relative overflow-hidden rounded-3xl border shadow-2xl shadow-black/20">
            <div className="border-border flex items-center justify-between border-b px-4 py-4 sm:px-6">
              <div className="flex items-center gap-3">
                <div className="bg-primary/10 text-primary flex size-10 items-center justify-center rounded-xl">
                  <MessageSquareText className="size-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold">Shared inbox</p>
                  <p className="text-muted-foreground text-xs">
                    Your team, in sync
                  </p>
                </div>
              </div>
              <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-400">
                Connected
              </span>
            </div>
            <div className="grid min-h-72 grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] sm:min-h-80">
              <div className="border-border border-r p-3 sm:p-4">
                <div className="bg-muted/70 mb-4 h-9 rounded-lg" />
                {[
                  ['AM', 'Amina', 'Thanks, I got it'],
                  ['RK', 'Rahim', 'Can you help me?'],
                  ['NS', 'Nadia', 'Order confirmed'],
                ].map(([initials, name, message], index) => (
                  <div
                    key={name}
                    className={`mb-2 flex min-w-0 items-start gap-2 rounded-xl p-2 ${
                      index === 0 ? 'bg-primary/10' : ''
                    }`}
                  >
                    <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold">
                      {initials}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium">
                        {name}
                      </span>
                      <span className="text-muted-foreground mt-1 block truncate text-[11px]">
                        {message}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex min-w-0 flex-col p-3 sm:p-4">
                <div className="border-border flex items-center gap-2 border-b pb-3">
                  <span className="bg-primary/10 text-primary flex size-8 items-center justify-center rounded-full text-[10px] font-semibold">
                    AM
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold">Amina</p>
                    <p className="text-muted-foreground text-[10px]">
                      Customer
                    </p>
                  </div>
                </div>
                <div className="flex flex-1 flex-col justify-end gap-3 py-4">
                  <p className="bg-muted max-w-[85%] self-start rounded-2xl rounded-bl-sm px-3 py-2 text-xs leading-5">
                    Hi, I wanted to check on my order.
                  </p>
                  <p className="bg-primary text-primary-foreground max-w-[85%] self-end rounded-2xl rounded-br-sm px-3 py-2 text-xs leading-5">
                    I can help with that. Let me check for you.
                  </p>
                </div>
                <div className="border-border bg-background h-10 rounded-xl border" />
              </div>
            </div>
            <div className="border-border bg-background/50 grid grid-cols-3 border-t">
              {workspaceAreas.map(({ icon: Icon, label }) => (
                <div
                  key={label}
                  className="text-muted-foreground flex min-w-0 items-center justify-center gap-1.5 px-2 py-3 text-[10px] sm:gap-2 sm:text-xs"
                >
                  <Icon className="text-primary size-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="border-border/70 bg-card/40 border-y">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-primary text-sm font-semibold">One workspace</p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
              Built for the way your team works
            </h2>
            <p className="text-muted-foreground mt-4 leading-7">
              Start on your computer, continue on your phone, and keep the same
              workspace and account wherever you work.
            </p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {features.map(({ icon: Icon, title, description }) => (
              <article
                key={title}
                className="border-border bg-card rounded-2xl border p-5 sm:p-6"
              >
                <div className="bg-primary/10 text-primary flex size-11 items-center justify-center rounded-xl">
                  <Icon className="size-5" />
                </div>
                <h3 className="mt-5 font-semibold">{title}</h3>
                <p className="text-muted-foreground mt-2 text-sm leading-6">
                  {description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section
        id="install"
        className="mx-auto grid max-w-7xl gap-8 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-[1fr_auto] lg:items-center lg:px-8"
      >
        <div className="max-w-2xl">
          <p className="text-primary text-sm font-semibold">
            Ready when you are
          </p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
            Take your workspace with you
          </h2>
          <p className="text-muted-foreground mt-4 leading-7">
            Add UNFAIR CHART to your home screen or computer. On supported
            browsers, the install button opens the native install prompt. On
            iPhone, follow the Safari share-menu steps.
          </p>
          <p className="text-muted-foreground mt-3 text-sm leading-6">
            Your account and conversations remain protected by your usual
            sign-in.
          </p>
        </div>
        <InstallAppButton className="min-h-12 w-full rounded-xl px-5 py-3 sm:w-auto" />
      </section>

      <footer className="border-border border-t">
        <div className="text-muted-foreground mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>© {new Date().getFullYear()} UNFAIR CHART</span>
          <div className="flex gap-5">
            <Link href="/privacy" className="hover:text-foreground">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-foreground">
              Terms
            </Link>
            <Link href="/login" className="hover:text-foreground">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </main>
  );
}
