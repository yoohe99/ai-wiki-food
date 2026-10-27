import WriteForm from "@/app/write/WriteForm";
import { getGeminiEnv } from "@/lib/ai/env";
import { getStore } from "@/lib/storage";

// 서버에 설정된 API 키 여부와 최신 프로젝트 목록을 매 요청마다 확인해야 하므로
// 동적 렌더링을 사용한다.
export const dynamic = "force-dynamic";

export default async function WritePage() {
  const aiConnected = !!getGeminiEnv();
  const projects = (await getStore().listProjects()).map((project) => ({
    id: project.id,
    name: project.name,
  }));

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">AI 글쓰기</h1>
        <p className="mt-1 text-sm text-slate-600">
          연구 주제, 작성할 글의 종류, 핵심 내용을 입력하면 AI가 초안을
          작성합니다.
        </p>
      </div>

      {aiConnected ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          AI 글쓰기 기능이 연결되어 있습니다. 생성된 초안은 참고용이며,
          인용·출처·통계는 반드시 직접 확인한 뒤 사용하세요.
        </div>
      ) : (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
          현재 실제 AI 글 생성 기능은 연결되어 있지 않습니다. 서버에{" "}
          <code>GEMINI_API_KEY</code> 환경변수를 설정하면 실제 AI가 초안을
          작성합니다.
        </div>
      )}

      <WriteForm projects={projects} />
    </div>
  );
}
