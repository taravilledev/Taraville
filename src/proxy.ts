import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseConfig } from "@/lib/supabase/config";
import { REQUEST_PATH_HEADER } from "@/lib/supabase/next-path";

export async function proxy(request: NextRequest) {
  const { url, key } = supabaseConfig();
  // requireStaff reads this to send an expired session back to the page it was on.
  request.headers.set(REQUEST_PATH_HEADER, `${request.nextUrl.pathname}${request.nextUrl.search}`);
  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values, headers) {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
      },
    },
  });
  await supabase.auth.getClaims();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = { matcher: ["/login", "/walkin/:path*", "/leads/:path*", "/sales/:path*", "/dashboard", "/summary/:path*", "/reports/:path*", "/account/:path*", "/stock/:path*", "/costs/:path*"] };
