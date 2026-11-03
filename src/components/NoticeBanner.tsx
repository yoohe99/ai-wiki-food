// 수정·삭제 후 이동한 화면 위쪽에 보여 주는 결과 안내. ?notice=코드 로 전달된다.
const NOTICES: Record<string, { tone: "success" | "warning"; message: string }> = {
  "material-updated": { tone: "success", message: "연구 자료를 수정했습니다." },
  "material-deleted": {
    tone: "success",
    message:
      "연구 자료를 삭제했습니다. 삭제한 내용은 data/trash 폴더에 보관 파일로 남아 있습니다.",
  },
  "project-updated": { tone: "success", message: "프로젝트 정보를 수정했습니다." },
  "project-deleted": {
    tone: "success",
    message:
      "프로젝트를 삭제했습니다. 프로젝트·연구 자료·학위논문 내용은 data/trash 폴더에 보관 파일로 남아 있습니다.",
  },
  "project-delete-cancelled": {
    tone: "warning",
    message: "입력한 프로젝트명이 일치하지 않아 삭제하지 않았습니다.",
  },
};

const TONE_CLASS = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
};

export default function NoticeBanner({ code }: { code?: string | string[] }) {
  const notice = typeof code === "string" ? NOTICES[code] : undefined;
  if (!notice) {
    return null;
  }
  return (
    <div
      role="status"
      className={`rounded-lg border px-4 py-3 text-sm ${TONE_CLASS[notice.tone]}`}
    >
      {notice.message}
    </div>
  );
}
