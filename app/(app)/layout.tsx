import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySessionCookie } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  if (!(await verifySessionCookie(jar.get(SESSION_COOKIE)?.value))) {
    redirect("/login");
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1>리세일 P&L</h1>
        <form action="/api/auth/logout" method="post">
          <button className="ghost-btn" type="submit">
            로그아웃
          </button>
        </form>
      </header>
      <div className="app-main">{children}</div>
    </div>
  );
}
