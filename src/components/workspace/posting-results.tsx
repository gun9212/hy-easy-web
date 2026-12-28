"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import type { RowProps } from "./posting-row-parts";
import { PostingRows } from "./posting-rows";

const FIRST_PAGE = 20;
const MORE_STEP = 50;

/** The first 20 postings and a button for more. */
export function PostingResults(props: RowProps & { resetKey?: string }): React.ReactElement {
  const { resetKey, ...rowProps } = props;
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  const [limit, setLimit] = useState(FIRST_PAGE);
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey);
    if (limit !== FIRST_PAGE) setLimit(FIRST_PAGE);
  }
  const rowsRef = useRef<HTMLDivElement>(null);
  /** The button moves down past the new postings, or goes away: the focus goes on to the first of them. */
  const showMore = () => {
    flushSync(() => setLimit(n => n + MORE_STEP));
    rowsRef.current?.querySelectorAll<HTMLElement>(".row-link")[limit]?.focus({ preventScroll: true });
  };
  const shown = rowProps.postings.slice(0, limit);
  const rest = rowProps.postings.length - shown.length;
  return (
    <VStack gap={2}>
      <div className="posting-results" ref={rowsRef}>
        <PostingRows {...rowProps} postings={shown} />
      </div>
      {rest > 0 && (
        <HStack justify="center">
          <Button
            variant="secondary"
            label={`${Math.min(rest, MORE_STEP)}개 더 보기 (남은 ${rest}개)`}
            onClick={showMore}
          />
        </HStack>
      )}
    </VStack>
  );
}
