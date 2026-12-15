import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // The phone reaches the app through `tailscale serve`, a proxy on the
      // Mac, so the Host header Next sees (127.0.0.1:3000) differs from the
      // page's origin (<mac>.<tailnet>.ts.net), and Next rejects server
      // actions on a mismatch unless the origin is allowed here. `**` matches
      // several name labels; `*` would match only one.
      allowedOrigins: ["**.ts.net"],
    },
  },
};

export default nextConfig;
