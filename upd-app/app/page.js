/**
 * Backup root page if a host ignores the `/` → `/index.html` rewrite.
 * Renders nothing interactive; the real shell is public/index.html.
 * Explicit app/api/* routes always win over this for /api/*.
 */
export default function Home() {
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
      <p>Unique Perspective</p>
      <p>
        <a href="/index.html" style={{ color: "#d4a84b" }}>
          Open workbench
        </a>
      </p>
    </main>
  );
}
