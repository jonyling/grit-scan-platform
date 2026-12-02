/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Serve the SPA shell without a catch-all Route Handler that can steal /api/*.
  async rewrites() {
    return {
      afterFiles: [
        // Exact home only; public/app.js and public/styles.css stay as static files.
        { source: "/", destination: "/index.html" },
      ],
    };
  },
};

export default nextConfig;
