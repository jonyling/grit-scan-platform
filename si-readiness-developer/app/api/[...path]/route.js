import { headers as nextHeaders } from "next/headers";
import { dispatchApi, jsonError } from "../../../server/dispatch.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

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

async function handle(request) {
  try {
    return await dispatchApi(await withCursorHeaders(request));
  } catch (err) {
    console.error("si-readiness api", err && err.name);
    return jsonError(err);
  }
}

export const GET = handle;
export const POST = handle;
