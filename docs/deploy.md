# Vercel + Neon 배포 체크리스트

1인 리세일 P&L 가계부. Hobby cron 없음. `TOSS_*` / `CODEF_*` 키 없음.

## 고정 버전

이 저장소 `package.json` 기준:

| 구성 | 버전 | 공식 문서 |
| --- | --- | --- |
| Next.js App Router | 15.5.23 | https://nextjs.org/docs |
| drizzle-orm | 0.45.2 | https://orm.drizzle.team/docs/overview |
| drizzle-kit | 0.31.10 | https://orm.drizzle.team/docs/drizzle-kit-migrate |
| postgres.js | 3.4.9 | https://github.com/porsager/postgres |
| Neon Postgres | 콘솔에서 생성 (PgBouncer pooler) | https://neon.com/docs/connect/connection-pooling |
| Vercel Functions | Hobby 가능. 기본 리전은 `iad1` | https://vercel.com/docs/functions/configuring-functions/region |

스키마 정본은 손작성 `drizzle/0000_init.sql`. `drizzle-kit generate`로 다시 뽑지 않는다. 적용은 `npm run db:migrate` (`drizzle-kit migrate`).

## env (4키만)

`.env.example`과 동일. 이 네 개 외의 키를 만들지 않는다.

| 키 | 어디에 쓰이나 | 값 |
| --- | --- | --- |
| `DATABASE_URL` | 런타임 (`lib/db/client.ts`). Vercel + `next dev` | Neon **pooled** URI. 호스트에 `-pooler` |
| `DATABASE_URL_UNPOOLED` | `drizzle.config.ts` → `npm run db:migrate` | Neon **direct / unpooled** URI. `-pooler` 없음 |
| `AUTH_SECRET` | 세션 HMAC (`lib/auth.ts`) | **≥32 바이트** 랜덤. `SITE_PASSWORD`와 다른 값 |
| `SITE_PASSWORD` | `/login` → `POST /api/auth/login` | 소유자만 아는 사이트 비밀번호 |

생성 예 (UTF-8 길이 ≥32):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

`NODE_ENV=production`(Vercel이 설정)일 때만 세션 쿠키에 `Secure`가 붙는다. localhost `http`에서는 빼야 로그인이 된다.

Vercel 런타임에 꼭 필요한 것은 `DATABASE_URL`, `AUTH_SECRET`, `SITE_PASSWORD`. `DATABASE_URL_UNPOOLED`는 migrate를 돌리는 머신에 있으면 된다. 네 키를 Production에 같이 넣어도 된다.

## 1. Neon 프로젝트

1. [Neon Console](https://console.neon.tech)에서 프로젝트 생성.
2. 리전: **기본 페어링은 Neon `aws-ap-southeast-1` (Singapore) + Vercel `sin1`**. Neon Asia는 현재 Singapore와 Sydney(`aws-ap-southeast-2`)뿐이고 Tokyo/Seoul은 없다. `sin1`이 없으면 가장 가까운 Asia Function 리전을 고른다.
3. **Connect** 모달:
   - Connection pooling **ON** → `DATABASE_URL` (호스트 `ep-…-pooler.…`).
   - Connection pooling **OFF** → `DATABASE_URL_UNPOOLED` (호스트에 `-pooler` 없음).
4. `sslmode=require`가 붙은 문자열을 그대로 쓴다.

앱은 pooled URL에 `prepare: false`, `max: 1`로 붙는다. migrate는 unpooled만 쓴다. 두 URL을 바꿔 넣지 말 것. DDL·마이그레이션을 pooler에 돌리지 말 것.

## 2. 마이그레이션

빈 Neon에 `drizzle/0000_init.sql`을 적용한다. 정본은 그 SQL이고, 적용 명령은 이것이다.

```bash
npm i
npm run db:migrate
```

`drizzle-kit`이 `.env`의 `DATABASE_URL_UNPOOLED`를 읽는다. 성공하면 `drizzle.__drizzle_migrations`에 `0000_init`이 기록된다. 이후 스키마는 손작성 `drizzle/00xx_*.sql`을 추가한 뒤 같은 명령을 **앞으로만** 다시 돌린다.

## 3. Vercel 프로젝트

1. Git 저장소를 Vercel에 import. Framework Preset: Next.js. Build Command / Install은 기본값 (`next build`, `npm install`).
2. **Settings → Environment Variables**에 위 4키. Production에 넣는다. Preview를 쓸 거면 Preview에도 같은 키(값은 Preview용 Neon 브랜치여도 됨).
3. **Settings → Functions → Function Regions**:
   - **기본: `sin1` (Singapore)** — Neon `aws-ap-southeast-1` 옆에 둔다. DB 왕복이 짧다.
   - `icn1` (Seoul)은 브라우저 지연만 줄이려 할 때의 선택. Neon에 서울/도쿄가 없으므로 `icn1`↔Singapore가 기본 페어링보다 길다.
   - `sin1`이 없으면 가장 가까운 Asia.
   - 새 프로젝트 기본값은 `iad1`(Washington, D.C.). 그대로 두지 말 것.
4. Deploy. cron / `vercel.json` crons / Hobby Cron은 **추가하지 않는다** (KD11).

## 4. 배포 확인

- `GET /api/health` → `{ "ok": true }` (인증 없음).
- 브라우저로 `/` → `/login`으로 이동.
- `SITE_PASSWORD`로 로그인 → 대시보드.
- 실패 로그는 `login_failed`만. 비밀번호를 로그에 쓰지 않는다.

## 5. 롤백

앱 코드만 되돌릴 때: Vercel **Instant Rollback**으로 **바로 이전 production deployment**로 되돌린다.

Hobby는 직전 production만 롤백 가능하다. Deployments → 해당 배포 ⋮ → Instant Rollback. 또는 Production 타일의 Instant Rollback.

주의:

- Instant Rollback은 **이전 빌드**로 도메인을 돌린다. 프로젝트 Settings의 env를 현재 값으로 다시 빌드하지 않는다.
- Drizzle 마이그레이션은 **앞으로만**. SQL을 되돌리지 않는다. 위험 DDL은 별도 PR.
- 이 앱에는 cron이 없다. 롤백해도 cron 상태가 바뀌지 않는다.

## 6. 데이터 리셋

순환 FK가 있으므로 테이블을 하나씩 `TRUNCATE`하지 않는다. Neon SQL Editor(또는 unpooled `psql`)에서 **한 트랜잭션/한 문장**:

```sql
TRUNCATE txns, installments, deals, import_batches, month_budgets
  RESTART IDENTITY CASCADE;
```

장부 행만 지운다. enum·스키마·`__drizzle_migrations`는 남는다. 스키마까지 없애려면 프로젝트를 다시 만들고 `npm run db:migrate`를 다시 돌린다.

## 하지 않는 것

- Vercel Cron, 동기화 스케줄, “마지막 동기화 실시간” 문구.
- `.env` / Vercel에 `TOSS_*`, `CODEF_*`, `DIRECT_URL`, 그 외 다섯 번째 키.
- 토스페이먼츠·CODEF·오픈뱅킹 키를 개인 카드 피드로 넣는 일.
- 공개 검색엔진 등록. 첫 프로덕션 URL은 소유자만 안다.
