import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const read = vi.fn();
const reply = { fail: false }; // vitest tracks a mock's returned promise itself, which reports a rejection as unhandled; failures go through a plain function
vi.mock("@/lib/api", () => ({ api: (...a: unknown[]) => (reply.fail ? Promise.reject(new Error("offline")) : read(...a)) }));

import { ResourcePanel } from "@/components/settings/resource-panel";

const model = { available: true, backend: "ollama", model: "qwen3-vl:8b", state: "ready", detail: "Loaded in GPU memory.", vision: true, quantization: null, device: null, progress: null, error: null, vram_mb: 6144 };
const base = { time: 1, cpu: { percent: 37.4, cores: 16 }, ram: { used_mb: 20480, total_mb: 65536 }, model };

describe("live resource panel", () => {
  beforeEach(() => { read.mockReset(); reply.fail = false; });

  it("shows the measured GPU, VRAM, temperature, CPU, RAM and the active model", async () => {
    read.mockResolvedValue({ ...base, gpu: { available: true, name: "RTX 4070", driver: "550.1", total_mb: 12288, used_mb: 6144, utilization: 77, temperature_c: 57 } });
    render(<ResourcePanel />);
    await waitFor(() => expect(screen.getByText("RTX 4070 · driver 550.1")).toBeInTheDocument());
    expect(read).toHaveBeenCalledWith("/resources");
    expect(screen.getByRole("meter", { name: "GPU utilization" })).toHaveAttribute("aria-valuenow", "77");
    expect(screen.getByText("57")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "GPU memory (VRAM)" })).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByText("/ 12.0 GB")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "CPU utilization" })).toHaveAttribute("aria-valuenow", "37");
    expect(screen.getByText("/ 64.0 GB")).toBeInTheDocument();
    expect(screen.getByText("qwen3-vl:8b")).toBeInTheDocument();
    expect(screen.getByText("Ollama")).toBeInTheDocument();
    expect(screen.getByText("Available")).toBeInTheDocument();
  });

  it("says Unavailable — and shows no number — for a reading the machine cannot give", async () => {
    read.mockResolvedValue({ ...base, gpu: { available: false, reason: "No NVIDIA GPU or driver was found (NVML is unavailable)." }, ram: null });
    render(<ResourcePanel />);
    await waitFor(() => expect(screen.getAllByText("Unavailable").length).toBe(4)); // utilization, VRAM, temperature, RAM
    expect(screen.getAllByText(/NVML is unavailable/).length).toBe(3);
    expect(screen.queryByRole("meter", { name: "GPU utilization" })).toBeNull();
    expect(screen.getByRole("meter", { name: "CPU utilization" })).toBeInTheDocument();
  });

  it("flags a stalled connection instead of freezing on old numbers", async () => {
    reply.fail = true;
    render(<ResourcePanel />);
    await waitFor(() => expect(screen.getByText("Not updating")).toBeInTheDocument());
  });
});
