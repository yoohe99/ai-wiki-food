"use client";

import { useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

function DeleteSubmitButton({
  label,
  disabled,
}: {
  label: string;
  disabled: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      className="rounded-lg bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {pending ? "삭제 중..." : label}
    </button>
  );
}

/**
 * 삭제 버튼 + 확인 창. 확인 창에서 삭제 버튼을 눌러야만 action이 실행되고,
 * 취소·Esc·바깥 영역 클릭은 아무것도 바꾸지 않고 창만 닫는다.
 * requireText를 주면 그 문구를 정확히 입력해야 삭제 버튼이 활성화되며,
 * 입력값은 confirmName이라는 이름으로 서버에 함께 전달된다.
 */
export default function ConfirmDeleteDialog({
  triggerLabel,
  triggerClassName,
  title,
  children,
  confirmLabel = "삭제",
  action,
  requireText,
}: {
  triggerLabel: string;
  triggerClassName: string;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  action: (formData: FormData) => void | Promise<void>;
  requireText?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const canDelete = !requireText || typed.trim() === requireText.trim();

  function open() {
    setTyped("");
    dialogRef.current?.showModal();
  }

  function close() {
    dialogRef.current?.close();
  }

  return (
    <>
      <button type="button" onClick={open} className={triggerClassName}>
        {triggerLabel}
      </button>

      <dialog
        ref={dialogRef}
        onClick={(e) => {
          // 창 바깥(배경)을 누르면 닫는다.
          if (e.target === dialogRef.current) close();
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-slate-200 bg-white p-0 text-slate-800 shadow-xl backdrop:bg-navy-950/40"
      >
        <form action={action} className="flex flex-col gap-4 p-6">
          <h2 className="text-section-title">{title}</h2>
          <div className="flex flex-col gap-3 text-sm leading-relaxed text-slate-600">
            {children}
          </div>

          {requireText && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="confirmName" className="text-sm font-medium text-slate-700">
                삭제하려면 <span className="font-semibold text-navy-900 underline decoration-navy-300">{requireText}</span>
                을(를) 그대로 입력하세요.
              </label>
              <input
                id="confirmName"
                name="confirmName"
                type="text"
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={close}
              autoFocus
              className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              취소
            </button>
            <DeleteSubmitButton label={confirmLabel} disabled={!canDelete} />
          </div>
        </form>
      </dialog>
    </>
  );
}
