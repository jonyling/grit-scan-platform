"use client";

import { useEffect } from "react";

/**
 * Home only — never a catch-all. SPA lives at /workbench.html (not /index.html)
 * so static hosts cannot SPA-fallback unknown paths like /api/* onto HTML.
 */
export default function Home() {
  useEffect(() => {
    const hash = window.location.hash || "";
    window.location.replace("/workbench.html" + hash);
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
