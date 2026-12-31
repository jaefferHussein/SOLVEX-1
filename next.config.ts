import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["@react-pdf/renderer", "postgres", "nodemailer"],
  outputFileTracingIncludes: { "/**": ["./assets/fonts/*.ttf", "./supabase/migrations/*.sql"] },
  poweredByHeader: false,
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "same-origin" },
    ],
  }],
};
export default config;
