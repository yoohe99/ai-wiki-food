// 읽기 전용 시연판용 데이터 복사본 만들기.
// 사용: node scripts/make-demo-data.mjs
// - 원본 data/db.json은 읽기만 한다(작업 전후 체크섬이 같은지 확인하고, 다르면 실패 처리).
// - 결과는 demo-data/db.json(원본과 다른 폴더)에만 쓴다.
// - 개인 Mac 경로(/Users/이름/...)는 "(로컬 경로 숨김)"으로 바꾼다.
// - 키·토큰처럼 보이는 문자열이 하나라도 있으면 파일을 만들지 않는다.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const SRC = path.join(root, "data", "db.json");
const OUT_DIR = path.join(root, "demo-data");
const OUT = path.join(OUT_DIR, "db.json");
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

const before = readFileSync(SRC);
const db = JSON.parse(before.toString("utf-8"));

// 문자열 값 안의 개인 경로만 가린다(구조와 다른 값은 그대로).
// 폴더 이름에 공백이 있을 수 있어(예: "Obsidian Vault") 문자열 끝까지 경로로 본다.
const MAC_PATH = /\/Users\/[^"'<>\n]*/g;
let masked = 0;
function mask(value) {
  if (typeof value === "string") {
    return value.replace(MAC_PATH, () => {
      masked++;
      return "(로컬 경로 숨김)";
    });
  }
  if (Array.isArray(value)) return value.map(mask);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mask(v)]));
  }
  return value;
}
const demo = mask(db);
const text = JSON.stringify(demo, null, 2);

const SECRET_PATTERNS = {
  "Google API 키": /AIza[0-9A-Za-z_-]{20,}/,
  "OAuth 클라이언트 비밀": /GOCSPX-/,
  "Google 액세스 토큰": /ya29\./,
  "Google 리프레시 토큰": /"1\/\/[0-9A-Za-z_-]{20,}/,
  "토큰 필드": /"(access_token|refresh_token|id_token|client_secret)"\s*:/,
  "개인 Mac 경로": /\/Users\//,
};
const found = Object.entries(SECRET_PATTERNS).filter(([, re]) => re.test(text)).map(([name]) => name);
if (found.length > 0) {
  console.error(`중단: 시연용 데이터에 비밀처럼 보이는 값이 있습니다(${found.join(", ")}). 파일을 만들지 않았습니다.`);
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT, text, "utf-8");

const after = readFileSync(SRC);
if (sha(before) !== sha(after)) {
  console.error("중단: 작업 중 원본 data/db.json이 바뀌었습니다. 확인이 필요합니다.");
  process.exit(1);
}
console.log(
  JSON.stringify(
    {
      원본: { 경로: "data/db.json", sha256: sha(before).slice(0, 16), 변경: "없음" },
      복사본: { 경로: "demo-data/db.json", sha256: sha(Buffer.from(text)).slice(0, 16) },
      가린_개인경로: masked,
      개수: {
        projects: demo.projects?.length ?? 0,
        materials: demo.materials?.length ?? 0,
        theses: demo.theses?.length ?? 0,
        aiAnalyses: demo.aiAnalyses?.length ?? 0,
        provisioningLog: demo.provisioningLog?.length ?? 0,
      },
    },
    null,
    1
  )
);
