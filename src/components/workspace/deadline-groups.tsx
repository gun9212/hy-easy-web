"use client";

import { useState } from "react";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { groupByDeadline, type DeadlineGroup } from "@/lib/deadline-groups";
import { PostingResults } from "./posting-results";
import type { RowProps } from "./posting-row-parts";

function GroupTitle({ group, count }: { group: DeadlineGroup; count: number }): React.ReactElement {
  return (
    <HStack gap={2} align="center" wrap="wrap">
      <Text weight="semibold" size="lg">
        {group}
      </Text>
      <span className="group-count">{count}</span>
    </HStack>
  );
}

/**
 * One titled, foldable section per deadline group. Closed postings start folded and are not rendered until opened,
 * unless there is nothing else to show (between rounds), when folding them would leave the page looking empty.
 */
export function DeadlineGroups(props: RowProps): React.ReactElement {
  // Only what the reader opened or folded; every other group follows the default.
  const [chosen, setChosen] = useState<Partial<Record<DeadlineGroup, boolean>>>({});
  const groups = groupByDeadline(props.postings, props.now);
  return (
    <VStack gap={4}>
      {groups.map(([group, items]) => {
        const isOpen = chosen[group] ?? (group !== "마감된 공고" || groups.length === 1);
        return (
          <Collapsible
            key={group}
            chevronPosition="start"
            isOpen={isOpen}
            onOpenChange={next => setChosen(prev => ({ ...prev, [group]: next }))}
            trigger={<GroupTitle group={group} count={items.length} />}
          >
            {isOpen && <PostingResults {...props} postings={items} />}
          </Collapsible>
        );
      })}
    </VStack>
  );
}
