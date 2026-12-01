// 권한 안내 문구(서버·브라우저 어디서나 import 가능: 비밀 정보 없음)

export const LOGIN_REQUIRED_MESSAGE = "로그인이 필요합니다. 다시 로그인해 주세요.";

export const ADMIN_ONLY_MESSAGE = "관리자만 사용할 수 있는 기능입니다.";

export const PERSONAL_NOT_READY_MESSAGE =
  "개인 저장 공간과 AI 사용량 관리가 준비되기 전까지는 관리자만 사용할 수 있습니다.";

export const AI_NOT_READY_MESSAGE =
  "AI 사용량 관리(하루 한도)가 준비되기 전까지 AI 실행은 관리자만 사용할 수 있습니다.";

export const LOGIN_ERROR_MESSAGES: Record<string, string> = {
  oauth: "Google 로그인이 취소되었거나 실패했습니다. 다시 시도해 주세요.",
  exchange: "로그인 처리 중 오류가 발생했습니다. 다시 시도해 주세요.",
  google_only: "이 서비스는 Google 계정 로그인만 허용합니다.",
  no_profile: "사용자 정보를 찾을 수 없습니다. 잠시 후 다시 로그인해 주세요.",
  config: "서버의 로그인 설정이 완료되지 않았습니다. 관리자에게 문의하세요.",
};
