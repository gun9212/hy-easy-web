"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { TextArea } from "@astryxdesign/core/TextArea";
import { FEEDBACK_MAX_CHARS } from "@/lib/feedback";
import { Modal } from "./modal";
import { leaveIfSessionEnded } from "./session-end";
import type { Mode } from "./use-personal";
import { sendRequest, UserError, userMessage } from "@/lib/user-error";

type Props = {
  isOpen: boolean;
  mode: Mode;
  close: () => void;
  onSent: () => void;
  /** Only when the window was closed before the answer came; otherwise the window says it. */
  onFailedUnseen: () => void;
};

/**
 * Anonymous feedback to the operator; it lands on the admin page (/admin), not in anyone's inbox. It stays mounted
 * while closed (see Workspace), so a stray click outside loses neither what was being written nor a message on its way.
 */
export function FeedbackDialog({ isOpen, mode, close, onSent, onFailedUnseen }: Props) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const textRef = useRef<HTMLTextAreaElement>(null);
  // Start in the text box with a mouse or trackpad. Not on touch screens, where the keyboard would cover the
  // explanation as soon as the dialog opens. This runs after Modal's own effect calls showModal(), which would
  // otherwise move focus to the close button (React's autoFocus runs before it).
  const isOpenRef = useRef(isOpen);
  useEffect(() => {
    isOpenRef.current = isOpen;
    if (isOpen && window.matchMedia("(pointer: fine)").matches) textRef.current?.focus();
  }, [isOpen]);
  // Replaced for another account while a message was on its way: its answer is nobody's here any more.
  const isGoneRef = useRef(false);
  useEffect(() => {
    isGoneRef.current = false;
    return () => {
      isGoneRef.current = true;
    };
  }, []);
  const demo = mode === "demo";
  const empty = !message.trim();
  // TextArea shows the count and turns it red past the limit but does not stop typing, so sending is blocked here.
  const tooLong = message.length > FEEDBACK_MAX_CHARS;

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (empty || tooLong || demo || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await sendRequest("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, page: window.location.pathname }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) leaveIfSessionEnded(response.status, data);
      if (!response.ok) throw new UserError(data?.error ?? "피드백을 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
      if (isGoneRef.current) return;
      setMessage("");
      onSent();
      close();
    } catch (e) {
      if (isGoneRef.current) return;
      setError(userMessage(e, "피드백을 보내지 못했어요."));
      if (!isOpenRef.current) onFailedUnseen();
    } finally {
      setBusy(false);
    }
  }

  if (!isOpen) return null;
  return (
    <Modal close={close} label="피드백 보내기">
      <form className="feedback-form" onSubmit={send}>
        <div className="modal-top">
          <h2>피드백 보내기</h2>
          <IconButton variant="ghost" label="피드백 닫기" icon={<X size={20} />} onClick={close} />
        </div>
        <p className="feedback-note">
          불편한 점, 틀린 정보, 있었으면 하는 기능을 적어 주세요. 익명으로 전달되어 이름이나 이메일은 함께 가지 않아요.
        </p>
        <div className="feedback-field">
          <TextArea
            ref={textRef}
            label="피드백 내용"
            isLabelHidden
            value={message}
            onChange={setMessage}
            maxLength={FEEDBACK_MAX_CHARS}
            rows={6}
            placeholder="예) 마감 임박 공고를 알림으로 받고 싶어요"
            isDisabled={demo || busy}
            width="100%"
          />
        </div>
        {demo && <p className="feedback-note">데모에서는 보낼 수 없어요. 학교 계정으로 로그인하면 보낼 수 있어요.</p>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="feedback-actions">
          <Button
            variant="secondary"
            label="취소"
            // Not while it is on its way: it can no longer be taken back.
            isDisabled={busy}
            onClick={() => {
              setMessage("");
              setError("");
              close();
            }}
          />
          <Button
            type="submit"
            variant="primary"
            label={busy ? "보내는 중…" : "보내기"}
            isLoading={busy}
            isDisabled={empty || tooLong || demo}
          />
        </div>
      </form>
    </Modal>
  );
}
