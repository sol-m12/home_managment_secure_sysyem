import type { NextConfig } from "next";
import path from "path";
import { fileURLToPath } from "url";

const configDir =
  typeof __dirname !== "undefined"
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

const projectRoot = path.resolve(configDir);

const nextConfig: NextConfig = {
  turbopack: {
    root: projectRoot,
  },
};

export default nextConfig;
