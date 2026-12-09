"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { officeGroups, offices } from "@/data/layout";
import { BackendStatusIndicator } from "@/components/backend-status";
import LogoutButton from "@/components/auth/logout-button";

function getCurrentOffice(pathname: string) {
  if (pathname === "/") {
    return {
      name: "Company Reception",
      responsibility: "Company-wide operating overview",
    };
  }

  if (pathname === "/meeting-rooms") {
    return {
      name: "Meeting Rooms",
      responsibility: "Dedicated spaces for future reviews",
    };
  }

  const slug = pathname.split("/")[2];
  const office = offices.find((entry) => entry.slug === slug);
  return office
    ? { name: office.name, responsibility: office.responsibility }
    : { name: "Company Directory", responsibility: "Trafind headquarters" };
}

function DirectoryLink({
  href,
  code,
  label,
  status,
  active,
}: {
  href: string;
  code: string;
  label: string;
  status?: string;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      className={`directory-link${active ? " is-active" : ""}`}
      aria-current={active ? "page" : undefined}
    >
      <span className="directory-code">{code}</span>
      <span className="directory-label">{label}</span>
      {status && <span className={`directory-status ${status}`}>{status}</span>}
    </Link>
  );
}

export default function CompanyShell({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const currentOffice = getCurrentOffice(pathname);

  return (
    <div className="company-shell">
      <aside className="company-sidebar">
        <Link className="company-brand" href="/" aria-label="Trafind company reception">
          <span className="brand-monogram">T</span>
          <span className="brand-copy">
            <strong>TRAFIND</strong>
            <small>DIGITAL ASSET COMPANY</small>
          </span>
        </Link>

        <div className="directory-heading">
          <span className="eyebrow">HEADQUARTERS</span>
          <span className="directory-caption">OFFICE DIRECTORY</span>
        </div>

        <nav className="company-directory" aria-label="Company offices">
          <DirectoryLink
            href="/"
            code="HQ"
            label="Company Reception"
            active={pathname === "/"}
          />

          {officeGroups.map((group) => (
            <div className="directory-group" key={group.name}>
              <p>{group.name}</p>
              {group.offices.map((office) => (
                <DirectoryLink
                  key={office.slug}
                  href={`/offices/${office.slug}`}
                  code={office.code}
                  label={office.name}
                  status={office.status}
                  active={pathname === `/offices/${office.slug}`}
                />
              ))}
            </div>
          ))}

          <DirectoryLink
            href="/meeting-rooms"
            code="MR"
            label="Meeting Rooms"
            status="planned"
            active={pathname === "/meeting-rooms"}
          />
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-api-status">
            <BackendStatusIndicator location="sidebar" />
          </div>
          <div className="company-user">
            <div className="user-initial">T</div>
            <div className="company-user-copy">
              <strong>Trafind User</strong>
              <span>Personal Workspace</span>
            </div>
            <LogoutButton />
          </div>
        </div>
      </aside>

      <div className="company-main">
        <header className="company-topbar">
          <div className="topbar-location">
            <p className="eyebrow">TRAFIND / HEADQUARTERS</p>
            <h1>{currentOffice.name}</h1>
            <p>{currentOffice.responsibility}</p>
          </div>
          <div className="topbar-status">
            <BackendStatusIndicator location="topbar" />
          </div>
        </header>
        <main className="company-page">{children}</main>
      </div>
    </div>
  );
}
