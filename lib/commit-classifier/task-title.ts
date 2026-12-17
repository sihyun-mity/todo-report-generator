import { stripCommitPrefix } from '@/utils';

// AI 가 지은 작업명·커밋 제목에서 만든 작업명을 보고서 문체로 다듬는다(규칙 — 모델 호출 없음).
// 근거: 2026-10~12 보정 메모리의 가져온 작업 97개 중 70개를 사용자가 고쳤다.
// - 동작 말 뒤에 붙은 "개발"("추천 문구 개선 개발")은 10개 모두 고쳐졌다. 사용자 작업명 235개 중 "개발"로 끝나는 것은 5개뿐이고
//   모두 "신규 개발"·"업데이트 개발"처럼 동작 말이 아닌 말 뒤였다.
// - 모델이 묶음을 빠뜨려 커밋 제목을 그대로 쓴 이름("…를 그리고 데이터 구간만 스켈레톤으로 둔다")은 모두 고쳐졌다.

// 동작을 나타내는 말 — 이 뒤의 "개발"은 겹말이다
const ACTION_NOUN =
  '개선|수정|조정|방지|표시|표기|추가|변경|적용|제거|구현|정리|대응|처리|교체|전환|보완|해결|최적화|삭제|지원';
const REDUNDANT_DEV = new RegExp(`(${ACTION_NOUN})\\s*개발$`);

export const tidyTaskTitle = (title: string): string => {
  const text = title
    .trim()
    .replace(/[.。]+$/, '')
    .trim();
  return text.replace(REDUNDANT_DEV, '$1').trim() || text;
};

// 한국어 커밋 제목의 서술어 → 작업명 끝말. 위에서부터 처음 맞는 것 하나만 쓴다
const PREDICATES: ReadonlyArray<readonly [RegExp, string]> = [
  [/바꾼다$|바꿨다$/, '변경'],
  [/맞춘다$|맞췄다$/, '조정'],
  [/고친다$|고쳤다$/, '수정'],
  [/(지운다|없앤다|걷어낸다|뺀다)$/, '제거'],
  [/(보여\s?준다|보인다|띄운다|그린다)$/, '표시'],
  [/(넣는다|붙인다|더한다)$/, '추가'],
  [/막는다$/, '방지'],
  [/채운다$/, '보완'],
  [/옮긴다$/, '이동'],
  [/(넓힌다|늘린다)$/, '확대'],
  [/줄인다$/, '축소'],
  [/가린다$/, '가림 처리'],
  [/(둔다|놓는다)$/, '배치'],
  // "태그가 잘리지 않게 한다" → "태그가 잘리지 않게 수정"
  [/않게\s*(한다|했다)$/, '않게 수정'],
  // "추가한다"·"정리했다" → "추가"·"정리" ("…않게 한다"처럼 "하다"가 앞말과 떨어진 경우는 두지 않는다)
  [/([가-힣]{2,})(한다|했다)$/, '$1'],
];

// 모델이 작업명을 주지 못했을 때 커밋 제목으로 작업명을 만든다 — 서술어를 동작 명사로 바꾸고 바로 앞의 목적격 조사를 뗀다
export const commitTitleAsTask = (message: string): string => {
  const text = stripCommitPrefix(message)
    .trim()
    .replace(/[.。]+$/, '')
    .trim();
  for (const [pattern, noun] of PREDICATES) {
    if (!pattern.test(text)) continue;
    const replaced = text.replace(pattern, noun).trim();
    // "손잡이를 추가" → "손잡이 추가"
    return replaced.replace(/([^\s])(을|를)\s+(\S+)$/, '$1 $3');
  }
  return text;
};
