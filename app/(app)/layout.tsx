import { cookies } from "next/headers";
import Link from "next/link";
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
        <div className="brand-row">
          <Link href="/" className="brand">
            <img className="brand-mark" src="/moni-p-mark.jpg" alt="" width={36} height={36} />
            <h1>모니 P</h1>
          </Link>
          <nav className="app-nav">
            <Link href="/">대시보드</Link>
            <Link href="/deals">딜</Link>
            <Link href="/cash">전표</Link>
            <Link href="/installments">할부</Link>
            <Link href="/import">임포트</Link>
            <Link href="/help">사용법</Link>
          </nav>
        </div>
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
