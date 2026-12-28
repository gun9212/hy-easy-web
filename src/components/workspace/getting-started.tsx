"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Check, X } from "lucide-react";
import { IconButton } from "@astryxdesign/core/IconButton";
import { parseStartRecord, startState, type StartRecord, type StartStep } from "@/lib/getting-started";
import { holdFocus, mainArea } from "./hold-focus";

const STORAGE_KEY = "hy-easy-start-v1";
const CHANGE_EVENT = "hy-easy-start-change";
// The latest record when it could not be stored (storage blocked or full). It wins over whatever older record is still
// stored, so closing works until reload.
let unsaved: string | null = null;

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

export function readStart(): string {
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function markStart(patch: Partial<StartRecord>): void {
  const next = JSON.stringify({ ...parseStartRecord(readStart()), ...patch });
  if (next === readStart()) return;
  try {
    localStorage.setItem(STORAGE_KEY, next);
    unsaved = null;
  } catch {
    unsaved = next;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

const STEPS: Record<StartStep, { label: string; hint: string }> = {
  major: { label: "내 전공 고르기", hint: "공고마다 내 전공이 지원 대상인지 알려 드려요." },
  favorite: { label: "관심 공고 저장하기", hint: "저장한 공고는 관심 공고에서 모아 볼 수 있어요." },
  rules: { label: "지원 규칙 보기", hint: "지원은 HY-WEP에서, 한 번에 한 기업만 할 수 있어요." },
};

type Props = {
  hasMajor: boolean;
  hasFavorite: boolean;
  hasApplication: boolean;
  onStep: (step: StartStep) => void;
};

/** Three first steps for someone new, ticked off by doing them. A phone shows only the next one. */
export function GettingStarted({ onStep, ...user }: Props): React.ReactElement | null {
  // null on the server and in the first client render: the record is only known in the browser.
  const raw = useSyncExternalStore<string | null>(subscribe, readStart, () => null);
  const record = parseStartRecord(raw ?? "");
  const { steps, next, isShown } = startState(record, user);
  const isVisible = raw !== null && isShown;
  const isFinished = raw !== null && record.started && next === null;
  useEffect(() => {
    if (isVisible) markStart({ started: true });
    // Finished for good: removing the major or a saved posting later must not bring it back.
    if (isFinished) markStart({ closed: true });
  }, [isVisible, isFinished]);
  if (!isVisible || !next) return null;
  return (
    <section className="start-guide" aria-label="시작하기">
      <div className="start-guide-head">
        <h2>시작하기</h2>
        <span aria-label={`3단계 중 ${steps.filter(s => s.done).length}단계 완료`}>
          {steps.filter(s => s.done).length}/{steps.length}
        </span>
      </div>
      <ol>
        {steps.map(({ step, done }) => (
          <li key={step} data-next={step === next ? "" : undefined}>
            {done ? (
              <span className="start-step" data-done="">
                <Check size={16} aria-hidden="true" />
                {STEPS[step].label}
                <span className="sr-only"> 완료</span>
              </span>
            ) : (
              <button type="button" className="start-step" onClick={() => onStep(step)}>
                <span className="start-mark" aria-hidden="true" />
                {STEPS[step].label}
              </button>
            )}
          </li>
        ))}
      </ol>
      <p>{STEPS[next].hint}</p>
      <IconButton
        variant="ghost"
        size="sm"
        label="시작하기 닫기"
        icon={<X size={16} />}
        onClick={() => {
          const returnFocus = holdFocus();
          markStart({ closed: true });
          returnFocus(mainArea);
        }}
      />
    </section>
  );
}
