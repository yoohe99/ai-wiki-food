import { NextResponse } from "next/server";
import { getApiDenial } from "@/lib/auth/dal";
import { CITATION_STYLE_IDS, type CitationStyleId } from "@/lib/bibliography/styles";
import { buildThesisHwpx } from "@/lib/hwpx/buildThesisHwpx";
import { sanitizeFolderName } from "@/lib/obsidian/paths";
import { getStore } from "@/lib/storage";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  // 로그인 모드: 논문 내보내기는 개인 기능(비로그인 401, 권한 없음 403).
  const authDenied = await getApiDenial("personal");
  if (authDenied) return authDenied;
  const { id } = await params;
  const store = getStore();

  const project = await store.getProject(id);
  if (!project) {
    return NextResponse.json(
      { message: "프로젝트를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const thesis = await store.getThesis(id);
  if (!thesis) {
    return NextResponse.json(
      { message: "저장된 논문 정보가 없습니다. 먼저 논문 정보를 저장하세요." },
      { status: 404 }
    );
  }

  // 인용된 자료는 다른 프로젝트 자료일 수도 있어 Library 전체에서 찾는다(인용되지 않은 자료는 넣지 않음).
  const materials = await store.listAllMaterials();
  // 인용 스타일: ?style=author-year | numeric (없거나 모르는 값이면 저자-연도)
  const requested = new URL(request.url).searchParams.get("style") ?? "";
  const styleId: CitationStyleId = (CITATION_STYLE_IDS as string[]).includes(requested)
    ? (requested as CitationStyleId)
    : "author-year";

  let bytes: Uint8Array;
  try {
    bytes = buildThesisHwpx(thesis, materials, { styleId });
  } catch (err) {
    return NextResponse.json(
      {
        message: `HWPX 생성에 실패했습니다: ${
          err instanceof Error ? err.message : String(err)
        }`,
      },
      { status: 500 }
    );
  }

  // 파일명에 사용할 수 없는 문자(\/:*?"<>|)를 제거한다. 제목이 비어 있으면
  // sanitizeFolderName의 기본값으로 대체된다.
  const safeTitle = sanitizeFolderName(thesis.title || project.name);
  const fileName = `${safeTitle}.hwpx`;

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/hwp+zip",
      "Content-Disposition": `attachment; filename="thesis.hwpx"; filename*=UTF-8''${encodeURIComponent(
        fileName
      )}`,
    },
  });
}
