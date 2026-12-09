/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/": ["./shell/index.html"],
  },
};

export default nextConfig;
