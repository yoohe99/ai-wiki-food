// 읽기 전용 시연판 스위치(발표용 Vercel 배포).
// - Vercel에서 실행되면(VERCEL=1) 켜진다. 환경변수 설정을 잊어도 배포본은 읽기 전용이 된다.
//   예외: AUTH_MODE=supabase 이고 STORAGE_BACKEND=supabase 인 실제 서비스(사용자별 저장소 연결 후).
// - 로컬에서 시험할 때는 AI_WIKI_READ_ONLY=1 로 켤 수 있다.
// - 둘 다 없으면(평소 로컬 실행) 꺼져 있어 기존 기능이 그대로 동작한다.
// 켜져 있으면: 데이터는 demo-data/db.json(원본 복사본)에서 읽기만 하고, 파일 쓰기와
// 외부 API(Gemini·KCI·Google) 호출을 모두 하지 않는다.

export function isReadOnlyDemo(): boolean {
  if (process.env.AI_WIKI_READ_ONLY === "1") return true;
  // Vercel 배포본은 "로그인 모드 + 사용자별 저장소(Supabase DB)"가 모두 켜진 실제 서비스가 아니면 항상 시연판이다.
  // (로그인 모드만 켜고 로컬 JSON에 쓰는 상태는 Vercel에서 저장이 불가능하므로 시연판으로 둔다.)
  if (process.env.VERCEL === "1") {
    const realService = process.env.AUTH_MODE === "supabase" && process.env.STORAGE_BACKEND === "supabase";
    return !realService;
  }
  return false;
}

export const READ_ONLY_MESSAGE =
  "읽기 전용 시연판입니다. 저장·수정·삭제와 새 AI 실행은 할 수 없고, 등록된 자료와 저장된 분석 기록은 볼 수 있습니다.";

/** 저장소·파일 쓰기의 마지막 방어선. 시연판이면 파일을 건드리기 전에 멈춘다. */
export class ReadOnlyDemoError extends Error {
  constructor() {
    super(READ_ONLY_MESSAGE);
    this.name = "ReadOnlyDemoError";
  }
}

export function assertWritable(): void {
  if (isReadOnlyDemo()) throw new ReadOnlyDemoError();
}
