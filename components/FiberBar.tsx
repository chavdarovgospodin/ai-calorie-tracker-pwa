'use client';

import { Leaf, Check } from 'lucide-react';
import { useLocale } from '@/lib/locale-context';

interface FiberBarProps {
  current: number;
  target: number;
}

/**
 * Secondary, full-width bar shown under the P/C/F cards.
 * Fiber target is a minimum — reaching it is a "success" state, not an overflow.
 */
export default function FiberBar({ current, target }: FiberBarProps) {
  const { t } = useLocale();
  const percentage = target > 0 ? Math.min((current / target) * 100, 100) : 0;
  const reached = target > 0 && current >= target;

  return (
    <div className="bg-[#111118] border border-[#1E1E2E] rounded-2xl px-4 py-2.5 flex items-center gap-3">
      <div className="flex items-center gap-1.5 shrink-0">
        <Leaf size={13} className="text-rose-400" />
        <span className="text-xs font-medium text-[#64748B] uppercase tracking-wide">
          {t.fiber}
        </span>
      </div>
      <div className="shrink-0">
        <span className="text-sm font-bold text-[#F8FAFC] tabular-nums">
          {Math.round(current)}
        </span>
        <span className="text-xs text-[#64748B] ml-1">
          / {target}
          {t.gramUnit}
        </span>
      </div>
      <div className="flex-1 h-1.5 rounded-full bg-[#1E1E2E]">
        <div
          className="h-full rounded-full bg-rose-500 transition-all duration-500"
          style={{ width: `${percentage}%` }}
        />
      </div>
      {reached && (
        <span
          title={t.fiberGoalReached}
          className="shrink-0 w-4 h-4 rounded-full bg-rose-500/20 flex items-center justify-center"
        >
          <Check size={10} strokeWidth={3} className="text-rose-400" />
        </span>
      )}
    </div>
  );
}
