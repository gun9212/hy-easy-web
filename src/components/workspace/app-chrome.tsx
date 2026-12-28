"use client";

// Page chrome on Astryx: the top bar and the side navigation (AppShell folds the side nav into a menu on phones).
import Link from "next/link";
import { memo } from "react";
import { LogOut } from "lucide-react";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SideNav, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { HStack } from "@astryxdesign/core/Stack";
import { TopNav, TopNavHeading } from "@astryxdesign/core/TopNav";
import type { View } from "./chrome";
import { sealStoredPostings } from "./posting-store";
import type { ThemeMode } from "@/lib/theme-mode";
import { ThemeToggle } from "./theme-toggle";
import { announceLogout } from "./use-session-watch";
import type { Mode } from "./use-personal";

function LogoutButton(): React.ReactElement {
  return (
    <form
      action="/auth/logout"
      method="POST"
      onSubmit={e => {
        // Drop this browser's copy of the postings and close the other tabs' views before signing out.
        e.preventDefault();
        const form = e.currentTarget;
        announceLogout();
        void sealStoredPostings().finally(() => form.submit());
      }}
    >
      <IconButton type="submit" variant="ghost" size="sm" label="로그아웃" icon={<LogOut size={16} />} />
    </form>
  );
}

type TopNavProps = {
  mode: Mode;
  userLabel: string;
  theme: ThemeMode;
  onTheme: (theme: ThemeMode) => void;
  onHome: () => void;
};

export const AppTopNav = memo(function AppTopNav({
  mode,
  userLabel,
  theme,
  onTheme,
  onHome,
}: TopNavProps): React.ReactElement {
  return (
    <TopNav
      label="HY-Easy"
      heading={
        <TopNavHeading
          heading="HY-Easy"
          headingHref={mode === "demo" ? "/demo" : "/postings"}
          as={Link}
          onClick={e => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            onHome();
          }}
          headerEndContent={mode === "demo" ? <span className="side-count">데모</span> : undefined}
        />
      }
      endContent={
        <HStack gap={2} align="center">
          <ThemeToggle mode={theme} onChange={onTheme} />
          {/* No tooltip: it made this static avatar a Tab stop that does nothing. */}
          <Avatar name={userLabel} size="sm" tooltip={false} />
          {mode === "live" && <LogoutButton />}
        </HStack>
      }
    />
  );
});

type SideNavProps = {
  view: View;
  favoriteCount: number;
  hasActive: boolean;
  isAdmin: boolean;
  navigate: (view: View) => void;
  onFeedback: () => void;
};

/** Where to go, nothing else: counts and roles live in the list's own tabs and filters. */
export const AppSideNav = memo(function AppSideNav(props: SideNavProps): React.ReactElement {
  const { view, navigate } = props;
  return (
    <SideNav footer={<Button variant="ghost" size="sm" label="피드백 보내기" onClick={props.onFeedback} />}>
      <SideNavSection title="메뉴" isHeaderHidden>
        <SideNavItem label="공고" isSelected={view === "postings"} onClick={() => navigate("postings")} />
        <SideNavItem
          label="관심 공고"
          isSelected={view === "saved"}
          onClick={() => navigate("saved")}
          endContent={props.favoriteCount > 0 ? <span className="side-count">{props.favoriteCount}</span> : undefined}
        />
        <SideNavItem
          label="지원 플래너"
          isSelected={view === "planner"}
          onClick={() => navigate("planner")}
          endContent={props.hasActive ? <Badge variant="info" label="진행 중" /> : undefined}
        />
        {props.isAdmin && <SideNavItem label="관리자" href="/admin" as={Link} />}
      </SideNavSection>
    </SideNav>
  );
});
