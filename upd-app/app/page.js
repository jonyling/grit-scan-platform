"use client";

import { useEffect } from "react";

/**
 * Home page only — must NOT be an optional catch-all.
 * A previous app/[[...slug]] route was matching /api/* on the published host
 * (HTML 200 for GET, 405 for POST). Keep /api exclusively on app/api/**.
 */
export default function Home() {
  useEffect(() => {
    const hash = window.location.hash || "";
    const path = window.location.pathname;
    if (path === "/" || path === "") {
      window.location.replace("/index.html" + hash);
    }
  }, []);

  return (
    <main
      style={{
        minHeight: "100vh",
        margin: 0,
        padding: "2rem",
        background: "#07111d",
        color: "#e8eef5",
        fontFamily: "DM Sans, system-ui, sans-serif",
      }}
    >
      Opening Unique Perspective…
    </main>
  );
}
