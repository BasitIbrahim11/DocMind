import { ArrowLeftRight, BadgeCheck, BarChart3, Braces, CalendarClock, FolderOpen, LayoutDashboard, MessageSquareText, Search, Settings, ShieldCheck, Sparkles, User, type LucideIcon } from "lucide-react";

export interface NavItem { href: string; label: string; icon: LucideIcon; subtitle: string; group: "workspace" | "intelligence" | "tools" }

/** The sidebar. Settings and Account are utilities (top bar / user menu), not destinations in this list. */
export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, subtitle: "Your intelligent document workspace", group: "workspace" },
  { href: "/documents", label: "Documents", icon: FolderOpen, subtitle: "Upload, manage and analyse your documents", group: "workspace" },
  { href: "/search", label: "Search", icon: Search, subtitle: "Find any passage across your whole library", group: "workspace" },
  { href: "/insights", label: "Insights", icon: Sparkles, subtitle: "AI analysis, key metrics and structure", group: "intelligence" },
  { href: "/ask", label: "Ask & Reason", icon: MessageSquareText, subtitle: "Answers, insights and explanations grounded in your documents", group: "intelligence" },
  { href: "/visuals", label: "Visual Intelligence", icon: BarChart3, subtitle: "Charts, figures and images understood", group: "intelligence" },
  { href: "/extract", label: "Extract", icon: Braces, subtitle: "Validated JSON from invoices, receipts and forms", group: "tools" },
  { href: "/compare", label: "Compare", icon: ArrowLeftRight, subtitle: "Differences and comparison questions", group: "tools" },
  { href: "/verify", label: "Verify Claims", icon: BadgeCheck, subtitle: "Fact-check statements against your documents", group: "tools" },
  { href: "/timeline", label: "Timeline", icon: CalendarClock, subtitle: "Dated events across your documents, in order", group: "tools" },
  { href: "/privacy", label: "Privacy Scan", icon: ShieldCheck, subtitle: "Find and redact personal data", group: "tools" },
];
export const UTILITY = {
  settings: { href: "/settings", label: "Settings", icon: Settings, subtitle: "Personalize DocMind and manage the AI model" },
  account: { href: "/account", label: "Account", icon: User, subtitle: "Password, two-factor and signed-in devices" },
};
export const GROUPS: Record<NavItem["group"], string> = { workspace: "Workspace", intelligence: "Intelligence", tools: "Tools" };
