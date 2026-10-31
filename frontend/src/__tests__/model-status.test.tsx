import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelInfo } from "@/lib/types";

const state: { llm: ModelInfo | null; role: "admin" | "user" } = { llm: null, role: "admin" };
vi.mock("@/providers/workspace-provider", () => ({ useWorkspace: () => ({ status: state.llm ? { llm: state.llm } : null }) }));
vi.mock("@/providers/session-provider", () => ({ useSession: () => ({ user: { role: state.role } }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

import { backendLabel, modelLabel, ModelBanner, ModelSummary } from "@/components/shared/model-status";

const model = (over: Partial<ModelInfo> = {}): ModelInfo => ({
  available: true, backend: "local", model: "Qwen3-VL-8B-Instruct", state: "ready", detail: "Loaded in GPU memory.", vision: true,
  quantization: "4bit", device: "cuda", progress: null, error: null, ...over,
});

describe("model status", () => {
  beforeEach(() => { state.llm = model(); state.role = "admin"; });

  it("labels the model and backend from real fields", () => {
    expect(modelLabel(model())).toBe("Qwen3-VL-8B-Instruct · 4-bit");
    expect(modelLabel(model({ backend: "ollama", model: "qwen3-vl:8b", quantization: "Q4_K_M" }))).toBe("qwen3-vl:8b"); // Ollama's quant isn't a bit-width label
    expect(modelLabel(model({ model: null, quantization: null }))).toBe("No model");
    expect([backendLabel("local"), backendLabel("ollama")]).toEqual(["Local", "Ollama"]);
  });

  it("summarises the real model state, capabilities and download progress", () => {
    render(<ModelSummary m={model({ state: "downloading", progress: 0.27, available: false })} />);
    expect(screen.getByText(/Downloading 27%/)).toBeInTheDocument();
    expect(screen.getByText("Qwen3-VL-8B-Instruct")).toBeInTheDocument();
    expect(screen.getByText("Local")).toBeInTheDocument();
    expect(screen.getByText("4-bit NF4")).toBeInTheDocument();
    expect(screen.getByText("Reads page images and charts")).toBeInTheDocument();
  });

  it("reports an Ollama model as Ollama-managed and flags a text-only model", () => {
    render(<ModelSummary m={model({ backend: "ollama", model: "qwen3-vl:8b", quantization: "Q4_K_M", device: null, vision: false, state: "idle", detail: "Installed; Ollama loads it on first use." })} />);
    expect(screen.getByText("Ollama")).toBeInTheDocument();
    expect(screen.getByText("Managed by Ollama")).toBeInTheDocument();
    expect(screen.getByText("Q4_K_M")).toBeInTheDocument();
    expect(screen.getByText("Text only")).toBeInTheDocument();
  });

  it.each([["ready"], ["idle"]] as const)("shows no banner while the model is %s", (s) => {
    state.llm = model({ state: s });
    const { container } = render(<ModelBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it("explains an unreachable Ollama and links admins to the model settings", () => {
    state.llm = model({ backend: "ollama", state: "unreachable", available: false, detail: "Cannot connect to Ollama at http://localhost:11434. Is it running?" });
    render(<ModelBanner />);
    expect(screen.getByRole("status")).toHaveTextContent("Cannot connect to Ollama at http://localhost:11434");
    expect(screen.getByRole("status")).toHaveTextContent("basic extractive mode");
    expect(screen.getByRole("link", { name: "Model settings" })).toHaveAttribute("href", "/settings#model");
  });

  it("does not send ordinary users to admin-only settings, and shows download progress", () => {
    state.role = "user";
    state.llm = model({ state: "downloading", progress: 0.5, available: false, detail: "Downloading the model weights (50%)…" });
    render(<ModelBanner />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("progressbar", { name: "Model download progress" })).toBeInTheDocument();
  });

  it("does not claim extractive mode while the model is merely loading", () => {
    state.llm = model({ state: "loading", available: false, detail: "Loading into GPU memory…" });
    render(<ModelBanner />);
    expect(screen.getByRole("status")).not.toHaveTextContent("extractive");
  });
});
