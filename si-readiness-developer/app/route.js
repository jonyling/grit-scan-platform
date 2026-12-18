import path from "node:path";
import { readFile } from "node:fs/promises";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const shellPath = path.join(process.cwd(), "shell", "index.html");

/**
 * Serve the practice page as a dynamic document, not a public file.
 * A cached public HTML file can skip the hosting sign-in gate, so later
 * /api calls arrive without a viewer and the coach route refuses them.
 */
export async function GET() {
  const html = await readFile(shellPath, "utf8");
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
