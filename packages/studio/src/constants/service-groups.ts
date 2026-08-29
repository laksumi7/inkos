import type { EndpointGroup } from "../store/service/types";
import { tr } from "../lib/app-language";

export const GROUP_ORDER: ReadonlyArray<EndpointGroup> = [
  "aggregator",
  "overseas",
  "china",
  "local",
  "codingPlan",
] as const;

// Labels are now English-only; Chinese removed per owner directive.
const GROUP_LABELS: Record<EndpointGroup, { en: string }> = {
  overseas: { en: "International providers" },
  china: { en: "China providers" },
  aggregator: { en: "Aggregator APIs" },
  local: { en: "Local / Subscription" },
  codingPlan: { en: "CodingPlan" },
};

const GROUP_DESCRIPTIONS: Partial<Record<EndpointGroup, { en: string }>> = {
  aggregator: {
    en: "Aggregates mainstream models from multiple vendors — access many models with one API key.",
  },
};

const GROUP_SHORT_LABELS: Record<EndpointGroup, { en: string }> = {
  overseas: { en: "Intl" },
  china: { en: "China" },
  aggregator: { en: "Aggregator" },
  local: { en: "Local" },
  codingPlan: { en: "CodingPlan" },
};

export function getGroupLabel(group: EndpointGroup): string {
  const label = GROUP_LABELS[group];
  return label.en;
}

export function getGroupDescription(group: EndpointGroup): string | null {
  const desc = GROUP_DESCRIPTIONS[group];
  return desc ? desc.en : null;
}

export function getGroupShortLabel(group: EndpointGroup): string {
  const label = GROUP_SHORT_LABELS[group];
  return label.en;
}
