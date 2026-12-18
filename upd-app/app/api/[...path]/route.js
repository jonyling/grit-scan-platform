import { headers as nextHeaders } from "next/headers";
import { dispatchApi } from "../../../server/dispatch.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

/**
 * Next's request object sometimes omits gate headers that headers() still has.
 * Copy any x-cursor-* header onto the request before identity verification.
 */
async function withCursorHeaders(request) {
  const incoming = await nextHeaders();
  const merged = new Headers(request.headers);
  let added = false;
  for (const [name, value] of incoming.entries()) {
    if (!name.toLowerCase().startsWith("x-cursor-")) continue;
    if (!merged.get(name) && value) {
      merged.set(name, value);
      added = true;
    }
  }
  if (!added) return request;
  return new Request(request, { headers: merged });
}

/** Single consolidated API Lambda so in-memory / /tmp workspace state is never split across routes. */
async function handle(request) {
  return dispatchApi(await withCursorHeaders(request));
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
