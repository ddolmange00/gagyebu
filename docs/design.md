# 리세일 P&L 가계부 — 설계 문서

| 항목 | 값 |
| --- | --- |
| 문서 제목 | 리세일 P&L 가계부 (Coupang → 당근 개인 원장) |
| 저자 | TBD |
| 일자 | 2026-08-14 |
| 상태 | Draft |
| 대상 독자 | 제품 소유자(1인) + 구현자(사전 맥락 없음) |
| 저장소 | `C:\Users\ddolm\orca\projects\가계부` (greenfield, `main`, 소스 파일 없음, initial commit only) |
| 배포 목표 | Vercel Hobby (serverless) |

---

## Overview

쿠팡 등에서 할인 매수한 물건을 재고로 들고, 당근마켓 등에 팔아 **건별 수익**과 **기간 P&L**을 남기는 1인 리세일 원장이다. 일반 가계부 클론이 아니다. 매수가격·판매가격·수익·카드 할부·카드값·이번달 생활비를 한 화면에서 보되, **재고/손익 장부(Book A)** 와 **현금/카드/생활비 장부(Book B)** 를 나란히 둔다. 두 장부의 금액은 따로 타이핑하지 않는다. 매수·매도·할부 생성은 한 명령이 양쪽을 같이 전기(post)한다.

토스 체크카드 “실시간 API 키”는 공식 소비자 경로가 없다(본 문서 **Toss / 카드 연동 조사**). v1 수집은 수동 입력이 본선이고, CSV/XLSX는 제네릭 컬럼 매핑만 한다. 비공식 앱 스크래핑·은행 비밀번호 저장·토스페이먼츠 가맹점 키를 개인 지출 피드로 쓰는 일은 하지 않는다.

소유자 Open Questions 5건은 2026-08-14에 결정되어 본문에 접었다(할부 납입일, 제네릭 CSV, 사이트 비밀번호, 원가 재고, extra_cost 범위).

---

## Background & Motivation

### 현재 상태

저장소는 빈 git 저장소다. 앱·스키마·의존성이 없다. 소유자 요청 원문:

> 쿠팡에서 할인받아 사고 당근마켓에 팔아 수익을 남기는 개인 가계부. 매수가격, 판매가격, 수익, 카드 할부, 카드값, 이번달 생활비 기록. 토스체크카드 실시간 연동 API 키 조사 포함. 구현 전 설계.

### 왜 일반 가계부로 하면 깨지는가

리세일 한 건은 **원가(재고)** 와 **현금 유출 시점**이 어긋난다.

- 쿠팡에서 90,000원에 사고 배송비 3,000원을 토스 체크로 결제 → 재고 원가 93,000원, 현금 −93,000원.
- 같은 물건을 3개월 할부로 사면 → 재고 원가는 여전히 93,000원, 현금은 매달 약 31,000원만 빠져나간다.
- 당근에서 120,000원에 팔고 만남 비용 4,000원 → 실현 수익 23,000원, 현금 +120,000/−4,000.

스프레드시트에 “매수가”와 “카드 지출”을 따로 적으면 며칠 뒤 숫자가 갈라진다. 이 앱의 존재 이유는 그 드리프트를 구조적으로 막는 것이다.

### 고통 지점

1. 건별 마진과 이번 달 통장/카드 잔여 감각이 한곳에 없다.
2. 할부 원금과 월 청구가 섞이면 “이번 달 진짜 얼마 나갔는지”가 안 보인다.
3. 생활비와 플립 매수가 같은 토스 체크에서 나가 한 줄로 합치면 생활비가 부풀거나 수익이 왜곡된다.
4. “토스 API 키만 넣으면 실시간”이라는 기대는 공식 제품 표면과 맞지 않는다. 잘못된 연동을 짜기 전에 설계로 잠근다.

---

## Goals & Non-Goals

### Goals (v1)

- 매수 롯(deal) 등록, 재고 보유, 매도/손실/취소까지 상태 기계.
- 롯별 실현 손익: `profit = sell_price - sell_fee - cost_amount - ship_in_amount - extra_cost` (전부 정수 원).
- `extra_cost` = **그 롯에만 붙는 비용**만. 만남 교통비·재포장·해당 건 부분환불. 쿠팡 와우 월회비·공용 소모품은 `living`.
- 미실현 재고 = 보유 롯의 **원가 합**. 시가평가 없음. (소유자 2026-08-14: 원가 고정)
- 토스 체크·현금·기타카드·이체 계정별 유출입.
- 생활비 vs 월 한도(`month_budgets`).
- 카드 할부: 매수 폼에서 일시불/할부 선택. 할부면 개월·카드·납입일(`due_day` 1–28)로 월 고정지출 전표.
- 대시보드 한 장: 이번 달 생활비/한도, 토스 체크 유출, 할부 도래(고정지출), 플립 실현 P&L, 재고 원가, 당근 현금 유입.
- 수집 사다리: 수동 폼(본선) → 제네릭 CSV/XLSX 컬럼 매핑 → 이후 CODEF 어댑터를 스키마 재작성 없이 추가 가능. 토스 전용 헤더 파서는 v1 없음.
- 1인, 한국어, KRW 정수, Vercel 서버리스.

### Non-Goals (v1)

- 토스 체크카드 실시간 웹소켓/웹훅 동기화.
- CODEF(헥토데이터) 호출, 은행/카드 로그인 스크래핑.
- 토스페이먼츠·Toss Place·Toss Pay·Toss Shopping 가맹점 API를 개인 지출 피드로 사용.
- 오픈뱅킹·마이데이터 직접 연동.
- 쿠팡/당근 공식 셀러 API (소비자 리세일 피드로 존재하지 않음).
- 멀티테넌트, 공개 마켓플레이스, 모바일 네이티브, 세무 신고/부가세 자동화, 영수증 OCR.
- 비공식 토스 앱 리버스 엔지니어링, 은행 비밀번호 저장.

---

## Key Decisions

각 항목은 잠근 결정이다. 구현 중 바꾸려면 이 절을 먼저 개정한다.

| # | 결정 | 근거 |
| --- | --- | --- |
| KD1 | 스택: Next.js App Router + TypeScript, Vercel, Postgres (Neon 또는 Vercel Postgres), Drizzle ORM | 빈 저장소·서버리스·서울 근방 레이턴시·SQL 원장에 맞다. Prisma 대비 스키마가 코드에 가깝고 번들이 작다. |
| KD2 | 인증: `SITE_PASSWORD` + `AUTH_SECRET`(≥32 bytes) HMAC 세션, httpOnly 쿠키. Clerk/Auth0/Google/WebAuthn 없음. CSRF 토큰 없음(아래 인증 계약) | 소유자 2026-08-14: 사이트 비밀번호면 된다. IdP는 비용·콜백만 생긴다. 상세는 **인증 계약**. |
| KD3 | 돈은 전부 `integer` 원. JS `number`는 안전정수 범위에서만. `numeric`/`float` 금지 | 개인 규모는 21억(integer)으로 충분. 할부 분할도 정수 잔여 규칙. |
| KD4 | 미실현 = 원가. 시가(당근 호가) 평가 없음 | 소유자 2026-08-14: 재고는 원가 고정. |
| KD5 | **이중장부, 단일 SSOT**. Book A 금액은 `deals`(+할부 원금). Book B는 `txns`. 한 명령이 쌍을 전기 | 두 칸에 같은 숫자를 두 번 넣으면 반드시 갈라진다. |
| KD6 | 일시불 매수: `flip_buy` 현금 전표 1장 `-(cost+ship)`. 할부 매수: 전액 현금 전표 없음(`buy_txn_id` NULL). `installments` + 월별 `installment` 전표. v1 할부는 **무이자** | 손익은 발생(원가), 카드값은 현금. 할부인데 `flip_buy`로 전액을 빼면 카드값이 3배로 보인다. 이자는 principal에 넣지 않는다(`extra_cost` 또는 `adjust`). |
| KD7 | 매도: 같은 딜의 `sell_txn_id`에 `+(sell_price - sell_fee)` `flip_sell`. 딜·생활비 수정은 **같은 txn id UPDATE**. 취소·0원 extra는 **DELETE** (금액 0 금지) | “수정할 때마다 전표 추가”는 잔액이 폭발한다. `CHECK (amount <> 0)`와 충돌하는 0원 갱신은 불법. |
| KD8 | 연동은 `ImportAdapter`. **v1 본선은 수동 폼**. CSV/XLSX는 제네릭 컬럼 매핑만(`csv-generic.ts`). 토스 전용 헤더 파서 없음. CODEF는 인터페이스만 예약 | 소유자 2026-08-14: 토스 CSV는 없다/모르겠다. export UI 미확인. |
| KD9 | 할부 = 매수 폼에서 일시불/할부 선택. 할부면 `months` + `card_label`/`account` + `start_ym` + **`due_day` 1–28**. 당근 수금 분할 테이블 없음 | 소유자 2026-08-14. 수금은 `flip_sell` 한 장. |
| KD10 | 시간대 `Asia/Seoul`. 장부일 `booked_at`/`purchased_at`/`sold_at`는 `date`(KST 달력일). `created_at`만 `timestamptz`. `toISOString()`으로 장부일을 만들지 않음 | 월 집계가 타임존에 흔들리면 “이번 달 카드값”이 틀린다. Vercel 함수는 UTC. 계약은 `todayKst()`. |
| KD11 | Vercel Hobby cron은 하루 1회 수준. v1은 cron 없음 | 실시간 폴링 불가. 수집은 요청-응답 안에서 끝낸다. |
| KD12 | 수입 행은 `review_status='inbox'` + `category='unclassified'`. accept 전까지 대시보드 합계에서 제외 | 수동 매수 전표와 CSV 카드 승인 중복을 막기 위함. |
| KD13 | Book B 부호: 유출 음수, 유입 양수. `flip_extra.amount = -extra_cost`. 파서는 부호를 추측·반전하지 않음 | 대시보드 유출 위젯이 `amount < 0`만 합산한다. extra를 양수로 넣으면 손익만 줄고 카드값이 빠진다. |
| KD14 | `flip_buy.booked_at = purchased_at`, `flip_sell.booked_at = sold_at`, `flip_extra.booked_at` 기본값 `purchased_at`. 할부 월 전표 `booked_at` = `start_ym` + **`due_day`(1–28)** + 1개월 증분. 2월 overflow 방지로 29–31 금지. CSV 교체 시 `purchased_at := import.booked_at` | P&L 월과 현금 월이 갈라지면 위젯이 어긋난다. 할부 고정지출은 소유자가 고른 납입일. |
| KD15 | 마이그레이션 정본은 손작성 `drizzle/0000_init.sql`. Drizzle `schema.ts`는 타입 미러이지 제약 생성기가 아님 | `drizzle-kit generate`는 `DEFERRABLE`·테이블 CHECK·부분 인덱스를 안정적으로 내보내지 않는다. |
| KD16 | v1 명령은 `sourced`를 만들지 않는다. enum 값은 유지(ALTER TYPE 회피). `POST /api/deals`는 항상 `purchased` | 상태 기계의 sourced는 예약. 매수 폼은 결제 완료 건만. |

