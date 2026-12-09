"use client";

import { getHealth } from "@/lib/client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";



type BackendStatus = "pending" | "online" | "offline";

const BackendStatusContext = createContext<BackendStatus>("pending");

export function BackendStatusProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [status, setStatus] = useState<BackendStatus>("pending");

  useEffect(() => {
    let active = true;

    async function checkHealth() {
      try {
        const health = await getHealth();

        if (active) {
          setStatus(health.success ? "online" : "offline");
        }
      } catch {
        if (active) {
          setStatus("offline");
        }
      }
    }

    void checkHealth();

    const intervalId = setInterval(() => {
      void checkHealth();
    }, 30_000);

    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, []);

  return (
    <BackendStatusContext.Provider value={status}>
      {children}
    </BackendStatusContext.Provider>
  );
}

export function BackendStatusIndicator({
  location,
}: {
  location: "sidebar" | "topbar";
}) {
  const status = useContext(BackendStatusContext);

  const label = {
    pending: "Checking API...",
    online: "API reachable",
    offline: "API unavailable",
  }[status];

  if (location === "sidebar") {
    return (
      <>
        <div className="system-card-header">
          <span
            className={`status-dot ${status}`}
            role="status"
            aria-label={label}
          />
          <span>System Status</span>
        </div>

        <p>{label}</p>

        <span className="system-caption">
          {status === "online"
            ? "The Trafind API health endpoint is responding."
            : status === "offline"
              ? "The API health check could not be completed."
              : "Checking the API health endpoint."}
        </span>
      </>
    );
  }

  return (
    <div className="connection-status">
      <span
        className={`status-dot ${status}`}
        role="status"
        aria-label={label}
      />
      <span>{label}</span>
    </div>
  );
}