import Link from "next/link";

export function BrandLockup({
  size = "md",
  href,
}: {
  size?: "sm" | "md" | "lg";
  href?: string;
}) {
  const inner = (
    <span className={`brand-lockup brand-${size}`}>
      <img className="brand-mark" src="/moni-p-mark.png" alt="" width={size === "lg" ? 56 : 36} height={size === "lg" ? 56 : 36} />
      <span className="wordmark" aria-label="모니 P">
        <span className="word-moni">모니</span>
        <span className="word-p">P</span>
      </span>
    </span>
  );
  if (href) {
    return (
      <Link href={href} className="brand">
        {inner}
      </Link>
    );
  }
  return inner;
}
