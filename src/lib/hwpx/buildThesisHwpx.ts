import { HWPXBuilder, write } from "hwpx-js";
import { fixSectionSecPrPlacement } from "@/lib/hwpx/fixSectionSecPr";
import type { ResearchMaterial, ThesisDocument } from "@/lib/types";

// hwpx-js의 setPageSettings는 mm 단위를 받아 내부에서 HWPUNIT으로 변환한다
// (라이브러리 소스를 직접 확인해 검증함). A4 기준 210 x 297mm, 여백 30mm.
const A4_PAGE_SETTINGS = {
  width: 210,
  height: 297,
  marginLeft: 30,
  marginRight: 30,
  marginTop: 30,
  marginBottom: 30,
};

const CHAPTER_FONT_SIZE = 18;
const SECTION_FONT_SIZE = 14;
const BODY_FONT_SIZE = 11;
const COVER_TITLE_FONT_SIZE = 22;
const COVER_INFO_FONT_SIZE = 13;

function splitParagraphs(body: string): string[] {
  return body
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * 저장된 ThesisDocument + 프로젝트의 실제 ResearchMaterial 목록을 받아
 * HWPX 바이너리(Uint8Array)를 생성한다.
 *
 * 참고문헌은 반드시 전달받은 materials에서만 구성하며, 존재하지 않는
 * 출처나 참고문헌을 임의로 만들어내지 않는다. materials가 비어 있으면
 * 참고문헌 절 자체를 생성하지 않는다.
 */
export function buildThesisHwpx(
  thesis: ThesisDocument,
  materials: ResearchMaterial[]
): Uint8Array {
  const builder = new HWPXBuilder();

  builder.setPageSettings(A4_PAGE_SETTINGS);

  // 표지
  builder.addEmptyParagraph();
  builder.addEmptyParagraph();
  builder.addEmptyParagraph();
  builder.addParagraph(thesis.title.trim() || "(제목 미입력)", {
    fontSize: COVER_TITLE_FONT_SIZE,
    bold: true,
  });
  builder.addEmptyParagraph();
  builder.addEmptyParagraph();
  builder.addParagraph(`저자: ${thesis.author.trim() || "-"}`, {
    fontSize: COVER_INFO_FONT_SIZE,
  });
  builder.addParagraph(`학과: ${thesis.department.trim() || "-"}`, {
    fontSize: COVER_INFO_FONT_SIZE,
  });
  builder.addParagraph(`지도교수: ${thesis.advisor.trim() || "-"}`, {
    fontSize: COVER_INFO_FONT_SIZE,
  });
  builder.addParagraph(`제출일: ${thesis.submittedAt.trim() || "-"}`, {
    fontSize: COVER_INFO_FONT_SIZE,
  });

  // 표지와 본문을 구분하기 위해 새 섹션(페이지)에서 시작한다.
  builder.addSection();

  for (const section of thesis.sections) {
    const fontSize =
      section.type === "chapter" ? CHAPTER_FONT_SIZE : SECTION_FONT_SIZE;

    builder.addParagraph(section.heading.trim() || "(제목 없음)", {
      fontSize,
      bold: true,
    });

    const paragraphs = splitParagraphs(section.body);
    if (paragraphs.length === 0) {
      builder.addEmptyParagraph();
    } else {
      for (const paragraph of paragraphs) {
        builder.addParagraph(paragraph, { fontSize: BODY_FONT_SIZE });
      }
    }
    builder.addEmptyParagraph();
  }

  // 실제로 등록된 연구 자료가 있을 때만 참고문헌을 생성한다.
  if (materials.length > 0) {
    builder.addParagraph("참고문헌", {
      fontSize: CHAPTER_FONT_SIZE,
      bold: true,
    });
    for (const material of materials) {
      const authors = material.authors.trim() || "저자 미상";
      const year = material.year.trim() || "연도 미상";
      const title = material.title.trim() || "(제목 없음)";
      builder.addParagraph(`${authors} (${year}). ${title}.`, {
        fontSize: BODY_FONT_SIZE,
      });
    }
  }

  const rawBytes = write(builder.build());

  // hwpx-js(0.1.2)는 secPr을 <hs:sec>의 직계 자식(hs: 네임스페이스)으로 두는데,
  // 실제 한글 프로그램은 secPr이 첫 문단의 첫 run 안에 hp: 네임스페이스로
  // 있을 것을 기대하는 것으로 보인다. 예상 구조와 정확히 일치할 때만 안전하게
  // 재배치하고, 다르면 원본을 그대로 둔다(자세한 내용은 fixSectionSecPr.ts 참고).
  const { bytes } = fixSectionSecPrPlacement(rawBytes);
  return bytes;
}
