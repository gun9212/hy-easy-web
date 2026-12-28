import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { headers } from "next/headers";
import { Suspense } from "react";
import { preconnect } from "react-dom";
import { ClearPostingCache } from "@/components/clear-posting-cache";
import { GoogleSignIn } from "@/components/google-sign-in";
import { InAppNotice } from "@/components/in-app-notice";
import { LandingShell } from "@/components/landing-shell";
import { isPhoneRequest } from "@/lib/device";
import { hasSessionEnded } from "@/lib/ended-session";
import { detectInAppBrowser, externalOpenUrl } from "@/lib/in-app-browser";
import { openParam, withOpen } from "@/lib/shared-posting";
import { demoEnabled, isConfigured, serverClient } from "@/lib/supabase/server";
import "./login.css";

export const dynamic = "force-dynamic";
const errors: Record<string, string> = {
  school: "인증된 @hanyang.ac.kr Google 계정으로 다시 로그인해 주세요.",
  oauth: "로그인을 완료하지 못했습니다. 다시 시도해 주세요.",
  setup: "학교 계정 로그인은 Supabase 연결 후 사용할 수 있습니다.",
};

/** The message for ?error=, which can hold anything ("constructor" is a key of every object). */
function errorText(error: unknown): string | null {
  if (!error) return null;
  return typeof error === "string" && Object.hasOwn(errors, error) ? errors[error] : errors.oauth;
}

/** The in-app browser notice for this request, or null in a normal browser. */
async function inAppNotice(open: string | undefined) {
  const requestHeaders = await headers();
  const browser = detectInAppBrowser(requestHeaders.get("user-agent"));
  if (!browser) return null;
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "hy-easy.vercel.app";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  // The postings, not this page: the system browser may be signed in already, and sends anyone else back here.
  const pageUrl = `${protocol}://${host}${withOpen("/postings", open)}`;
  const openUrl = externalOpenUrl(browser, pageUrl);
  return (
    <InAppNotice
      appName={browser.name}
      platform={browser.platform}
      openUrl={openUrl}
      pageUrl={pageUrl}
      autoOpen={browser.kakao}
    />
  );
}

/**
 * A session can end without the sign-out button (an expired cookie, cleared cookies), so arriving here without one
 * clears what it left in the browser. Streamed in, so the page does not wait for the check.
 */
async function ClearEndedSession({ wasRefused }: { wasRefused: boolean }) {
  const isOver = !isConfigured() || (await hasSessionEnded(await serverClient(), wasRefused));
  return isOver ? <ClearPostingCache /> : null;
}

type SignInProps = { error: unknown; open: string | undefined; notice: React.ReactNode };

function SignIn({ error, open, notice }: SignInProps) {
  const message = errorText(error);
  return (
    <div className="landing-signin">
      <Suspense fallback={null}>
        <ClearEndedSession wasRefused={error === "school"} />
      </Suspense>
      {notice}
      {message && (
        <div className="form-error" role="alert">
          {message}
        </div>
      )}
      {open && <p className="landing-signin-note landing-signin-target">로그인하면 보려던 공고를 바로 열어 드려요.</p>}
      {isConfigured() && process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ? (
        <GoogleSignIn clientId={process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID} open={open} />
      ) : isConfigured() ? (
        <a className="google-login" href={withOpen("/auth/login", open)}>
          <span className="google-g">G</span>한양대 Google 계정으로 계속
        </a>
      ) : (
        <div className="setup-message">
          <b>학교 로그인 연결 준비 중</b>
          <span>예시 공고로 화면을 먼저 살펴보세요.</span>
        </div>
      )}
      <p className="landing-signin-note">
        한양대 서울캠퍼스 현장실습 공고를 비교하는 비공식 서비스입니다. 지원은 HY-WEP에서 진행합니다.{" "}
        <Link href="/privacy">개인정보처리방침</Link>
      </p>
      {/* The link is the sign-in without the Google button script (/auth/login → /auth/google/callback). */}
      <p className="landing-signin-note">
        한양대 계정만 가능 · <a href={withOpen("/auth/login", open)}>다른 방법으로 로그인</a>
      </p>
      {demoEnabled() && (
        <Link className="demo-link" href="/demo">
          전체 데모 열기 <ArrowRight size={16} />
        </Link>
      )}
    </div>
  );
}

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (isConfigured() && process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) {
    preconnect("https://accounts.google.com");
    preconnect("https://fonts.gstatic.com", { crossOrigin: "anonymous" });
  }
  const { error, open: openRaw } = await searchParams;
  const open = openParam(openRaw);
  const [notice, initialNarrow] = await Promise.all([inAppNotice(open), isPhoneRequest()]);
  return (
    <LandingShell
      initialNarrow={initialNarrow}
      demoEnabled={demoEnabled()}
      signIn={<SignIn error={error} open={open} notice={notice} />}
    />
  );
}
