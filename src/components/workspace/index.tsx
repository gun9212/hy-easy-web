"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@astryxdesign/core/AppShell";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ToastViewport, useToast } from "@astryxdesign/core/Toast";
import { AppTheme } from "@/components/app-theme";
import { useThemeMode } from "@/components/theme-mode-provider";
import { formatDate, isBlocking, type Application, type Filters, type Posting } from "@/lib/domain";
import { sanitizeFiltersForPostings } from "@/lib/filter-options";
import { isUnknownRecruitment } from "@/lib/posting-format";
import { filtersFromSearchParams } from "@/lib/posting-query";
import { textVersionOf, withFreshness } from "@/lib/posting-sync";
import { userMessage } from "@/lib/user-error";
import { searchOfFilters, shouldPushHistory, viewOfFilters } from "@/lib/workspace-history";
import { AppSideNav, AppTopNav } from "./app-chrome";
import { CompareDock, type View } from "./chrome";
import { holdFocus, mainArea } from "./hold-focus";
import { markStart } from "./getting-started";
import { LayoutProvider } from "./layout-context";
import { PostingsView } from "./postings-view";
import { DialogFailed, PanelFailed, recoverable } from "./recoverable-panel";
import { useMajor } from "./use-major";
import { useBodySearch } from "./use-body-search";
import { saveHideClosed, useHideClosed } from "./use-hide-closed";
import { usePostings } from "./use-postings";
import { usePersonal, type Mode } from "./use-personal";
import { useSessionWatch } from "./use-session-watch";
import type { Major } from "@/lib/majors";

// Panels that are not on screen at first load are split out of the list page's initial bundle. The detail and
// comparison chunks are fetched once the browser is idle so the first open does not wait on the network.
const loadDetail = () => import("./posting-detail");
const loadComparison = () => import("./comparison");
const PostingDetail = recoverable(
  dynamic(() => import("./posting-detail").then(mod => mod.PostingDetail)),
  () => loadDetail().then(mod => mod.PostingDetail),
  ({ close }, retry) => <DialogFailed retry={retry} close={close} />,
);
const Comparison = recoverable(
  dynamic(() => import("./comparison").then(mod => mod.Comparison)),
  () => loadComparison().then(mod => mod.Comparison),
  ({ close }, retry) => <DialogFailed retry={retry} close={close} />,
);
const Planner = recoverable(
  dynamic(() => import("./planner").then(mod => mod.Planner), {
    loading: () => (
      <Text type="supporting" role="status">
        플래너를 불러오는 중…
      </Text>
    ),
  }),
  () => import("./planner").then(mod => mod.Planner),
  (_props, retry) => <PanelFailed retry={retry} />,
);
const FeedbackDialog = recoverable(
  dynamic(() => import("./feedback-dialog").then(mod => mod.FeedbackDialog)),
  () => import("./feedback-dialog").then(mod => mod.FeedbackDialog),
  ({ isOpen, close }, retry) => (isOpen ? <DialogFailed retry={retry} close={close} /> : null),
);

function usePreloadPanels(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const preload = () => void Promise.all([loadDetail(), loadComparison()]).catch(() => {});
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(preload, { timeout: 3_000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(preload, 1_500);
    return () => window.clearTimeout(id);
  }, [ready]);
}

type Props = {
  mode: Mode;
  /** The signed-in student's id in live mode, to notice when another tab changes accounts. */
  viewerId?: string | null;
  /** Demo: the sample postings. Live: null, and the browser loads them (see usePostings). */
  postings: Posting[] | null;
  initialFavorites: string[];
  initialApplications: Application[];
  initialFilters: Filters;
  initialNow: string;
  initialMajor: Major | null;
  userLabel: string;
  isAdmin: boolean;
  /** The server's guess from the request (a phone), so the first HTML already has the folded phone layout. */
  initialNarrow: boolean;
};

const MAX_COMPARE = 4;
const HYWEP_URL = "https://hywep.hanyang.ac.kr/";
const CLOCK_TICK_MS = 30_000;
const TOAST_MS = 4_200;
const GUIDE_URL = "https://intern.hanyang.ac.kr/boards/205/view";
const HEADINGS: Record<View, string> = { postings: "공고", saved: "관심 공고", planner: "지원 플래너" };

