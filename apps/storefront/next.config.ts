import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  transpilePackages: ["@tohfa-luxe/shared"],
};

export default nextConfig;
