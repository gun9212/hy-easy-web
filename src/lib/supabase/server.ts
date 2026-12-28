import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { DB_OPTIONS, supabaseFetch } from "./session";

export function isConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}
/** The demo page is not part of this repository. */
export function demoEnabled() {
  return false;
}
export async function serverClient() {
  if (!isConfigured()) throw new Error("Supabase 연결이 필요합니다.");
  const jar = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    db: DB_OPTIONS,
    global: { fetch: supabaseFetch() },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: values => {
        try {
          values.forEach(({ name, value, options }) => jar.set(name, value, options));
        } catch {
          /* Server component: proxy refreshes cookies. */
        }
      },
    },
  });
}
