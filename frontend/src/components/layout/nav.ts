import { ArrowLeftRight, BadgeCheck, BarChart3, Braces, CalendarClock, FolderOpen, LayoutDashboard, MessageSquareText, Search, Settings, ShieldCheck, Sparkles, type LucideIcon } from "lucide-react";

export interface NavItem { href: string; label: string; icon: LucideIcon; subtitle: string; group: "workspace" | "intelligence" | "tools" | "system" }

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, subtitle: "Your intelligent document workspace", group: "workspace" },
  { href: "/documents", label: "Documents", icon: FolderOpen, subtitle: "Manage, view and analyse your documents", group: "workspace" },
  { href: "/search", label: "Search", icon: Search, subtitle: "Find any passage across your whole library", group: "workspace" },
  { href: "/insights", label: "Insights", icon: Sparkles, subtitle: "AI analysis, key metrics and structure", group: "intelligence" },
  { href: "/ask", label: "Ask & Reason", icon: MessageSquareText, subtitle: "Get answers, insights, and explanations from your documents", group: "intelligence" },
  { href: "/visuals", label: "Visual Intelligence", icon: BarChart3, subtitle: "Charts, figures and images understood", group: "intelligence" },
  { href: "/extract", label: "Extract", icon: Braces, subtitle: "Validated JSON from invoices, receipts and forms", group: "tools" },
  { href: "/compare", label: "Compare", icon: ArrowLeftRight, subtitle: "Differences and comparison questions", group: "tools" },
  { href: "/verify", label: "Verify Claims", icon: BadgeCheck, subtitle: "Fact-check statements against your documents", group: "tools" },
  { href: "/timeline", label: "Timeline", icon: CalendarClock, subtitle: "Dated events across your documents, in order", group: "tools" },
  { href: "/privacy", label: "Privacy Scan", icon: ShieldCheck, subtitle: "Find and redact personal data", group: "tools" },
  { href: "/settings", label: "Settings", icon: Settings, subtitle: "Personalize your DocMind experience", group: "system" },
];
export const ACCOUNT_PAGE = { href: "/account", label: "Account", subtitle: "Password, two-factor and signed-in devices" };
export const GROUPS: Record<NavItem["group"], string> = { workspace: "Workspace", intelligence: "Intelligence", tools: "Tools", system: "" };
