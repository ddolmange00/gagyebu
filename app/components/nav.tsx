"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type IconName = "home" | "chart" | "box" | "plus" | "wallet" | "card" | "upload" | "settings" | "help";

const TABS: ReadonlyArray<{ href: string; label: string; icon: IconName; action?: boolean }> = [
  { href: "/", label: "홈", icon: "home" },
  { href: "/deals", label: "상품", icon: "box" },
  { href: "/deals/new", label: "매입", icon: "plus", action: true },
  { href: "/cash", label: "자금", icon: "wallet" },
  { href: "/settings", label: "설정", icon: "settings" },
];

const SIDE: ReadonlyArray<{ href: string; label: string; icon: IconName }> = [
  { href: "/", label: "대시보드", icon: "home" },
  { href: "/deals", label: "매입·판매", icon: "box" },
  { href: "/daangn", label: "판매 분석", icon: "chart" },
  { href: "/cash", label: "자금 내역", icon: "wallet" },
  { href: "/installments", label: "할부 관리", icon: "card" },
  { href: "/import", label: "자료 가져오기", icon: "upload" },
  { href: "/settings", label: "설정", icon: "settings" },
  { href: "/help", label: "사용 안내", icon: "help" },
];

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/deals/new") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SideNav() {
  const pathname = usePathname();
  return (
    <nav className="side-nav" aria-label="주요 메뉴">
      <p className="side-nav-label">업무</p>
      {SIDE.map((item) => (
        <Link key={item.href} href={item.href} className={isActive(pathname, item.href) ? "nav-on" : undefined}>
          <NavIcon name={item.icon} />
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}

export function TabBar() {
  const pathname = usePathname();
  return (
    <nav className="tab-bar" aria-label="하단 메뉴">
      {TABS.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={`${isActive(pathname, item.href) ? "nav-on" : ""} ${item.action ? "tab-action" : ""}`.trim()}
        >
          <span className="tab-icon"><NavIcon name={item.icon} /></span>
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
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
