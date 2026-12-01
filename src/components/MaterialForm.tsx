"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import {
  saveMaterialAction,
  updateMaterialAction,
  type MaterialFormField,
  type SaveMaterialActionState,
} from "@/lib/actions";
import {
  DEFAULT_MATERIAL_STATUS,
  MATERIAL_LANGUAGE_LABEL,
  MATERIAL_STATUS_LABEL,
  MATERIAL_TYPE_LABEL,
} from "@/lib/materials";
import { BIBLIO_FIELDS, type BiblioField, type MaterialType, type ResearchMaterial } from "@/lib/types";

const initialState: SaveMaterialActionState = { status: "idle", message: "" };

const INPUT_CLASS =
  "rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100";
const INPUT_ERROR_CLASS =
  "rounded-lg border border-rose-400 px-3 py-2.5 text-sm focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-100";

const RELEVANCE_OPTIONS = [
  { value: "", label: "미평가" },
  { value: "1", label: "1" },
  { value: "2", label: "2" },
  { value: "3", label: "3" },
  { value: "4", label: "4" },
  { value: "5", label: "5" },
];

function Field({
  id,
  label,
  required,
  hint,
  error,
  className = "",
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-sm font-medium text-slate-700">
        {label}{" "}
        {required ? (
          <span className="text-rose-500">*</span>
        ) : (
          <span className="text-xs font-normal text-slate-400">(선택)</span>
        )}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-rose-600">{error}</p>
      ) : (
        hint && <p className="text-xs text-slate-400">{hint}</p>
      )}
    </div>
  );
}

