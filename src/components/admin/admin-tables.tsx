// Read-only tables for the admin page: collector runs, the classification queue, source changes and edits.
import { formatDate, type Posting, type PostingSchedule } from "@/lib/domain";
import { RetryButton } from "./retry-button";

export type Run = {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  checked: number;
  changed: number;
  error_code: string | null;
};
export type QueueItem = {
  posting_id: string;
  attempts: number;
  last_error: string | null;
  posting?: PostingSchedule | null;
};
export type Version = { posting_id: string; captured_at: string };
/** What the tables need to name a posting. */
export type PostingName = Pick<Posting, "id" | "company" | "title">;
export type Audit = {
  posting_id: string;
  edited_at: string;
  editor_id?: string | null;
  result: { primaryRole?: unknown };
};

export const RUN_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "plain" }> = {
  running: { label: "실행 중", tone: "plain" },
  success: { label: "성공", tone: "ok" },
  partial: { label: "일부 성공", tone: "warn" },
  failed: { label: "실패", tone: "bad" },
  session_expired: { label: "세션 만료", tone: "bad" },
  skipped: { label: "건너뜀", tone: "plain" },
};

export function RunStatus({ status }: { status: string }) {
  const s = RUN_STATUS[status] ?? { label: status, tone: "plain" as const };
  return <span className={`status-chip ${s.tone}`}>{s.label}</span>;
}

function seconds(run: Run): string {
  if (!run.finished_at) return "";
  return `${Math.max(0, Math.round((Date.parse(run.finished_at) - Date.parse(run.started_at)) / 1000))}초`;
}

function postingName(postings: PostingName[], id: string): { company: string; title: string } {
  const p = postings.find(posting => posting.id === id);
  return p ? { company: p.company, title: p.title } : { company: "삭제된 공고", title: "" };
}

/** A wide table scrolls sideways in its own box on a phone; the box takes the focus so the arrow keys can scroll it. */
export function TableScroll({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="admin-table-wrap" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="admin-empty">{text}</p>;
}

export function RunsTable({ runs }: { runs: Run[] }) {
  if (!runs.length) return <Empty text="아직 수집 실행 기록이 없습니다." />;
  return (
    <TableScroll label="최근 수집 실행 표">
      <table className="admin-table">
        <thead>
          <tr>
            <th>시작</th>
            <th>상태</th>
            <th className="num">확인</th>
            <th className="num">변경</th>
            <th className="num">소요</th>
            <th>오류 코드</th>
          </tr>
        </thead>
        <tbody>
          {runs.map(r => (
            <tr key={r.id}>
              <td>{formatDate(r.started_at, true)}</td>
              <td>
                <RunStatus status={r.status} />
              </td>
              <td className="num">{r.checked}</td>
              <td className="num">{r.changed}</td>
              <td className="num">{seconds(r)}</td>
              <td>{r.error_code ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

// The collector stops after this many failed tries; such rows wait until an admin retries them.
export const MAX_ATTEMPTS = 3;

/** What a person can do about a stopped posting, for the codes the collector writes; other codes show as they are. */
const QUEUE_ERRORS: Record<string, string> = {
  CONTACT_SUSPECTED: "연락처로 의심되는 표기가 있어 AI에 보내지 않음. 위 직군 검토에서 직접 분류해 주세요.",
  MODEL_SERVICE_ERROR: "AI 서비스 오류. 다음 수집 때 자동으로 다시 시도합니다.",
  CLASSIFICATION_REQUIRES_REVIEW: "AI 결과가 규칙 검사를 통과하지 못함",
};

export function queueErrorLabel(code: string | null): string {
  return code ? (QUEUE_ERRORS[code] ?? code) : "대기 중";
}

/** Nothing was sent for these; a retry ends the same way unless the posting or the filter changes. */
export const isHeld = (q: QueueItem): boolean => q.last_error === "CONTACT_SUSPECTED";

export function QueueTable({ queue, postings }: { queue: QueueItem[]; postings: PostingName[] }) {
  if (!queue.length) return <Empty text="분류를 기다리는 공고가 없습니다." />;
  const stuck = queue.filter(q => q.attempts >= MAX_ATTEMPTS && !isHeld(q)).length;
  const held = queue.filter(isHeld).length;
  return (
    <>
      {stuck > 0 && (
        <div className="admin-retry-bar">
          <p>
            {stuck}건이 {MAX_ATTEMPTS}번 실패해 자동 분류가 멈췄습니다.
          </p>
          <RetryButton label="멈춘 공고 모두 재시도" />
        </div>
      )}
      {held > 0 && (
        <p className="admin-note">
          {held}건은 연락처가 남아 있을 수 있어 AI에 보내지 않았습니다. 다시 시도해도 원문이 바뀌지 않으면 또
          보류됩니다.
        </p>
      )}
      <QueueRows queue={queue} postings={postings} />
    </>
  );
}

function QueueRows({ queue, postings }: { queue: QueueItem[]; postings: PostingName[] }) {
  return (
    <TableScroll label="분류 대기 표">
      <table className="admin-table">
        <thead>
          <tr>
            <th>공고</th>
            <th className="num">시도</th>
            <th>마지막 오류</th>
            <th>
              <span className="visually-hidden">재시도</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {queue.map(q => {
            const p = postingName(postings, q.posting_id);
            return (
              <tr key={q.posting_id}>
                <td>
                  <b>{p.company}</b>
                  <small>{p.title}</small>
                </td>
                <td className="num">{isHeld(q) ? "-" : `${q.attempts}회`}</td>
                <td>{queueErrorLabel(q.last_error)}</td>
                <td>
                  {q.attempts > 0 && (
                    <RetryButton postingId={q.posting_id} label={isHeld(q) ? "다시 검사" : "재시도"} />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}

export function ChangesTable({ versions, postings }: { versions: Version[]; postings: PostingName[] }) {
  if (!versions.length) return <Empty text="최근 원문 변경이 없습니다." />;
  return (
    <TableScroll label="최근 원문 변경 표">
      <table className="admin-table">
        <thead>
          <tr>
            <th>확인 시각</th>
            <th>공고</th>
          </tr>
        </thead>
        <tbody>
          {versions.map((v, i) => {
            const p = postingName(postings, v.posting_id);
            return (
              <tr key={`${v.posting_id}-${i}`}>
                <td>{formatDate(v.captured_at, true)}</td>
                <td>
                  <b>{p.company}</b>
                  <small>{p.title}</small>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}

export function AuditTable({ audit, postings }: { audit: Audit[]; postings: PostingName[] }) {
  if (!audit.length) return <Empty text="관리자가 수정한 분류가 없습니다." />;
  return (
    <TableScroll label="관리자 수정 이력 표">
      <table className="admin-table">
        <thead>
          <tr>
            <th>수정 시각</th>
            <th>공고</th>
            <th>바꾼 직군</th>
          </tr>
        </thead>
        <tbody>
          {audit.map((a, i) => {
            const p = postingName(postings, a.posting_id);
            return (
              <tr key={`${a.posting_id}-${i}`}>
                <td>{formatDate(a.edited_at, true)}</td>
                <td>
                  <b>{p.company}</b>
                  <small>{p.title}</small>
                </td>
                <td>
                  <span className="role-tag">{String(a.result.primaryRole ?? "")}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}
