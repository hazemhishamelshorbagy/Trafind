import LoginForm from "@/components/auth/login-form";
import { RobotPortrait } from "@/components/office/robot";
import { getTeamMember } from "@/lib/team";

export default function LoginPage() {
  const guard = getTeamMember("risk")!;
  return (
    <main className="login-screen">
      <section className="login-card" aria-labelledby="login-title">
        <RobotPortrait id={guard.id} color={guard.color} mood="good" size={96} />
        <h1 id="login-title">Trafind office</h1>
        <p className="muted">{guard.name} needs your password to let you in.</p>
        <LoginForm />
      </section>
    </main>
  );
}
