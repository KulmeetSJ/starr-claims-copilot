import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: process.env.DOCKER_BUILD ? "standalone" : undefined, // slim image for docker compose / on-prem
  // keep the claim image PDFs/fonts out of the bundle; documents are fetched at runtime
  serverExternalPackages: ["@vercel/blob"],
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