---

## Proposed Design

### 한 줄 모델

사용자는 **딜(롯)** 을 키운다. 시스템은 딜에서 손익을 계산하고, 같은 명령으로 현금 전표를 만든다. 생활비와 카드 청구는 전표만 본다. 할부는 스케줄이 진실이고 월 전표는 파생이다.

```mermaid
flowchart LR
  subgraph cmd [단일 명령]
    Purchase["purchaseDeal"]
    Sell["markSold"]
    Live["recordLiving"]
    Imp["importBatch"]
  end

  subgraph bookA [Book A 손익/재고]
    Deals["deals"]
    Inst["installments"]
  end

  subgraph bookB [Book B 현금]
    Txns["txns"]
    Bud["month_budgets"]
  end

  Purchase --> Deals
  Purchase --> Txns
  Purchase --> Inst
  Inst --> Txns
  Sell --> Deals
  Sell --> Txns
  Live --> Txns
  Imp --> Txns
  Deals --> Dash["대시보드 P&amp;L / 재고"]
  Txns --> Dash2["대시보드 카드값 / 생활비"]
  Bud --> Dash2
```

### 핵심 루프 (상태)

```mermaid
stateDiagram-v2
  [*] --> sourced: 후보 등록
  sourced --> purchased: 결제 완료
  sourced --> cancelled: 포기
  purchased --> listed: 당근 등록
  purchased --> sold: 바로 판매
  purchased --> lost: 분실/파손
  purchased --> cancelled: 반품
  listed --> sold: 판매
  listed --> lost: 분실/파손
  listed --> purchased: 판매글 내림
  sold --> [*]
  lost --> [*]
  cancelled --> [*]
```

규칙:

- `sourced`: 전표 없음. 원가만 메모. **v1 명령/UI는 이 상태를 만들지 않는다**(enum 예약).
- `purchased`/`listed`: 재고. 미실현 = 원가.
- `sold`: 실현 손익. `sold_at`이 속한 월의 P&L.
- `lost`: 실현 손실 = `-(cost+ship+extra)`. 현금 유입 없음.
- `cancelled`: 매수·할부·extra 전표를 **DELETE**한 뒤 상태만 남긴다. 금액 0 갱신 금지. 잔액이 매수 전으로 돌아가야 한다.

### 전기 시퀀스 — 일시불 매수 후 매도

```mermaid
sequenceDiagram
  actor U as Owner
  participant P as posting.ts
  participant D as deals
  participant T as txns

  U->>P: purchaseDeal lump_sum
  P->>D: INSERT deal purchased
  P->>T: INSERT flip_buy amount=-(cost+ship)
  P->>D: deal.buy_txn_id = txn.id

  U->>P: markSold
  P->>D: UPDATE sold, sell_price, sell_fee
  P->>T: INSERT flip_sell amount=+(sell_price-sell_fee)
  P->>D: deal.sell_txn_id = txn.id

  U->>P: 딜 원가 수정
  P->>D: UPDATE cost/ship
  P->>T: UPDATE 같은 buy_txn_id 금액
```

### 전기 시퀀스 — 할부 매수

```mermaid
sequenceDiagram
  actor U as Owner
  participant P as posting.ts
  participant D as deals
  participant I as installments
  participant T as txns

  U->>P: purchaseDeal installment months=3 due_day=15
  P->>D: INSERT deal cost=90000 ship=3000
  P->>I: principal=93000 months=3 due_day=15
  P->>T: INSERT 3 rows category=installment
  Note over T: 합계 -93000, booked_at=각월 15일 고정지출
  P->>I: remaining_months 는 미도래 전표 수로 유지
```

할부일 때 `flip_buy` 전액 현금 전표를 **만들지 않는다** (`buy_txn_id`는 NULL). 만들지 않는 이유: Book B의 “이번 달 토스/카드 유출”이 원가 전액으로 오염되기 때문이다. Book A 원가(매수)는 `deals.cost_amount + ship_in_amount`가 진실이다. `extra_cost > 0`이면 결제 종류와 무관하게 같은 트랜잭션에서 `flip_extra`를 전기한다.

### Book B 전기 규약 (잠금)

구현자가 추측하지 않도록 부호·날짜·0원·삭제 순서를 여기서 고정한다.

**부호.** 유출은 음수, 유입은 양수. `txns.amount <> 0` (DDL CHECK). 카테고리별 부호:

| category | 부호 | 금액 |
| --- | --- | --- |
| `flip_buy` | 음수 | `-(cost_amount + ship_in_amount)` |
| `flip_sell` | 양수 | `+(sell_price - sell_fee)` |
| `flip_extra` | 음수 | `-extra_cost` (`extra_cost > 0`일 때만 행이 존재) |
| `installment` | 음수 | `-splitInstallment(...)[i]` |
| `living` | 음수 | 지출 원 |
| `card_bill` | 음수 | 카드 대금 인출 원 (통장→카드사) |
| `adjust` | 부호 자유 | 보정. 0 금지 |
| `unclassified` | 매핑 UI가 확정한 부호 | inbox 전용. 파서가 뒤집지 않음 |

**`booked_at`.** 딜 전표는 딜 달력일을 그대로 쓴다.

- `flip_buy.booked_at = deals.purchased_at`
- `flip_sell.booked_at = deals.sold_at`
- `flip_extra.booked_at` 기본값 = `deals.purchased_at`. `setExtraCost`가 `booked_at`을 넘기면 그 날짜(추가 비용이 실제로 나간 날). 생략 시 기본값.
- 할부 월 `i`(0-based): `booked_at = Date(start_ym.year, start_ym.month + i, due_day)`. `due_day`는 **1–28만** (2월 overflow 없음. 29–31·말일 보정 없음). 예: `start_ym='2026-08'`, `due_day=15` → 2026-08-15, 2026-09-15, 2026-10-15. 각 행은 그 달 Book B **고정지출** (`category='installment'`, 음수).
- 생활비·카드대금·조정: 요청의 `booked_at`(KST 달력일).

**0원 금지.** 금액을 0으로 UPDATE하지 않는다. `extra_cost = 0`(초기 또는 `setExtraCost(0)` / `updateDealAmounts`가 extra를 지움)이면 `flip_extra` 행을 **DELETE**하고 `deals.extra_txn_id = NULL`, `deals.extra_cost = 0`. `cancelDeal`도 전표를 0으로 만들지 않고 DELETE한다.

**`purchaseDeal`과 extra.** `PurchaseInput.extra_cost`는 허용한다. `extra_cost > 0`이면 같은 `BEGIN`에서 `flip_extra`를 전기하고 `extra_txn_id`를 채운다. `extra_cost` 생략 또는 0이면 extra 전표 없음. 할부·일시불 모두 동일(extra는 결제 수단이 아님).

**`cancelDeal` 순서** (한 트랜잭션, DEFERRABLE FK):

1. `deals.buy_txn_id`, `sell_txn_id`, `extra_txn_id`를 NULL.
2. 해당 `deal_id`의 `flip_extra` DELETE.
3. 해당 `installment_id`의 `installment` 전표 전부 DELETE.
4. `installments` 행 DELETE (있으면).
5. 해당 딜의 `flip_buy` / `flip_sell` DELETE (있으면).
6. `deals.status = 'cancelled'`. 원가 컬럼은 남겨 감사 흔적으로 둔다(전표 합은 0).

**`updateDealAmounts` (할부).** `payment_method = 'installment'`이면 `buy_txn_id`가 없다. `cost_amount`/`ship_in_amount` 변경 시 **같은 트랜잭션**에서:

1. `installments.principal = cost_amount + ship_in_amount` (posting 불변식. extra는 principal에 안 넣음).
2. `months` 변경은 v1 **거부**(400). 회차 정체성을 바꾸지 않는다.
3. `splitInstallment(principal, months)`로 월액을 다시 계산. `monthly_amount`/`last_amount` 갱신.
4. 기존 월 전표를 `booked_at` 오름차순으로 같은 id에 UPDATE (행 수 = `months` 유지). INSERT로 월을 늘리지 않음.

