"use client";

import { useRouter } from "next/navigation";
import { getOffice } from "@/data/layout";
import OfficeWorkspaceView from "@/components/isometric/office-workspace-view";

interface OfficePageProps {
  params: Promise<{ office: string }>;
}

export default function OfficePage({ params }: OfficePageProps) {
  const router = useRouter();

  const handleBackToHQ = () => {
    router.push("/");
  };

  return (
    <OfficePageContent params={params} onBackToHQ={handleBackToHQ} />
  );
}

async function OfficePageContent({ params, onBackToHQ }: { params: Promise<{ office: string }>; onBackToHQ: () => void }) {
  const { office: slug } = await params;
  const office = getOffice(slug);

  if (!office) {
    return (
      <div className="office-not-found" role="alert">
        <h1>Office Not Found</h1>
        <p>The office &quot;{slug}&quot; does not exist.</p>
        <button onClick={onBackToHQ} className="back-button">Back to Headquarters</button>
      </div>
    );
  }

  return <OfficeWorkspaceView office={office} onBackToHQ={onBackToHQ} />;
}