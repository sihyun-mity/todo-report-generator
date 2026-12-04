'use client';

import { useSyncExternalStore } from 'react';
import { DEFAULT_REPORT_EXPORT_ORDER } from '@/constants';
import type { ReportExportOrder } from '@/types';
import { readReportExportOrder, saveReportExportOrder, subscribeReportExportOrder } from '@/utils';

const getServerOrder = (): ReportExportOrder => DEFAULT_REPORT_EXPORT_ORDER;

/**
 * 기록 내보내기 정렬 순서(이 기기 localStorage). 이전 기록 내보내기 메뉴와 Nano 의 `export_reports` 가 같은 값을 쓴다.
 * SSR·hydration 첫 렌더는 기본값이고, 마운트 뒤 저장한 값으로 맞춘다.
 */
export function useReportExportOrder() {
  const order = useSyncExternalStore(subscribeReportExportOrder, readReportExportOrder, getServerOrder);
  return [order, saveReportExportOrder] as const;
}
