export const MAX_HISTORY_ITEMS = 100;
export const COPY_FEEDBACK_DURATION_MS = 2000;
export const UNDO_TOAST_DURATION_MS = 8000;

export const REPORT_HISTORY_STORAGE_KEY = 'report-history';
export const SECTION_TODAY = '금일 업무 진행 현황';
export const SECTION_TOMORROW = '익일 업무 진행 예정';
// 오늘의 목표 중 넘긴 것 — 새로 고침 뒤 되살아나지 않게 이 기기에 둔다(`TodayGoalsStorage`)
export const TODAY_GOALS_STORAGE_KEY = 'trg:today-goals';
// 기록 내보내기 정렬 순서 — 이 기기에 기억한다(게스트·회원 공통, 서버 저장 없음)
export const REPORT_EXPORT_ORDER_STORAGE_KEY = 'trg:report-export-order';
export const DEFAULT_REPORT_EXPORT_ORDER = 'oldest';
export const REPORT_EXPORT_ORDER_LABEL = {
  oldest: '오래된 날짜부터',
  newest: '최근 날짜부터',
} as const;
