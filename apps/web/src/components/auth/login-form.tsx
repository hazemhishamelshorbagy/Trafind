"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

interface LoginResponse {
  success?: boolean;
  error?: {
    message?: string;
  };
}

export default function LoginForm() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setIsSubmitting(true);

    const formData = new FormData(event.currentTarget);
    const password = formData.get("password");
    if (typeof password !== "string") {
      setErrorMessage("Enter your dashboard password.");
      setIsSubmitting(false);
      return;
    }

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
        cache: "no-store",
        credentials: "same-origin",
      });

      let result: LoginResponse = {};
      try {
        result = await response.json() as LoginResponse;
      } catch {
        result = {};
      }

      if (!response.ok || result.success !== true) {
        setErrorMessage(
          result.error?.message ??
            (response.status === 401
              ? "Invalid password."
              : "Unable to sign in. Try again."),
        );
        formRef.current?.reset();
        return;
      }

      router.replace("/");
    } catch {
      setErrorMessage("Unable to connect. Check your connection and try again.");
      formRef.current?.reset();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form ref={formRef} className="login-form" onSubmit={submit}>
      <label htmlFor="dashboard-password">Password</label>
      <input
        id="dashboard-password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        maxLength={1024}
        disabled={isSubmitting}
      />
      {errorMessage && (
        <p className="login-error" role="alert">
          {errorMessage}
        </p>
      )}
      <button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}
