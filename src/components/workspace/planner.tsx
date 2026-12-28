"use client";

import { useMemo, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { DateTimeInput, type ISODateTimeString } from "@astryxdesign/core/DateTimeInput";
import { Selector } from "@astryxdesign/core/Selector";
import { VStack } from "@astryxdesign/core/Stack";
import { holdFocus, mainArea } from "./hold-focus";
import { PostingPicker } from "./posting-picker";
import { CalendarClock, Check, Clock3, Info, Trash2 } from "lucide-react";
import {
  APPLICATION_STATUSES,
  STATUS_LABELS,
  formatDate,
  isBlocking,
  simulate,
  type Application,
  type ApplicationStatus,
  type Posting,
} from "@/lib/domain";
import { deadlineShort } from "@/lib/posting-format";
import { userMessage } from "@/lib/user-error";

type RecordFn = (postingId: string, status: ApplicationStatus, confirmed: boolean) => Promise<void>;
type RemoveFn = (postingId: string) => Promise<void>;
type Props = {
  postings: Posting[];
  applications: Application[];
  record: RecordFn;
  remove: RemoveFn;
  now: Date;
  initialPostingId?: string | null;
  onOpen: (posting: Posting) => void;
};

const companyOf = (postings: Posting[], id: string | undefined) => postings.find(p => p.id === id);

// A company name that opens its posting detail when the posting is still in the list; plain text otherwise.
function CompanyName({ posting, onOpen }: { posting: Posting | undefined; onOpen: Props["onOpen"] }) {
  if (!posting) return <>등록된 공고</>;
  return (
    <button
      type="button"
      className="company-link"
      aria-label={`${posting.company} 공고 상세 보기`}
      onClick={() => onOpen(posting)}
    >
      {posting.company}
    </button>
  );
}

function PanelHeading({ title, text }: { title: string; text: string }) {
  return (
    <div className="panel-heading">
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}

function StatusPanel({
  postings,
  applications,
  record,
  onOpen,
  now,
  initialPostingId,
}: Pick<Props, "postings" | "applications" | "record" | "onOpen" | "now"> & { initialPostingId: string | null }) {
  const active = applications.find(a => isBlocking(a.status));
  const initialId = active?.postingId ?? initialPostingId ?? "";
  const [postingId, setPostingId] = useState(initialId);
  const [status, setStatus] = useState<ApplicationStatus>(
    active?.status ?? applications.find(a => a.postingId === initialId)?.status ?? "in_progress",
  );
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const returnFocus = holdFocus();
    setError("");
    setBusy(true);
    try {
      await record(postingId, status, confirmed);
      setConfirmed(false);
    } catch (e) {
      setError(userMessage(e, "기록하지 못했습니다."));
    } finally {
      setBusy(false);
    }
    // A new record starts this panel over (see statusKey), with the same button unless nothing is chosen any more.
    returnFocus(() => document.querySelector<HTMLElement>(".planner-panel [type=submit]:not(:disabled)") ?? mainArea());
  }

  return (
    <section className="planner-panel">
      <PanelHeading title="나의 지원 상태" text="HY-WEP에서 확인한 상태를 직접 기록하세요." />
      {active && (
        <dl className="current-application">
          <dt>현재 지원</dt>
          <dd className="current-company">
            <CompanyName posting={companyOf(postings, active.postingId)} onOpen={onOpen} />
          </dd>
          <dd>
            <span className="role-tag">{STATUS_LABELS[active.status]}</span>
            <small>기록 시각 {formatDate(active.updatedAt, true, now)}</small>
          </dd>
        </dl>
      )}
      <form onSubmit={submit}>
        <PostingPicker
          label="지원한 공고"
          placeholder="공고를 선택하세요"
          required
          postings={postings}
          now={now}
          value={postingId}
          onChange={id => {
            setPostingId(id);
            setStatus(applications.find(a => a.postingId === id)?.status ?? "in_progress");
            setConfirmed(false);
          }}
        />
        <Selector
          label="확인한 지원 상태"
          options={APPLICATION_STATUSES.map(s => ({ value: s, label: STATUS_LABELS[s] }))}
          value={status}
          onChange={value => {
            setStatus(value as ApplicationStatus);
            setConfirmed(false);
          }}
          width="100%"
        />
        {status === "rejected" && (
          <CheckboxInput
            label="HY-WEP에서 탈락 처리가 완료된 것을 확인했습니다."
            value={confirmed}
            onChange={setConfirmed}
            isRequired
          />
        )}
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <Button
          type="submit"
          variant="primary"
          label={busy ? "기록 중…" : "지원 상태 기록"}
          icon={<Check size={15} />}
          isLoading={busy}
          isDisabled={!postingId || (status === "rejected" && !confirmed)}
          width="100%"
        />
      </form>
    </section>
  );
}

function ScenarioPanel({
  postings,
  applications,
  now,
  initialPostingId,
}: Pick<Props, "postings" | "applications" | "now"> & { initialPostingId: string | null }) {
  const active = applications.find(a => isBlocking(a.status));
  const defaultCandidateId = initialPostingId && initialPostingId !== active?.postingId ? initialPostingId : "";
  const [candidateId, setCandidateId] = useState(defaultCandidateId);
  // Korean time as YYYY-MM-DDTHH:MM (the input may add :SS); the offset is added below.
  const [releaseAt, setReleaseAt] = useState<ISODateTimeString | undefined>();
  const candidates = useMemo(() => postings.filter(p => p.id !== active?.postingId), [postings, active?.postingId]);
  const candidate = companyOf(postings, candidateId);
  const releaseIso = releaseAt?.length === 16 ? `${releaseAt}:00+09:00` : `${releaseAt}+09:00`;
  const result = candidate && releaseAt ? simulate(candidate, releaseIso, now) : null;
  return (
    <section className="planner-panel">
      <Collapsible
        // Something to plan around: an application in progress, or a posting brought here from its detail.
        defaultIsOpen={Boolean(active || initialPostingId)}
        trigger={<PanelHeading title="다음 지원 시나리오" text="탈락 처리 완료 시각을 가정해 마감과 비교해요." />}
      >
        <VStack gap={4}>
          <PostingPicker
            label="다음에 지원하고 싶은 공고"
            placeholder="후보 공고를 선택하세요"
            postings={candidates}
            now={now}
            value={candidateId}
            onChange={setCandidateId}
          />
          <DateTimeInput
            label="예상 탈락 처리 완료 시각 · 한국 시간"
            value={releaseAt}
            onChange={setReleaseAt}
            hasClear
            width="100%"
          />
        </VStack>
        {candidate && (
          <p className="scenario-deadline">
            <Clock3 size={14} />
            후보 기업 마감 <b>{deadlineShort(candidate, now)}</b>
          </p>
        )}
        {result && (
          <div className={`decision decision-${result.status}`} role="status">
            <CalendarClock size={20} />
            <div>
              <b>{result.label}</b>
              <p>{result.reason}</p>
            </div>
          </div>
        )}
        <p className="muted small">
          예상 시각은 실제 처리 완료를 보장하지 않습니다. 이 계산으로 지원 상태가 변경되지는 않습니다.
        </p>
      </Collapsible>
    </section>
  );
}

function History({
  postings,
  applications,
  remove,
  onOpen,
  now,
}: Pick<Props, "postings" | "applications" | "remove" | "onOpen" | "now">) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const sectionRef = useRef<HTMLElement>(null);
  /** The buttons of the record at `index`: 삭제, or 삭제 확인 and 취소. */
  const actions = (index: number) =>
    sectionRef.current?.querySelectorAll(".history-actions")[index]?.querySelectorAll<HTMLElement>("button") ?? [];
  const setConfirming = (postingId: string | null, index: number) => {
    const returnFocus = holdFocus();
    setError("");
    setConfirmId(postingId);
    returnFocus(() => [...actions(index)].at(-1));
  };

  async function confirmDelete(postingId: string, index: number) {
    const returnFocus = holdFocus();
    setError("");
    setBusyId(postingId);
    try {
      await remove(postingId);
      setConfirmId(null);
    } catch (e) {
      setError(userMessage(e, "삭제하지 못했습니다."));
    } finally {
      setBusyId(null);
    }
    // To the record that takes its place (or the same one, when deleting failed), else to the page.
    returnFocus(() => actions(index)[0] ?? actions(index - 1)[0] ?? mainArea());
  }

  return (
    <section className="application-history" ref={sectionRef}>
      <h2>
        지원 기록 <span>{applications.length}</span>
      </h2>
      {error && (
        <div className="form-error history-error" role="alert">
          {error}
        </div>
      )}
      <div className="history-list">
        {applications.map((a, index) => {
          const p = companyOf(postings, a.postingId);
          const name = p?.company ?? "등록된 공고";
          const confirming = confirmId === a.postingId;
          const busy = busyId === a.postingId;
          return (
            <div key={a.id}>
              <div>
                <b>
                  <CompanyName posting={p} onOpen={onOpen} />
                </b>
                <small>{p?.title}</small>
              </div>
              <span className="role-tag">{STATUS_LABELS[a.status]}</span>
              <time>{formatDate(a.updatedAt, true, now)}</time>
              <div className="history-actions">
                {confirming ? (
                  <>
                    {/* The keys keep React from turning 삭제 into 삭제 확인: a held Enter would then confirm too. */}
                    <Button
                      key="confirm"
                      variant="destructive"
                      size="sm"
                      label={busy ? "삭제 중…" : "삭제 확인"}
                      isLoading={busy}
                      isDisabled={busyId !== null && !busy}
                      onClick={() => confirmDelete(a.postingId, index)}
                    />
                    <Button
                      key="cancel"
                      variant="secondary"
                      size="sm"
                      label="취소"
                      isDisabled={busyId !== null}
                      onClick={() => setConfirming(null, index)}
                    />
                  </>
                ) : (
                  <Button
                    key="delete"
                    variant="ghost"
                    size="sm"
                    label="삭제"
                    icon={<Trash2 size={14} />}
                    aria-label={`${name} 지원 기록 삭제`}
                    isDisabled={busyId !== null}
                    onClick={() => setConfirming(a.postingId, index)}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function Planner({ postings, applications, record, remove, now, initialPostingId, onOpen }: Props) {
  // Saved applications can arrive after the first render (demo storage, live data). Keying the form on the active
  // application or requested posting resets its fields whenever it loads or changes. The two panels are siblings, so
  // each key carries its panel's name: without an active application both were "none:", and React then kept the old
  // panel next to the new one after the first record.
  const active = applications.find(a => isBlocking(a.status));
  const validInitialId = initialPostingId && postings.some(p => p.id === initialPostingId) ? initialPostingId : null;
  const statusKey = `status:${active ? `${active.postingId}:${active.status}` : `none:${validInitialId ?? ""}`}`;
  const scenarioKey = `scenario:${active?.postingId ?? "none"}:${validInitialId ?? ""}`;
  return (
    <div className="planner">
      <div className="planner-rule">
        <Info size={20} />
        <div>
          <b>한 번에 한 기업, 탈락 처리 완료가 다음 지원의 시작이에요.</b>
          <p>
            탈락 통보를 받았거나 발표일이 지나도 자동으로 지원 제한이 풀리지 않습니다. HY-WEP의 실제 처리 상태를 확인해
            주세요.
          </p>
        </div>
      </div>
      <div className="planner-grid">
        <StatusPanel
          key={statusKey}
          postings={postings}
          applications={applications}
          record={record}
          onOpen={onOpen}
          now={now}
          initialPostingId={validInitialId}
        />
        <ScenarioPanel
          key={scenarioKey}
          postings={postings}
          applications={applications}
          now={now}
          initialPostingId={validInitialId}
        />
      </div>
      {applications.length > 0 && (
        <History postings={postings} applications={applications} remove={remove} onOpen={onOpen} now={now} />
      )}
    </div>
  );
}
