import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@yield-ai-lp/core"],
  serverExternalPackages: ["@orca-so/whirlpools-core", "@orca-so/whirlpools"],
  poweredByHeader: false,
};

export default config;
