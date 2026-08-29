import { ExternalLink } from "lucide-react";
import { tr } from "../lib/app-language";

interface ServiceQuickLink {
  readonly label: string;
  readonly href: string;
}

// English-only labels per owner directive (Chinese UI removed)
const SERVICE_QUICK_LINKS: Record<string, ReadonlyArray<{ label: string; href: string }>> = {
  kimicode: [
    { label: "Website", href: "https://www.kimi.com?aff=inkos" },
  ],
  kimiCodingPlan: [
    { label: "Website", href: "https://www.kimi.com?aff=inkos" },
  ],
  kkaiapi: [
    { label: "Website", href: "https://kkaiapi.com/" },
    { label: "API docs", href: "https://kkaiapi.com/docs" },
    { label: "Models & pricing", href: "https://kkaiapi.com/models" },
  ],
  moonshot: [
    { label: "Developer platform", href: "https://platform.kimi.com?aff=inkos" },
  ],
  openrouter: [
    { label: "API Keys", href: "https://openrouter.ai/keys" },
    { label: "Models", href: "https://openrouter.ai/models" },
    { label: "Docs", href: "https://openrouter.ai/docs/api-reference/overview" },
  ],
};

export function getServiceQuickLinks(serviceId: string): ReadonlyArray<ServiceQuickLink> {
  return (SERVICE_QUICK_LINKS[serviceId] ?? []).map((link) => ({
    label: link.label,
    href: link.href,
  }));
}

export function ServiceQuickLinks({
  serviceId,
  variant = "detail",
  className = "",
}: {
  readonly serviceId: string;
  readonly variant?: "card" | "detail";
  readonly className?: string;
}) {
  const links = getServiceQuickLinks(serviceId);
  if (links.length === 0) return null;

  const compact = variant === "card";
  return (
    <div
      className={[
        "flex flex-wrap items-center gap-1.5 text-muted-foreground/70",
        compact ? "text-[11px]" : "text-xs",
        className,
      ].filter(Boolean).join(" ")}
    >
      {!compact && <span className="mr-0.5">Quick links</span>}
      {links.map((link) => (
        <a
          key={link.href}
          href={link.href}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
          className={[
            "inline-flex items-center gap-1 rounded-md border border-border/40 bg-card/50 font-medium text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground",
            compact ? "px-1.5 py-0.5" : "px-2 py-1",
          ].join(" ")}
        >
          {link.label}
          <ExternalLink size={compact ? 10 : 11} />
        </a>
      ))}
    </div>
  );
}