function useClock(mode: Mode, initialNow: string): Date {
  const [now, setNow] = useState(() => new Date(initialNow));
  useEffect(() => {
    if (mode === "demo") return;
    const id = setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, [mode]);
  return now;
}

/** Beside the title: when the collector last checked HY-WEP. The demo has its own notice above the title. */
function checkedLabel(lastChecked: string | undefined): string {
  return lastChecked ? `${formatDate(lastChecked, true)} 확인` : "첫 수집 대기";
}

function WorkspaceInner({
  mode,
  viewerId = null,
  postings: initialPostings,
  initialFavorites,
  initialApplications,
  initialFilters,
  initialNow,
  initialMajor,
  userLabel,
  isAdmin,
  initialNarrow,
}: Props) {
  const { mode: theme, setMode: onTheme } = useThemeMode();
  useSessionWatch(mode, viewerId);
  const now = useClock(mode, initialNow);
  const {
    postings: loaded,
    ready,
    lastCheckedAt,
    error: loadError,
    refresh,
    retry,
  } = usePostings(mode, initialPostings, viewerId);
  const postings = useMemo(() => withFreshness(loaded, lastCheckedAt, now), [loaded, lastCheckedAt, now]);
  usePreloadPanels(ready);
  const { personal, toggleFavorite, recordApplication, deleteApplication } = usePersonal(
    mode,
    { favoriteIds: initialFavorites, applications: initialApplications },
    viewerId,
  );
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const textVersion = useMemo(() => textVersionOf(loaded), [loaded]);
  const bodySearch = useBodySearch(mode, filters.q, textVersion, refresh);
  const [compared, setComparedState] = useState<string[]>([]);
  // The latest selection for event handlers, so they keep one identity and the updater stays free of side effects.
  const comparedRef = useRef<string[]>(compared);
  const setCompared = useCallback((next: string[]) => {
    comparedRef.current = next;
    setComparedState(next);
  }, []);
  const [compareOpen, setCompareOpen] = useState(false);
  /** Once opened the window stays mounted: it keeps what was being written. */
  const [feedback, setFeedback] = useState<"unused" | "open" | "closed">("unused");
  const [mobileMenu, setMobileMenu] = useState(false);
  const savingRef = useRef(false);
  const showToast = useToast();
  const { major, chooseMajor } = useMajor(mode, initialMajor, viewerId);
  const notify = useCallback(
    (body: string, type: "info" | "error" = "info") =>
      showToast({ body, type, isAutoHide: true, autoHideDuration: type === "error" ? 6_000 : TOAST_MS }),
    [showToast],
  );

  const changeMajor = useCallback(
    async (next: Major | null) => {
      try {
        await chooseMajor(next);
        if (!next) {
          setFilters(prev => {
            if (!prev.mine && !prev.others) return prev;
            const { page: _page, ...rest } = prev;
            void _page;
            return { ...rest, mine: "", others: "" };
          });
        }
      } catch (e) {
        notify(userMessage(e, "전공을 저장하지 못했습니다."), "error");
      }
    },
    [chooseMajor, notify],
  );
  const hideClosed = useHideClosed();
  const activeFilters = useMemo(() => {
    const active = ready && postings.length > 0 ? sanitizeFiltersForPostings(filters, postings) : filters;
    return hideClosed ? { ...active, closed: "hide" } : active;
  }, [ready, postings, filters, hideClosed]);
  // Keep ?open=<id> out of the list/side-nav filter object so opening or closing PostingDetail skips re-rendering
  // the entire postings list behind the modal. Keyed by content: the object changes only when a list filter does.
  const listFiltersKey = JSON.stringify({ ...activeFilters, open: undefined });
  const listFilters = useMemo(() => JSON.parse(listFiltersKey) as Filters, [listFiltersKey]);
  const view = viewOfFilters(listFilters);
  // The planner opens with the application rules, so any visit counts, not only one from the first-steps guide.
  useEffect(() => {
    if (view === "planner") markStart({ rules: true });
  }, [view]);
  const prevFiltersRef = useRef<Filters>(initialFilters);
  const poppingRef = useRef(false);
  // Whether the open detail added its own history entry, so closing it can go Back to the list instead of leaving
  // a second copy of the list behind it. A detail opened from a shared link has no such entry.
  const detailPushedRef = useRef(false);
  // The search text is not in the URL, so each view's last one is kept here for Back and Forward.
  const searchRef = useRef<Partial<Record<View, string>>>({});

  useEffect(() => {
    const onPop = () => {
      poppingRef.current = true;
      detailPushedRef.current = false;
      const next = filtersFromSearchParams(new URLSearchParams(window.location.search));
      const q = next.q || searchRef.current[viewOfFilters(next)];
      if (q) next.q = q;
      prevFiltersRef.current = next;
      setFilters(next);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    searchRef.current[viewOfFilters(activeFilters)] = activeFilters.q;
    if (poppingRef.current) {
      poppingRef.current = false;
      return;
    }
    const nextSearch = searchOfFilters(activeFilters);
    const prev = prevFiltersRef.current;
    prevFiltersRef.current = activeFilters;
    if (nextSearch !== window.location.search) {
      const nextUrl = `${window.location.pathname}${nextSearch}`;
      if (shouldPushHistory(prev, activeFilters)) {
        detailPushedRef.current = !prev.open && Boolean(activeFilters.open);
        window.history.pushState(null, "", nextUrl);
      } else {
        window.history.replaceState(null, "", nextUrl);
      }
    }
  }, [activeFilters]);

  const updateFilters = useCallback(({ closed, ...patch }: Filters) => {
    if (closed !== undefined) saveHideClosed(closed === "hide");
    setFilters(prev => {
      const { page: _page, ...rest } = prev;
      void _page;
      return { ...rest, ...patch };
    });
  }, []);
  const openDetail = useCallback((id: string) => {
    startTransition(() => {
      setFilters(prev => ({ ...prev, open: id }));
    });
  }, []);
  const closeDetail = useCallback(() => {
    if (detailPushedRef.current) {
      detailPushedRef.current = false;
      window.history.back();
      return;
    }
    setFilters(prev => {
      const { open: _open, ...rest } = prev;
      void _open;
      return rest;
    });
  }, []);
  /** Back to the plain list. What the browser remembers (hiding closed postings) stays. */
  const clearFilters = useCallback(() => {
    setFilters({});
    setMobileMenu(false);
  }, []);
  /** Every posting there is, closed ones too. */
  const resetFilters = useCallback(() => {
    saveHideClosed(false);
    clearFilters();
  }, [clearFilters]);
  const navigate = useCallback((next: View, postingId?: string) => {
    // A side-nav tab starts a fresh view so filters from the previous tab never hide saved postings.
    const saved = next === "saved" ? "true" : next === "planner" ? "planner" : "";
    setMobileMenu(false);
    startTransition(() => {
      setFilters(prev => {
        const base: Filters = {};
        if (saved) base.saved = saved;
        if (next === "planner" && postingId) base.posting = postingId;
        if (prev.sort) base.sort = prev.sort;
        return base;
      });
    });
  }, []);
  const favorite = useCallback(
    async (id: string) => {
      if (savingRef.current) return;
      savingRef.current = true;
      try {
        await toggleFavorite(id);
      } catch (e) {
        notify(userMessage(e, "저장하지 못했습니다."), "error");
      } finally {
        savingRef.current = false;
      }
    },
    [toggleFavorite, notify],
  );
  async function record(postingId: string, status: Parameters<typeof recordApplication>[1], confirmed: boolean) {
    await recordApplication(postingId, status, confirmed);
    notify("지원 상태를 기록했어요.");
  }
  async function remove(postingId: string) {
    await deleteApplication(postingId);
    notify("지원 기록을 삭제했어요.");
  }
  const compare = useCallback(
    (id: string) => {
      const prev = comparedRef.current;
      if (prev.includes(id)) setCompared(prev.filter(v => v !== id));
      else if (prev.length < MAX_COMPARE) setCompared([...prev, id]);
      else notify(`공고는 최대 ${MAX_COMPARE}개까지 비교할 수 있어요.`);
    },
    [notify, setCompared],
  );
  const handleOpenPosting = useCallback((p: Posting) => openDetail(p.id), [openDetail]);
  const handleFeedbackFromSideNav = useCallback(() => {
    setFeedback("open");
    setMobileMenu(false);
  }, []);
  const retryLoading = () => {
    const returnFocus = holdFocus();
    retry();
    returnFocus(mainArea);
  };
  const handleOpenPlanner = useCallback(() => navigate("planner"), [navigate]);
  const handleResetCompare = useCallback(() => setCompared([]), [setCompared]);
  const handleOpenCompareDock = useCallback(() => startTransition(() => setCompareOpen(true)), []);
  const mobileNav = useMemo(
    () => ({ isOpen: mobileMenu, onOpenChange: setMobileMenu, defaultIsMobile: initialNarrow }),
    [mobileMenu, initialNarrow],
  );

  const active = useMemo(() => personal.applications.find(a => isBlocking(a.status)), [personal.applications]);
  const stats = useMemo(
    () => ({
      unknown: postings.filter(p => isUnknownRecruitment(p, now)).length,
      activeCompany: postings.find(p => p.id === active?.postingId)?.company ?? null,
      activeStatus: active?.status ?? null,
      hasActive: Boolean(active),
    }),
    [postings, now, active],
  );
  const lastChecked =
    lastCheckedAt ??
    postings
      .map(p => p.lastCheckedAt)
      .sort()
      .at(-1);
  const selected = compared.map(id => postings.find(p => p.id === id)).filter((p): p is Posting => Boolean(p));
  const detail = activeFilters.open ? (postings.find(p => p.id === activeFilters.open) ?? null) : null;

  return (
    <AppShell
      topNav={<AppTopNav mode={mode} userLabel={userLabel} theme={theme} onTheme={onTheme} onHome={clearFilters} />}
      sideNav={
        <AppSideNav
          view={view}
          favoriteCount={personal.favoriteIds.length}
          hasActive={stats.hasActive}
          isAdmin={isAdmin}
          navigate={navigate}
          onFeedback={handleFeedbackFromSideNav}
        />
      }
      mobileNav={mobileNav}
      contentPadding={5}
    >
      <VStack gap={4} className={selected.length ? "has-compare-dock" : undefined}>
        {mode === "demo" && (
          <p className="demo-note">
            <span>데모 · 가상 기업과 공고, 일정 기준 2026.11.10 13:00</span>
            <Link href="/login">로그인 안내</Link>
          </p>
        )}
        <HStack gap={2} align="center" justify="between">
          <div className="page-title">
            <Heading level={1}>{HEADINGS[view]}</Heading>
            {view !== "planner" && mode === "live" && (lastChecked || (ready && !loadError)) && (
              <Text type="supporting">{checkedLabel(lastChecked)}</Text>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            label="HY-WEP"
            endContent={<ArrowUpRight size={16} aria-hidden="true" />}
            href={HYWEP_URL}
            target="_blank"
            rel="noreferrer"
          />
        </HStack>
        {loadError && (
          <Banner
            status="error"
            title={loadError}
            description={postings.length ? "저장해 둔 목록을 보여드려요." : undefined}
            endContent={<Button variant="secondary" size="sm" label="다시 시도" onClick={retryLoading} />}
            collapsible={false}
          />
        )}
        {!ready ? (
          <Text type="supporting" role="status">
            공고를 불러오는 중…
          </Text>
        ) : view === "planner" ? (
          <Planner
            postings={postings}
            applications={personal.applications}
            record={record}
            remove={remove}
            now={now}
            initialPostingId={listFilters.posting ?? null}
            onOpen={handleOpenPosting}
          />
        ) : loadError && !postings.length ? null : (
          // Without a list, the filters would only say that nothing matches them.
          <PostingsView
            postings={postings}
            bodySearch={bodySearch}
            filters={listFilters}
            major={major}
            onMajor={changeMajor}
            updateFilters={updateFilters}
            clearFilters={clearFilters}
            resetFilters={resetFilters}
            favoriteIds={personal.favoriteIds}
            applications={personal.applications}
            compared={compared}
            now={now}
            stats={stats}
            onCompare={compare}
            onResetCompare={handleResetCompare}
            onOpen={handleOpenPosting}
            onFavorite={favorite}
            onPlanner={handleOpenPlanner}
          />
        )}
        <HStack gap={3} wrap="wrap" align="center">
          <Text type="supporting">한양대학교 비공식 서비스</Text>
          {mode === "live" && <Text type="supporting">평일 09–18시 10분 간격 수집</Text>}
          <Button
            variant="ghost"
            size="sm"
            label="현장실습 지원 안내"
            href={GUIDE_URL}
            target="_blank"
            rel="noreferrer"
          />
          <Button variant="ghost" size="sm" label="개인정보처리방침" href="/privacy" as={Link} />
        </HStack>
      </VStack>
      <CompareDock selected={selected} onRemove={compare} onReset={handleResetCompare} onOpen={handleOpenCompareDock} />
      {detail && (
        <PostingDetail
          posting={detail}
          major={major}
          applications={personal.applications}
          now={now}
          saved={personal.favoriteIds.includes(detail.id)}
          onFavorite={() => favorite(detail.id)}
          close={closeDetail}
          onPlan={() => {
            detailPushedRef.current = false;
            navigate("planner", detail.id);
          }}
        />
      )}
      {compareOpen && (
        <Comparison
          postings={selected}
          close={() => setCompareOpen(false)}
          applications={personal.applications}
          now={now}
        />
      )}
      {feedback !== "unused" && (
        <FeedbackDialog
          key={viewerId}
          isOpen={feedback === "open"}
          mode={mode}
          close={() => setFeedback("closed")}
          onSent={() => notify("피드백을 보냈어요. 고마워요.")}
          onFailedUnseen={() => notify("피드백을 보내지 못했어요. 창을 다시 열면 쓰던 글이 남아 있어요.", "error")}
        />
      )}
    </AppShell>
  );
}

export function Workspace(props: Props) {
  return (
    <AppTheme>
      <ToastViewport position="topEnd" maxVisible={3}>
        <LayoutProvider initialNarrow={props.initialNarrow}>
          <WorkspaceInner {...props} />
        </LayoutProvider>
      </ToastViewport>
    </AppTheme>
  );
}
