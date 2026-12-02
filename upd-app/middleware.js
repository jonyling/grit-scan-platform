import { NextResponse } from "next/server";

/**
 * Re-attach the incoming request headers, including Cursor's identity
 * headers, onto the downstream request. Next drops headers that are not
 * listed in x-middleware-override-headers; copying the full set keeps
 * x-cursor-identity / x-cursor-identity-v2 visible to the API route.
 */
export function middleware(request) {
  const headers = new Headers(request.headers);
  return NextResponse.next({
    request: { headers },
  });
}

export const config = {
  matcher: ["/", "/api/:path*"],
};
