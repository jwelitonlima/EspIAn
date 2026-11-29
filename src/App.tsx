// Duas telas, sem biblioteca de rotas:
//   /        → demo pública (dados fictícios, nenhuma requisição de rede)
//   /admin   → painel privado (login com Supabase Auth, dados reais)
import { lazy, Suspense } from "react";

const Admin = lazy(() => import("./pages/Admin"));
const EspianDemo = lazy(() => import("./components/espian/EspianDemo"));

export default function App() {
  const isAdmin = window.location.pathname.startsWith("/admin");
  return (
    <Suspense fallback={<p style={{ padding: 24 }}>Carregando…</p>}>
      {isAdmin ? (
        <Admin />
      ) : (
        <main style={{ maxWidth: 1180, margin: "0 auto", padding: "32px 16px" }}>
          <h1 style={{ fontSize: 28, fontWeight: 600, letterSpacing: "-0.03em", margin: "0 0 4px" }}>EspIAn</h1>
          <p style={{ margin: "0 0 24px", color: "hsl(var(--muted-foreground))" }}>
            Demonstração com dados fictícios. O painel real fica em <a href="/admin">/admin</a>.
          </p>
          <EspianDemo />
        </main>
      )}
    </Suspense>
  );
}
