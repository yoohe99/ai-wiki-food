// 수정·삭제 후 이동한 화면 위쪽에 보여 주는 결과 안내. ?notice=코드 로 전달된다.
const NOTICES: Record<string, { tone: "success" | "warning"; message: string }> = {
  "material-updated": { tone: "success", message: "연구 자료를 수정했습니다." },
  "material-deleted": {
    tone: "success",
    message:
      "연구 자료를 삭제했습니다. 삭제한 내용은 보관되어 있습니다(로컬: data/trash 폴더, Supabase: 삭제 보관 기록).",
  },
  "project-updated": { tone: "success", message: "프로젝트 정보를 수정했습니다." },
  "project-deleted": {
    tone: "success",
    message:
      "프로젝트를 삭제했습니다. 프로젝트·연구 자료·학위논문 내용은 보관되어 있습니다(로컬: data/trash 폴더, Supabase: 삭제 보관 기록).",
  },
  "analysis-deleted": {
    tone: "success",
    message:
      "분석 기록을 삭제했습니다. 삭제한 내용은 보관되어 있습니다(로컬: data/trash 폴더, Supabase: 삭제 보관 기록).",
  },
  "read-only": {
    tone: "warning",
    message:
      "읽기 전용 시연판입니다. 저장·수정·삭제는 할 수 없고, 등록된 자료와 저장된 분석 기록은 볼 수 있습니다.",
  },
  "store-write-failed": {
    tone: "warning",
    message: "저장·수정·삭제하지 못했습니다(권한 또는 DB 저장 공간 문제). 잠시 후 다시 시도하거나 관리자에게 문의하세요.",
  },
  "project-delete-has-theses": {
    tone: "warning",
    message: "이 프로젝트에 사용자 논문이 있어 삭제하지 않았습니다. 논문을 먼저 정리한 뒤 다시 시도하세요.",
  },
  "project-delete-cancelled": {
    tone: "warning",
    message: "입력한 프로젝트명이 일치하지 않아 삭제하지 않았습니다.",
  },
};

// 색만으로 성공·경고를 구분하지 않는다(팔레트를 4색으로 제한했기 때문에,
// 상태는 Deep Navy의 명도 차이 + 아이콘 모양으로 구분한다).
const TONE_CLASS = {
  success: "border-navy-200 bg-navy-50 text-navy-900",
  warning: "border-navy-300 bg-white text-navy-900",
};

function ToneIcon({ tone }: { tone: "success" | "warning" }) {
  if (tone === "success") {
    return (
      <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8}>
        <circle cx="10" cy="10" r="7.5" />
        <path d="M6.8 10.2l2.1 2.1 4.3-4.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8}>
      <path d="M10 2.5 18 17H2L10 2.5Z" strokeLinejoin="round" />
      <line x1="10" y1="8" x2="10" y2="11.5" strokeLinecap="round" />
      <circle cx="10" cy="14" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export default function NoticeBanner({ code }: { code?: string | string[] }) {
  const notice = typeof code === "string" ? NOTICES[code] : undefined;
  if (!notice) {
    return null;
  }
  return (
    <div
      role="status"
      className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${TONE_CLASS[notice.tone]}`}
    >
      <ToneIcon tone={notice.tone} />
      <span>{notice.message}</span>
    </div>
  );
}
