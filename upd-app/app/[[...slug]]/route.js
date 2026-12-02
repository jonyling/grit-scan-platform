import { readFileSync, existsSync } from "fs";
import { join } from "path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Serve the Unique Perspective SPA for any non-API path.
 * Static assets under /public (app.js, styles.css) are still served by Next first.
 */
export async function GET() {
  const file = join(process.cwd(), "public", "index.html");
  if (!existsSync(file)) {
    return new Response("UPD SPA missing (public/index.html)", { status: 500 });
  }
  const html = readFileSync(file, "utf8");
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}
