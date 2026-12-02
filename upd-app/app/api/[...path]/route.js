import { dispatchApi } from "../../../server/dispatch.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/** Required catch-all — optional [[...path]] was unreliable on the published host. */
async function handle(request) {
  return dispatchApi(request);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
