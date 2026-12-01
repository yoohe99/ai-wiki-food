import { HWPXBuilder, write } from "hwpx-js";
import { fixSectionSecPrPlacement } from "@/lib/hwpx/fixSectionSecPr";
import type { CitationStyleId } from "@/lib/bibliography/styles";
import { buildThesisCitations } from "@/lib/thesis/citations";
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

export interface BuildThesisHwpxOptions {
  /** 본문 인용 스타일(기본: 저자-연도) */
  styleId?: CitationStyleId;
}

/**
 * 저장된 ThesisDocument + Library 자료 목록을 받아 HWPX 바이너리(Uint8Array)를 생성한다.
 *
 * 인용(STEP 10-9): 논문 작성 화면과 같은 함수(buildThesisCitations, STEP 10-8)로
 * - 본문의 [M1] 표기를 번호표에 따라 인용 형식(저자-연도 또는 번호)으로 바꾸고,
 * - 본문에서 실제로 인용된 자료만 참고문헌에 한 번씩 넣는다(형식은 10-6의 formatReference).
 * 번호표에 없는 [M] 표기는 바꾸지 않고 그대로 둔다. 인용된 자료가 없으면 참고문헌 절을 만들지 않는다.
 * materials는 인용 번호가 가리키는 자료를 찾는 데만 쓴다(다른 프로젝트 자료도 인용될 수 있어 Library 전체를 넘긴다).
 * 존재하지 않는 출처나 참고문헌을 임의로 만들어내지 않는다.
 */
export function buildThesisHwpx(
  thesis: ThesisDocument,
  materials: ResearchMaterial[],
  options: BuildThesisHwpxOptions = {}
): Uint8Array {
  const citations = buildThesisCitations(
    thesis,
    new Map(materials.map((m) => [m.id, m])),
    options.styleId ?? "author-year"
  );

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

  thesis.sections.forEach((section, index) => {
    const fontSize =
      section.type === "chapter" ? CHAPTER_FONT_SIZE : SECTION_FONT_SIZE;

    builder.addParagraph(section.heading.trim() || "(제목 없음)", {
      fontSize,
      bold: true,
    });

    // 화면 미리보기와 같은 인용 변환 결과를 쓴다(저장된 본문은 바꾸지 않음).
    const paragraphs = splitParagraphs(citations.sections[index]?.convertedBody ?? section.body);
    if (paragraphs.length === 0) {
      builder.addEmptyParagraph();
    } else {
      for (const paragraph of paragraphs) {
        builder.addParagraph(paragraph, { fontSize: BODY_FONT_SIZE });
      }
    }
    builder.addEmptyParagraph();
  });

  // 본문에서 실제로 인용된 자료가 있을 때만 참고문헌을 만든다. 본문과 구분되도록 빈 줄을 하나 더 두고
  // 장 제목과 같은 크기·굵기로 제목을 쓴다(hwpx-js에 문단 간격 옵션이 없어 빈 문단으로 간격을 준다).
  if (citations.references.length > 0) {
    builder.addEmptyParagraph();
    builder.addParagraph("참고문헌", {
      fontSize: CHAPTER_FONT_SIZE,
      bold: true,
    });
    builder.addEmptyParagraph();
    for (const reference of citations.references) {
      builder.addParagraph(
        [reference.label, reference.text].filter(Boolean).join(" "),
        { fontSize: BODY_FONT_SIZE }
      );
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
