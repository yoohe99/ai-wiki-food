// 프로젝트명을 파일 시스템 폴더명으로 안전하게 변환한다.
// macOS/Finder에서 문제를 일으킬 수 있는 문자(/, \, :, 등)를 제거한다.
export function sanitizeFolderName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "");

  return cleaned || "이름없는 프로젝트";
}
