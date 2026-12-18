/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/": ["./shell/index.html"],
    "/api/[...path]": ["./server/packs.json"],
  },
};

export default nextConfig;