function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6">
      <div>
        <h2 className="font-semibold text-slate-900">{title}</h2>
        {description && (
          <p className="mt-0.5 text-xs text-slate-500">{description}</p>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

// 상세 서지정보: 자료 유형마다 주로 쓰는 항목과 이름. 목록에 없는 유형(웹·영상 등)이나
// 유형을 고르지 않았으면 모든 항목을 보여 준다. 값이 이미 있는 항목은 유형과 관계없이 늘 보인다.
const BIBLIO_BY_TYPE: Partial<Record<MaterialType, BiblioField[]>> = {
  "journal-article": ["journalName", "volume", "issue", "pages", "doi"],
  thesis: ["publisher", "publicationPlace", "pages", "doi"],
  book: ["publisher", "publicationPlace", "volume", "pages", "doi"],
  report: ["publisher", "publicationPlace", "pages", "doi"],
  news: ["journalName", "pages"],
};

const BIBLIO_LABEL: Record<BiblioField, string> = {
  journalName: "학술지명",
  volume: "권",
  issue: "호",
  pages: "페이지",
  doi: "DOI",
  publisher: "출판사",
  publicationPlace: "발행지",
};

// 유형에 따라 이름만 바꾸는 항목
function biblioLabel(field: BiblioField, type: string): string {
  if (field === "journalName" && type === "news") return "매체명";
  if (field === "publisher" && type === "thesis") return "학위 수여 기관";
  if (field === "publisher" && type === "report") return "발행 기관";
  return BIBLIO_LABEL[field];
}

const BIBLIO_PLACEHOLDER: Record<BiblioField, string> = {
  journalName: "예) 한국식생활문화학회지",
  volume: "예) 38",
  issue: "예) 2",
  pages: "예) 115-130",
  doi: "예) 10.1234/abcd.2023.001",
  publisher: "예) 가상출판사",
  publicationPlace: "예) 서울",
};

// 수정할 자료의 저장값을 입력칸 문자열로 바꾼다.
function toFormValues(
  material: ResearchMaterial
): Record<MaterialFormField, string> {
  return {
    title: material.title,
    authors: material.authors,
    materialType: material.materialType ?? "",
    language: material.language ?? "",
    year: material.year,
    source: material.source,
    url: material.url,
    abstract: material.abstract,
    keywords: material.keywords,
    tags: material.tags,
    relevance: material.relevance ? String(material.relevance) : "",
    status: material.status,
    memo: material.memo,
    excerpt: material.excerpt,
    chapterSection: material.chapterSection,
    journalName: material.journalName,
    volume: material.volume,
    issue: material.issue,
    pages: material.pages,
    doi: material.doi,
    publisher: material.publisher,
    publicationPlace: material.publicationPlace,
  };
}

/**
 * 연구 자료 등록·수정 폼. material을 넘기면 수정 모드로, 저장값이 입력칸에 채워지고
 * 저장 시 같은 자료를 고친다(새 자료를 만들지 않음).
 */
export default function MaterialForm({
  projectId,
  material,
  returnTo,
}: {
  projectId: string;
  material?: ResearchMaterial;
  // 저장·취소 후 돌아갈 화면(라이브러리). 없으면 프로젝트 상세 화면.
  returnTo?: string;
}) {
  const isEdit = !!material;
  const boundAction = material
    ? updateMaterialAction.bind(null, projectId, material.id)
    : saveMaterialAction.bind(null, projectId);
  const [state, formAction, isPending] = useActionState(
    boundAction,
    initialState
  );
  const initialValues = material ? toFormValues(material) : undefined;

  // 저장에 실패하면 서버가 돌려준 입력값으로 다시 채운다(폼 제출 후 자동 초기화 대비).
  const value = (field: MaterialFormField) =>
    state.status === "error"
      ? state.values?.[field] ?? ""
      : initialValues?.[field] ?? "";
  const error = (field: MaterialFormField) => state.fieldErrors?.[field];
  const inputClass = (field: MaterialFormField) =>
    error(field) ? INPUT_ERROR_CLASS : INPUT_CLASS;
  // 상세 서지정보 표시용: 고른 자료 유형과 '모든 항목 보기'
  // 사용자가 고른 유형은 그때의 저장 결과(state)와 함께 기억한다. 저장을 누르면(성공·실패) 폼과
  // 선택 상자가 결과값으로 다시 채워지므로, 그 뒤에는 선택 상자의 값(value)을 따른다.
  const [typeChoice, setTypeChoice] = useState({ after: state, value: value("materialType") });
  const materialType = typeChoice.after === state ? typeChoice.value : value("materialType");
  const [showAllBiblio, setShowAllBiblio] = useState(false);
  const typeFields = BIBLIO_BY_TYPE[materialType as MaterialType];
  const biblioVisible = (field: BiblioField) =>
    showAllBiblio || !typeFields || typeFields.includes(field) || !!value(field) || !!error(field);
  const projectHref = `/projects/${projectId}`;
  const cancelHref =
    returnTo ??
    (material ? `${projectHref}#material-${material.id}` : projectHref);

  // 저장 버튼은 폼 맨 아래에 있으므로, 결과가 나오면 안내가 보이는 위치로 이동한다.
  // 오류가 있으면 첫 번째 오류 입력칸으로, 성공하면 폼 맨 위 완료 메시지로.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "idle") return;
    const firstErrorField = Object.keys(state.fieldErrors ?? {})[0];
    const target = firstErrorField
      ? document.getElementById(firstErrorField) ??
        document.querySelector<HTMLElement>(`[name="${firstErrorField}"]`)
      : null;
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.focus({ preventScroll: true });
    } else {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [state]);

  return (
    <form
      ref={formRef}
      action={formAction}
      noValidate
      className="flex scroll-mt-24 flex-col gap-6"
    >
      {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
      {state.status === "success" && (
        <div className="flex flex-col gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 sm:flex-row sm:items-center sm:justify-between">
          <span>{state.message} 이어서 다른 자료를 등록할 수 있습니다.</span>
          <Link href={projectHref} className="font-semibold hover:underline">
            자료 목록 보기 →
          </Link>
        </div>
      )}
      {state.status === "error" && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {state.message}
        </div>
      )}

      <FormSection
        title="기본 정보"
        description={isEdit ? undefined : "자료 제목만 있어도 저장할 수 있습니다."}
      >
        <Field id="title" label="자료 제목" required error={error("title")} className="sm:col-span-2">
          <input
            id="title"
            name="title"
            type="text"
            defaultValue={value("title")}
            placeholder="예) 한국 김치와 중국 파오차이의 발효 방식 비교"
            className={inputClass("title")}
          />
        </Field>
        <Field id="authors" label="저자" error={error("authors")}>
          <input
            id="authors"
            name="authors"
            type="text"
            defaultValue={value("authors")}
            placeholder="예) 홍길동, 王明"
            className={inputClass("authors")}
          />
        </Field>
        <Field id="year" label="발행 연도" error={error("year")}>
          <input
            id="year"
            name="year"
            type="text"
            inputMode="numeric"
            defaultValue={value("year")}
            placeholder="예) 2023"
            className={inputClass("year")}
          />
        </Field>
        <Field id="materialType" label="자료 유형" error={error("materialType")}>
          <select
            // 저장 실패 후 폼이 다시 채워질 때 선택 상자도 입력값으로 돌아오도록, 기본값이 바뀌면 새로 그린다.
            key={`materialType:${value("materialType")}`}
            id="materialType"
            name="materialType"
            defaultValue={value("materialType")}
            onChange={(e) => setTypeChoice({ after: state, value: e.target.value })}
            className={`bg-white ${inputClass("materialType")}`}
          >
            <option value="">선택 안 함</option>
            {Object.entries(MATERIAL_TYPE_LABEL).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="language" label="언어" error={error("language")}>
          <select
            // 저장 실패 후 폼이 다시 채워질 때 선택 상자도 입력값으로 돌아오도록, 기본값이 바뀌면 새로 그린다.
            key={`language:${value("language")}`}
            id="language"
            name="language"
            defaultValue={value("language")}
            className={`bg-white ${inputClass("language")}`}
          >
            <option value="">선택 안 함</option>
            {Object.entries(MATERIAL_LANGUAGE_LABEL).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="source" label="출처" hint="자유 형식 출처 · 학술지명·권호 등은 아래 상세 서지정보에" error={error("source")}>
          <input
            id="source"
            name="source"
            type="text"
            defaultValue={value("source")}
            placeholder="예) 한국식생활문화학회지 38권 2호"
            className={inputClass("source")}
          />
        </Field>
        <Field id="url" label="URL" error={error("url")}>
          <input
            id="url"
            name="url"
            type="url"
            defaultValue={value("url")}
            placeholder="https://"
            className={inputClass("url")}
          />
        </Field>
      </FormSection>

      <FormSection
        title="상세 서지정보"
        description="본문 인용·각주·참고문헌을 만들 때 쓰입니다. 모두 선택 항목이며, 자료 유형에 맞는 항목을 먼저 보여 줍니다."
      >
        {BIBLIO_FIELDS.map((field) => (
          // 숨긴 항목도 폼에 남겨 두어(값 유지) 유형을 바꿔도 입력한 값이 지워지지 않게 한다.
          <div key={field} className={biblioVisible(field) ? "" : "hidden"}>
            <Field
              id={field}
              label={biblioLabel(field, materialType)}
              hint={field === "doi" ? "10.xxxx/…, https://doi.org/…, doi:… 형식 모두 가능" : undefined}
              error={error(field)}
            >
              <input
                id={field}
                name={field}
                type="text"
                defaultValue={value(field)}
                placeholder={BIBLIO_PLACEHOLDER[field]}
                className={inputClass(field)}
              />
            </Field>
          </div>
        ))}
        {typeFields && !showAllBiblio && BIBLIO_FIELDS.some((field) => !biblioVisible(field)) && (
          <button
            type="button"
            onClick={() => setShowAllBiblio(true)}
            className="self-start text-xs font-medium text-navy-700 hover:underline sm:col-span-2"
          >
            모든 서지 항목 보기
          </button>
        )}
      </FormSection>

      <FormSection title="내용" description="초록과 키워드는 나중에 AI 분석에 활용됩니다.">
        <Field id="abstract" label="초록" error={error("abstract")} className="sm:col-span-2">
          <textarea
            id="abstract"
            name="abstract"
            rows={5}
            defaultValue={value("abstract")}
            className={`resize-y ${inputClass("abstract")}`}
          />
        </Field>
        <Field id="keywords" label="키워드" hint="쉼표(,)로 구분" error={error("keywords")}>
          <input
            id="keywords"
            name="keywords"
            type="text"
            defaultValue={value("keywords")}
            placeholder="예) 김치, 발효, 식문화"
            className={inputClass("keywords")}
          />
        </Field>
        <Field id="tags" label="태그" hint="쉼표(,)로 구분 · 나만의 분류" error={error("tags")}>
          <input
            id="tags"
            name="tags"
            type="text"
            defaultValue={value("tags")}
            placeholder="예) 비교연구, 핵심자료"
            className={inputClass("tags")}
          />
        </Field>
      </FormSection>

      <FormSection title="연구 활용" description="이 자료를 내 논문에 어떻게 쓸지 정리합니다.">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-sm font-medium text-slate-700">
            연구 관련도{" "}
            <span className="text-xs font-normal text-slate-400">(선택)</span>
          </legend>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {RELEVANCE_OPTIONS.map((option) => (
              <label key={option.value} className="cursor-pointer">
                <input
                  type="radio"
                  name="relevance"
                  value={option.value}
                  defaultChecked={value("relevance") === option.value}
                  className="peer sr-only"
                />
                <span className="inline-flex min-w-10 items-center justify-center rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 transition-colors peer-checked:border-navy-600 peer-checked:bg-navy-50 peer-checked:font-semibold peer-checked:text-navy-800 peer-focus-visible:ring-2 peer-focus-visible:ring-navy-100 hover:bg-slate-50">
                  {option.label}
                </span>
              </label>
            ))}
          </div>
          {error("relevance") ? (
            <p className="text-xs text-rose-600">{error("relevance")}</p>
          ) : (
            <p className="text-xs text-slate-400">5점일수록 내 연구와 밀접한 자료</p>
          )}
        </fieldset>
        <Field id="status" label="연구 상태" error={error("status")}>
          <select
            // 저장 실패 후 폼이 다시 채워질 때 선택 상자도 입력값으로 돌아오도록, 기본값이 바뀌면 새로 그린다.
            key={`status:${value("status")}`}
            id="status"
            name="status"
            defaultValue={value("status") || DEFAULT_MATERIAL_STATUS}
            className={`bg-white ${inputClass("status")}`}
          >
            {Object.entries(MATERIAL_STATUS_LABEL).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="chapterSection"
          label="논문 활용 장·절"
          error={error("chapterSection")}
          className="sm:col-span-2"
        >
          <input
            id="chapterSection"
            name="chapterSection"
            type="text"
            defaultValue={value("chapterSection")}
            placeholder="예) Ⅱ-1 선행연구 / Ⅲ-2 발효 방식 비교"
            className={inputClass("chapterSection")}
          />
        </Field>
        <Field id="memo" label="나의 관점 및 연구 메모" error={error("memo")} className="sm:col-span-2">
          <textarea
            id="memo"
            name="memo"
            rows={5}
            defaultValue={value("memo")}
            placeholder="이 자료에서 무엇을 가져올지, 내 논지와 어디서 만나거나 어긋나는지 적어 두세요."
            className={`resize-y ${inputClass("memo")}`}
          />
        </Field>
        <Field id="excerpt" label="본문 발췌" error={error("excerpt")} className="sm:col-span-2">
          <textarea
            id="excerpt"
            name="excerpt"
            rows={6}
            defaultValue={value("excerpt")}
            placeholder="인용하거나 근거로 쓸 핵심 문단을 붙여 넣으세요."
            className={`resize-y ${inputClass("excerpt")}`}
          />
        </Field>
      </FormSection>

      <div className="flex justify-end gap-2">
        <Link
          href={cancelHref}
          className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          취소
        </Link>
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "저장 중..." : isEdit ? "수정 내용 저장" : "자료 저장"}
        </button>
      </div>
    </form>
  );
}
