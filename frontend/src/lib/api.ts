let csrfToken = "";
let onUnauthorized: (() => void) | null = null;
export const setCsrf = (t?: string) => { csrfToken = t || ""; };
export const setUnauthorizedHandler = (fn: (() => void) | null) => { onUnauthorized = fn; };

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

const detail = (body: { detail?: unknown } | null, fallback: string): string => {
  const d = body?.detail;
  if (Array.isArray(d)) return d.map((x: { msg?: string }) => x.msg).join("; ") || fallback; // validation errors arrive as a list
  return typeof d === "string" && d ? d : fallback;
};

export async function api<T = unknown>(path: string, opts: RequestInit = {}): Promise<T> {
  const method = (opts.method || "GET").toUpperCase();
  const headers: Record<string, string> = { ...(opts.headers as Record<string, string> | undefined) };
  if (method !== "GET" && method !== "HEAD") { headers["X-CSRF-Token"] = csrfToken; headers["X-Requested-With"] = "docmind"; }
  let r: Response;
  try {
    r = await fetch("/api" + path, { ...opts, headers, credentials: "same-origin" });
  } catch {
    throw new ApiError("Cannot reach the DocMind server.", 0);
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    // only a dead session sends the user back to sign-in; a wrong password is also a 401 and must not
    if (r.status === 401 && body.detail === "Not signed in") onUnauthorized?.();
    throw new ApiError(detail(body, r.statusText), r.status);
  }
  return body as T;
}

const json = (method: string) => <T = unknown>(path: string, body?: unknown) =>
  api<T>(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
export const post = json("POST");
export const put = json("PUT");
export const del = <T = unknown>(path: string) => api<T>(path, { method: "DELETE" });

/** POSTs and returns the response as a file (redacted PDF etc.). */
export async function postBlob(path: string, body: unknown): Promise<{ blob: Blob; headers: Headers }> {
  const r = await fetch("/api" + path, {
    method: "POST", credentials: "same-origin", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken, "X-Requested-With": "docmind" },
  });
  if (!r.ok) throw new ApiError(detail(await r.json().catch(() => null), r.statusText), r.status);
  return { blob: await r.blob(), headers: r.headers };
}

/** Uploads the file as the raw request body (filename in a header) with real progress: fraction and bytes sent. */
export const uploadFile = (file: File, onProgress: (fraction: number, loaded: number) => void) =>
  new Promise<unknown>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api/documents");
    x.setRequestHeader("X-CSRF-Token", csrfToken);
    x.setRequestHeader("X-Requested-With", "docmind");
    x.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    x.setRequestHeader("Content-Type", "application/octet-stream");
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total, e.loaded);
    x.onload = () => {
      let body: { detail?: unknown } = {};
      try { body = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (x.status === 401 && body.detail === "Not signed in") onUnauthorized?.();
      if (x.status >= 200 && x.status < 300) resolve(body);
      else reject(new ApiError(detail(body, x.statusText || "Upload failed"), x.status));
    };
    x.onerror = () => reject(new ApiError("Network error — is the backend running?", 0));
    x.send(file);
  });

export const ACCEPT = ".pdf,.png,.jpg,.jpeg,.bmp,.tif,.tiff,.webp,.xps,.epub";
