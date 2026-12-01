"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { CITATION_DISCLAIMER, QUOTE_STATUS_LABEL } from "@/lib/ai/analysis/citations";
import { EXCLUSION_REASON_LABEL } from "@/lib/ai/analysis/evidence";
import {
  GROUNDED_BASIS_LABEL,
  GROUNDED_FLAG_LABEL,
  GROUNDED_LENGTHS,
  GROUNDED_STATUS_LABEL,
  GROUNDED_WRITING_TYPES,
  type GroundedDraftResult,
  type GroundedSentence,
  type GroundedSentenceStatus,
  type GroundedSource,
} from "@/lib/ai/writing/groundedTypes";
import { biblioSummary, doiUrl } from "@/lib/materials";
import { applyCitationStyle, UNCITED_REASON_LABEL } from "@/lib/bibliography/applyToDraft";
import { fieldLabel, REFERENCE_KIND_LABEL } from "@/lib/bibliography/references";
import { CITATION_STYLE_IDS, CITATION_STYLES, type CitationStyleId } from "@/lib/bibliography/styles";

// 자료 기반 AI 글쓰기 결과 화면. 기존 글쓰기 결과(초안 상자)와 별도로 보여 준다.
// - 본문: 문장마다 상태 색과 근거 번호를 붙이고, 문장을 누르면 그 문장의 근거를 원문과 대조해 볼 수 있다.
// - 확인이 필요한 문장, 자료 간 차이, 근거 부족, 사용한 자료(서지정보)를 차례로 보여 준다.
// - 본문 인용 스타일(STEP 10-6): [M1] 근거 ID 그대로 / 저자-연도 / 번호. 원래 결과는 바꾸지 않고 화면 표시와 복사만 바꾼다.

type ViewStyle = "ids" | CitationStyleId;

