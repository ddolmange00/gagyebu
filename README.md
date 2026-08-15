# 모니 P

쿠팡 매수 · 당근 매도 개인 원장. 사용법은 앱의 `/help`. Vercel·Neon 배포는 [docs/deploy.md](docs/deploy.md).

```bash
cp .env.example .env   # DATABASE_URL, DATABASE_URL_UNPOOLED, AUTH_SECRET(≥32B), SITE_PASSWORD
npm i
npm run db:migrate     # drizzle/0000_init.sql
npm run dev            # http://localhost:3000  →  SITE_PASSWORD 로 로그인
```
