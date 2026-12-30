export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-bold">Privacy Policy</h1>
      <p className="text-muted-foreground mt-6">
        UNFAIR CHART processes account and contact details, messages, media,
        conversation metadata, and channel connection information to provide the
        CRM service requested by the account owner. This includes data from
        WhatsApp, Facebook Messenger, Instagram, and Telegram when an account
        owner connects those channels.
      </p>
      <p className="text-muted-foreground mt-4">
        For connected Facebook Pages and Instagram professional accounts, we use
        authorized account identifiers and incoming messages or comments to
        display conversations in the shared inbox and support replies and
        configured automations. Meta data is not sold or used for advertising.
      </p>
      <p className="text-muted-foreground mt-4">
        If an account administrator enables AI auto-replies, direct-message text
        and relevant conversation context may be sent to the AI provider
        configured for that workspace to generate a reply. Public comments are
        not sent to the AI auto-reply feature.
      </p>
      <h2 className="mt-8 text-xl font-semibold">
        Service providers and security
      </h2>
      <p className="text-muted-foreground mt-3">
        Supabase provides application data storage and authentication, and
        Cloudflare hosts and runs the application. Connected platform APIs
        process messages as requested by the account owner. An AI provider is
        involved only when the workspace administrator enables AI features.
        Channel access credentials are encrypted before storage.
      </p>
      <h2 className="mt-8 text-xl font-semibold">Retention and deletion</h2>
      <p className="text-muted-foreground mt-3">
        Disconnecting a channel removes its connection record and stops future
        synchronization; existing conversation history may remain in the
        workspace. Account owners may request access to or deletion of their
        account data by contacting unfairsujon@gmail.com. Requests are reviewed
        after account ownership is confirmed. Legal retention requirements, if
        applicable, are handled separately.
      </p>
    </main>
  );
}