일시불의 `updateDealAmounts`는 기존처럼 같은 `buy_txn_id`/`sell_txn_id`/`extra_txn_id`만 UPDATE. extra가 0이 되면 위의 DELETE 규칙.

**이자.** v1 할부는 무이자. 이자가 있으면 `extra_cost`(그 롯 귀속) 또는 `adjust`(귀속 없음). `installments.principal`에 이자를 더하지 않는다.

### 손익·현금 공식 (정수)

`lib/money.ts`가 유일한 계산 진입점이다. 화면·SQL 복제 금지.

```ts
// 금액은 integer KRW. 소수·NaN·안전정수 밖이면 throw.
export type KRW = number;

export function assertWon(n: number): KRW { /* Number.isSafeInteger && finite */ }

export function costBasis(d: {
  cost_amount: KRW;
  ship_in_amount: KRW;
  extra_cost: KRW;
}): KRW {
  return d.cost_amount + d.ship_in_amount + d.extra_cost;
}

export function realizedProfit(d: {
  status: "sold" | "lost";
  sell_price: KRW;
  sell_fee: KRW;
  cost_amount: KRW;
  ship_in_amount: KRW;
  extra_cost: KRW;
}): KRW {
  if (d.status === "lost") {
    return 0 - d.cost_amount - d.ship_in_amount - d.extra_cost;
  }
  return d.sell_price - d.sell_fee - d.cost_amount - d.ship_in_amount - d.extra_cost;
}

export function splitInstallment(principal: KRW, months: number): KRW[] {
  // months-1개월은 floor, 마지막 월은 잔여. 합 === principal.
  const base = Math.floor(principal / months);
  const last = principal - base * (months - 1);
  return [...Array(months - 1).fill(base), last];
}
```

대시보드 집계 (모두 KST 달력월 `ym = YYYY-MM`):

| 위젯 | 정의 |
| --- | --- |
| 이번 달 실현 플립 P&L | `sold`/`lost` 이고 `sold_at`(lost는 `lost_at`=sold_at 컬럼 재사용)이 이번 달인 딜의 `realizedProfit` 합 |
| 재고 원가 | `status ∈ {purchased, listed}` 의 `costBasis` 합 |
| 당근 현금 유입 | `txns` where `category='flip_sell'` and `booked_at` 이번 달 and `amount > 0` |
| 토스 체크 유출(카드값) | `txns` where `account='toss_check'` and `review_status='posted'` and `category <> 'unclassified'` and `booked_at` 이번 달 and `amount < 0` 의 절대값 합 |
| 생활비 | `category='living'` and `review_status='posted'`, 이번 달, `amount < 0` 절대값 합 |
| 생활비 한도 | `month_budgets.living_limit` (없으면 한도 없음 표시) |
| 이번 달 할부 도래 / 고정지출 | `category='installment'` and `review_status='posted'` and `booked_at` 이번 달의 `amount` 절대값 합. 납입일 전이어도 그 달 위젯에 포함한다 |

체크카드는 승인 = 즉시 인출이다. “카드값”은 신용 결제대금이 아니라 **그 계정 이번 달 유출 합**이다. 신용 카드 대금 납부는 `category='card_bill'` + 보통 `account='toss_check'`(통장에서 카드사로 이체)로 기록한다.

### 포스팅 모듈 (`lib/posting.ts`)

모든 쓰기 API는 이 모듈만 호출한다. 라우트에서 `db.insert(txns)` 직접 호출 금지(생활비·조정·임포트 러너는 예외적으로 posting 헬퍼를 경유).

| 명령 | Book A | Book B | 불변식 |
| --- | --- | --- | --- |
| `purchaseDeal` 일시불 | deal `purchased`, `payment_method = payment.account` | `flip_buy` `-(cost+ship)`, `buy_txn_id`. `extra_cost>0`이면 `flip_extra` `-extra_cost` | 재고 +원가, 현금 −(원가+배송). extra는 별도 전표 |
| `purchaseDeal` 할부 | deal + installment, `payment_method='installment'`, `buy_txn_id` NULL | 월별 `installment` N장(`due_day`). `flip_buy` 없음. extra는 일시불과 동일 | 월 전표 합 = `-(cost+ship)`. `principal = cost+ship`. 무이자 |
| `setExtraCost` | `extra_cost` | `extra_cost>0`: 같은 `extra_txn_id` upsert, `amount=-extra_cost`. `=0`: extra 전표 DELETE, FK NULL | 0원 UPDATE 금지 |
| `markListed` / `unlist` | status만 | 전표 없음 | 재고 원가 불변 |
| `markSold` | sold + 가격/수수료 | `flip_sell` `+(sell_price-sell_fee)`, `booked_at=sold_at` | 실현 손익 공식과 전표 순유입은 다를 수 있음(원가는 매수 때 나감) |
| `markLost` | `sold_at`에 손실일, sell_price=0 | 매도 전표 없음 | 실현 = −costBasis |
| `cancelDeal` | `cancelled` | 규약 순서대로 전표·할부 행 DELETE. 0원 없음 | 해당 deal_id 전표 0건, 전표 합 0 |
| `updateDealAmounts` | 원가·배송·매가·extra | 일시불: 같은 buy/sell/extra id. 할부: principal+월 전표 재분할(같은 id). `months` 변경 거부 | 새 전표 INSERT 금지(extra 0→DELETE는 예외) |
| `deleteDeal` | 오등록 딜 완전 삭제 | 딜 FK NULL → 수동 extra/할부/buy/sell 전표 → 할부 행 → 딜 삭제. CSV/CODEF 매수 행은 삭제하지 않고 `unclassified` inbox로 복원 | 딜·생성 전표 0건, 임포트 원본 보존 |
| `recordLiving` / `recordCardBill` / `recordAdjust` | 없음 | `TxnWriteInput` INSERT | 한도 대비는 조회 시 계산 |
| `updateTxn` / `deleteTxn` | 없음 | 생활비·카드대금·조정만 같은 id UPDATE 또는 DELETE | 플립/할부 전표는 딜 명령으로만 |
| `setMonthBudget` | 없음 | `month_budgets` upsert | ym PK |
| `acceptImportRow` | `category='flip_buy'`+`deal_id`면 아래 링크. `flip_buy`+딜 없음이면 `createDealFromImport` | inbox → posted. `deal_id` 있으면 **같은 BEGIN**에서 링크 | 일부만 커밋 금지. `deal_id`+비-`flip_buy`는 400 |
| `linkImportToDeal` | **살아 있는 일시불** (`purchased`/`listed`) + 기존 `buy_txn_id` (`source='manual'`) | 수동 `flip_buy` DELETE 후 inbox 행을 새 `buy_txn_id`로 부착. `cost_amount = abs(import.amount) - ship_in_amount` | 할부·cancelled/lost/sold·이미 csv 매수·할부 전표 있으면 reject |
| `createDealFromImport` | 새 일시불 `purchased` 1건. `source_channel` 필수. 이 행이 유일한 `flip_buy` | 행을 `flip_buy`/`posted`로 승격. `purchased_at=booked_at` | `source_channel` 없으면 400. `living` 등 재분류 거부. 할부 없음 |

`flip_extra`는 스케치 enum에 없던 값이다. `extra_cost`를 `flip_buy`에 섞으면 손익 공식과 현금 전표가 이중으로 extra를 다루게 되므로 카테고리를 분리한다. **범위(소유자 2026-08-14):** 그 롯에만 붙는 비용만 — 만남 교통비·재포장·해당 건 부분환불. 쿠팡 와우 월회비·공용 소모품은 `living`. `unclassified`는 inbox 전용이다. 대시보드 위젯은 `review_status='posted'`만 합산하므로 포함되지 않는다.

### 예상 규모·성능

| 항목 | 추정 |
| --- | --- |
| 사용자 | 1 |
| 딜 | 월 10–50, 연 600 이하 |
| 전표 | 생활비+플립+할부, 월 ~200, 5년 ~15,000행 |
| 임포트 | 월 1회 CSV, 보통 수십~수백 행 |
| 대시보드 p95 | 같은 리전에서 300ms 목표 (쿼리 4–6개, 인덱스 사용) |
| 함수 타임아웃 | Hobby 약 10s. 500행 CSV 파싱은 여유 |
| 저장 | 수 MB. Neon 무료 티어로 충분 |

서버리스: 요청마다 DB 연결. `postgres.js` + Neon pooled URL. 롱러닝 프로세스·소켓 구독 없음.

### 화면

| 경로 | 역할 |
| --- | --- |
| `/login` | 사이트 비밀번호 |
| `/` | 이번 달 위젯 6개 + 최근 딜 10건 |
| `/deals` | 필터(상태, 채널, 월, 검색). 원가·매가·손익 열 |
| `/deals/new` | 매수 폼. 일시불/할부 분기 |
| `/deals/[id]` | 상태 전환, 금액 수정, 연결 전표 읽기 전용 표시 |
| `/cash` | 전표 목록, 계정/카테고리 필터, 생활비 입력, 월 한도 |
| `/installments` | 할부 캘린더(ym × 건), 잔여 회차 |
| `/import` | 파일 업로드, inbox 리뷰, 딜 연결 |

UI 로케일 `ko-KR`. 금액 `1,234,567원`. 음수는 `−1,234,567원`(전각 하이픈 아님, Unicode minus 권장).

### 저장소 파일 트리 (신규 레포 — 제안 = 구현 시 이 경로)

