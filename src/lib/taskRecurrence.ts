import type { AlarmItem, RecurrencePattern, TaskReminderItem } from '../types/sanctuary';
import { formatShortDate, getTodayStr } from './dateUtils';

export const SHORT_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const MEDIUM_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function formatOrdinalDay(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

export function parseLocalDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const [y, m, d] = parts;
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatCustomRecurrenceSummary(params: {
  unit?: 'weekly' | 'monthly';
  days?: number[];
  monthDays?: number[];
  fallbackNote?: string;
}): string {
  const { unit, days, monthDays, fallbackNote } = params;
  if (unit === 'monthly' && monthDays && monthDays.length > 0) {
    const sorted = [...monthDays].sort((a, b) => a - b);
    if (sorted.length <= 4) {
      return `Monthly on ${sorted.map(formatOrdinalDay).join(', ')}`;
    }
    return `Monthly on ${sorted.slice(0, 3).map(formatOrdinalDay).join(', ')} +${sorted.length - 3}`;
  }
  if (days && days.length > 0) {
    const sorted = [...days].sort((a, b) => a - b);
    if (sorted.length === 7) return 'Every day';
    return `Every ${sorted.map((d) => MEDIUM_WEEKDAYS[d] ?? '').filter(Boolean).join(', ')}`;
  }
  return fallbackNote?.trim() || 'Custom';
}

export function formatTaskRecurrenceLabel(task: TaskReminderItem): string {
  if (task.recurrence === 'Once') return '';
  if (task.recurrence !== 'Custom') return task.recurrence;
  return formatCustomRecurrenceSummary({
    unit: task.customRecurrenceUnit,
    days: task.customRecurrenceDays,
    monthDays: task.customRecurrenceMonthDays,
    fallbackNote: task.customRecurrenceNote,
  });
}

export function doesTaskMatchDate(task: TaskReminderItem, targetDateStr: string): boolean {
  if (!targetDateStr) return false;
  if (task.dueDate && targetDateStr < task.dueDate) return false;

  if (task.recurrence === 'Once') {
    return task.dueDate === targetDateStr;
  }

  const target = parseLocalDate(targetDateStr);
  const start = parseLocalDate(task.dueDate || targetDateStr);
  if (!target || !start) return task.dueDate === targetDateStr;

  if (task.recurrence === 'Daily') {
    return true;
  }

  if (task.recurrence === 'Weekly') {
    return target.getDay() === start.getDay();
  }

  if (task.recurrence === 'Monthly') {
    return target.getDate() === start.getDate();
  }

  // Custom
  if (
    task.customRecurrenceUnit === 'monthly' &&
    task.customRecurrenceMonthDays &&
    task.customRecurrenceMonthDays.length > 0
  ) {
    return task.customRecurrenceMonthDays.includes(target.getDate());
  }

  if (task.customRecurrenceDays && task.customRecurrenceDays.length > 0) {
    return task.customRecurrenceDays.includes(target.getDay());
  }

  return task.dueDate === targetDateStr;
}

export function deriveAlarmScheduleFromTask(params: {
  recurrence: RecurrencePattern;
  dueDate: string;
  customRecurrenceUnit?: 'weekly' | 'monthly';
  customRecurrenceDays?: number[];
  customRecurrenceMonthDays?: number[];
}): {
  recurrence: RecurrencePattern;
  repeatDays: number[];
  repeatMonthDays?: number[];
  date?: string;
} {
  const {
    recurrence,
    dueDate,
    customRecurrenceUnit,
    customRecurrenceDays,
    customRecurrenceMonthDays,
  } = params;

  if (recurrence === 'Daily') {
    return { recurrence: 'Daily', repeatDays: [0, 1, 2, 3, 4, 5, 6], date: undefined };
  }

  if (recurrence === 'Weekly' && dueDate) {
    const parsed = parseLocalDate(dueDate);
    const day = parsed ? parsed.getDay() : new Date().getDay();
    return { recurrence: 'Weekly', repeatDays: [day], date: undefined };
  }

  if (recurrence === 'Custom') {
    if (customRecurrenceUnit !== 'monthly' && customRecurrenceDays && customRecurrenceDays.length > 0) {
      return {
        recurrence: 'Custom',
        repeatDays: [...customRecurrenceDays].sort((a, b) => a - b),
        date: undefined,
      };
    }
    if (customRecurrenceUnit === 'monthly' && customRecurrenceMonthDays?.length) {
      const sortedMonthDays = [...customRecurrenceMonthDays].sort((a, b) => a - b);
      const nextDate = getNextMatchingDateFromToday({
        startDate: dueDate || getTodayStr(),
        recurrence: 'Custom',
        customRecurrenceUnit: 'monthly',
        customRecurrenceMonthDays: sortedMonthDays,
      });
      return {
        recurrence: 'Custom',
        repeatDays: [],
        repeatMonthDays: sortedMonthDays,
        date: nextDate || dueDate || getTodayStr(),
      };
    }
  }

  if (recurrence === 'Monthly') {
    const parsed = parseLocalDate(dueDate || getTodayStr());
    const monthDay = parsed ? parsed.getDate() : new Date().getDate();
    const nextDate = getNextMatchingDateFromToday({
      startDate: dueDate || getTodayStr(),
      recurrence: 'Monthly',
    });
    return {
      recurrence: 'Monthly',
      repeatDays: [],
      repeatMonthDays: [monthDay],
      date: nextDate || dueDate || getTodayStr(),
    };
  }

  return { recurrence: 'Once', repeatDays: [], date: dueDate || getTodayStr() };
}

export function resolveEffectiveAlarmSchedule(
  alarm: AlarmItem,
  tasks?: TaskReminderItem[]
): {
  recurrence: RecurrencePattern;
  repeatDays: number[];
  repeatMonthDays: number[];
  date?: string;
  linkedTask?: TaskReminderItem;
} {
  const linkedTask =
    alarm.linkedReminderId && tasks
      ? tasks.find((t) => t.id === alarm.linkedReminderId)
      : undefined;

  if (alarm.repeatDays && alarm.repeatDays.length > 0) {
    return {
      recurrence: alarm.repeatDays.length === 7 ? 'Daily' : alarm.recurrence || 'Weekly',
      repeatDays: [...alarm.repeatDays].sort((a, b) => a - b),
      repeatMonthDays: [],
      date: undefined,
      linkedTask,
    };
  }

  if (alarm.repeatMonthDays && alarm.repeatMonthDays.length > 0) {
    return {
      recurrence: alarm.recurrence || (alarm.repeatMonthDays.length > 1 ? 'Custom' : 'Monthly'),
      repeatDays: [],
      repeatMonthDays: [...alarm.repeatMonthDays].sort((a, b) => a - b),
      date: alarm.date,
      linkedTask,
    };
  }

  if (linkedTask) {
    const derived = deriveAlarmScheduleFromTask({
      recurrence: linkedTask.recurrence,
      dueDate: linkedTask.dueDate,
      customRecurrenceUnit: linkedTask.customRecurrenceUnit,
      customRecurrenceDays: linkedTask.customRecurrenceDays,
      customRecurrenceMonthDays: linkedTask.customRecurrenceMonthDays,
    });
    return {
      recurrence: derived.recurrence,
      repeatDays: derived.repeatDays,
      repeatMonthDays: derived.repeatMonthDays || [],
      date: derived.date || alarm.date,
      linkedTask,
    };
  }

  return {
    recurrence: 'Once',
    repeatDays: [],
    repeatMonthDays: [],
    date: alarm.date,
    linkedTask: undefined,
  };
}

export function doesAlarmMatchDate(
  alarm: AlarmItem,
  targetDateStr: string,
  tasks?: TaskReminderItem[]
): boolean {
  const effective = resolveEffectiveAlarmSchedule(alarm, tasks);
  const parsed = parseLocalDate(targetDateStr);
  if (!parsed) return false;

  if (effective.repeatDays.length > 0) {
    return effective.repeatDays.includes(parsed.getDay());
  }

  if (effective.repeatMonthDays.length > 0) {
    if (effective.linkedTask?.dueDate && targetDateStr < effective.linkedTask.dueDate) {
      return false;
    }
    return effective.repeatMonthDays.includes(parsed.getDate());
  }

  return !effective.date || effective.date === targetDateStr;
}

export function formatAlarmScheduleLabel(
  alarm: AlarmItem,
  tasks?: TaskReminderItem[]
): string {
  const effective = resolveEffectiveAlarmSchedule(alarm, tasks);

  if (effective.repeatDays.length === 7) {
    return 'Every day';
  }
  if (effective.repeatDays.length > 0) {
    return effective.repeatDays.map((d) => SHORT_WEEKDAYS[d]).join(' · ');
  }
  if (effective.repeatMonthDays.length > 0) {
    const sorted = effective.repeatMonthDays;
    if (sorted.length <= 5) {
      return `Monthly · ${sorted.map(formatOrdinalDay).join(', ')}`;
    }
    return `Monthly · ${sorted.slice(0, 4).map(formatOrdinalDay).join(', ')} +${sorted.length - 4}`;
  }
  if (effective.date) {
    return `Once · ${formatShortDate(effective.date)}`;
  }
  return 'Once';
}

export function isMultiDayMonthlyTask(task: TaskReminderItem): boolean {
  return (
    task.recurrence === 'Custom' &&
    task.customRecurrenceUnit === 'monthly' &&
    Array.isArray(task.customRecurrenceMonthDays) &&
    task.customRecurrenceMonthDays.length > 1
  );
}

export function isTaskCompletedOnDate(task: TaskReminderItem, dateStr: string): boolean {
  if (!dateStr) return Boolean(task.completed);
  if (task.recurrence === 'Once') return Boolean(task.completed);
  if (task.completed) return true;
  return Boolean(task.completedDates?.includes(dateStr));
}

export function isTaskMonthSkipped(task: TaskReminderItem, dateStr: string): boolean {
  if (!dateStr || task.recurrence === 'Once') return false;
  const monthKey = dateStr.slice(0, 7);
  if (!monthKey) return false;
  return Boolean(task.skippedMonthKeys?.includes(monthKey));
}

export function isTaskDoneOrSkippedOnDate(task: TaskReminderItem, dateStr: string): boolean {
  return isTaskCompletedOnDate(task, dateStr) || isTaskMonthSkipped(task, dateStr);
}

export function toggleTaskCompletionForDate(
  task: TaskReminderItem,
  dateStr: string,
  options?: { scope?: 'date' | 'month'; forceDone?: boolean }
): TaskReminderItem {
  const safeDateStr = dateStr || getTodayStr();
  if (task.recurrence === 'Once') {
    const nextCompleted =
      options?.forceDone !== undefined ? options.forceDone : !task.completed;
    return {
      ...task,
      completed: nextCompleted,
      completedAt: nextCompleted ? new Date().toISOString() : undefined,
    };
  }

  const prevDates = Array.isArray(task.completedDates) ? task.completedDates : [];
  const prevMonths = Array.isArray(task.skippedMonthKeys) ? task.skippedMonthKeys : [];
  const monthKey = safeDateStr.slice(0, 7);

  const currentlyDoneOnDate = Boolean(task.completed) || prevDates.includes(safeDateStr);
  const currentlySkippedMonth = monthKey ? prevMonths.includes(monthKey) : false;
  const shouldMarkDone =
    options?.forceDone !== undefined
      ? options.forceDone
      : !(currentlyDoneOnDate || currentlySkippedMonth);

  if (shouldMarkDone) {
    const nextDates = Array.from(new Set([...prevDates, safeDateStr])).sort();
    const nextMonths =
      options?.scope === 'month' && monthKey
        ? Array.from(new Set([...prevMonths, monthKey])).sort()
        : prevMonths;
    return {
      ...task,
      completed: false,
      completedAt: new Date().toISOString(),
      completedDates: nextDates,
      skippedMonthKeys: nextMonths.length > 0 ? nextMonths : undefined,
    };
  }

  const nextDates = prevDates.filter((d) => d !== safeDateStr);
  const nextMonths = monthKey ? prevMonths.filter((m) => m !== monthKey) : prevMonths;
  return {
    ...task,
    completed: false,
    completedAt: nextDates.length > 0 ? task.completedAt : undefined,
    completedDates: nextDates.length > 0 ? nextDates : undefined,
    skippedMonthKeys: nextMonths.length > 0 ? nextMonths : undefined,
  };
}

export function getNextMatchingDateFromToday(params: {
  startDate: string;
  recurrence: RecurrencePattern;
  customRecurrenceUnit?: 'weekly' | 'monthly';
  customRecurrenceDays?: number[];
  customRecurrenceMonthDays?: number[];
  afterDateStr?: string;
  excludeTask?: TaskReminderItem;
}): string | null {
  const {
    startDate,
    recurrence,
    customRecurrenceUnit,
    customRecurrenceDays,
    customRecurrenceMonthDays,
    afterDateStr,
    excludeTask,
  } = params;

  const baseToday = getTodayStr();
  const minStr = afterDateStr && afterDateStr > baseToday ? afterDateStr : baseToday;
  const cursor = parseLocalDate(minStr);
  const start = parseLocalDate(startDate || minStr);
  if (!cursor || !start) return startDate || null;

  if (afterDateStr && minStr === afterDateStr) {
    cursor.setDate(cursor.getDate() + 1);
  }

  const pseudoTask: TaskReminderItem = {
    id: 'lookup',
    title: '',
    notes: '',
    priority: 'Medium',
    category: 'Personal',
    dueDate: startDate || minStr,
    dueTime: '09:00',
    recurrence,
    customRecurrenceUnit,
    customRecurrenceDays,
    customRecurrenceMonthDays,
    completed: false,
    createdAt: '',
  };

  for (let i = 0; i < 400; i++) {
    const candidateStr = toDateStr(cursor);
    if (
      doesTaskMatchDate(pseudoTask, candidateStr) &&
      !(excludeTask && isTaskDoneOrSkippedOnDate(excludeTask, candidateStr))
    ) {
      return candidateStr;
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  return null;
}

export function getNextActiveTaskDate(
  task: TaskReminderItem,
  afterDateStr?: string
): string | null {
  if (task.completed || task.recurrence === 'Once') return null;
  return getNextMatchingDateFromToday({
    startDate: task.dueDate || getTodayStr(),
    recurrence: task.recurrence,
    customRecurrenceUnit: task.customRecurrenceUnit,
    customRecurrenceDays: task.customRecurrenceDays,
    customRecurrenceMonthDays: task.customRecurrenceMonthDays,
    afterDateStr: afterDateStr || getTodayStr(),
    excludeTask: task,
  });
}

export function getNextTaskOccurrenceDateTime(
  task: TaskReminderItem,
  minLeadMs = 2000
): Date | null {
  if (task.completed || !task.dueTime) return null;
  const [hh, mm] = task.dueTime.split(':').map(Number);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return null;

  const now = new Date();
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);

  for (let i = 0; i < 400; i++) {
    const candidateStr = toDateStr(cursor);
    if (doesTaskMatchDate(task, candidateStr) && !isTaskDoneOrSkippedOnDate(task, candidateStr)) {
      const candidateDt = new Date(
        cursor.getFullYear(),
        cursor.getMonth(),
        cursor.getDate(),
        hh,
        mm,
        0,
        0
      );
      if (candidateDt.getTime() > Date.now() + minLeadMs) {
        return candidateDt;
      }
      if (task.recurrence === 'Once') {
        return null;
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return null;
}
