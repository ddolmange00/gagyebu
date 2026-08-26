"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { QuickAddModal, type QuickAddAction } from "./quick-add-modal";

type IconName = "home" | "chart" | "box" | "plus" | "wallet" | "card" | "upload" | "settings" | "help";

const TABS: ReadonlyArray<{ href: string; label: string; icon: IconName }> = [
  { href: "/", label: "홈", icon: "home" },
  { href: "/daangn", label: "통계", icon: "chart" },
  { href: "/deals", label: "상품", icon: "box" },
  { href: "/cash?ledger=personal", label: "생활", icon: "wallet" },
];

const SIDE_GROUPS: ReadonlyArray<{
  label: string;
  items: ReadonlyArray<{ href: string; label: string; icon: IconName }>;
}> = [
  {
    label: "운영",
    items: [
      { href: "/", label: "오늘의 흐름", icon: "home" },
      { href: "/deals", label: "상품", icon: "box" },
      { href: "/daangn", label: "판매 분석", icon: "chart" },
      { href: "/cash", label: "현금 원장", icon: "wallet" },
    ],
  },
  {
    label: "관리",
    items: [
      { href: "/installments", label: "할부", icon: "card" },
      { href: "/import", label: "가져오기", icon: "upload" },
      { href: "/settings", label: "설정", icon: "settings" },
      { href: "/help", label: "사용 안내", icon: "help" },
    ],
  },
];

const QUICK_ACTIONS: ReadonlyArray<{ id: QuickAddAction; label: string; icon: IconName }> = [
  { id: "purchase", label: "상품 매입", icon: "box" },
  { id: "living", label: "생활비", icon: "wallet" },
  { id: "income", label: "외부 수입", icon: "chart" },
  { id: "card", label: "카드 대금", icon: "card" },
  { id: "fixed", label: "고정지출", icon: "settings" },
];

const QUICK_STEP = 360 / QUICK_ACTIONS.length;
const QUICK_ANGLES = [-162, -90, -18, 54, 126] as const;
const QUICK_RADIUS = 124;

function normalizeAngle(value: number): number {
  let angle = value;
  while (angle > 180) angle -= 360;
  while (angle < -180) angle += 360;
  return angle;
}

function orbitPresentation(degrees: number): { visible: boolean; opacity: number; scale: number } {
  const radians = normalizeAngle(degrees) * (Math.PI / 180);
  const height = -Math.sin(radians);
  return {
    visible: height > 0.08,
    opacity: Math.max(0.58, Math.min(1, 0.58 + height * 0.42)),
    scale: Math.max(0.84, Math.min(1, 0.84 + height * 0.16)),
  };
}