```
가계부/
  .gitignore
  .env.example
  package.json
  tsconfig.json
  next.config.ts
  drizzle.config.ts
  middleware.ts
  README.md
  docs/
    design.md          # 본 문서
    deploy.md          # PR6
  app/
    layout.tsx
    globals.css
    login/
      page.tsx
    (app)/
      layout.tsx                 # 세션 게이트
      page.tsx                   # 대시보드
      deals/
        page.tsx
        new/page.tsx
        [id]/page.tsx
      cash/
        page.tsx
      installments/
        page.tsx
      import/
        page.tsx
    api/
      auth/
        login/route.ts
        logout/route.ts
      deals/route.ts
      deals/[id]/route.ts
      txns/route.ts
      txns/
        [id]/route.ts
      budgets/
        [ym]/route.ts
      installments/route.ts
      import/route.ts
      import/
        [txnId]/
          accept/route.ts
      health/route.ts
  lib/
    db/
      schema.ts
      client.ts
    money.ts
    posting.ts
    auth.ts
    ym.ts                        # todayKst() only — see KD10
    import/
      types.ts                   # ImportAdapter
      runner.ts
      csv-generic.ts             # 제네릭 컬럼 매핑. 토스 전용 헤더 없음
      xlsx-generic.ts            # 같은 Adapter, source='csv'
  drizzle/
    0000_init.sql                # 손작성. migrate 정본
  tests/
    money.test.ts
    posting.test.ts
    import-idempotency.test.ts
    ym.test.ts
```

구현 코드는 본 설계 승인 전 저장소에 넣지 않는다. 위 트리는 PR1부터 생성한다.

---

## API / Interface Changes

greenfield이므로 Before는 없다. After는 App Router Route Handler + 서버 액션 중 **Route Handler만** 쓴다. 폼은 `POST /api/...` 후 redirect. 이유: posting 트랜잭션과 쿠키 인증을 한 경로로 모은다.

### HTTP

| Method | Path | 본문/쿼리 | 성공 |
| --- | --- | --- | --- |
| POST | `/api/auth/login` | `{ password }` | `Set-Cookie: session=...; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000` |
| POST | `/api/auth/logout` | — | 쿠키 만료 |
| GET | `/api/deals?status=&ym=&q=` | — | `{ deals, totals }` |
| POST | `/api/deals` | `PurchaseInput` | `{ deal }` |
| PATCH | `/api/deals/:id` | 부분 수정 또는 `{ action: 'list'\|'unlist'\|'sell'\|'lose'\|'cancel', ... }` | `{ deal }` |
| DELETE | `/api/deals/:id` | 없음. HTML 폼은 `POST { action: 'delete' }`도 허용 | `{ ok: true }` |
| GET | `/api/txns?ym=&account=&category=` | — | `{ txns, sums }` |
| POST | `/api/txns` | `TxnWriteInput` (living/card_bill/adjust만). 플립·할부·unclassified 거부 | `{ txn }` |
| PATCH | `/api/txns/:id` | 같은 카테고리 금액·날짜·메모. 플립/할부 거부 | `{ txn }` |
| DELETE | `/api/txns/:id` | 생활비·카드대금·조정만 | `{ ok: true }` |
| PUT | `/api/budgets/:ym` | `{ living_limit, notes }` | `{ budget }` |
| GET | `/api/installments?from=&to=` | — | `{ items, by_month }` |
| POST | `/api/import` | `multipart/form-data` file + adapter | `{ batch, inbox_count }` |
| POST | `/api/import/:txnId/accept` | `{ category, deal_id?, title?, ship_in_amount?, source_channel? }` — create는 `source_channel` 필수. 링크/생성은 posting 한 트랜잭션 | `{ txn, deal? }` |
| GET | `/api/health` | — | `{ ok: true }` |

인증 실패 분기: 문서 요청(`(app)/*`, `Accept: text/html`)은 `/login`으로 redirect. `/api/*`(login·health 제외)는 **401** JSON `{ error: "unauthorized" }` — HTML 로그인 페이지를 `fetch`가 파싱하게 두지 않는다.

### 인증 계약 (KD2 상세)

| env | 용도 |
| --- | --- |
| `SITE_PASSWORD` | 소유자가 입력하는 사이트 비밀번호. git 금지 |
| `AUTH_SECRET` | 세션 HMAC 키. **≥32 바이트** 랜덤. 비밀번호와 다른 값 |
| `DATABASE_URL` | 앱용 **pooled** Postgres URL (Neon pooler) |
| `DATABASE_URL_UNPOOLED` | `drizzle-kit migrate` / 마이그레이션용 **direct** URL. 별칭 `DIRECT_URL`도 허용하나 `.env.example` 키는 `DATABASE_URL_UNPOOLED` |
| `NODE_ENV` | `production`일 때만 쿠키 `Secure` |

세션 쿠키:

```
session = base64url(payloadJson) + "." + hex(hmac_sha256(AUTH_SECRET, base64url(payloadJson)))
```

HMAC 입력은 TS 객체가 아니라 **점 앞의 base64url 문자열 바이트**다. `payloadJson`은 키 순서 고정 `{"v":1,"iat":…,"exp":…}` (공백 없음). `iat`/`exp`는 Unix 초. `exp = iat + 2592000`. 쿠키 속성: `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`. `Secure`는 `NODE_ENV=production`만 (localhost `http`에서는 빼지 않으면 로그인이 실패한다).

비밀번호 비교: 양변을 `sha256`한 뒤 `crypto.timingSafeEqual` (원시 비밀번호 바이트를 길이 다른 채 비교하면 throw). 비밀번호·해시를 로그에 쓰지 않는다. 실패 시 200ms 지연. 강한 rate limit은 v1 비목표.

CSRF: v1 CSRF 토큰 없음. 불변식은 **상태 변경은 GET이 아니다**(POST/PATCH/PUT/DELETE만) + SameSite=Lax + 로그인 같은 사이트. 상태 변경 GET을 추가하면 설계 개정.

`.env.example`(PR1에 포함):

```
DATABASE_URL=
DATABASE_URL_UNPOOLED=
AUTH_SECRET=
SITE_PASSWORD=
```

`TOSS_*` / `CODEF_*` 키를 만들지 않는다.

### TypeScript 명령 입력 (posting)

```ts
type Account = "toss_check" | "cash" | "other_card" | "transfer";
type SourceChannel = "coupang" | "other";
type SellChannel = "daangn" | "other";

type PurchaseInput = {
  title: string;
  source_channel: SourceChannel;
  purchased_at: string; // YYYY-MM-DD
  cost_amount: number;
  ship_in_amount: number;
  extra_cost?: number;
  extra_account?: Account;
  notes?: string;
  payment:
    | { kind: "lump_sum"; account: Account }
    | {
        kind: "installment";
        months: number;          // >= 2
        card_label: string;      // 예: "삼성카드" — 폼에서 선택
        start_ym: string;        // YYYY-MM
        due_day: number;         // 1–28. 납입일. 29–31 거부
        account: Account;        // 월 청구가 찍히는 계정
      };
};

type SellInput = {
  sold_at: string;
  sell_price: number;
  sell_fee: number;
  sell_channel: SellChannel;
  account: Account;            // 보통 cash (당근 현금)
};

type TxnWriteInput = {
  booked_at: string;           // YYYY-MM-DD, KST 달력일
  amount: number;              // 부호 있는 원. 0 금지. living/card_bill은 음수
  account: Account;
  category: "living" | "card_bill" | "adjust";
  memo?: string;
};

type AcceptImportInput = {
  category: "living" | "card_bill" | "adjust" | "flip_buy";
  deal_id?: string;            // 있으면 link. flip_buy 전용
  title?: string;              // createDealFromImport
  ship_in_amount?: number;     // create만. 기본 0
  source_channel?: SourceChannel; // create 필수. link는 딜 값 유지
};
```

`payment_method` 매핑 (잠금): `payment.kind === 'installment'`이면 `deals.payment_method = 'installment'`. 아니면 `deals.payment_method = payment.account`. 계정과 할부를 한 enum에 둔 것은 “어떻게 샀는가” 한 칸용이다. 월 청구 계정은 `installments`에 연결되는 전표의 `txns.account`가 진실이다.

`installments.label = deal.title` (입력 필드 없음). `card_label`만 별도(카드 이름).

v1에 `createSourced` 없음. `POST /api/deals`는 `purchased`만. `sourced` enum은 유지하되 라우트가 받으면 400.

### ImportAdapter (스키마 재작성 없이 확장)

```ts
// lib/import/types.ts
export type NormalizedRow = {
  external_id: string;         // adapter-defined. 예: "csv-generic:2026-08-01:90000:3"
  booked_at: string;           // YYYY-MM-DD
  amount: number;              // 매핑 UI가 확정한 부호 있는 원
  account: Account;
  memo: string;
};

export interface ImportAdapter {
  readonly id: "csv-generic" | "xlsx-generic" | "codef-card"; // codef는 구현 없음
  parse(input: { filename: string; bytes: Uint8Array }): Promise<
    Array<Omit<NormalizedRow, "amount"> & { raw_amount: string; raw: Record<string, string> }>
  >;
}
```

`codef-card`는 타입 유니온에만 넣는다. v1 러너는 해당 id를 받으면 400. 나중에 어댑터 파일 하나와 env(`CODEF_CLIENT_ID` 등)만 추가하면 `txns.source='codef'` + `external_id`로 같은 inbox 파이프에 들어온다.

**inbox INSERT 모양 (잠금).** `importBatch`가 넣는 행:

