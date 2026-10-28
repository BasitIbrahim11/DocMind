/** @type {import('next').NextConfig} */
const backend = process.env.DOCMIND_BACKEND_URL || "http://127.0.0.1:8000";

// NOTE: rewrites are resolved at `next build`, so DOCMIND_BACKEND_URL must be set at build time
// (Docker: build arg; run.py: set before `npm run build` / `npm run dev`).
module.exports = {
  experimental: { proxyTimeout: 300000 }, // LLM-backed endpoints can take minutes
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "no-referrer" }, // reset links carry a token in the URL
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};
