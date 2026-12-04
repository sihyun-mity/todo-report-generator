import { DEFAULT_REPORT_EXPORT_ORDER, REPORT_EXPORT_ORDER_STORAGE_KEY } from '@/constants';
import type { ReportExportFormat, ReportExportOrder, ReportHistoryItem } from '@/types';
import { kstDateKey, reportItemDateKey } from '@/utils';

// 같은 탭 안의 다른 화면(이전 기록 메뉴 ↔ 설정)도 바로 따라오도록 저장할 때 알린다 — storage 이벤트는 다른 탭에만 온다
const REPORT_EXPORT_ORDER_EVENT = 'trg:report-export-order';

const isReportExportOrder = (value: unknown): value is ReportExportOrder => value === 'oldest' || value === 'newest';

/** 이 기기에 저장한 내보내기 정렬 순서. 고른 적이 없거나 읽을 수 없으면 기본값(오래된 날짜부터). */
export const readReportExportOrder = (): ReportExportOrder => {
  try {
    const saved = localStorage.getItem(REPORT_EXPORT_ORDER_STORAGE_KEY);
    return isReportExportOrder(saved) ? saved : DEFAULT_REPORT_EXPORT_ORDER;
  } catch {
    return DEFAULT_REPORT_EXPORT_ORDER;
  }
};

export const saveReportExportOrder = (order: ReportExportOrder) => {
  try {
    localStorage.setItem(REPORT_EXPORT_ORDER_STORAGE_KEY, order);
  } catch {
    // 저장소를 쓸 수 없으면 이번 화면에서만 바뀐다
  }
  window.dispatchEvent(new Event(REPORT_EXPORT_ORDER_EVENT));
};

export const subscribeReportExportOrder = (onChange: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === REPORT_EXPORT_ORDER_STORAGE_KEY) onChange();
  };
  window.addEventListener(REPORT_EXPORT_ORDER_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(REPORT_EXPORT_ORDER_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
};

// 받은 순서와 관계없이 보고서 날짜로 정렬한다(같은 날짜는 없다 — 날짜당 한 건)
const sortForExport = (items: ReadonlyArray<ReportHistoryItem>, order: ReportExportOrder) => {
  const sorted = [...items].sort((a, b) => reportItemDateKey(a).localeCompare(reportItemDateKey(b)));
  return order === 'newest' ? sorted.reverse() : sorted;
};

// JSON 내보내기 스키마 버전. 필드 구성이 바뀌면 올린다.
const REPORT_EXPORT_VERSION = 1;

// 사람이 읽는 아카이브 — 보고서 본문을 날짜 구분선과 함께 이어 붙인다.
// 본문 첫 줄에는 연도가 없으므로 구분선에 'YYYY-MM-DD'를 적어 둔다.
const buildTextExport = (items: ReadonlyArray<ReportHistoryItem>) =>
  items.map((item) => [`===== ${reportItemDateKey(item)} =====`, item.content].join('\n')).join('\n\n\n') + '\n';

// 구조화 데이터 — 프로젝트/작업/세부 항목 계층과 진행률을 그대로 보존한다.
const buildJsonExport = (items: ReadonlyArray<ReportHistoryItem>, order: ReportExportOrder) =>
  JSON.stringify(
    {
      version: REPORT_EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      count: items.length,
      order,
      reports: items.map((item) => ({
        date: reportItemDateKey(item),
        text: item.content,
        todayProjects: item.todayProjects,
        tomorrowProjects: item.tomorrowProjects,
        updatedAt: new Date(item.timestamp).toISOString(),
      })),
    },
    null,
    2
  );

const MIME_TYPES: Record<ReportExportFormat, string> = {
  txt: 'text/plain;charset=utf-8',
  json: 'application/json;charset=utf-8',
};

const downloadFile = (content: string, filename: string, mimeType: string) => {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // 일부 브라우저는 click 직후 revoke 하면 다운로드가 취소되므로 한 틱 미룬다.
  setTimeout(() => URL.revokeObjectURL(url), 0);
};

/** 보고서 기록 전체를 파일로 내려받는다. order 를 주지 않으면 이 기기에 저장한 정렬 순서를 따른다. */
export const downloadReportHistory = (
  items: ReadonlyArray<ReportHistoryItem>,
  format: ReportExportFormat,
  order: ReportExportOrder = readReportExportOrder()
) => {
  const sorted = sortForExport(items, order);
  const content = format === 'txt' ? buildTextExport(sorted) : buildJsonExport(sorted, order);
  downloadFile(content, `일일업무보고_전체기록_${kstDateKey()}.${format}`, MIME_TYPES[format]);
};
