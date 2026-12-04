import path from "node:path";
import { readFile } from "node:fs/promises";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const shellPath = path.join(process.cwd(), "shell", "index.html");

/**
 * Serve the workbench as a dynamic document, not a public CDN file.
 * A cached public/index.html skipped Cursor's sign-in gate, so later
 * /api calls arrived without x-cursor-identity and the workbench 401'd.
 */
export async function GET() {
  const html = await readFile(shellPath, "utf8");
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}
