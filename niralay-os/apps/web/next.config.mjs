/** @type {import('next').NextConfig} */
const isStaticExport =
  process.env.NIRALAY_LOCAL === "1" ||
  process.env.NIRALAY_DESKTOP === "1" ||
  process.env.NEXT_STATIC_EXPORT === "1" ||
  process.env.CF_PAGES === "1" ||
  process.env.CLOUDFLARE_BUILD === "1";

const nextConfig = {
  eslint: { ignoreDuringBuilds: true },
  ...(isStaticExport
    ? { output: "export", images: { unoptimized: true }, trailingSlash: true }
    : {}),
};

export default nextConfig;