function isActive(pathname: string, href: string): boolean {
  const hrefPath = href.split(/[?#]/, 1)[0]!;
  if (hrefPath === "/") return pathname === "/";
  return pathname === hrefPath || pathname.startsWith(`${hrefPath}/`);
}

export function SideNav() {
  const pathname = usePathname();
  return (
    <nav className="side-nav" aria-label="주요 메뉴">
      {SIDE_GROUPS.map((group) => (
        <div className="side-nav-group" key={group.label}>
          <p className="side-nav-label">{group.label}</p>
          {group.items.map((item) => (
            <Link key={item.href} href={item.href} className={isActive(pathname, item.href) ? "nav-on" : undefined}>
              <NavIcon name={item.icon} />
              <span>{item.label}</span>
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

export function TabBar() {
  const pathname = usePathname();
  return (
    <nav className="tab-bar" aria-label="하단 메뉴">
      {TABS.slice(0, 2).map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={isActive(pathname, item.href) ? "nav-on" : undefined}
        >
          <span className="tab-icon"><NavIcon name={item.icon} /></span>
          <span>{item.label}</span>
        </Link>
      ))}
      <span className="tab-dial-space" aria-hidden="true" />
      {TABS.slice(2).map((item) => (
        <Link key={item.href} href={item.href} className={isActive(pathname, item.href) ? "nav-on" : undefined}>
          <span className="tab-icon"><NavIcon name={item.icon} /></span>
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}

export function QuickActionMenu() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [selectedAction, setSelectedAction] = useState<QuickAddAction | null>(null);
  const [savedMessage, setSavedMessage] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rotationRef = useRef(0);
  const velocityRef = useRef(0);
  const frameRef = useRef<number | null>(null);
  const dragRef = useRef<{ pointerId: number; angle: number; distance: number; time: number } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    setOpen(false);
    setMoving(false);
    setRotation(0);
    rotationRef.current = 0;
    velocityRef.current = 0;
  }, [pathname]);

  useEffect(() => {
    if (!savedMessage) return;
    const timeout = window.setTimeout(() => setSavedMessage(""), 3500);
    return () => window.clearTimeout(timeout);
  }, [savedMessage]);

  useEffect(() => () => {
    if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
  }, []);

  useEffect(() => {
    if (!open) {
      if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      velocityRef.current = 0;
      setMoving(false);
      return;
    }
    rootRef.current?.querySelector<HTMLElement>(".quick-dial-menu")?.focus();
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [open]);

  function updateRotation(value: number) {
    const normalized = normalizeAngle(value);
    rotationRef.current = normalized;
    setRotation(normalized);
  }

  function coastOrbit() {
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
      || Math.abs(velocityRef.current) < 0.18
    ) {
      velocityRef.current = 0;
      setMoving(false);
      return;
    }
    const tick = () => {
      const velocity = velocityRef.current * 0.92;
      if (Math.abs(velocity) < 0.04) {
        velocityRef.current = 0;
        frameRef.current = null;
        setMoving(false);
        return;
      }
      velocityRef.current = velocity;
      updateRotation(rotationRef.current + velocity);
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
  }

  function pointerAngle(event: ReactPointerEvent<HTMLDivElement>): number {
    const menu = event.currentTarget.getBoundingClientRect();
    const centerX = menu.left + menu.width / 2;
    const centerY = menu.bottom;
    return Math.atan2(event.clientY - centerY, event.clientX - centerX) * (180 / Math.PI);
  }

  function handleOrbitDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    velocityRef.current = 0;
    setMoving(true);
    dragRef.current = {
      pointerId: event.pointerId,
      angle: pointerAngle(event),
      distance: 0,
      time: event.timeStamp,
    };
  }

  function handleOrbitMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const angle = pointerAngle(event);
    const delta = normalizeAngle(angle - drag.angle);
    const elapsed = Math.max(8, Math.min(40, event.timeStamp - drag.time));
    drag.angle = angle;
    drag.time = event.timeStamp;
    drag.distance += Math.abs(delta);
    if (drag.distance > 2 && !event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    velocityRef.current = delta * (16.667 / elapsed);
    updateRotation(rotationRef.current + delta);
  }

  function handleOrbitEnd(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    suppressClickRef.current = drag.distance > 7;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    coastOrbit();
    window.setTimeout(() => { suppressClickRef.current = false; }, 0);
  }

  function handleOrbitKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    if (frameRef.current != null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    velocityRef.current = 0;
    updateRotation(rotationRef.current + (event.key === "ArrowLeft" ? -QUICK_STEP : QUICK_STEP));
  }

  return (
    <div className={`quick-dial ${open ? "is-open" : ""} ${moving ? "is-moving" : ""}`} ref={rootRef}>
      {open ? (
        <button
          className="quick-dial-backdrop"
          type="button"
          tabIndex={-1}
          aria-label="빠른 기록 닫기"
          onClick={() => setOpen(false)}
        />
      ) : null}
      <div
        className="quick-dial-menu"
        id="quick-actions"
        role="group"
        aria-label="빠른 기록. 드래그하거나 좌우 화살표 키로 돌려 선택합니다."
        tabIndex={open ? 0 : -1}
        onKeyDown={handleOrbitKeyDown}
        onPointerDown={handleOrbitDown}
        onPointerMove={handleOrbitMove}
        onPointerUp={handleOrbitEnd}
        onPointerCancel={handleOrbitEnd}
      >
        <span
          className="quick-dial-ring"
          aria-hidden="true"
          style={{ "--dial-rotation": `${rotation}deg` } as CSSProperties}
        />
        {QUICK_ACTIONS.map((item, index) => {
          const degrees = QUICK_ANGLES[index]! + rotation;
          const angle = degrees * (Math.PI / 180);
          const presentation = orbitPresentation(degrees);
          const style = {
            "--dial-x": `${(Math.cos(angle) * QUICK_RADIUS).toFixed(3)}px`,
            "--dial-y": `${(Math.sin(angle) * QUICK_RADIUS).toFixed(3)}px`,
            "--dial-opacity": presentation.opacity.toFixed(3),
            "--dial-scale": presentation.scale.toFixed(3),
          } as CSSProperties;
          return <button
            key={item.id}
            type="button"
            data-quick-action={item.id}
            data-visible={presentation.visible ? "true" : "false"}
            aria-hidden={!open || !presentation.visible}
            tabIndex={open && presentation.visible ? 0 : -1}
            style={style}
            onClick={(event) => {
              if (suppressClickRef.current) {
                return;
              }
              setOpen(false);
              setSelectedAction(item.id);
            }}
          >
            <span className="quick-action-icon"><NavIcon name={item.icon} /></span>
            <span>{item.label}</span>
          </button>;
        })}
        <span className="quick-dial-hint" aria-hidden="true">돌려서 선택</span>
      </div>
      <button
        className="quick-dial-trigger"
        type="button"
        ref={triggerRef}
        aria-label={open ? "빠른 기록 닫기" : "빠른 기록 열기"}
        aria-expanded={open}
        aria-controls="quick-actions"
        onClick={() => setOpen((value) => !value)}
      >
        <NavIcon name="plus" />
      </button>
      {selectedAction ? (
        <QuickAddModal
          action={selectedAction}
          onClose={() => {
            setSelectedAction(null);
            triggerRef.current?.focus();
          }}
          onSaved={setSavedMessage}
        />
      ) : null}
      <p className="quick-save-status" role="status" aria-live="polite">{savedMessage}</p>
    </div>
  );
}

function NavIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, React.ReactNode> = {
    home: <><path d="M3 10.5 12 3l9 7.5" /><path d="M5.5 9.5V21h13V9.5M9 21v-7h6v7" /></>,
    chart: <><path d="M4 19V5" /><path d="M4 19h16" /><path d="m7 15 4-4 3 2 5-6" /></>,
    box: <><path d="m4 7 8-4 8 4-8 4-8-4Z" /><path d="M4 7v10l8 4 8-4V7M12 11v10" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    wallet: <><path d="M4 6.5h15a2 2 0 0 1 2 2v10H5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2h13" /><path d="M16 11h5v4h-5a2 2 0 0 1 0-4Z" /></>,
    card: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h3" /></>,
    upload: <><path d="M12 16V3m0 0L7 8m5-5 5 5" /><path d="M5 13v7h14v-7" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" /></>,
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.7 9a2.5 2.5 0 1 1 3.1 2.4c-.8.3-.8.9-.8 1.6M12 17h.01" /></>,
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
