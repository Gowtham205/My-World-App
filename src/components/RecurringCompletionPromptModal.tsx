import React from 'react';
import { CalendarCheck2, CheckCircle2 } from 'lucide-react';
import type { TaskReminderItem } from '../types/sanctuary';
import { formatShortDate } from '../lib/dateUtils';
import { getNextMatchingDateFromToday } from '../lib/taskRecurrence';

interface RecurringCompletionPromptModalProps {
  task: TaskReminderItem | null;
  dateStr: string;
  onChooseScope: (scope: 'date' | 'month') => void;
  onCancel: () => void;
}

export const RecurringCompletionPromptModal: React.FC<
  RecurringCompletionPromptModalProps
> = ({ task, dateStr, onChooseScope, onCancel }) => {
  if (!task) return null;

  const parsedTarget = new Date(`${dateStr}T12:00:00`);
  const monthName = Number.isNaN(parsedTarget.getTime())
    ? 'this month'
    : parsedTarget.toLocaleDateString('en-US', { month: 'long' });

  const simulatedSkippedTask: TaskReminderItem = {
    ...task,
    completedDates: Array.from(new Set([...(task.completedDates || []), dateStr])),
    skippedMonthKeys: Array.from(
      new Set([...(task.skippedMonthKeys || []), dateStr.slice(0, 7)])
    ),
  };

  const nextAfterDate = getNextMatchingDateFromToday({
    startDate: task.dueDate || dateStr,
    recurrence: task.recurrence,
    customRecurrenceUnit: task.customRecurrenceUnit,
    customRecurrenceDays: task.customRecurrenceDays,
    customRecurrenceMonthDays: task.customRecurrenceMonthDays,
    afterDateStr: dateStr,
    excludeTask: {
      ...task,
      completedDates: Array.from(new Set([...(task.completedDates || []), dateStr])),
    },
  });

  const nextAfterMonth = getNextMatchingDateFromToday({
    startDate: task.dueDate || dateStr,
    recurrence: task.recurrence,
    customRecurrenceUnit: task.customRecurrenceUnit,
    customRecurrenceDays: task.customRecurrenceDays,
    customRecurrenceMonthDays: task.customRecurrenceMonthDays,
    afterDateStr: dateStr,
    excludeTask: simulatedSkippedTask,
  });

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recurring-complete-title"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-white dark:bg-[#171A21] border border-slate-900/[0.12] dark:border-white/[0.10] p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#5B4D8A] dark:text-[#BEB4DC]">
            Monthly Repeating Task · {formatShortDate(dateStr)}
          </p>
          <h2
            id="recurring-complete-title"
            className="text-base font-semibold text-[#111827] dark:text-[#F1F3F6]"
          >
            Complete “{task.title}”?
          </h2>
          <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] leading-relaxed">
            This repeats on multiple dates each month. Choose whether to check off only{' '}
            {formatShortDate(dateStr)} or finish this entire {monthName} cycle.
          </p>
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={() => onChooseScope('date')}
            className="w-full text-left rounded-2xl bg-[#F4F1FA] dark:bg-[#1E1B2B] hover:bg-[#EAE4F7] dark:hover:bg-[#262238] border border-[#BEB4DC]/45 p-4 transition-colors flex items-start gap-3"
          >
            <CheckCircle2 className="w-5 h-5 text-[#5B4D8A] dark:text-[#BEB4DC] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#111827] dark:text-[#F1F3F6]">
                Done for {formatShortDate(dateStr)} only
              </p>
              <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-0.5">
                {nextAfterDate
                  ? `Will still remind you on ${formatShortDate(nextAfterDate)} and remaining dates.`
                  : 'Checks off only this date while keeping upcoming monthly dates active.'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onChooseScope('month')}
            className="w-full text-left rounded-2xl bg-[#EAF5EE] dark:bg-[#162520] hover:bg-[#DFF0E5] dark:hover:bg-[#1B2E28] border border-[#9EC5AB]/55 p-4 transition-colors flex items-start gap-3"
          >
            <CalendarCheck2 className="w-5 h-5 text-[#2E6B48] dark:text-[#9EC5AB] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#111827] dark:text-[#F1F3F6]">
                Done for {monthName}
              </p>
              <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-0.5">
                {nextAfterMonth
                  ? `Skips remaining dates in ${monthName} and auto-resumes on ${formatShortDate(nextAfterMonth)}.`
                  : `Skips remaining dates in ${monthName} and resumes automatically next month.`}
              </p>
            </div>
          </button>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[40px] px-4 rounded-xl bg-slate-900/[0.06] dark:bg-white/[0.06] hover:bg-slate-900/[0.1] dark:hover:bg-white/[0.1] text-xs font-medium text-[#334155] dark:text-[#D0D5DD]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
