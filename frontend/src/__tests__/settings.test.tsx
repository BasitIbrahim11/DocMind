import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = { role: "user" as "user" | "admin" };
const setPrefs = vi.fn(async () => {});
vi.mock("@/providers/session-provider", () => ({ useSession: () => ({ user: { id: 1, name: "A", email: "a@x.io", role: session.role } }) }));
vi.mock("@/providers/workspace-provider", () => ({
  useWorkspace: () => ({
    prefs: { landing: "dashboard", doc_view: "grid", language: "en", theme: "light", show_activity: true, remember_selection: true, ai_summaries: true, followups: true, visual_ai: true,
      auto_detect: true, citation_style: "inline", answer_length: "balanced", store_history: true, save_chat: true, previews: true, auto_delete_days: 0, accent: "indigo", density: "default",
      n_analysis: true, n_extraction: true, n_digest: true, n_security: true, n_product: true },
    setPrefs, refresh: vi.fn(), offline: false, dash: { storage: { used: 5242880, quota: 10485760 }, total: { pages: 12 } },
    docs: [{ id: "d1", name: "annual.pdf", size: 3145728, status: "ready" }],
    status: { llm: { available: true, backend: "local", model: "Qwen3-VL-8B-Instruct", state: "ready", detail: "Loaded in GPU memory.", vision: true, quantization: "4bit", device: "cuda", progress: null, error: null }, gpu: null },
  }),
}));
vi.mock("@/components/settings/model-panel", () => ({ ModelPanel: () => <div>MODEL-ADMIN-PANEL</div>, ProcessingPanel: () => <div>PROCESSING-PANEL</div> }));
vi.mock("@/components/settings/resource-panel", () => ({ ResourcePanel: () => <div>RESOURCE-PANEL</div> }));
vi.mock("@/components/settings/system-panel", () => ({ BackendPanel: () => <div>BACKEND-PANEL</div> }));
vi.mock("@/components/shared/confirm", () => ({ useConfirm: () => async () => true }));

import { Settings } from "@/components/settings/settings";

const tab = (name: string) => screen.getByRole("tab", { name });
// Radix tabs activate on mouse down
const open = (name: string) => { fireEvent.mouseDown(tab(name), { button: 0 }); };

describe("settings categories", () => {
  beforeEach(() => { session.role = "user"; setPrefs.mockClear(); window.location.hash = ""; });

  it("gives a regular user General, Appearance and AI Models — with no infrastructure controls", () => {
    render(<Settings />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["General", "Appearance", "AI Models", "Storage"]);
    expect(screen.getByText("Default answer length")).toBeInTheDocument();
    open("AI Models");
    expect(screen.getByText("Active model")).toBeInTheDocument();
    expect(screen.getByText("Qwen3-VL-8B-Instruct")).toBeInTheDocument();
    expect(screen.queryByText("MODEL-ADMIN-PANEL")).toBeNull();
    expect(screen.getByText("RESOURCE-PANEL")).toBeInTheDocument(); // live GPU / CPU / RAM readings are for everyone
    expect(screen.getByText(/done by an administrator/)).toBeInTheDocument();
  });

  it("keeps storage in Settings for everyone: usage against the quota and the largest documents", () => {
    render(<Settings />);
    open("Storage");
    expect(screen.getByText("5.0 MB of 10.0 MB")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Storage used" })).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByText("annual.pdf")).toBeInTheDocument();
  });

  it("adds the model controls and a System category for administrators", () => {
    session.role = "admin";
    render(<Settings />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["General", "Appearance", "AI Models", "Storage", "System"]);
    open("AI Models");
    expect(screen.getByText("MODEL-ADMIN-PANEL")).toBeInTheDocument();
    expect(screen.getByText("RESOURCE-PANEL")).toBeInTheDocument();
    open("System");
    expect(screen.getByText("BACKEND-PANEL")).toBeInTheDocument();
    expect(screen.getByText("PROCESSING-PANEL")).toBeInTheDocument();
  });

  it("saves the default answer length", () => {
    render(<Settings />);
    fireEvent.click(screen.getByRole("radio", { name: "Detailed" }));
    expect(setPrefs).toHaveBeenCalledWith({ answer_length: "detailed" });
  });

  it("follows a #storage link while Settings is already open", () => {
    render(<Settings />);
    window.location.hash = "#storage";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    return waitFor(() => expect(tab("Storage")).toHaveAttribute("data-state", "active"));
  });

  it("opens the AI Models category for the legacy #model link", () => {
    session.role = "admin";
    window.location.hash = "#model";
    render(<Settings />);
    expect(tab("AI Models")).toHaveAttribute("data-state", "active");
  });
});