- `source = 'csv'` (`csv-generic`과 `xlsx-generic` 모두. `xlsx` source를 만들지 않음)
- `review_status = 'inbox'`
- `category = 'unclassified'`
- `amount`: 매핑 UI의 “지출은 음수” 토글·부호 컬럼이 확정한 값. **파서는 부호를 추정·반전하지 않는다.** 원본 숫자 문자열은 `raw_amount`로만 올린다.
- `external_id`: 어댑터가 정의. 예시는 `csv-generic:{date}:{raw_amount}:{occurrenceIndex}`. **occurrenceIndex는 파일 안 등장 순서**다. 재수출이 행을 재정렬하면 id가 바뀌어 중복 insert가 난다. 이 위험을 문서·임포트 화면에 명시한다. 더 안정적인 키(원본 거래 ID 컬럼)가 있으면 그걸 쓴다.

`raw` JSON은 DB에 저장하지 않는다(보안 절과 동일).

**임포트 → 딜 (살아 있는 경로. KD6 보호).**

v1에 “전표 없는 일시불 딜”은 없다. `purchaseDeal` 일시불은 항상 수동 `flip_buy`를 쓴다. 예전 허용 집합(일시불 + `buy_txn_id` NULL + 전표 0건)은 `cancelDeal` 뒤에만 나와 죽은 경로였다. 아래가 유일한 정상 경로다.

`POST /api/import/:txnId/accept` 한 요청 = posting **한 `BEGIN`**. accept만 되고 링크가 실패하면 둘 다 롤백.

분기:

| accept 본문 | 명령 |
| --- | --- |
| `category` ∈ {living, card_bill, adjust}, `deal_id` 없음 | `acceptImportRow`만. inbox → posted |
| `category='flip_buy'`, `deal_id` 있음 | `linkImportToDeal` |
| `category='flip_buy'`, `deal_id` 없음 | `createDealFromImport` |
| `deal_id` 있음 + `category` ≠ `flip_buy` | 400 |

**`linkImportToDeal(txnId, dealId)`**

허용:

- 딜 `status ∈ {purchased, listed}` (재고). `cancelled` / `lost` / `sold` 거부 — 종료·취소 건의 현금을 다시 쓰지 않음.
- `payment_method ≠ 'installment'`. 그 딜의 `installment_id`로 월 전표가 있으면 거부.
- 기존 `buy_txn_id`가 있고 그 전표 `source='manual'` (수동 매수를 CSV로 **교체**). 이미 `source='csv'|'codef'`면 거부(재링크 핑퐁 금지).
- 임포트 행의 **현재** `category ∈ {unclassified, flip_buy}`만. `living` / `flip_sell` / `installment` / `card_bill` / `adjust` / `flip_extra`는 거부(생활비를 매수로 재분류하지 않음). `flip_buy`인데 다른 `deal_id`가 이미 있으면 거부. `amount < 0`.
- `abs(import.amount) >= ship_in_amount` (딜에 이미 있는 배송비). 아니면 거부. `ship_in_amount`는 추측 분할하지 않음.

같은 트랜잭션 순서 (0원 금지, 순환 FK):

1. `new_cost = abs(import.amount) - ship_in_amount`.
2. `deals.buy_txn_id = NULL` (구 전표 분리).
3. 구 수동 `flip_buy` **DELETE**.
4. 임포트 행: `category='flip_buy'`, `review_status='posted'`, `deal_id=dealId`, `amount`은 임포트 부호 유지(이미 음수). **`booked_at`은 임포트 달력일을 유지** (다시 쓰지 않음).
5. `deals.buy_txn_id = import.id`, `deals.cost_amount = new_cost`, **`deals.purchased_at = import.booked_at`** (CSV 현금일이 진실. KD14: 이후 `flip_buy.booked_at === purchased_at`). extra/`extra_txn_id`·`source_channel`은 그대로.

결과: Book B 매수 유출은 CSV 한 줄만. Book A 원가 = `new_cost + ship_in + extra`. 수동 전표와 CSV가 동시에 남지 않음. 구매일은 카드 승인일과 같아진다.

**`createDealFromImport(txnId, { title?, ship_in_amount?, source_channel })`**

임포트만 있고 딜이 없을 때. 두 번째 `flip_buy`를 만들지 않는다.

- 행 게이트는 링크와 동일: `category ∈ {unclassified, flip_buy}`, 다른 딜에 이미 붙어 있으면 거부. `amount < 0` 아니면 400.
- **`source_channel` 필수** (`coupang` \| `other`). 기본값 없음. 요청에 없으면 400. `coupang`을 추정하지 않음.
- `ship_in_amount` 기본 0. `abs(amount) < ship_in_amount`면 400.
- `cost_amount = abs(amount) - ship_in_amount`.
- 새 딜: `status='purchased'`, `payment_method = txn.account`, `purchased_at = txn.booked_at`, `source_channel` = 요청값, `title` = 요청값 또는 `memo` 또는 `CSV {booked_at}`.
- 같은 행을 `flip_buy`/`posted`/`buy_txn_id`로 승격. `booked_at` 유지 → KD14 등호. 할부 필드·할부 전표 없음.

취소된 딜에 링크하지 않는다. 취소 후 다시 쓰려면 `createDealFromImport`로 새 롯.

---

## Data Model Changes

Postgres 16 호환. 금액 컬럼은 전부 `integer`. PK는 `uuid` (`gen_random_uuid()`).

### ER

```mermaid
erDiagram
  deals ||--o| txns : buy_txn
  deals ||--o| txns : sell_txn
  deals ||--o| txns : extra_txn
  deals ||--o| installments : "0..1"
  installments ||--o{ txns : schedule
  import_batches ||--o{ txns : imported
  month_budgets ||--o{ txns : "ym 조회만"
```

`txns.deal_id` / `txns.installment_id`는 조회용 역참조. 매수·매도·extra의 **정본 링크**는 `deals.*_txn_id`다.

### DDL

```sql
CREATE TYPE source_channel AS ENUM ('coupang', 'other');
CREATE TYPE sell_channel AS ENUM ('daangn', 'other');
CREATE TYPE deal_status AS ENUM (
  'sourced', 'purchased', 'listed', 'sold', 'lost', 'cancelled'
);
CREATE TYPE payment_method AS ENUM (
  'toss_check', 'cash', 'other_card', 'transfer', 'installment'
);
CREATE TYPE account_kind AS ENUM (
  'toss_check', 'cash', 'other_card', 'transfer'
);
CREATE TYPE txn_category AS ENUM (
  'flip_buy', 'flip_sell', 'flip_extra',
  'living', 'card_bill', 'installment', 'adjust',
  'unclassified'
);
CREATE TYPE txn_source AS ENUM ('manual', 'csv', 'codef');
CREATE TYPE review_status AS ENUM ('posted', 'inbox');

CREATE TABLE deals (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title           text NOT NULL,
  source_channel  source_channel NOT NULL,
  sell_channel    sell_channel,
  status          deal_status NOT NULL DEFAULT 'purchased',
  purchased_at    date,
  sold_at         date,
  cost_amount     integer NOT NULL DEFAULT 0 CHECK (cost_amount >= 0),
  ship_in_amount  integer NOT NULL DEFAULT 0 CHECK (ship_in_amount >= 0),
  sell_price      integer NOT NULL DEFAULT 0 CHECK (sell_price >= 0),
  sell_fee        integer NOT NULL DEFAULT 0 CHECK (sell_fee >= 0),
  extra_cost      integer NOT NULL DEFAULT 0 CHECK (extra_cost >= 0),
  payment_method  payment_method,
  buy_txn_id      uuid UNIQUE,
  sell_txn_id     uuid UNIQUE,
  extra_txn_id    uuid UNIQUE,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'purchased' OR purchased_at IS NOT NULL),
  CHECK (status <> 'sold' OR (sold_at IS NOT NULL AND purchased_at IS NOT NULL)),
  CHECK (status <> 'lost' OR sold_at IS NOT NULL)
);

CREATE TABLE installments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id           uuid UNIQUE REFERENCES deals(id),
  label             text NOT NULL,
  principal         integer NOT NULL CHECK (principal > 0),
  months            integer NOT NULL CHECK (months >= 2 AND months <= 36),
  start_ym          char(7) NOT NULL CHECK (start_ym ~ '^\d{4}-\d{2}$'),
  due_day           integer NOT NULL CHECK (due_day >= 1 AND due_day <= 28),
  monthly_amount    integer NOT NULL CHECK (monthly_amount > 0),
  last_amount       integer NOT NULL CHECK (last_amount > 0),
  remaining_months  integer NOT NULL CHECK (remaining_months >= 0),
  card_label        text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (monthly_amount * (months - 1) + last_amount = principal)
);

CREATE TABLE import_batches (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  adapter     text NOT NULL,
  filename    text NOT NULL,
  row_count   integer NOT NULL CHECK (row_count >= 0),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE txns (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booked_at       date NOT NULL,
  amount          integer NOT NULL CHECK (amount <> 0),
  account         account_kind NOT NULL,
  category        txn_category NOT NULL,
  deal_id         uuid REFERENCES deals(id),
  installment_id  uuid REFERENCES installments(id),
  source          txn_source NOT NULL DEFAULT 'manual',
  external_id     text UNIQUE,
  review_status   review_status NOT NULL DEFAULT 'posted',
  import_batch_id uuid REFERENCES import_batches(id),
  memo            text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (review_status = 'inbox' AND category = 'unclassified')
    OR (review_status = 'posted' AND category <> 'unclassified')
  )
);

CREATE TABLE month_budgets (
  ym            char(7) PRIMARY KEY CHECK (ym ~ '^\d{4}-\d{2}$'),
  living_limit  integer NOT NULL CHECK (living_limit >= 0),
  notes         text
);

ALTER TABLE deals
  ADD CONSTRAINT deals_buy_txn_fk
    FOREIGN KEY (buy_txn_id) REFERENCES txns(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE deals
  ADD CONSTRAINT deals_sell_txn_fk
    FOREIGN KEY (sell_txn_id) REFERENCES txns(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE deals
  ADD CONSTRAINT deals_extra_txn_fk
    FOREIGN KEY (extra_txn_id) REFERENCES txns(id) DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX txns_booked_at_idx ON txns (booked_at);
CREATE INDEX txns_account_booked_idx ON txns (account, booked_at);
CREATE INDEX txns_category_booked_idx ON txns (category, booked_at);
CREATE INDEX txns_deal_id_idx ON txns (deal_id);
CREATE INDEX txns_inbox_idx ON txns (review_status) WHERE review_status = 'inbox';
CREATE UNIQUE INDEX txns_installment_booked_uidx
  ON txns (installment_id, booked_at)
  WHERE installment_id IS NOT NULL;
CREATE INDEX deals_status_idx ON deals (status);
CREATE INDEX deals_purchased_at_idx ON deals (purchased_at);
CREATE INDEX deals_sold_at_idx ON deals (sold_at);
```

