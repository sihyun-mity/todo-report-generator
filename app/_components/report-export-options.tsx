'use client';

import { ArrowDownWideNarrow, ArrowUpNarrowWide, FileJson, FileText } from 'lucide-react';
import { REPORT_EXPORT_ORDER_LABEL } from '@/constants';
import type { ReportExportFormat, ReportExportOrder } from '@/types';

// 기록 내보내기 파일 형식
export const REPORT_EXPORT_FORMAT_OPTIONS: ReadonlyArray<{
  format: ReportExportFormat;
  label: string;
  description: string;
  Icon: typeof FileText;
}> = [
  { format: 'txt', label: '텍스트 (.txt)', description: '보고서 본문을 날짜순으로 모아 저장', Icon: FileText },
  { format: 'json', label: 'JSON (.json)', description: '프로젝트·작업·진행률 구조까지 저장', Icon: FileJson },
];

const ORDER_OPTIONS: ReadonlyArray<{ order: ReportExportOrder; Icon: typeof FileText }> = [
  { order: 'oldest', Icon: ArrowUpNarrowWide },
  { order: 'newest', Icon: ArrowDownWideNarrow },
];

type Props = {
  value: ReportExportOrder;
  onChange: (order: ReportExportOrder) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
};

/** 내보내기 파일 안 보고서 순서 고르기(오래된 날짜부터 / 최근 날짜부터). 고른 값은 이 기기에 기억한다. */
export function ReportExportOrderToggle({ value, onChange, disabled = false, size = 'md' }: Readonly<Props>) {
  const isSmall = size === 'sm';
  return (
    <div
      role="radiogroup"
      aria-label="내보내기 정렬 순서"
      className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800"
    >
      {ORDER_OPTIONS.map(({ order, Icon }) => {
        const checked = value === order;
        return (
          <button
            key={order}
            type="button"
            role="radio"
            aria-checked={checked}
            disabled={disabled}
            onClick={() => onChange(order)}
            className={`flex items-center justify-center gap-1.5 rounded-md font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              isSmall ? 'px-2 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
            } ${
              checked
                ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-white'
                : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-100'
            }`}
          >
            <Icon size={isSmall ? 12 : 14} />
            {REPORT_EXPORT_ORDER_LABEL[order]}
          </button>
        );
      })}
    </div>
  );
}
