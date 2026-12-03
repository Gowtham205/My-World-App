import React, { useState } from 'react';
import {
  ArrowRight,
  Cake,
  CheckCircle2,
  Compass,
  Droplets,
  Flame,
  Footprints,
  HeartPulse,
  Navigation,
  Quote,
  RefreshCw,
  Sparkles,
  Wind,
} from 'lucide-react';
import type {
  AppRoute,
  BirthdayEntry,
  EventCalmSession,
  HealthProfile,
  MotivationalQuote,
  TaskReminderItem,
} from '../types/sanctuary';
import {
  buildGoogleMapsDirectionsUrl,
  formatFullDate,
  formatTime12h,
  getDaysUntilBirthday,
  getGreetingByHour,
  getTodayStr,
} from '../lib/dateUtils';
import {
  doesTaskMatchDate,
  isMultiDayMonthlyTask,
  isTaskDoneOrSkippedOnDate,
} from '../lib/taskRecurrence';
import {
  assessBmi,
  calculateAgeFromDob,
  calculateDailyEnergyMetrics,
  calculateStepsBurn,
  getNextStepMilestone,
} from '../lib/healthMonitor';
import { RecurringCompletionPromptModal } from '../components/RecurringCompletionPromptModal';

interface HomeViewProps {
  userName?: string;
  quotes: MotivationalQuote[];
  featuredQuote?: MotivationalQuote | null;
  tasks: TaskReminderItem[];
  birthdays: BirthdayEntry[];
  eventSessions: EventCalmSession[];
  activeEventSession: EventCalmSession | null;
  healthProfile: HealthProfile | null;
  todaySteps: number;
  onNavigate: (route: AppRoute) => void;
  onShuffleQuote: () => void;
  onToggleTask: (
    task: TaskReminderItem,
    dateStr: string,
    options?: { scope?: 'date' | 'month'; forceDone?: boolean }
  ) => Promise<void>;
  onOpenBreathing: (session: EventCalmSession) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  userName,
  quotes,
  featuredQuote: featuredQuoteProp,
  tasks,
  birthdays,
  eventSessions,
  activeEventSession,
  healthProfile,
  todaySteps,
  onNavigate,
  onShuffleQuote,
  onToggleTask,
  onOpenBreathing,
}) => {
  const [monthlyPromptTask, setMonthlyPromptTask] = useState<TaskReminderItem | null>(null);
  const [recentCompletedHome, setRecentCompletedHome] = useState<{
    task: TaskReminderItem;
    scope: 'date' | 'month';
  } | null>(null);

  const { greeting, subMessage } = getGreetingByHour();
  const formattedDate = formatFullDate();

  const featuredQuote =
    featuredQuoteProp || quotes.find((q) => q.pinnedToHome) || quotes[0] || null;

  const todayStr = getTodayStr();
  const pendingTasks = tasks
    .filter(
      (t) =>
        !t.completed &&
        !isTaskDoneOrSkippedOnDate(t, todayStr) &&
        doesTaskMatchDate(t, todayStr)
    )
    .sort((a, b) => {
      const order = { High: 0, Medium: 1, Low: 2 };
      if (order[a.priority] !== order[b.priority]) {
        return order[a.priority] - order[b.priority];
      }
      return (a.dueTime || '99:99').localeCompare(b.dueTime || '99:99');
    });

  const handleHomeTaskClick = async (task: TaskReminderItem) => {
    if (isMultiDayMonthlyTask(task)) {
      setMonthlyPromptTask(task);
      return;
    }
    await onToggleTask(task, todayStr, { scope: 'date', forceDone: true });
    setRecentCompletedHome({ task, scope: 'date' });
  };

  // Only show Birthdays card when at least one birthday is strictly < 30 days away
  const upcomingBirthdays = [...birthdays]
    .map((b) => ({ entry: b, info: getDaysUntilBirthday(b.birthDate) }))
    .filter(({ info }) => info.daysUntil < 30)
    .sort((a, b) => a.info.daysUntil - b.info.daysUntil)
    .slice(0, 3);

  // Only show Event Calm Companion card when an active/upcoming non-expired event session exists
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const upcomingEventSessions = eventSessions
    .filter((s) => {
      if (!s.active) return false;
      if (s.date > todayStr) return true;
      if (s.date < todayStr) return false;
      const [eh, em] = (s.endTime || '23:59').split(':').map(Number);
      const endMin = (Number.isNaN(eh) ? 23 : eh) * 60 + (Number.isNaN(em) ? 59 : em);
      return nowMin <= endMin;
    })
    .sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`));

  const nextScheduledEvent = activeEventSession || upcomingEventSessions[0] || null;

  // Personal Health Monitor computations
  const stepGoal = healthProfile?.dailyStepGoal && healthProfile.dailyStepGoal > 0
    ? healthProfile.dailyStepGoal
    : 8000;
  const stepPct = Math.min(100, Math.round((todaySteps / stepGoal) * 100));
  const nextMilestone = getNextStepMilestone(todaySteps);
  const stepsBurn = calculateStepsBurn(
    todaySteps,
    healthProfile?.weightKg || 68,
    healthProfile?.heightCm || 168
  );
  const bmi = healthProfile
    ? assessBmi(healthProfile.weightKg, healthProfile.heightCm)
    : null;
  const ageResult = healthProfile?.dob ? calculateAgeFromDob(healthProfile.dob) : null;
  const energyMetrics = healthProfile
    ? calculateDailyEnergyMetrics({
        weightKg: healthProfile.weightKg,
        heightCm: healthProfile.heightCm,
        ageYears: ageResult?.years || 28,
        sex: healthProfile.biologicalSex,
        activityLevel: healthProfile.activityLevel,
      })
    : null;

  return (
    <div className="space-y-6">
      {/* Sanctuary Greeting Hero (Sage & Misty Sky Horizon Wash) */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#EAF5EE] via-[#F2F7FA] to-[#F7F3FB] dark:from-[#172521] dark:via-[#171E2A] dark:to-[#1F1A2B] border border-[#9EC5AB]/40 dark:border-[#9EC5AB]/25 shadow-sm">
        <div className="absolute inset-0">
          <img
            src="/src/assets/images/sanctuary_calm_horizon_1794911112791.jpg"
            alt="Quiet misty twilight hills"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-20 dark:opacity-28"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#F4FAF6]/95 via-[#F4FAF6]/78 to-[#EEF5FA]/45 dark:from-[#151D22]/95 dark:via-[#161E27]/78 dark:to-[#181A26]/45" />
        </div>

        <div className="relative p-6 sm:p-8 lg:p-10 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-white/75 dark:bg-[#1E2A26]/90 border border-[#9EC5AB]/45 dark:border-[#9EC5AB]/30 mb-3 shadow-2xs">
              <span className="text-sm font-semibold text-[#1D5636] dark:text-[#A9DFBE]">
                {formattedDate}
              </span>
              <span aria-hidden="true" className="text-[#5B6472] dark:text-[#98A2B3]">·</span>
              <span className="text-xs font-medium text-[#2E6B48] dark:text-[#9EC5AB]">
                Personal Sanctuary
              </span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-medium text-[#111827] dark:text-[#F1F3F6] leading-tight text-balance">
              {userName?.trim()
                ? `${greeting}, ${userName.trim().split(/\s+/)[0]}`
                : greeting}
            </h1>
            <p className="text-sm sm:text-base text-[#334155] dark:text-[#D0D5DD] mt-2.5 leading-relaxed max-w-xl">
              {subMessage}
            </p>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('explore')}
              className="w-full sm:w-auto min-h-[48px] px-6 py-3 rounded-2xl bg-[#9EC5AB] hover:bg-[#8EB89D] active:scale-[0.99] text-[#0F1115] font-semibold text-sm flex items-center justify-center gap-2.5 transition-all whitespace-nowrap shadow-sm"
            >
              <Compass className="w-4 h-4" />
              Explore Your Day
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Active Event Calm Mode Banner */}
      {activeEventSession && (
        <section className="rounded-3xl bg-gradient-to-br from-[#EAF6EE] to-[#F6FBF8] dark:from-[#162721] dark:to-[#171C24] border border-[#9EC5AB]/45 dark:border-[#9EC5AB]/30 p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4 shadow-xs">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-[#2E6B48] dark:text-[#9EC5AB]">
              <Wind className="w-4 h-4" />
              <span>
                Event Calm Mode Active · {formatTime12h(activeEventSession.startTime)} –{' '}
                {formatTime12h(activeEventSession.endTime)}
              </span>
            </div>
            <h2 className="font-display text-xl text-[#111827] dark:text-[#F1F3F6] font-medium">
              {activeEventSession.eventName}
            </h2>
            <p className="text-sm text-[#5B6472] dark:text-[#98A2B3]">
              Gentle check-ins{' '}
              {activeEventSession.isMidpointOnly
                ? 'at the event midpoint'
                : `every ${activeEventSession.intervalMinutes} minutes`}
              {activeEventSession.venue ? ` · ${activeEventSession.venue}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {activeEventSession.venue.trim() && (
              <a
                href={buildGoogleMapsDirectionsUrl(activeEventSession.venue)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 py-2.5 rounded-2xl bg-white/90 dark:bg-[#1D232E] hover:bg-white dark:hover:bg-[#232A37] border border-[#9BC4E2]/45 text-sm font-medium text-[#1E5F8A] dark:text-[#9BC4E2] flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Navigation className="w-4 h-4" />
                Navigate to Venue
              </a>
            )}
            <button
              type="button"
              onClick={() => onOpenBreathing(activeEventSession)}
              className="min-h-[44px] px-4 py-2.5 rounded-2xl bg-[#9EC5AB] hover:bg-[#8EB89D] text-[#0F1115] text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Wind className="w-4 h-4" />
              Calm Breathing
            </button>
          </div>
        </section>
      )}

      {/* Main 2-Column Editorial Grid on Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Daily Quote (Lavender) + Today's Top Reminders (Sage/Mint) */}
        <div className="lg:col-span-7 space-y-6">
          {/* Featured Daily Quote — Lavender Pastel Surface */}
          <section className="rounded-3xl bg-gradient-to-br from-[#F3EFFC] via-[#F9F7FD] to-[#FFFFFF] dark:from-[#211B30] dark:via-[#191926] dark:to-[#171B24] border border-[#BEB4DC]/45 dark:border-[#BEB4DC]/25 p-6 sm:p-7 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#BEB4DC]/30 dark:bg-[#BEB4DC]/20 flex items-center justify-center shrink-0">
                  <Quote className="w-4 h-4 text-[#5B4D8A] dark:text-[#C7B8EA]" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[#111827] dark:text-[#F1F3F6] leading-snug">
                    Daily Grounding Quote
                  </h2>
                  {featuredQuote && (
                    <p className="text-xs text-[#5B4D8A] dark:text-[#C7B8EA] mt-0.5">
                      {featuredQuote.mood}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onShuffleQuote}
                  aria-label="Shuffle quote"
                  className="min-h-[42px] px-3 rounded-xl bg-white/80 dark:bg-white/[0.06] hover:bg-white dark:hover:bg-white/[0.1] border border-[#BEB4DC]/35 text-xs font-medium text-[#473B73] dark:text-[#D5CBEF] flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#5B4D8A] dark:text-[#C7B8EA]" />
                  Shuffle
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('quotes')}
                  className="min-h-[42px] px-3 rounded-xl hover:bg-[#BEB4DC]/20 text-xs font-medium text-[#5B4D8A] dark:text-[#C7B8EA] transition-colors whitespace-nowrap"
                >
                  Collection
                </button>
              </div>
            </div>

            {featuredQuote ? (
              <div>
                <blockquote className="font-display text-xl sm:text-2xl text-[#111827] dark:text-[#F1F3F6] leading-relaxed text-balance">
                  “{featuredQuote.text}”
                </blockquote>
                <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-4">
                  — {featuredQuote.author || 'Personal Sanctuary'}
                </p>
              </div>
            ) : (
              <p className="text-sm text-[#5B6472] dark:text-[#98A2B3]">
                Add your favorite calming quotes to keep them right here on your home screen.
              </p>
            )}
          </section>

          {/* Today's Top Reminders — Soft Sage Mint Pastel Surface */}
          <section className="rounded-3xl bg-gradient-to-br from-[#ECF7F0] via-[#F7FCF9] to-[#FFFFFF] dark:from-[#162520] dark:via-[#171E24] dark:to-[#171B24] border border-[#9EC5AB]/45 dark:border-[#9EC5AB]/25 p-6 sm:p-7 shadow-xs">
            <div className="flex items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-[#9EC5AB]/30 dark:bg-[#9EC5AB]/20 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-[#2E6B48] dark:text-[#9EC5AB]" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[#111827] dark:text-[#F1F3F6]">
                    Today’s Focus & Reminders
                  </h2>
                  <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-0.5">
                    {pendingTasks.length === 0
                      ? 'Nothing scheduled for today'
                      : `${pendingTasks.length} ${
                          pendingTasks.length === 1 ? 'task' : 'tasks'
                        } scheduled for today`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="min-h-[44px] px-3 rounded-xl bg-white/75 dark:bg-white/[0.06] hover:bg-white dark:hover:bg-white/[0.1] border border-[#9EC5AB]/35 text-xs font-medium text-[#2E6B48] dark:text-[#9EC5AB] transition-colors whitespace-nowrap"
              >
                Open Tasks
              </button>
            </div>

            {recentCompletedHome && (
              <div
                role="status"
                className="mb-3 rounded-2xl bg-white/85 dark:bg-[#141E1B] border border-[#9EC5AB]/45 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#1F5636] dark:text-[#A9DFBE]"
              >
                <span className="min-w-0 truncate">
                  {recentCompletedHome.scope === 'month'
                    ? `Marked "${recentCompletedHome.task.title}" done for this month.`
                    : recentCompletedHome.task.recurrence !== 'Once'
                      ? `Marked "${recentCompletedHome.task.title}" done for today.`
                      : `Completed "${recentCompletedHome.task.title}".`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const snap = recentCompletedHome;
                    setRecentCompletedHome(null);
                    void onToggleTask(snap.task, todayStr, { forceDone: false });
                  }}
                  className="min-h-[30px] px-2.5 rounded-lg bg-[#9EC5AB] text-[#0F1115] font-semibold shrink-0"
                >
                  Undo
                </button>
              </div>
            )}

            {pendingTasks.length === 0 ? (
              <div className="py-6 text-center">
                <p className="text-sm text-[#5B6472] dark:text-[#98A2B3]">
                  Nothing scheduled for today. Check Open Tasks for upcoming days, or enjoy the quiet space.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#9EC5AB]/25 dark:divide-white/[0.06]">
                {pendingTasks.map((task) => (
                  <div
                    key={task.id}
                    className="py-3.5 first:pt-1 last:pb-1 flex items-start gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => void handleHomeTaskClick(task)}
                      aria-label={`Mark ${task.title} complete`}
                      className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center text-[#2E6B48] dark:text-[#9EC5AB] hover:opacity-80 transition-opacity shrink-0"
                    >
                      <CheckCircle2 className="w-5 h-5" />
                    </button>
                    <div className="min-w-0 flex-1 pt-2">
                      <p className="text-sm font-medium text-[#111827] dark:text-[#F1F3F6] truncate">
                        {task.title}
                      </p>
                      <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-0.5">
                        {task.priority} · {task.category}
                        {task.dueTime ? ` · ${formatTime12h(task.dueTime)}` : ''}
                        {task.linkedAlarmId ? ' · Alarm linked' : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
          <RecurringCompletionPromptModal
            task={monthlyPromptTask}
            dateStr={todayStr}
            onChooseScope={(scope) => {
              const target = monthlyPromptTask;
              setMonthlyPromptTask(null);
              if (!target) return;
              void onToggleTask(target, todayStr, { scope, forceDone: true });
              setRecentCompletedHome({ task: target, scope });
            }}
            onCancel={() => setMonthlyPromptTask(null)}
          />
        </div>

        {/* Right Column: Personal Health Monitor + Conditional Birthdays (< 30d) & Event Calm */}
        <div className="lg:col-span-5 space-y-6">
          {/* Personal Health Monitor Snapshot — Warm Rose & Sage Wellness Surface */}
          <section className="rounded-3xl bg-gradient-to-br from-[#FDF1F5] via-[#F7FBF9] to-[#FFFFFF] dark:from-[#231922] dark:via-[#172122] dark:to-[#171B24] border border-[#EAB8CE]/45 dark:border-[#9EC5AB]/25 p-6 sm:p-7 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#EAB8CE]/35 dark:bg-[#EAB8CE]/20 flex items-center justify-center shrink-0">
                  <HeartPulse className="w-4 h-4 text-[#843B5C] dark:text-[#EAB8CE]" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[#111827] dark:text-[#F1F3F6] leading-snug">
                    Personal Health Monitor
                  </h2>
                  <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-0.5">
                    Today’s movement & body balance
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('health')}
                className="min-h-[42px] px-3 rounded-xl bg-white/80 dark:bg-white/[0.06] hover:bg-white dark:hover:bg-white/[0.1] border border-[#EAB8CE]/45 dark:border-[#EAB8CE]/30 text-xs font-medium text-[#843B5C] dark:text-[#EAB8CE] transition-colors whitespace-nowrap shrink-0"
              >
                Open Health
              </button>
            </div>

            {/* Today's Steps & Goal Progress */}
            <div className="rounded-2xl bg-white/75 dark:bg-[#141822]/85 border border-slate-900/[0.07] dark:border-white/[0.07] p-4 space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Footprints className="w-4 h-4 text-[#2E6B48] dark:text-[#9EC5AB] shrink-0" />
                  <span className="text-lg font-semibold font-mono-tabular text-[#111827] dark:text-[#F1F3F6]">
                    {todaySteps.toLocaleString()}
                  </span>
                  <span className="text-xs text-[#5B6472] dark:text-[#98A2B3] font-mono-tabular">
                    / {stepGoal.toLocaleString()} steps
                  </span>
                </div>
                <span className="text-xs font-semibold font-mono-tabular text-[#2E6B48] dark:text-[#9EC5AB]">
                  {stepPct}%
                </span>
              </div>

              <div className="h-2 rounded-full bg-slate-900/[0.07] dark:bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#7CB992] to-[#5EA38C] transition-all duration-300"
                  style={{ width: `${stepPct}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[#5B6472] dark:text-[#98A2B3]">
                <span className="inline-flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-[#A6482D] dark:text-[#F2B8A2]" />
                  {stepsBurn.caloriesBurned} kcal · {stepsBurn.distanceKm} km
                </span>
                <span>
                  {todaySteps >= stepGoal
                    ? 'Daily goal reached!'
                    : `Next alert: ${nextMilestone.toLocaleString()} steps`}
                </span>
              </div>
            </div>

            {/* BMI, Weight Range & Hydration Snapshot */}
            {healthProfile && bmi && energyMetrics ? (
              <div className="grid grid-cols-3 gap-2.5">
                <div className={`rounded-2xl border p-3 ${bmi.badgeBgClass} ${bmi.borderClass}`}>
                  <p className="text-[11px] text-[#5B6472] dark:text-[#98A2B3]">BMI</p>
                  <p className={`text-base font-semibold font-mono-tabular mt-0.5 ${bmi.badgeTextClass}`}>
                    {bmi.bmi}
                  </p>
                  <p className={`text-[11px] font-medium truncate ${bmi.badgeTextClass}`}>
                    {bmi.label}
                  </p>
                </div>

                <div className="rounded-2xl bg-white/75 dark:bg-[#141822]/85 border border-slate-900/[0.07] dark:border-white/[0.07] p-3">
                  <p className="text-[11px] text-[#5B6472] dark:text-[#98A2B3]">Ideal Wt</p>
                  <p className="text-sm font-semibold font-mono-tabular text-[#111827] dark:text-[#F1F3F6] mt-0.5">
                    {bmi.healthyWeightRangeKg.min}–{bmi.healthyWeightRangeKg.max}
                  </p>
                  <p className="text-[11px] text-[#5B6472] dark:text-[#98A2B3] truncate">
                    Now {healthProfile.weightKg} kg
                  </p>
                </div>

                <div className="rounded-2xl bg-white/75 dark:bg-[#141822]/85 border border-slate-900/[0.07] dark:border-white/[0.07] p-3">
                  <p className="text-[11px] text-[#5B6472] dark:text-[#98A2B3] inline-flex items-center gap-1">
                    <Droplets className="w-3 h-3 text-[#1E5F8A] dark:text-[#9BC4E2]" />
                    Water
                  </p>
                  <p className="text-sm font-semibold font-mono-tabular text-[#111827] dark:text-[#F1F3F6] mt-0.5">
                    {energyMetrics.hydrationLiters} L/day
                  </p>
                  <p className="text-[11px] text-[#5B6472] dark:text-[#98A2B3] truncate">
                    {energyMetrics.tdee.toLocaleString()} kcal
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-white/75 dark:bg-[#141822]/85 border border-slate-900/[0.07] dark:border-white/[0.07] p-3.5 flex items-center justify-between gap-3">
                <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] leading-relaxed">
                  Add height, weight & diet in Health Monitor to see your BMI, ideal weight band, and hydration plan here.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('health')}
                  className="min-h-[38px] px-3 rounded-xl bg-[#9EC5AB] hover:bg-[#8EB89D] text-[#0F1115] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                >
                  Set Up
                </button>
              </div>
            )}
          </section>

          {/* Upcoming Birthdays — Shown ONLY when a birthday is < 30 days away */}
          {upcomingBirthdays.length > 0 && (
            <section className="rounded-3xl bg-gradient-to-br from-[#FDF1EC] via-[#FEF8F6] to-[#FFFFFF] dark:from-[#271B1B] dark:via-[#1E1A22] dark:to-[#171B24] border border-[#F2B8A2]/45 dark:border-[#F2B8A2]/25 p-6 sm:p-7 shadow-xs">
              <div className="flex items-center justify-between gap-4 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#F2B8A2]/35 dark:bg-[#F2B8A2]/20 flex items-center justify-center shrink-0">
                    <Cake className="w-4 h-4 text-[#A6482D] dark:text-[#F2B8A2]" />
                  </div>
                  <h2 className="text-base font-semibold text-[#111827] dark:text-[#F1F3F6]">
                    Upcoming Birthdays
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('birthdays')}
                  className="min-h-[44px] px-3 rounded-xl bg-white/80 dark:bg-white/[0.06] hover:bg-white dark:hover:bg-white/[0.1] border border-[#F2B8A2]/40 text-xs font-medium text-[#A6482D] dark:text-[#F2B8A2] transition-colors whitespace-nowrap"
                >
                  View All
                </button>
              </div>

              <div className="divide-y divide-[#F2B8A2]/25 dark:divide-white/[0.06]">
                {upcomingBirthdays.map(({ entry, info }) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onNavigate('birthdays')}
                    className="w-full text-left py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3 hover:opacity-90 transition-opacity"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#111827] dark:text-[#F1F3F6] truncate">
                        {entry.name}
                      </p>
                      <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-0.5">
                        {entry.relationship}
                        {info.turningAge ? ` · Turning ${info.turningAge}` : ''}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                        info.daysUntil <= 3
                          ? 'text-[#A6482D] dark:text-[#F2B8A2]'
                          : 'text-[#5B6472] dark:text-[#98A2B3]'
                      }`}
                    >
                      {info.label}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Event Calm Mode Sanctuary Card — Shown ONLY when an active/upcoming session is planned */}
          {nextScheduledEvent && (
            <section className="rounded-3xl bg-gradient-to-br from-[#ECF5FC] via-[#F7FBFF] to-[#FFFFFF] dark:from-[#16212E] dark:via-[#171D26] dark:to-[#171B24] border border-[#9BC4E2]/45 dark:border-[#9BC4E2]/25 p-6 sm:p-7 shadow-xs">
              <div className="flex items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#9BC4E2]/35 dark:bg-[#9BC4E2]/20 flex items-center justify-center shrink-0">
                    <Wind className="w-4 h-4 text-[#1E5F8A] dark:text-[#9BC4E2]" />
                  </div>
                  <h2 className="text-base font-semibold text-[#111827] dark:text-[#F1F3F6]">
                    Event Calm Companion
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('event-calm')}
                  className="min-h-[44px] px-3 rounded-xl bg-white/80 dark:bg-white/[0.06] hover:bg-white dark:hover:bg-white/[0.1] border border-[#9BC4E2]/40 text-xs font-medium text-[#1E5F8A] dark:text-[#9BC4E2] transition-colors whitespace-nowrap"
                >
                  Configure
                </button>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#111827] dark:text-[#F1F3F6] truncate">
                    {nextScheduledEvent.eventName}
                  </p>
                  <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-0.5 truncate">
                    {nextScheduledEvent.date !== todayStr ? `${nextScheduledEvent.date} · ` : ''}
                    {formatTime12h(nextScheduledEvent.startTime)} –{' '}
                    {formatTime12h(nextScheduledEvent.endTime)}
                    {nextScheduledEvent.venue ? ` · ${nextScheduledEvent.venue}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenBreathing(nextScheduledEvent)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#9BC4E2] hover:bg-[#8AB6D6] text-xs font-semibold text-[#0F1115] whitespace-nowrap shrink-0 transition-colors"
                >
                  Breathe
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
