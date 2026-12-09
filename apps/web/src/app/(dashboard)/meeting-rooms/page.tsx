"use client";

import { useRouter } from "next/navigation";
import { getOffice } from "@/data/layout";
import OfficeWorkspaceView from "@/components/isometric/office-workspace-view";

export default function MeetingRoomsPage() {
  const router = useRouter();
  const office = getOffice("meeting-rooms");

  const handleBackToHQ = () => {
    router.push("/");
  };

  if (!office) {
    return (
      <div className="office-not-found" role="alert">
        <h1>Meeting Rooms Not Found</h1>
        <p>Meeting rooms configuration is missing.</p>
        <button onClick={handleBackToHQ} className="back-button">Back to Headquarters</button>
      </div>
    );
  }

  return <OfficeWorkspaceView office={office} onBackToHQ={handleBackToHQ} />;
}