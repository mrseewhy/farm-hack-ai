import type { NextConfig } from "next";
import { securityHeaders } from "./lib/security-headers";

const nextConfig: NextConfig = {
  // Keep the development badge off the mobile photo picker.
  devIndicators: false,
  // Playwright and other local tools reach the dev server over loopback. This
  // option only affects development; production builds ignore it.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  images: {
    // Only our own artwork is resized. Crop photos are private and must not be
    // copied into the shared image cache.
    localPatterns: [{ pathname: "/brand/**" }, { pathname: "/images/**" }, { pathname: "/_next/static/**" }],
  },
  async headers() {
    // CSP, HSTS, framing, referrer, and permissions policy. See
    // lib/security-headers.ts for the policy and its documented trade-offs.
    return [
      {
        source: "/(.*)",
        headers: securityHeaders(process.env.NODE_ENV !== "production"),
      },
    ];
  },
  experimental: {
    serverActions: {
      // Crop photos are allowed up to 10MB in the upload UI and server action,
      // but Next limits server action request bodies to 1MB by default. Leave
      // headroom for multipart boundaries and field metadata.
      bodySizeLimit: "12mb",
    },
  },
};

export default nextConfig;
