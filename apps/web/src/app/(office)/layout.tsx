import Link from "next/link";
import { redirect } from "next/navigation";
import LogoutButton from "@/components/auth/logout-button";
import { Logo } from "@/components/brand/logo";
import { DisplayOptions } from "@/components/office/display-options";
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
        <Link href="/">
          <Logo height={34} />
        </Link>
        <span className="office-mode">Practice money only</span>
        <DisplayOptions />
        <LogoutButton />
      </header>
      {children}
    </div>
  );
}