순환 FK(`deals.*_txn_id` ↔ `txns`)는 한 트랜잭션에서 `DEFERRABLE`로 넣는다. posting은 항상 `BEGIN`…`COMMIT`. 전기 삽입 순서: deal INSERT(`*_txn_id` NULL) → txn INSERT → deal UPDATE로 FK 채움. 이 순서를 지키면 커밋 전 defer가 풀린다.

`installments.principal = deals.cost_amount + deals.ship_in_amount`는 **posting 불변식**이다(extra 제외). 크로스 테이블 CHECK는 쓰지 않는다. 할부 생성·`updateDealAmounts`가 유지한다.

`UNIQUE (installment_id, booked_at)` (부분 인덱스)가 월 전표 재시도를 막는다.

### Drizzle 스케치 (`lib/db/schema.ts`)

```ts
import {
  pgTable, pgEnum, uuid, text, integer, date, timestamp, char, uniqueIndex,
} from "drizzle-orm/pg-core";

export const dealStatus = pgEnum("deal_status", [
  "sourced", "purchased", "listed", "sold", "lost", "cancelled",
]);
// 나머지 enum은 DDL과 1:1. 금액 컬럼 integer. float 모드 사용 금지.

export const deals = pgTable("deals", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  sourceChannel: pgEnum /* source_channel */("source_channel").notNull(),
  // ... DDL 컬럼과 camelCase 매핑
  costAmount: integer("cost_amount").notNull().default(0),
  shipInAmount: integer("ship_in_amount").notNull().default(0),
  sellPrice: integer("sell_price").notNull().default(0),
  sellFee: integer("sell_fee").notNull().default(0),
  extraCost: integer("extra_cost").notNull().default(0),
  buyTxnId: uuid("buy_txn_id").unique(),
  sellTxnId: uuid("sell_txn_id").unique(),
  extraTxnId: uuid("extra_txn_id").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
```

**정본:** `drizzle/0000_init.sql`은 **손작성**이며 `drizzle-kit migrate`가 적용하는 아티팩트다. `lib/db/schema.ts`는 같은 컬럼·enum의 **타입 미러**다. `drizzle-kit generate`로 DEFERRABLE FK·테이블 CHECK·부분 UNIQUE를 만들지 않는다. 이후 스키마 변경은 손작성 `drizzle/00xx_*.sql` + 미러 갱신. generate 출력을 쓸 경우 위 제약이 빠지지 않았는지 리뷰 게이트.

### `todayKst()` (`lib/ym.ts`)

Vercel 함수의 `Date`는 UTC다. `toISOString().slice(0, 10)`으로 장부일을 만들지 않는다(KST 늦은 밤이 다음날·다음 달이 된다).

```ts
export type KstToday = { date: `${number}-${number}-${number}`; ym: `${number}-${number}` };

export function todayKst(now: Date = new Date()): KstToday {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const date = fmt.format(now); // YYYY-MM-DD
  return { date, ym: date.slice(0, 7) };
}
```

요청당 “오늘”은 명령 진입 시 **한 번** 계산해 posting 트랜잭션 안에서 재사용한다(`remaining_months`, 기본 `booked_at`, 대시보드 ym). 테스트는 TZ 고정 `now`를 주입한다.

### `remaining_months` 정본

컬럼은 유지하되 **쓰기 권한은 posting만**. 정의 (`today` = 그 명령의 `todayKst().date`):

```
remaining_months = count(installment txns of this id where booked_at > today)
```

`due_day`가 25이고 오늘이 14일이면 그 달 전표는 아직 미도래(`booked_at > today`)다. 대시보드 “이번 달 할부 도래/고정지출”은 `booked_at`의 **달**만 보므로 납입 전에도 그 달 합계에 넣는다. 매 전기 후 재계산해 저장. 수동 SQL로 컬럼만 고치는 일은 운영 금지.

### 마이그레이션 전략

- 적용 파일 = `drizzle/*.sql` 손작성. PR1은 `0000_init.sql` 한 장.
- v1은 사용자 1명·데이터 적음. 파괴적 변경은 새 컬럼 + backfill. DROP은 배포 문서에 한 줄 명령을 적고 실행 전 덤프.
- `txn_source='codef'`와 adapter id는 v1부터 enum/유니온에 넣어 이후 ALTER ENUM 고통을 줄인다. CODEF 테이블을 미리 만들지 않는다.

### 시드

없음. 첫 사용자는 빈 대시보드 + 딜 추가 버튼.

---

## Alternatives Considered

### A. Google Sheets + Apps Script

- 장점: 오늘 시작, 배포 없음, 익숙한 격자.
- 단점: 매수 금액과 카드 줄을 두 칸에 쓰게 됨(SSOT 붕괴). 할부 잔여·상태 기계를 수식으로 흉내 내면 깨진다. Vercel 요구와 무관.
- 기각: 소유자 고통의 원인이 격자 자체다.

### B. 뱅크샐러드/토스 가계부 + 별도 수익 메모

- 장점: 카드 수집은 그 앱이 더 잘한다(마이데이터 사업자).
- 단점: 롯 단위 원가·미실현 재고·당근 건별 마진이 없다. 두 앱 숫자를 사람이 맞춘다.
- 기각: 핵심 루프가 리세일 P&L이다. 카드 피드는 v1에서 CSV로 충분하다.

### C. 로컬 SQLite + 데스크톱

- 장점: 서버비 0, 오프라인.
- 단점: 소유자가 Vercel을 지정. 폰/다른 PC에서 입력 불가. 백업이 파일 복사에 의존.
- 기각: 배포 제약과 반대.

### D. Prisma + Clerk + Supabase

- 장점: 인증·예제 많음.
- 단점: 1인에 Clerk는 콜백·사용자 테이블·비용. Prisma 레이어가 전기 로직보다 두껍다. Supabase Realtime은 쓸 일 없음.
- 기각: KD1/KD2. Neon+Drizzle+비밀번호가 같은 일을 더 짧게 한다.

채택은 KD1–KD12. “개인 규모라 과설계”가 아니라, **금액 드리프트와 가짜 실시간 API**를 막는 최소 구조다.

---

## Security & Privacy Considerations

| 위협 | 심각도 | 완화 |
| --- | --- | --- |
| 사이트 비밀번호 유출 → 전 장부 열람 | Medium | HTTPS(Vercel), httpOnly+Secure+SameSite, `AUTH_SECRET` 32바이트+, 비밀번호를 git에 넣지 않음. 만료 30일. |
| 브루트포스 | Medium | timing-safe 비교, 실패 지연. Hobby는 WAF 없음. 소유자는 사이트 비밀번호 수용. 긴 비밀번호 권고. |
| CSV에 가맹점·주소·잔액 | Medium | 업로드는 서버에서만 파싱. 원본 파일은 디스크에 상주시키지 않음(메모리 → 정규화 행). `raw`를 DB에 넣을지 여부는 기본 **넣지 않음**(memo + external_id만). |
| 토스/은행 비밀번호를 env에 저장 | High (하면) | v1 기능 없음. CODEF 도입 시에도 설계 개정 + 명시 승인 전 자격증명 저장 금지. |
| 토스페이먼츠 시크릿을 개인 앱에 넣음 | High (오용) | 가맹점 결제 키는 본 앱과 무관. `.env.example`에 `TOSS_SECRET` 같은 키를 **만들지 않음**. |
| 비공식 스크래핑 ToS/계정 정지 | High | 코드 경로 없음. |
| Vercel 로그에 비밀번호·CSV 원문 | Low–Medium | 로그인 실패 시 `login_failed`만. 금액·건수는 OK. 메모 전문 로그 금지. |
| 공개 URL 추측 | Low | 인증 미들웨어. `robots` 불필요(비공개). |

데이터 주체 = 소유자 본인. GDPR/개인정보 처리방침 페이지는 v1 생략. 백업 = Neon point-in-time(플랜에 따름, **미확인: 무료 티어 PITR 일수**).

카드 번호·CVC·계좌 비밀번호 컬럼을 스키마에 만들지 않는다.

---

## Observability

