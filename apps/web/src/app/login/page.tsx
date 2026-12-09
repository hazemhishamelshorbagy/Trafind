import LoginForm from "@/components/auth/login-form";

export default function LoginPage() {
  return (
    <main className="login-screen">
      <section className="login-card" aria-labelledby="login-title">
        <div className="brand-icon" aria-hidden="true">T</div>
        <p className="login-eyebrow">TRAFIND DASHBOARD</p>
        <h1 id="login-title">Sign in</h1>
        <p className="login-description">
          Enter your dashboard password to continue.
        </p>
        <LoginForm />
      </section>
    </main>
  );
}