const STATUS_STYLE: Record<GroundedSentenceStatus, { text: string; badge: string }> = {
  supported: { text: "", badge: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  "needs-check": {
    text: "bg-amber-50 decoration-amber-400 underline decoration-dotted underline-offset-4",
    badge: "border-amber-200 bg-amber-50 text-amber-800",
  },
  "no-evidence": {
    text: "bg-rose-50 decoration-rose-400 underline decoration-wavy underline-offset-4",
    badge: "border-rose-200 bg-rose-50 text-rose-700",
  },
  unverifiable: {
    text: "bg-rose-50 decoration-rose-400 underline decoration-wavy underline-offset-4",
    badge: "border-rose-200 bg-rose-50 text-rose-700",
  },
  memo: {
    text: "bg-navy-50 decoration-navy-300 underline decoration-dotted underline-offset-4",
    badge: "border-navy-200 bg-navy-50 text-navy-800",
  },
};

type SentenceKey = string; // "p0-s1" 또는 "c0"

function StatusBadge({ status }: { status: GroundedSentenceStatus }) {
  return (
    <span className={`inline-block rounded border px-1.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status].badge}`}>
      {GROUNDED_STATUS_LABEL[status]}
    </span>
  );
}

function RefBadges({ sentence }: { sentence: GroundedSentence }) {
  if (sentence.sources.length === 0 && sentence.invalidRefs.length === 0) return null;
  return (
    <span className="ml-0.5 whitespace-nowrap">
      {sentence.sources.map((s) => (
        <span key={s.ref} className="ml-0.5 rounded bg-navy-100 px-1 text-[11px] font-semibold text-navy-800">
          {s.ref}
        </span>
      ))}
      {sentence.invalidRefs.map((ref) => (
        <span
          key={ref}
          title="선택한 자료에 없는 번호입니다"
          className="ml-0.5 rounded bg-rose-100 px-1 text-[11px] font-semibold text-rose-700 line-through"
        >
          {ref}
        </span>
      ))}
    </span>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
      {children}
    </section>
  );
}

// 인용문이 원문에서 확인되면 그 부분을 강조해 보여 준다.
function Highlighted({ text, quotes }: { text: string; quotes: string[] }) {
  const needle = quotes.find((q) => q && text.includes(q));
  if (!needle) return <>{text}</>;
  const at = text.indexOf(needle);
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded bg-yellow-200 px-0.5">{needle}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

function SourceText({ source, quotes }: { source: GroundedSource; quotes: string[] }) {
  return (
    <div className="flex flex-col gap-2 text-xs leading-relaxed text-slate-700">
      <div>
        <p className="font-semibold text-slate-600">초록 (자료 내용)</p>
        <p className="whitespace-pre-wrap break-words">
          {source.abstract ? <Highlighted text={source.abstract} quotes={quotes} /> : "(없음)"}
        </p>
      </div>
      <div>
        <p className="font-semibold text-slate-600">본문 발췌 (자료 내용)</p>
        <p className="whitespace-pre-wrap break-words">
          {source.excerpt ? <Highlighted text={source.excerpt} quotes={quotes} /> : "(없음)"}
        </p>
      </div>
      <div className="rounded border border-navy-100 bg-navy-50/60 p-2">
        <p className="font-semibold text-navy-800">사용자 메모 — 연구자 개인의 해석이며 자료의 내용이 아님</p>
        <p className="whitespace-pre-wrap break-words">{source.memo || "(없음)"}</p>
      </div>
      {source.truncated && (
        <p className="text-amber-700">길이 제한으로 AI에는 일부만 전달되었습니다. 위 내용은 AI에 전달된 부분입니다.</p>
      )}
    </div>
  );
}

function SentenceCheck({
  sentence,
  sources,
  onClose,
}: {
  sentence: GroundedSentence;
  sources: GroundedSource[];
  onClose: () => void;
}) {
  return (
    <div
      role="region"
      aria-label="문장 근거 확인"
      className="flex flex-col gap-3 rounded-lg border border-navy-200 bg-navy-50/40 p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-navy-950">문장 근거 확인</p>
        <button type="button" onClick={onClose} className="text-xs text-slate-500 hover:text-slate-800">
          닫기
        </button>
      </div>
      <p className="break-words rounded bg-white p-2 text-sm text-slate-800">{sentence.display}</p>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <StatusBadge status={sentence.status} />
        {GROUNDED_BASIS_LABEL[sentence.basis] !== GROUNDED_STATUS_LABEL[sentence.status] && (
          <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-slate-600">
            {GROUNDED_BASIS_LABEL[sentence.basis]}
          </span>
        )}
      </div>
      {sentence.flags.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-amber-800">
          {sentence.flags.map((f) => (
            <li key={f}>{GROUNDED_FLAG_LABEL[f]}</li>
          ))}
        </ul>
      )}
      {sentence.invalidRefs.length > 0 && (
        <p className="text-xs text-rose-700">
          {sentence.invalidRefs.join(", ")}: 선택한 자료에 없는 번호라 유효한 출처로 인정하지 않았습니다.
        </p>
      )}
      {sentence.sources.length === 0 && sentence.invalidRefs.length === 0 && (
        <p className="text-xs text-rose-700">이 문장에는 근거 자료 번호가 없습니다. 자료로 확인한 뒤 사용하세요.</p>
      )}
      {sentence.quotes.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs">
          {sentence.quotes.map((q, i) => (
            <li key={i} className="break-words">
              <span className="font-semibold">{q.ref}</span> 인용 &ldquo;{q.quote}&rdquo; —{" "}
              <span className={q.status === "verified" ? "text-emerald-700" : "text-amber-800"}>
                {QUOTE_STATUS_LABEL[q.status]}
                {q.foundIn === "abstract" ? " (초록)" : q.foundIn === "excerpt" ? " (본문 발췌)" : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      {sentence.sources.map((s) => {
        const source = sources.find((x) => x.ref === s.ref);
        if (!source) return null;
        return (
          <details key={s.ref} open className="rounded border border-slate-200 bg-white p-3">
            <summary className="cursor-pointer break-words text-xs font-semibold text-slate-700">
              {s.ref} {source.title}
              {source.authors || source.year ? ` — ${[source.authors, source.year].filter(Boolean).join(", ")}` : ""}
            </summary>
            <div className="mt-2">
              <SourceText
                source={source}
                quotes={sentence.quotes.filter((q) => q.ref === s.ref && q.status === "verified").map((q) => q.quote)}
              />
            </div>
          </details>
        );
      })}
    </div>
  );
}

function plainText(result: GroundedDraftResult): string {
  const body = result.paragraphs.map((p) => p.sentences.map((s) => s.text).join(" ")).join("\n\n");
  const refs = result.sources
    .map((s) => {
      const biblio = biblioSummary(s);
      return `[${s.ref}] ${[s.authors, s.year && `(${s.year})`, s.title, biblio, s.doi && `DOI ${s.doi}`]
        .filter(Boolean)
        .join(" ")}`;
    })
    .join("\n");
  return `${body}\n\n[근거 자료]\n${refs}`;
}

export default function GroundedDraftView({ result }: { result: GroundedDraftResult }) {
  const [active, setActive] = useState<SentenceKey | null>(null);
  const [openSource, setOpenSource] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [viewStyle, setViewStyle] = useState<ViewStyle>("ids");
  const cited = useMemo(
    () => (viewStyle === "ids" ? null : applyCitationStyle(result, viewStyle)),
    [result, viewStyle]
  );
  const incomplete = cited?.references.filter((r) => r.missing.length > 0) ?? [];

  const keyed: { key: SentenceKey; sentence: GroundedSentence }[] = [
    ...result.paragraphs.flatMap((p, pi) => p.sentences.map((sentence, si) => ({ key: `p${pi}-s${si}`, sentence }))),
    ...result.conflicts.map((sentence, ci) => ({ key: `c${ci}`, sentence })),
  ];
  const activeSentence = keyed.find((k) => k.key === active)?.sentence ?? null;
  const flagged = keyed.filter((k) => !k.key.startsWith("c") && k.sentence.status !== "supported");
  const { stats } = result;

  function toggle(key: SentenceKey) {
    setActive((cur) => (cur === key ? null : key));
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(cited ? cited.fullText : plainText(result));
      setCopyMessage(cited ? "본문과 참고문헌을 복사했습니다." : "본문과 근거 자료 목록을 복사했습니다.");
    } catch {
      setCopyMessage("복사하지 못했습니다. 본문을 직접 선택해 복사하세요.");
    }
  }

  const check = activeSentence && (
    <SentenceCheck sentence={activeSentence} sources={result.sources} onClose={() => setActive(null)} />
  );

  return (
    <div className="flex flex-col gap-5 rounded-xl border border-emerald-200 bg-white p-6">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          <h2 className="text-sm font-semibold text-emerald-700">자료 기반 초안</h2>
        </div>
        <p className="break-words text-xs text-slate-500">
          {GROUNDED_WRITING_TYPES[result.writingType]} · {GROUNDED_LENGTHS[result.length]} · 주제: {result.topic}
        </p>
      </div>

      <p className="text-xs text-slate-400">
        AI가 작성한 참고용 초안입니다. {CITATION_DISCLAIMER}
      </p>

      <div aria-label="문장 상태 요약" className="flex flex-wrap gap-1.5 text-xs">
        <span className="rounded border border-slate-200 px-1.5 py-0.5 text-slate-600">문장 {stats.sentences}개</span>
        <span className={`rounded border px-1.5 py-0.5 ${STATUS_STYLE.supported.badge}`}>출처 확인 {stats.supported}</span>
        {stats.needsCheck > 0 && (
          <span className={`rounded border px-1.5 py-0.5 ${STATUS_STYLE["needs-check"].badge}`}>확인 필요 {stats.needsCheck}</span>
        )}
        {stats.noEvidence > 0 && (
          <span className={`rounded border px-1.5 py-0.5 ${STATUS_STYLE["no-evidence"].badge}`}>근거 확인 필요 {stats.noEvidence}</span>
        )}
        {stats.unverifiable > 0 && (
          <span className={`rounded border px-1.5 py-0.5 ${STATUS_STYLE.unverifiable.badge}`}>출처 확인 불가 {stats.unverifiable}</span>
        )}
        {stats.memo > 0 && (
          <span className={`rounded border px-1.5 py-0.5 ${STATUS_STYLE.memo.badge}`}>사용자 메모 기반 {stats.memo}</span>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <div role="radiogroup" aria-label="본문 인용 스타일" className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-1 font-medium text-slate-600">본문 인용</span>
          {(["ids", ...CITATION_STYLE_IDS] as ViewStyle[]).map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={viewStyle === id}
              onClick={() => {
                setViewStyle(id);
                setCopyMessage(null);
              }}
              className={`rounded-full border px-2.5 py-1 font-medium transition-colors ${
                viewStyle === id
                  ? "border-navy-700 bg-navy-700 text-white"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {id === "ids" ? "근거 ID [M1]" : CITATION_STYLES[id].label}
            </button>
          ))}
        </div>
        {cited && (
          <p className="text-xs text-slate-500">
            {CITATION_STYLES[cited.styleId].description} 일반적인 형식이며, 특정 학술지의 투고 규정과 같다고 보장하지
            않습니다. 근거 ID는 지워지지 않으며 &lsquo;근거 ID [M1]&rsquo;로 돌아가 다시 볼 수 있습니다.
          </p>
        )}
        <div aria-label="생성된 본문" className="flex flex-col gap-3 rounded-lg bg-slate-50 p-4 text-sm leading-7 text-slate-800">
          {result.paragraphs.map((p, pi) => (
            <p key={pi} className="break-words">
              {p.sentences.map((s, si) => {
                const key = `p${pi}-s${si}`;
                return (
                  <span key={key}>
                    {/* <button>은 줄 안에서 이어 흐르지 않아 문단이 끊겨 보이므로, 키보드로도 누를 수 있는 span을 쓴다. */}
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={() => toggle(key)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          toggle(key);
                        }
                      }}
                      aria-pressed={active === key}
                      title={`${GROUNDED_STATUS_LABEL[s.status]} — 눌러서 근거 확인`}
                      className={`cursor-pointer rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-300 ${
                        STATUS_STYLE[s.status].text
                      } ${active === key ? "ring-2 ring-navy-300" : "hover:bg-navy-50"}`}
                    >
                      {cited ? (
                        cited.paragraphs[pi][si]
                      ) : (
                        <>
                          {s.display}
                          <RefBadges sentence={s} />
                        </>
                      )}
                    </span>{" "}
                  </span>
                );
              })}
            </p>
          ))}
        </div>
        <p className="text-xs text-slate-500">
          문장을 누르면 연결된 자료의 원문(초록·발췌)과 대조해 볼 수 있습니다. 색이 칠해진 문장은 확인이 필요합니다.
        </p>
        {active && !active.startsWith("c") && check}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={copy}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {cited ? "본문과 참고문헌 복사" : "본문과 근거 목록 복사"}
          </button>
          {copyMessage && <span className="text-xs text-slate-500">{copyMessage}</span>}
        </div>
      </div>

      {cited && (
        <Section title={`참고문헌 (${cited.references.length})`}>
          {cited.references.length === 0 ? (
            <p className="text-xs text-slate-500">본문에서 인용된 자료가 없어 참고문헌을 만들지 않았습니다.</p>
          ) : (
            <ol aria-label="참고문헌" className="flex flex-col gap-2">
              {cited.references.map((r) => (
                <li key={r.materialId} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <p className="break-words text-sm leading-6 text-slate-800">
                    {r.label && <span className="mr-1 font-semibold">{r.label}</span>}
                    {r.text}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-slate-500">
                    <span className="rounded bg-navy-100 px-1 font-semibold text-navy-800">{r.refs.join(", ")}</span>
                    <span>{REFERENCE_KIND_LABEL[r.kind]}</span>
                    <span>· 본문 {r.citationCount}문장에서 인용</span>
                  </p>
                  {r.missing.length > 0 && (
                    <p className="mt-1 text-amber-800">
                      서지정보 불완전 — 비어 있는 항목: {r.missing.map((f) => fieldLabel(f, r.kind)).join(", ")}. 자료
                      수정 화면에서 채워 주세요.
                    </p>
                  )}
                </li>
              ))}
            </ol>
          )}
          {incomplete.length > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              서지정보가 불완전한 자료 {incomplete.length}건이 있습니다. 빠진 항목은 임의로 채우지 않고
              &lsquo;[… 확인 필요]&rsquo;로 표시했습니다.
            </p>
          )}
          {cited.uncited.length > 0 && (
            <div className="flex flex-col gap-1">
              <p className="text-xs font-semibold text-slate-600">참고문헌에서 제외한 자료 ({cited.uncited.length})</p>
              <ul aria-label="인용되지 않은 자료" className="list-disc pl-5 text-xs text-slate-600">
                {cited.uncited.map(({ source, reason }) => (
                  <li key={source.ref} className="break-words">
                    {source.ref} {source.title || "(제목 없음)"} — {UNCITED_REASON_LABEL[reason]}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>
      )}

      <Section title={`확인이 필요한 문장 (${flagged.length})`}>
        {flagged.length === 0 ? (
          <p className="text-xs text-slate-500">모든 문장에 선택한 자료의 근거 번호가 있고, 인용문도 원문에서 확인되었습니다.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {flagged.map(({ key, sentence }) => (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => toggle(key)}
                  className="flex w-full flex-col items-start gap-1 rounded-lg border border-slate-200 px-3 py-2 text-left text-xs hover:bg-slate-50 sm:flex-row sm:items-center"
                >
                  <StatusBadge status={sentence.status} />
                  <span className="min-w-0 flex-1 break-words text-slate-700">{sentence.display}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {result.conflicts.length > 0 && (
        <Section title="자료 간 서로 다른 주장">
          <ul className="flex flex-col gap-1.5">
            {result.conflicts.map((s, ci) => (
              <li key={ci}>
                <button
                  type="button"
                  onClick={() => toggle(`c${ci}`)}
                  aria-pressed={active === `c${ci}`}
                  className="flex w-full flex-col items-start gap-1 rounded-lg border border-slate-200 px-3 py-2 text-left text-xs hover:bg-slate-50"
                >
                  <span className="break-words text-slate-700">
                    {s.display}
                    <RefBadges sentence={s} />
                  </span>
                  {s.status !== "supported" && <StatusBadge status={s.status} />}
                </button>
              </li>
            ))}
          </ul>
          {active?.startsWith("c") && check}
        </Section>
      )}

      {result.insufficientEvidence.length > 0 && (
        <Section title="근거가 부족한 내용">
          <ul className="list-disc pl-5 text-xs text-slate-700">
            {result.insufficientEvidence.map((t, i) => (
              <li key={i} className="break-words">{t}</li>
            ))}
          </ul>
        </Section>
      )}

      <Section title={`사용된 자료 (${result.sources.length})`}>
        <ul className="flex flex-col gap-2">
          {result.sources.map((s) => {
            const biblio = biblioSummary(s);
            return (
              <li key={s.ref} className="rounded-lg border border-slate-200 p-3 text-xs">
                <div className="flex items-start gap-2">
                  <span className="shrink-0 rounded bg-navy-100 px-1.5 py-0.5 font-semibold text-navy-800">{s.ref}</span>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium text-slate-800">{s.title || "(제목 없음)"}</p>
                    <p className="break-words text-slate-600">
                      {[s.authors || "저자 미입력", s.year || "연도 미입력", s.typeLabel].filter(Boolean).join(" · ")}
                    </p>
                    {biblio && <p className="break-words text-slate-600">{biblio}</p>}
                    {s.doi && (
                      <p className="break-all">
                        <a href={doiUrl(s.doi)} target="_blank" rel="noreferrer" className="text-navy-700 hover:underline">
                          DOI {s.doi}
                        </a>
                      </p>
                    )}
                    {s.url && (
                      <p className="break-all">
                        <a href={s.url} target="_blank" rel="noreferrer" className="text-navy-700 hover:underline">
                          {s.url}
                        </a>
                      </p>
                    )}
                    <p className={s.usedCount > 0 ? "mt-1 text-slate-500" : "mt-1 text-amber-700"}>
                      {s.usedCount > 0 ? `본문·차이 설명 ${s.usedCount}문장에서 근거로 사용` : "본문에서 근거로 사용되지 않음"}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => setOpenSource((cur) => (cur === s.ref ? null : s.ref))}
                        aria-expanded={openSource === s.ref}
                        className="font-medium text-navy-700 hover:underline"
                      >
                        {openSource === s.ref ? "원문 닫기" : "원문 다시 보기"}
                      </button>
                      {s.projectId && (
                        <Link href={`/projects/${s.projectId}#material-${s.materialId}`} className="font-medium text-slate-500 hover:underline">
                          자료 보기
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
                {openSource === s.ref && (
                  <div className="mt-2 border-t border-slate-100 pt-2">
                    <SourceText source={s} quotes={[]} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-slate-400">서지정보는 AI가 아니라 등록된 자료에서 가져왔습니다.</p>
        {result.excluded.length > 0 && (
          <ul className="list-disc pl-5 text-xs text-amber-700">
            {result.excluded.map((x) => (
              <li key={x.materialId} className="break-words">
                {x.title || x.materialId}: {EXCLUSION_REASON_LABEL[x.reason]}으로 이번 글에 포함되지 않음
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
