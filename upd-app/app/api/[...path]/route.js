import { dispatchApi } from "../../../server/dispatch.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

/** Single consolidated API Lambda so in-memory / /tmp workspace state is never split across routes. */
async function handle(request) {
  return dispatchApi(request);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
