import Link from "next/link";
import { redirect } from "next/navigation";
import LogoutButton from "@/components/auth/logout-button";
import { hasDashboardSession } from "@/lib/server/dashboard-session";

export const instant = false;

export default async function OfficeLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  if (!(await hasDashboardSession())) {
    redirect("/login");
  }

  return (
    <div className="office">
      <header className="office-bar">
        <Link href="/" className="office-brand">
          Trafind
        </Link>
        <span className="office-mode">Practice money only</span>
        <LogoutButton />
      </header>
      {children}
    </div>
  );
}
