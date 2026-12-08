import { redirect } from "next/navigation";

import {
  NotPlatformAdminError,
  requirePlatformRole,
} from "@/lib/auth/platform-admin";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  try {
    await requirePlatformRole("viewer");
  } catch (error) {
    if (error instanceof NotPlatformAdminError) {
      redirect("/login");
    }
    redirect("/login");
  }

  return <>{children}</>;
}
