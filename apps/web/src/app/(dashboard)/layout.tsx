import { redirect } from "next/navigation";
import { hasDashboardSession } from "@/lib/server/dashboard-session";
import CompanyShell from "@/components/company-shell";
import { BackendStatusProvider } from "@/components/backend-status";

export const instant = false;

async function RequireDashboardSession({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if (!(await hasDashboardSession())) {
    redirect("/login");
  }

  return (
    <BackendStatusProvider>
      <CompanyShell>{children}</CompanyShell>
    </BackendStatusProvider>
  );
}

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <RequireDashboardSession>{children}</RequireDashboardSession>;
}
