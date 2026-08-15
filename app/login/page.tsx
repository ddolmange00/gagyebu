import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySessionCookie } from "@/lib/auth";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const jar = await cookies();
  if (await verifySessionCookie(jar.get(SESSION_COOKIE)?.value)) {
    redirect("/");
  }

  const { error } = await searchParams;

  return (
    <main className="login-wrap">
      <section className="login-card">
        <img className="login-wordmark" src="/moni-p-wordmark.jpg" alt="모니 P" />
        <p className="lead">쿠팡에서 사서 당근에 파는 개인 원장. 사이트 비밀번호로 들어갑니다.</p>
        {error ? <p className="err">비밀번호가 올바르지 않습니다.</p> : null}
        <form method="post" action="/api/auth/login">
          <label htmlFor="password">비밀번호</label>
          <input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
          />
          <button className="primary-btn" type="submit">
            로그인
          </button>
        </form>
      </section>
    </main>
  );
}
