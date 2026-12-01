import { materialYear } from "@/lib/materials";

// 연구 동향 분석에서 AI 없이 앱이 직접 계산하는 값들(연도별 자료 수, 시기 구분, 등록 키워드 집계, 일반화 제한 안내).
// 이 값들은 "자료 수 집계"일 뿐 연구 동향 해석이 아니며, 화면에서도 AI 분석과 구분해 보여 준다.
// 서버와 브라우저(분석 범위 미리보기)가 함께 쓰므로 서버 전용 모듈을 가져오지 않는다.

/** 연구 동향 분석에 필요한 최소 자료 수(초록·발췌가 있는 자료 기준). */
export const TREND_MIN_ANALYZED = 2;
/** 분석에 사용한 자료가 이보다 적으면 "일반화하기 어렵다"고 안내한다. */
export const TREND_FEW_MATERIALS = 5;
/** 연도가 있는 자료 가운데 이 비율 이상이 한 시기에 몰리면 "집중" 안내를 한다. */
export const TREND_CONCENTRATION_RATIO = 0.7;
/** 시기 구분 최대 개수. */
export const TREND_MAX_PERIODS = 3;

export interface TrendYearCount {
  year: string;
  total: number; // 분석 범위 안의 자료 수
  analyzed: number; // 그중 실제로 AI 분석에 사용한 자료 수
}

export interface TrendYearDistribution {
  years: TrendYearCount[]; // 오래된 연도부터, 자료가 있는 연도만
  noYear: { total: number; analyzed: number }; // 발행 연도가 없는 자료(연도별 분석과 따로 구분)
}

export interface TrendPeriod {
  id: string; // P1, P2 …
  label: string; // 예) "2018–2020년"
  from: number;
  to: number;
  refs: string[]; // 이 시기에 속한 분석 자료 번호
}

export interface KeywordCount {
  keyword: string;
  count: number; // 이 키워드를 등록한 자료 수
}

export function yearNumber(value: { year: string }): number | null {
  const y = materialYear(value);
  return y ? Number(y) : null;
}

/** 분석 범위 자료의 연도별 자료 수와 분석 사용 자료 수를 센다. */
export function yearDistribution(
  items: readonly { year: string; analyzed: boolean }[]
): TrendYearDistribution {
  const map = new Map<string, TrendYearCount>();
  const noYear = { total: 0, analyzed: 0 };
  for (const item of items) {
    const y = materialYear(item);
    const bucket = y ? map.get(y) ?? { year: y, total: 0, analyzed: 0 } : noYear;
    bucket.total++;
    if (item.analyzed) bucket.analyzed++;
    if (y) map.set(y, bucket as TrendYearCount);
  }
  return {
    years: [...map.values()].sort((a, b) => Number(a.year) - Number(b.year)),
    noYear,
  };
}

function periodLabel(from: number, to: number) {
  return from === to ? `${from}년` : `${from}–${to}년`;
}

/**
 * 실제 분석 자료의 발행 연도 분포로 시기를 나눈다.
 * - 연도 범위가 3년 이하면 자료가 있는 연도마다 한 시기.
 * - 그보다 길면 같은 길이로 최대 3개 구간(자료 없는 구간도 남겨 공백을 드러낸다).
 */
export function buildTrendPeriods(dated: readonly { ref: string; year: number }[]): TrendPeriod[] {
  if (dated.length === 0) return [];
  const years = [...new Set(dated.map((d) => d.year))].sort((a, b) => a - b);
  const min = years[0];
  const max = years[years.length - 1];
  const span = max - min + 1;

  const ranges: [number, number][] =
    span <= TREND_MAX_PERIODS
      ? years.map((y) => [y, y])
      : Array.from({ length: TREND_MAX_PERIODS }, (_, i) => {
          const size = Math.ceil(span / TREND_MAX_PERIODS);
          return [min + i * size, Math.min(max, min + (i + 1) * size - 1)] as [number, number];
        }).filter(([from, to]) => from <= to);

  return ranges.map(([from, to], i) => ({
    id: `P${i + 1}`,
    label: periodLabel(from, to),
    from,
    to,
    refs: dated.filter((d) => d.year >= from && d.year <= to).map((d) => d.ref),
  }));
}

