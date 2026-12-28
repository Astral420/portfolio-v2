import type { LucideIcon } from "lucide-react";

export function SectionLabel({
  icon: Icon,
  children,
  className = "",
}: {
  icon: LucideIcon;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span className={`section-label ${className}`}>
      <Icon strokeWidth={2.4} aria-hidden="true" />
      {children}
    </span>
  );
}

export function SubLabel({
  icon: Icon,
  children,
}: {
  icon: LucideIcon;
  children: React.ReactNode;
}) {
  return (
    <span className="sub-label">
      <Icon strokeWidth={2.4} aria-hidden="true" />
      {children}
    </span>
  );
}
