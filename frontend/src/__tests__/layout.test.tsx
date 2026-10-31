import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GROUPS, NAV, UTILITY } from "@/components/layout/nav";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/dashboard" }));
vi.mock("next/link", async () => {
  const React = await import("react");
  const Link = React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(({ children, ...p }, ref) => <a ref={ref} {...p}>{children}</a>);
  Link.displayName = "Link";
  return { default: Link };
});
vi.mock("@/providers/session-provider", () => ({ useSession: () => ({ user: { id: 1, name: "Basit Ibrahim", email: "b@x.io", role: "admin" }, signOut: vi.fn() }) }));
vi.mock("@/providers/workspace-provider", () => ({
  useWorkspace: () => ({
    busy: false, prefs: { theme: "light", visual_ai: true }, setPrefs: vi.fn(), dash: { events: [], storage: { used: 1024, quota: 2048 } }, offline: false,
    status: { llm: { model: "Qwen3-VL-8B-Instruct", backend: "local", state: "ready" }, gpu: { name: "RTX 4070", total_mb: 12288, used_mb: 8000, free_mb: 4288 } },
  }),
}));

import { TooltipProvider } from "@/components/ui/tooltip";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";

describe("navigation layout", () => {
  it("keeps Settings out of the sidebar's Tools group (and out of every group)", () => {
    expect(NAV.map((n) => n.href)).not.toContain("/settings");
    expect(Object.keys(GROUPS)).toEqual(["workspace", "intelligence", "tools"]);
    render(<Sidebar />);
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).queryByRole("link", { name: "Settings" })).toBeNull();
    expect(within(nav).getByRole("link", { name: "Compare" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Verify Claims" })).toBeInTheDocument();
  });

  it("shows no backend, model, GPU or storage details in the sidebar (they live in Settings)", () => {
    render(<Sidebar />);
    const nav = screen.getByRole("navigation", { name: "Main" });
    for (const t of [/backend/i, /gpu/i, /qwen/i, /ollama/i, /standing by|ready/i]) expect(within(nav).queryByText(t)).toBeNull();
    expect(within(nav).queryByText(/storage/i)).toBeNull(); // storage moved to Settings → Storage
  });

  it("places Settings in the top bar's utility cluster, after Theme and Notifications", () => {
    render(<TooltipProvider><Topbar onMenu={() => {}} onSearch={() => {}} /></TooltipProvider>);
    const bar = screen.getByRole("toolbar", { name: "Utilities" });
    const labels = within(bar).getAllByRole("button").map((b) => b.getAttribute("aria-label")).concat(within(bar).getAllByRole("link").map((l) => l.getAttribute("aria-label")));
    expect(labels).toEqual(expect.arrayContaining(["Toggle theme", "Settings"]));
    expect(within(bar).getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
    const order = Array.from(bar.querySelectorAll("button,a")).map((e) => e.getAttribute("aria-label") ?? "");
    const idx = (l: string) => order.findIndex((x) => x.startsWith(l));
    expect(idx("Toggle theme")).toBeLessThan(idx("Notifications"));
    expect(idx("Notifications")).toBeLessThan(idx("Settings"));
    expect(idx("Settings")).toBeLessThan(idx("Account menu"));
  });

  it("keeps Settings and Account reachable for the command palette", () => {
    expect(UTILITY.settings.href).toBe("/settings");
    expect(UTILITY.account.href).toBe("/account");
  });
});
