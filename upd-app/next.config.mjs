/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep Node server modules (identity JWKS, workspace files) out of the edge bundle.
  serverExternalPackages: [],
  // The SPA lives in public/; API is App Router route handlers (Cursor Apps host).
  poweredByHeader: false,
};

export default nextConfig;
