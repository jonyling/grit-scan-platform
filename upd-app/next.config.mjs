/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Do not rewrite unknown paths to HTML — that steals /api on some hosts.
};

export default nextConfig;
