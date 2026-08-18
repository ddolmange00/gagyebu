import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BrandLockup } from "@/app/components/brand";
import { SideNav, TabBar } from "@/app/components/nav";
import { SESSION_COOKIE, verifySessionCookie } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  if (!(await verifySessionCookie(jar.get(SESSION_COOKIE)?.value))) {
    redirect("/login");
  }

  return (
    <div className="app-shell">
      <SideNav />
      <div className="app-col">
        <header className="app-header">
          <BrandLockup href="/" />
          <form action="/api/auth/logout" method="post">
            <button className="ghost-btn" type="submit">
              로그아웃
            </button>
          </form>
        </header>
        <div className="app-main">{children}</div>
      </div>
      <TabBar />
    </div>
  );
}
