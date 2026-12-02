import { dispatchApi } from "../../../server/dispatch.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/** Explicit canary route so /api/meta cannot fall through to static HTML. */
export async function GET(request) {
  return dispatchApi(request);
}
