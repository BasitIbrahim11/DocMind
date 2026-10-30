import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, post, setCsrf, setUnauthorizedHandler } from "@/lib/api";

const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

describe("api client", () => {
  const fetchMock = vi.fn();
  beforeEach(() => { vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset(); setCsrf("tok123"); setUnauthorizedHandler(null); });
  afterEach(() => vi.unstubAllGlobals());

  it("sends the CSRF token only on state-changing requests", async () => {
    fetchMock.mockImplementation(() => reply(200, { ok: true }));
    await api("/documents");
    await post("/ask", { question: "q" });
    const [get, mutate] = fetchMock.mock.calls;
    expect(get[0]).toBe("/api/documents");
    expect(get[1].headers["X-CSRF-Token"]).toBeUndefined();
    expect(mutate[1].headers).toMatchObject({ "X-CSRF-Token": "tok123", "X-Requested-With": "docmind", "Content-Type": "application/json" });
    expect(mutate[1].body).toBe('{"question":"q"}');
  });
  it("turns error bodies into ApiError messages, including validation lists", async () => {
    fetchMock.mockImplementationOnce(() => reply(400, { detail: "Unsupported file type .exe" }));
    await expect(api("/x")).rejects.toMatchObject({ message: "Unsupported file type .exe", status: 400 });
    fetchMock.mockImplementationOnce(() => reply(422, { detail: [{ msg: "too short" }, { msg: "required" }] }));
    await expect(api("/x")).rejects.toThrow("too short; required");
  });
  it("signs the user out only when the session is dead, not on a wrong password", async () => {
    const out = vi.fn();
    setUnauthorizedHandler(out);
    fetchMock.mockImplementationOnce(() => reply(401, { detail: "Invalid credentials" }));
    await expect(api("/auth/login")).rejects.toBeInstanceOf(ApiError);
    expect(out).not.toHaveBeenCalled();
    fetchMock.mockImplementationOnce(() => reply(401, { detail: "Not signed in" }));
    await expect(api("/documents")).rejects.toBeInstanceOf(ApiError);
    expect(out).toHaveBeenCalledOnce();
  });
  it("reports an unreachable server clearly", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(api("/status")).rejects.toMatchObject({ message: "Cannot reach the DocMind server.", status: 0 });
  });
});
