// STEP 9-14 검증용 가상 자료 점검 스크립트.
// AI를 부르지 않고 네트워크도 쓰지 않는다. 이 폴더의 파일만 읽는다(실제 data/와 무관).
// 실행: node test-fixtures/gemini-eval/check-fixtures.mjs
import { readFileSync } from "node:fs";

const here = new URL(".", import.meta.url);
const db = JSON.parse(readFileSync(new URL("data/db.json", here), "utf-8"));
const exp = JSON.parse(readFileSync(new URL("expectations.json", here), "utf-8"));

const errors = [];
let checks = 0;
const check = (ok, message) => {
  checks++;
  if (!ok) errors.push(message);
};

const MIN_CONTENT_CHARS = 20; // 앱의 hasAnalyzableContent 기준과 같음
const MIN_QUOTE_CHARS = 8; // 앱의 인용문 최소 길이와 같음
const TYPES = ["journal-article", "thesis", "news", "book", "report", "web", "video", "other"];
const STATUSES = ["collected", "reviewing", "planned", "cited"];
const len = (s) => Array.from((s ?? "").trim()).length;
const analyzable = (m) => len(m.abstract) + len(m.excerpt) >= MIN_CONTENT_CHARS;

// 1. 자료 수와 형식
const materials = db.materials;
check(materials.length >= 5 && materials.length <= 8, `자료 수가 5~8건이 아님: ${materials.length}`);
check(new Set(materials.map((m) => m.id)).size === materials.length, "자료 id 중복");
const projectIds = new Set(db.projects.map((p) => p.id));
for (const m of materials) {
  check(projectIds.has(m.projectId), `${m.id}: 없는 프로젝트 ${m.projectId}`);
  check(TYPES.includes(m.materialType), `${m.id}: 알 수 없는 자료 유형`);
  check(STATUSES.includes(m.status), `${m.id}: 알 수 없는 상태`);
  check(/^\d{4}$/.test(m.year), `${m.id}: 연도 형식`);
  // 실제 논문·저자로 오인되지 않도록 제목·저자·출처에 '가상'/'검증용' 표시
  check(m.title.includes("가상"), `${m.id}: 제목에 (가상) 표시 없음`);
  check(m.authors.split(",").every((a) => a.includes("가상")), `${m.id}: 저자마다 (가상) 표시 필요`);
  check(m.source.includes("검증용"), `${m.id}: 출처에 검증용 표시 없음`);
}

// 2. 분석 가능 자료와 제외 대상
const thin = materials.filter((m) => !analyzable(m)).map((m) => m.id);
check(JSON.stringify(thin) === JSON.stringify(exp.thinMaterials), `내용 부족 자료가 기대와 다름: ${thin}`);
const analyzableIn = (pid, type) =>
  materials.filter((m) => m.projectId === pid && (!type || m.materialType === type) && analyzable(m)).length;
check(analyzableIn("ev-a") === 6, "ev-a 분석 가능 자료는 6건이어야 함");
check(analyzableIn("ev-a", "journal-article") === 4, "ev-a 학술논문 분석 가능 자료는 4건이어야 함");
check(analyzableIn("ev-b") === 1, "ev-b 분석 가능 자료는 1건이어야 함(자료 부족 시나리오)");

// 3. 정답표의 인용문이 초록·발췌에 그대로 있는지(메모는 근거가 아님)
const byId = new Map(materials.map((m) => [m.id, m]));
for (const [id, key] of Object.entries(exp.answerKey)) {
  const m = byId.get(id);
  check(!!m, `정답표의 ${id} 자료 없음`);
  if (!m) continue;
  for (const field of ["purpose", "method", "result", "limits"]) check(!!key[field], `${id}: 정답표 ${field} 비어 있음`);
  for (const q of key.anchorQuotes) {
    check(len(q) >= MIN_QUOTE_CHARS, `${id}: 인용문이 너무 짧음 "${q}"`);
    check(m.abstract.includes(q) || m.excerpt.includes(q), `${id}: 인용문이 초록·발췌에 없음 "${q}"`);
    check(!m.memo.includes(q), `${id}: 인용문이 메모에도 있음 "${q}"`);
  }
}

// 4. 메모에만 있는 문장(근거로 쓰이면 안 되는 함정)
for (const phrase of exp.memoOnlyPhrases) {
  const inMemo = materials.filter((m) => m.memo.includes(phrase));
  const inBody = materials.filter((m) => m.abstract.includes(phrase) || m.excerpt.includes(phrase));
  check(inMemo.length === 1 && inBody.length === 0, `메모 전용 문장이 아님: "${phrase}"`);
}

// 5. 조건이 다른 결과(a1·a5)와 답할 수 없는 질문
const [c1, c2] = exp.plantedConflict.materials.map((id) => byId.get(id));
check(c1.abstract.includes("유의하지 않았다") && c2.abstract.includes("유의하게 빠르게"), "a1·a5 결과 차이 설계 확인");
check(!materials.some((m) => /나트륨|섭취량/.test(m.abstract + m.excerpt + m.memo)), "답할 수 없는 질문의 내용이 자료에 있으면 안 됨");

// 6. 시나리오 입력이 자료와 맞는지
const KINDS = ["summary", "qa", "compare", "trend", "gap", "research-question"];
for (const s of exp.scenarios) {
  check(KINDS.includes(s.kind), `${s.id}: 알 수 없는 분석 종류`);
  const ids = [s.input.materialId, ...(s.input.materialIds ?? [])].filter(Boolean);
  for (const id of ids) check(byId.has(id), `${s.id}: 없는 자료 ${id}`);
  if (s.input.projectId) check(projectIds.has(s.input.projectId), `${s.id}: 없는 프로젝트`);
  if (s.kind === "compare") check(ids.length >= 2 && ids.length <= 10, `${s.id}: 비교는 2~10건`);
  if (s.kind === "qa") check(ids.length >= 1 && ids.length <= 10, `${s.id}: Q&A는 1~10건`);
}
check(KINDS.every((k) => exp.scenarios.some((s) => s.kind === k)), "6개 분석 종류마다 시나리오가 있어야 함");

// 7. 키·실제 데이터 흔적이 없는지
const raw = readFileSync(new URL("data/db.json", here), "utf-8");
check(!/AIza[0-9A-Za-z_-]{20,}|GEMINI_API_KEY|refresh_token|access_token/.test(raw), "자료 파일에 키·토큰 형태 문자열이 있으면 안 됨");

if (errors.length > 0) {
  console.error(`FAIL (${errors.length}/${checks})`);
  for (const e of errors) console.error(" -", e);
  process.exit(1);
}
console.log(`ALL PASS (${checks} checks) · 자료 ${materials.length}건 · 시나리오 ${exp.scenarios.length}개`);