| 신호 | 내용 |
| --- | --- |
| 로그 | JSON 한 줄: `level`, `msg`, `route`, `deal_id?`, `batch_id?`, `duration_ms`. `console.log`만 사용(Vercel Log Drain). |
| 요청 | `POST /api/*` 성공/4xx/5xx. posting 실패는 `posting_failed` + 명령 이름. |
| 임포트 | `import_parsed`, `import_upserted`, `import_dupes`(동일 `external_id`). |
| 헬스 | `GET /api/health` → DB `select 1`. Vercel 배포 확인용. |
| 메트릭 | 외부 APM 없음. 필요 시 Vercel Analytics(페이지)만. |
| 알림 | v1 없음. 전기 오류는 UI에 한국어 메시지. |
| 감사 | 전표 `created_at` + 딜 수정은 같은 행 UPDATE(히스토리 테이블 없음). 금액 분쟁 시 Neon 백업. 변경사 필요하면 v2. |

크론/실시간 구독이 없으므로 “동기화 지연” 대시보드는 만들지 않는다. inbox 건수만 표시한다.

---

## Rollout Plan

1. PR1–PR5를 Preview 배포로 이어서 확인. 프로덕션 env는 PR6.
2. Feature flag 프레임워크 없음. 어댑터 id로 기능이 갈린다(`codef`는 dead path).
3. 첫 프로덕션: 소유자만 URL 인지. 인덱스/검색 등록 안 함.
4. 롤백: Vercel Instant Rollback + Drizzle 마이그레이션은 **앞으로만**. 위험 DDL은 별도 PR.
5. 데이터 리셋: 순환 FK 때문에 테이블을 하나씩 TRUNCATE하지 않는다. 한 문장:

```sql
TRUNCATE txns, installments, deals, import_batches, month_budgets
  RESTART IDENTITY CASCADE;
```
6. Hobby cron 추가(미래 CODEF 폴)는 플랜 제한(전형적 1회/일)을 전제로 하고 “실시간”이라 부르지 않는다.

---

## Toss / 카드 연동 조사

조사일: 2026-08-14. 아래는 lead가 공식 제품 표면을 본 결론이다. 그 밖은 `미확인`이다. **구현자가 “토스 API 키”를 개인 체크카드 피드로 해석하면 설계 위반이다.**

| 옵션 | 실제로 하는 일 | 개인이 API 키로 자기 체크카드 내역을 읽나 | 실시간? | v1 | 판정 | 출처 |
| --- | --- | --- | --- | --- | --- | --- |
| Toss Payments | 가맹점이 **돈을 받는** PG. 결제 승인/조회/취소, 빌링키, 정산, 현금영수증, 웹훅 `payment_status_changed` | 아니오. Client/Secret은 내 상점 결제용 | 웹훅은 상점 결제 상태. 내 카드 승인 아님 | 쓰지 않음 | CONFIRMED | https://developers.tosspayments.com/ · https://docs.tosspayments.com/reference |
| Toss Place Open API | 매장 POS 주문/결제/카탈로그. store 스코프 레이트 리밋 | 아니오. 매장 상인용 | 매장 이벤트. 개인 카드 원장 아님 | 쓰지 않음 | CONFIRMED | https://docs.tossplace.com/reference/open-api/common.html |
| Toss Pay | 가맹점 토스페이 결제 연동 | 아니오 | 상점 결제 | 쓰지 않음 | CONFIRMED | https://docs-pay.toss.im/ |
| Toss Shopping API | 가맹점 쇼핑 연동 | 아니오 | 상점 | 쓰지 않음 | CONFIRMED | https://shopping-docs.toss.im/dev |
| Toss Bank 체크카드 | 소비자 상품(캐시백 옵션 등) | 개발자 API·API 키 상품 **페이지에 없음** | 공식 개인 웹훅 **없음** | 카드값은 전표 합으로만 | CONFIRMED (공식 표면 기준. “토스가 없다” 보도자료가 아님) | https://www.tossbank.com/product-service/card/check-card |
| Toss Securities “토스오픈API” 깃허브 | 증권 시세/호가/주문 | 카드와 무관 | 시세 | 쓰지 않음 | CONFIRMED | https://github.com/DoYoonDev/toss |
| CODEF 개인 승인내역 | B2B 스크래핑 중개. `clientId`/`clientSecret`/`publicKey`. 「개인 승인내역 API - 카드」 | 데모/정식 신청 후 키는 있다. 토스 공식 아님. 약관·비용·자격 위험 | 폴링. 실시간 웹훅 아님 | **넣지 않음**. Adapter 자리만 | CONFIRMED (제품 페이지) | https://developer.codef.io/ · https://developer.codef.io/products/card/common/p/approval |
| CODEF 법인 승인내역 | 법인 카드 | 개인 v1 대상 아님 | 폴링 | 넣지 않음 | CONFIRMED | https://developer.codef.io/products/card/common/b/approval |
| 오픈뱅킹 | 이용기관이 계좌/이체 API 사용 | 개인 개발자 self-serve로 자기 토스카드 키를 받는 공개 경로 **이번 조사에서 미발견** | 이용기관 인프라 | 직접 연동 비현실 | 경로 부재: inspected scope. 자본금·법인 요건 **구체 숫자는 미확인**(openbanking.or.kr 추정 URL 1차 본문 404) | 이용기관 자격 페이지 본문 미확보 |
| 마이데이터 (본인신용정보관리업) | 금융위 허가/등록 사업자 | 개인 앱 키 하나 ≠ 마이데이터 | 사업자 수집 | 직접 연동 비현실 | 허가 사업 인프라 CONFIRMED 성격 / 개인 self-serve 경로 미발견 | 금융위 제도 일반. 본 조사에서 개인 키 발급 UI 미발견 |
| CSV/XLSX | 사용자가 내려받은 파일 파싱(제네릭 컬럼 매핑) | 키 없음. 파일만 | 아니오 | **v1 2단계(선택)** | 토스 export UI **미확인**. 소유자 2026-08-14: 없다/모르겠다. v1은 토스 전용 헤더 없음 | `csv-generic.ts` |
| 수동 폼 | 딜·생활비·할부 직접 입력 | 해당 없음 | 해당 없음 | **v1 1단계 (본선)** | CONFIRMED | 본 앱 |

수집 사다리 (잠금):

1. 수동 딜 + 생활비 폼 (본선).
2. 제네릭 CSV/XLSX 컬럼 매핑 (`ImportAdapter`, `external_id` 멱등). 토스 전용 파서 없음.
3. 이후(별도 결정): CODEF 개인 승인 **폴링**. 실시간이 아님.
4. 하지 않음: 비공식 토스 앱 리버스.

---

## Risks

| ID | 위험 | 심각도 | 완화 |
| --- | --- | --- | --- |
| R1 | 소유자가 “토스 키 넣으면 실시간”으로 이해하고 구현이 막다른 길에 들어감 | High (제품) | 본 조사표가 구현 게이트. `TOSS_*` env 금지. 대시보드에 “마지막 동기화 실시간” 문구 금지. |
| R2 | posting 버그로 딜 금액과 전표가 갈라짐 | High (돈) | 단일 모듈, 같은 txn id UPDATE, 테스트(`posting.test.ts`). 딜 상세에 연결 전표를 보여 육안 대조. |
| R3 | 할부 일시불 전표를 동시에 넣음 → 카드값 이중 계산 | High | KD6. 할부 경로 테스트: `flip_buy` 0건, installment 합 = −principal. |
| R4 | CSV와 수동 매수 중복 | High | `linkImportToDeal`이 수동 `flip_buy`를 DELETE한 뒤 CSV 한 줄만 남김. 할부·종료 딜·이미 csv 매수는 거부. |
| R5 | 할부 원금 % months 잔여 누락 → 1원~수원 누수 | Medium | `splitInstallment` + CHECK `monthly*(n-1)+last=principal`. |
| R6 | 사이트 비밀번호만 — 공유 URL 유출 | Medium | 소유자 수용(2026-08-14). 긴 비밀번호 권고. Google/WebAuthn 없음. |
| R7 | 토스 CSV 부재 | Medium | v1은 제네릭 매핑만. 본선은 수동 폼. |
| R8 | 이후 CODEF 약관·비용·계정 정지 | Medium (미래) | v1 미포함. 도입 시 설계 개정 + 승인. |
| R9 | Vercel 콜드스타트 + Neon 콜드 | Low | 개인 사용. p95 300ms는 목표이지 SLA 아님. |
| R10 | integer 오버플로(21억) | Low | 개인 KRW. `assertWon`이 안전정수 검사. |
| R11 | 서버리스에서 로그인 실패 카운터가 인스턴스별로 리셋 | Low | 지연만으로 둔화. 비밀번호 강도에 의존. |
| R12 | `lost`와 `cancelled`를 같은 전표 처리로 뭉갬 | Medium | 손실은 재고 원가 실현, 취소는 전표 제거. 테스트 분리. |

---

## Open Questions

아래 5건은 **결정됨 (2026-08-14 소유자)**. 미해결로 두지 않는다.

1. **할부** — **결정됨 (2026-08-14 소유자).** 매수 폼에서 일시불/할부 선택. 할부면 개월 수, 카드(`card_label`/`account`), `start_ym`, 납입일 `due_day`(1–28) 필수. 월 전표는 그 달 고정지출. 당근 수금 분할 테이블 없음(수금은 `flip_sell` 한 장). 무이자·KD6 유지.
2. **토스 CSV** — **결정됨 (2026-08-14 소유자):** 없다/모르겠다. export UI는 미확인 유지. v1은 제네릭 CSV/XLSX 컬럼 매핑만. 토스 전용 헤더 파서 없음. 본선은 수동 폼.
3. **인증** — **결정됨 (2026-08-14 소유자):** 사이트 비밀번호면 된다. KD2 확인. Google/WebAuthn 없음.
4. **재고 평가** — **결정됨 (2026-08-14 소유자):** 원가 고정. KD4 확인.
5. **extra_cost 범위** — **결정됨 (2026-08-14 소유자):** 그 롯에만 붙는 비용만(만남 교통비·재포장·해당 부분환불). 와우 월회비·공용 소모품은 `living`.

