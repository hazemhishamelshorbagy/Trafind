"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

export default function LogoutButton() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  async function logout() {
    setIsLoggingOut(true);
    setErrorMessage("");

    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!response.ok) {
        setErrorMessage("Unable to sign out. Try again.");
        return;
      }

      queryClient.clear();
      router.replace("/login");
    } catch {
      setErrorMessage("Unable to connect. Try again.");
    } finally {
      setIsLoggingOut(false);
    }
  }

  return (
    <div className="logout-control">
      <button
        type="button"
        className="logout-button"
        onClick={logout}
        disabled={isLoggingOut}
      >
        {isLoggingOut ? "Signing out..." : "Sign out"}
      </button>
      {errorMessage && <span role="alert">{errorMessage}</span>}
    </div>
  );
}
