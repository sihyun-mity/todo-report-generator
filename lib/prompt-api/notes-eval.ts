import { structureNotes } from '.';

// 메모 정리(structureNotes) 회귀 — 개발 모드에서 `await window.__notesEval({ runs: 3 })`.
// 실제 보고서를 말로 적은 메모로 바꿔 넣고, 작업이 맞는 구역·진행률로 들어갔는지, 메모에 없는 작업을 지어내지 않았는지 본다.

type Expect = { section: 'today' | 'tomorrow'; match: RegExp; progress?: number };
type NotesCase = { name: string; notes: string; projects?: ReadonlyArray<string>; expect: ReadonlyArray<Expect> };

const PROJECT = '먹깨비 React 개발';

export const NOTES_EVAL_CASES: ReadonlyArray<NotesCase> = [
  {
    name: '한 줄 · 오늘만',
    notes: '오늘 혜택 화면 버튼 높이 수정하고 포장 주문 상세에 픽업 대기 단계 추가했어',
    projects: [PROJECT],
    expect: [
      { section: 'today', match: /버튼\s*높이/, progress: 100 },
      { section: 'today', match: /픽업/, progress: 100 },
    ],
  },
  {
    name: '오늘 + 내일 + 진행률',
    notes:
      '리뷰 관리 화면 개편 끝냈고 디자인 시스템 버튼 크기 오차 조정함. 주문 후 리뷰 작성 요청 화면은 20% 정도 했어. 내일은 주문 후 리뷰 작성 요청 화면 마무리할 예정',
    projects: [PROJECT],
    expect: [
      { section: 'today', match: /리뷰\s*관리/, progress: 100 },
      { section: 'today', match: /버튼/, progress: 100 },
      { section: 'today', match: /리뷰\s*작성\s*요청/, progress: 20 },
      { section: 'tomorrow', match: /리뷰\s*작성\s*요청/ },
    ],
  },
  {
    name: '여러 줄 목록',
    notes: `- 주문 상세 포장번호 표기 추가
- 홈 주문 위젯 포장번호 표기 추가
- 주문내역 페이지 포장번호 표기
- 스켈레톤 레이아웃 수정 절반`,
    projects: [PROJECT],
    expect: [
      { section: 'today', match: /주문\s*상세/, progress: 100 },
      { section: 'today', match: /위젯/, progress: 100 },
      { section: 'today', match: /주문\s*내역/, progress: 100 },
      { section: 'today', match: /스켈레톤/, progress: 50 },
    ],
  },
  {
    name: '다른 프로젝트 섞임',
    notes:
      '먹깨비 앱은 제주 쿠폰 배너 제거했고, 하나은행 계좌 개설 이벤트 페이지 의존성 업데이트도 했어. 내일은 Vercel 도메인 리디렉션 설정 예정',
    projects: [PROJECT, '먹깨비 하나은행 계좌 개설 이벤트', 'Vercel 인프라 관리'],
    expect: [
      { section: 'today', match: /제주/, progress: 100 },
      { section: 'today', match: /의존성/, progress: 100 },
      { section: 'tomorrow', match: /리디렉션|도메인/, progress: 0 },
    ],
  },
  {
    name: '내일만',
    notes: '내일은 하단 팝업 개선이랑 BottomSheet 제목 추가 작업 할 거야',
    projects: [PROJECT],
    expect: [{ section: 'tomorrow', match: /팝업|BottomSheet/, progress: 0 }],
  },
  {
    name: '숫자 진행률',
    notes: '디자인 시스템 V2 전환 70%, 결제 페이지 주문 유형 표시 개선 완료, 미사용 도메인 폴백 리디렉션 설정 30%',
    projects: [PROJECT],
    expect: [
      { section: 'today', match: /V2|디자인\s*시스템/, progress: 70 },
      { section: 'today', match: /주문\s*유형/, progress: 100 },
      { section: 'today', match: /리디렉션/, progress: 30 },
    ],
  },
];

type CaseResult = { name: string; run: number; ms: number; pass: boolean; problems: Array<string>; draft: unknown };

export async function runNotesEval({ runs = 1, only }: Readonly<{ runs?: number; only?: ReadonlyArray<string> }> = {}) {
  const results: Array<CaseResult> = [];
  for (const c of NOTES_EVAL_CASES.filter((x) => !only || only.some((n) => x.name.includes(n)))) {
    for (let run = 1; run <= runs; run++) {
      const startedAt = performance.now();
      const problems: Array<string> = [];
      let draft: Awaited<ReturnType<typeof structureNotes>> | null = null;
      try {
        draft = await structureNotes(c.notes, c.projects ?? [], new AbortController().signal);
        const tasks = (['today', 'tomorrow'] as const).flatMap((section) =>
          draft![section].flatMap((p) => p.tasks.map((t) => ({ section, project: p.name, ...t })))
        );
        for (const e of c.expect) {
          const hit = tasks.find((t) => e.match.test(t.content) && t.section === e.section);
          if (!hit) {
            const other = tasks.find((t) => e.match.test(t.content));
            problems.push(other ? `${e.match} 가 ${other.section} 에 들어감` : `${e.match} 작업 없음`);
          } else if (e.progress !== undefined && hit.progress !== e.progress)
            problems.push(`${e.match} 진행률 ${hit.progress} (기대 ${e.progress})`);
        }
        // 메모에 없는 일을 지어냈는지 — 기대 작업 어느 것에도 맞지 않는 작업
        const extra = tasks.filter((t) => !c.expect.some((e) => e.match.test(t.content)));
        if (extra.length > 0)
          problems.push(`기대 밖 작업: ${extra.map((t) => `${t.section}·${t.content}`).join(', ')}`);
        // 기존 프로젝트 이름을 따르는지
        const names = [...draft.today, ...draft.tomorrow].map((p) => p.name);
        const stray = names.filter((n) => c.projects && !c.projects.includes(n));
        if (stray.length > 0) problems.push(`새 프로젝트 이름: ${[...new Set(stray)].join(', ')}`);
      } catch (error) {
        problems.push(`오류: ${String(error)}`);
      }
      results.push({
        name: c.name,
        run,
        ms: Math.round(performance.now() - startedAt),
        pass: problems.length === 0,
        problems,
        draft,
      });
      console.info(`[notes-eval] ${c.name} #${run}: ${problems.length ? problems.join(' / ') : '통과'}`);
    }
  }
  return results;
}
