import { NextResponse } from "next/server";
import { buildThesisHwpx } from "@/lib/hwpx/buildThesisHwpx";
import { sanitizeFolderName } from "@/lib/obsidian/paths";
import { getStore } from "@/lib/storage";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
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

  const materials = await store.listMaterials(id);

  let bytes: Uint8Array;
  try {
    bytes = buildThesisHwpx(thesis, materials);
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