/** 자료에 등록된 키워드를 자료 수 기준으로 센다(한 자료에서 같은 키워드는 한 번만). */
export function countKeywords(keywordFields: readonly string[], limit = 8): KeywordCount[] {
  const counts = new Map<string, KeywordCount>();
  for (const field of keywordFields) {
    const seen = new Set<string>();
    for (const raw of field.split(/[,，、;；\n]/)) {
      const keyword = raw.trim();
      const key = keyword.toLowerCase();
      if (!keyword || seen.has(key)) continue;
      seen.add(key);
      const entry = counts.get(key) ?? { keyword, count: 0 };
      entry.count++;
      counts.set(key, entry);
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.keyword.localeCompare(b.keyword, "ko"))
    .slice(0, limit);
}

/** 자료 수·연도 분포만으로 판단할 수 있는 일반화 제한 안내(앱이 결정, AI 응답과 무관). */
export function trendLimitations(input: {
  analyzedCount: number;
  periods: readonly TrendPeriod[];
  datedAnalyzed: number;
  distinctYears: readonly number[];
  noYearAnalyzed: number;
  thinCount: number;
  limitExcludedCount: number;
}): string[] {
  const notes: string[] = [];
  if (input.analyzedCount < TREND_FEW_MATERIALS) {
    notes.push(
      `분석에 사용한 자료가 ${input.analyzedCount}건으로 적어, 연구 동향을 일반화하기 어렵습니다.`
    );
  }
  if (input.distinctYears.length === 0) {
    notes.push("발행 연도가 있는 자료가 없어 연도별·시기별 변화를 분석할 수 없습니다.");
  } else if (input.distinctYears.length === 1) {
    notes.push(
      `발행 연도가 ${input.distinctYears[0]}년 한 해뿐이라 시기별 변화를 비교할 수 없습니다.`
    );
  }
  if (input.periods.length >= 2 && input.datedAnalyzed >= 3) {
    const top = [...input.periods].sort((a, b) => b.refs.length - a.refs.length)[0];
    if (top.refs.length / input.datedAnalyzed >= TREND_CONCENTRATION_RATIO) {
      notes.push(
        `자료가 ${top.label}에 집중되어 있어(연도가 있는 ${input.datedAnalyzed}건 중 ${top.refs.length}건) 시기별 변화를 일반화하기 어렵습니다.`
      );
    }
  }
  if (input.periods.length >= 2) {
    const single = input.periods.filter((p) => p.refs.length === 1).map((p) => p.label);
    if (single.length > 0) {
      notes.push(`${single.join(", ")} 구간은 자료가 1건뿐이라 그 시기의 동향으로 보기 어렵습니다.`);
    }
    const empty = input.periods.filter((p) => p.refs.length === 0).map((p) => p.label);
    if (empty.length > 0) {
      notes.push(`${empty.join(", ")} 구간에는 분석한 자료가 없습니다.`);
    }
  }
  if (input.noYearAnalyzed > 0) {
    notes.push(
      `발행 연도가 없는 자료 ${input.noYearAnalyzed}건은 연도별 분석에서 따로 구분하고, 전체 흐름 분석에만 사용했습니다.`
    );
  }
  if (input.thinCount > 0) {
    notes.push(`초록·본문 발췌가 부족한 자료 ${input.thinCount}건은 분석에서 제외했습니다.`);
  }
  if (input.limitExcludedCount > 0) {
    notes.push(
      `분석에 넘길 수 있는 자료 수·글자 수 제한으로 ${input.limitExcludedCount}건은 분석에서 제외했습니다.`
    );
  }
  return notes;
}
