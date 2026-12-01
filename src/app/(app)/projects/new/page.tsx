import Link from "next/link";
import { createProjectAction } from "@/lib/actions";
import { requireAdmin } from "@/lib/auth/dal";

// 로그인 모드에서 요청마다 관리자 여부를 확인하도록 정적 생성하지 않는다.
export const dynamic = "force-dynamic";

export default async function NewProjectPage() {
  await requireAdmin(); // 로그인 모드에서 권한 확인(로컬 모드에서는 항상 통과)
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div>
        <Link href="/projects" className="text-sm text-navy-700 hover:underline">
          ← 프로젝트 목록으로
        </Link>
        <h1 className="mt-2 text-page-title">
          새 연구 프로젝트 만들기
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          프로젝트명, 연구 주제, 설명을 입력하세요.
        </p>
      </div>

      <form
        action={createProjectAction}
        className="flex flex-col gap-5 rounded-xl border border-slate-200 bg-white p-6"
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="name" className="text-sm font-medium text-slate-700">
            프로젝트명 <span className="text-rose-500">*</span>
          </label>
          <input
            id="name"
            name="name"
            type="text"
            required
            placeholder="예) 한중 발효음식 비교연구"
            className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="topic" className="text-sm font-medium text-slate-700">
            연구 주제 <span className="text-rose-500">*</span>
          </label>
          <input
            id="topic"
            name="topic"
            type="text"
            required
            placeholder="예) 한국 김치와 중국 파오차이의 발효 방식 비교"
            className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="description"
            className="text-sm font-medium text-slate-700"
          >
            설명
          </label>
          <textarea
            id="description"
            name="description"
            rows={5}
            placeholder="연구 배경, 목적, 범위 등을 자유롭게 작성하세요."
            className="resize-none rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Link
            href="/projects"
            className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            취소
          </Link>
          <button
            type="submit"
            className="rounded-lg bg-navy-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-600"
          >
            프로젝트 생성
          </button>
        </div>
      </form>
    </div>
  );
}
