/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@electric-sql/pglite"],
  async rewrites() {
    return {
      // Serve the SPA at `/` from public/index.html (required by Cursor Apps publish).
      // Do NOT rewrite /api/* or unknown paths onto index.html (that steals the API).
      beforeFiles: [{ source: "/", destination: "/index.html" }],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
