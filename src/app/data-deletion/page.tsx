export default function DataDeletionPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-3xl font-bold">Data Deletion Instructions</h1>
      <p className="text-muted-foreground mt-6">
        To request deletion of a UNFAIR CHART account and associated data,
        including connected Meta channel credentials and conversation data,
        email unfairsujon@gmail.com with the account owner email and account
        name.
      </p>
      <p className="text-muted-foreground mt-4">
        Disconnecting a Facebook or Instagram channel stops future
        synchronization and removes its connection record, but does not
        automatically delete conversation history already stored in the
        workspace. Account deletion or a verified data-deletion request is
        required to request removal of that history.
      </p>
      <p className="text-muted-foreground mt-4">
        Requests are reviewed after confirmation of account ownership. Legal
        retention requirements, if applicable, are handled separately.
      </p>
    </main>
  );
}