---

## References

- 저장소: `C:\Users\ddolm\orca\projects\가계부` (greenfield, `main`)
- Toss Payments 개발자센터: https://developers.tosspayments.com/
- Toss Payments API reference: https://docs.tosspayments.com/reference
- Toss Place Open API: https://docs.tossplace.com/reference/open-api/common.html
- Toss Pay: https://docs-pay.toss.im/
- Toss Shopping API: https://shopping-docs.toss.im/dev
- 토스뱅크 체크카드 상품: https://www.tossbank.com/product-service/card/check-card
- 토스증권 API 예시 저장소(카드 아님): https://github.com/DoYoonDev/toss
- CODEF: https://developer.codef.io/
- CODEF 개인 카드 승인내역: https://developer.codef.io/products/card/common/p/approval
- CODEF 법인 카드 승인내역: https://developer.codef.io/products/card/common/b/approval
- Next.js App Router, Drizzle ORM, Neon Postgres, Vercel Cron (Hobby 빈도 제약) — 구현 시 각 공식 문서 버전을 고정해 `docs/deploy.md`에 적는다.

---

## PR Plan

각 PR은 단독으로 머지·Preview 배포 가능해야 한다. 앞 PR이 스키마를 깨면 안 된다.

### PR1 — 스캐폴드 + 인증 + 스키마 + 빈 대시보드

- **의존**: 없음
- **파일**: `package.json`, `tsconfig.json`, `next.config.ts`, `drizzle.config.ts`, `middleware.ts`, `.env.example`, `app/layout.tsx`, `app/login/page.tsx`, `app/(app)/layout.tsx`, `app/(app)/page.tsx`, `app/api/auth/login/route.ts`, `app/api/auth/logout/route.ts`, `app/api/health/route.ts`, `lib/db/schema.ts`, `lib/db/client.ts`, `lib/auth.ts`, `lib/ym.ts`, `lib/money.ts`, `drizzle/0000_init.sql`, `tests/ym.test.ts`, `vitest.config.ts`
- **테스트 러너**: **vitest + PGlite** (`@electric-sql/pglite`). PR2 전기 테스트가 가짜 인메모리 매퍼를 두 번 발명하지 않게 PR1에서 고정. `0000_init.sql`을 PGlite에 적용해 CHECK·부분 UNIQUE·DEFERRABLE를 실제 Postgres 방언으로 검증(PGlite가 DEFERRABLE를 못 받으면 그 테스트만 실 Postgres/Neon 브랜치로 표시하고 문서화 — 추측으로 스킵하지 않음).
- **내용**: Next 앱이 뜬다. 비밀번호 없으면 `/login`. `/api/*` 미인증은 401. 통과 후 대시보드는 위젯 자리만(0원). `0000_init.sql` 마이그레이션이 빈 테이블을 만든다. 딜 CRUD 없음. `.env.example`은 인증 계약 4키.
- **게이트**: `todayKst` 테스트 — UTC `Date`가 KST 날짜 경계를 넘지 않음. `toISOString()` 장부일 테스트 금지.

### PR2 — 딜 CRUD + 전기 + P&L

- **의존**: PR1
- **파일**: `lib/posting.ts`, `app/(app)/deals/page.tsx`, `app/(app)/deals/new/page.tsx`, `app/(app)/deals/[id]/page.tsx`, `app/api/deals/route.ts`, `app/api/deals/[id]/route.ts`, `tests/money.test.ts`, `tests/posting.test.ts`
- **내용**: 일시불 매수·상태 전환·매도·손실·취소. 대시보드 실현 P&L·재고 원가·당근 유입.
- **게이트**: `payment.kind === 'installment'` 이면 **400** (`할부는 PR4`). Preview에서 할부 바디가 없는 코드 경로로 들어가지 않는다. `sourced` 생성 400. `cancelDeal`은 전표 DELETE(0원 없음). extra 0은 extra 행 삭제.

### PR3 — 생활비 + 월 한도 + 카드값 뷰

- **의존**: PR2 (`txns` 존재)
- **파일**: `app/(app)/cash/page.tsx`, `app/api/txns/route.ts`, `app/api/txns/[id]/route.ts`, `app/api/budgets/[ym]/route.ts`, 대시보드 생활비/토스 유출 위젯 연결
- **내용**: `TxnWriteInput`으로 생활비·`card_bill`·`adjust` 입력/같은 id 수정/삭제. 월 한도, 계정별 합. 플립 전표는 이 API에서 거부.

### PR4 — 할부

- **의존**: PR2
- **파일**: `lib/posting.ts` (installment 경로), `app/(app)/installments/page.tsx`, `app/api/installments/route.ts`, `app/(app)/deals/new/page.tsx` 할부 필드, posting 테스트 추가
- **내용**: KD6·KD9. 캘린더, 잔여 회차, 대시보드 할부 도래/고정지출. 매수 폼: 일시불/할부, 할부면 개월·카드·`start_ym`·`due_day`(1–28). PR2의 할부 400을 해제.
- **게이트 테스트**: 할부 매수 후 `flip_buy` 0건·월 전표 합 = `-(cost+ship)`·`booked_at`이 각월 `due_day`. `due_day` 29–31은 400. `UNIQUE(installment_id, booked_at)` 재삽입 실패. `updateDealAmounts`가 같은 월 전표 id를 재분할. `months` 변경 400. `cancelDeal`이 월 전표 → `installments` 행 → 딜 cancelled 순으로 삭제. 이자 필드 없음.

### PR5 — CSV 임포트 + `external_id` 멱등

- **의존**: PR3 (inbox 리뷰는 `/import`)
- **파일**: `lib/import/types.ts`, `lib/import/runner.ts`, `lib/import/csv-generic.ts`, `lib/import/xlsx-generic.ts`, `app/(app)/import/page.tsx`, `app/api/import/route.ts`, `app/api/import/[txnId]/accept/route.ts`, `tests/import-idempotency.test.ts`
- **내용**: 제네릭 컬럼 매핑만(토스 전용 헤더 없음). 배치 생성, 같은 `external_id` 재업로드는 insert 0. inbox=`unclassified`. 매핑 UI가 부호 확정. 파서 부호 추정 없음. xlsx도 `source='csv'`. CODEF 호출 없음. 본선 수집은 수동 폼.
- **게이트 테스트**: 재임포트 insert 0. 살아 있는 일시불+수동 `flip_buy`에 링크하면 구 전표 0건·새 `buy_txn_id`=임포트 행·`cost_amount=abs(csv)-ship_in`·`purchased_at === import.booked_at`. 할부·`cancelled`/`sold`/`lost`·이미 `source='csv'` 매수·`living`/`card_bill`/`adjust` 행 링크 거부. `createDealFromImport`는 `source_channel` 없으면 400, 있으면 딜 1 + `flip_buy` 1(같은 id) + `purchased_at=booked_at`. `abs(csv) < ship_in` 거부. accept+link 실패 시 inbox가 posted로 남지 않음(한 트랜잭션). occurrenceIndex 키의 순서 민감은 UI 경고.

### PR6 — Vercel 배포 문서 + env 체크리스트

- **의존**: PR1 이상. 이상적으로 PR5까지 Preview 검증 후
- **파일**: `docs/deploy.md`, `.env.example` 최종(PR1과 동일 4키 + 주석), `README.md` (로컬 실행 5줄)
- **내용**: Neon 생성, pooled `DATABASE_URL` + `DATABASE_URL_UNPOOLED`, `AUTH_SECRET` ≥32B, `SITE_PASSWORD`, `0000_init.sql` migrate, Vercel 프로젝트, 리전, 롤백, `TRUNCATE … CASCADE` 리셋. cron 없음. 토스 키 항목 없음.

PR 경계 테스트: 각 PR은 “머지해도 앱이 부팅되고 인증이 먹고, 없는 메뉴는 링크만 없다”를 만족한다.

---

## Revision Summary

- 초안 작성 (2026-08-14). 리뷰 노트 없음. greenfield 전제. 구현 코드 없음.
- 2026-08-14 리뷰 반영: Book B 부호·날짜·0원 DELETE, 할부 1일 스케줄/`UNIQUE`/`updateDealAmounts` 재분할, `linkImportToDeal` 할부 거부, inbox=`unclassified`, `todayKst()`, `0000_init.sql` 정본·단일 `TRUNCATE CASCADE`, 인증 계약, 라우트/타입 정렬, PR2 할부 400 + vitest/PGlite. Toss 비연동·이중장부 SSOT는 변경 없음.
- 2026-08-14 Issue 10: `linkImportToDeal`을 살아 있는 일시불의 수동 `flip_buy` 교체로 바꿈. `createDealFromImport` 추가. 취소 딜 링크 금지. accept+link는 한 트랜잭션.
- 2026-08-14 Issue 11: 교체 시 `purchased_at := import.booked_at`(KD14 등호). create는 `source_channel` 필수. 링크/생성은 `unclassified`/`flip_buy` 행만.
- 2026-08-14 소유자 결정 접음: 할부 `due_day` 1–28 고정지출, CSV는 제네릭만, 사이트 비밀번호, 원가 재고, extra_cost=롯 귀속만. Open Questions 5건 결정됨.
