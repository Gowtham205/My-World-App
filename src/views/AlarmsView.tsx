import React, { useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  BellRing,
  Music2,
  Pencil,
  Play,
  Plus,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import type {
  AlarmItem,
  AudioToneCategory,
  CustomAudioTone,
  TaskReminderItem,
} from '../types/sanctuary';
import { createId } from '../lib/storage';
import { formatShortDate, formatTime12h, getTodayStr } from '../lib/dateUtils';
import {
  formatAlarmScheduleLabel,
  getNextActiveTaskDate,
  getNextMatchingDateFromToday,
  isTaskCompletedOnDate,
  isTaskMonthSkipped,
  resolveEffectiveAlarmSchedule,
} from '../lib/taskRecurrence';
import { Capacitor } from '@capacitor/core';
import {
  BUILTIN_TONES,
  previewSoundTone,
  resolveSoundName,
  stopSoundPreview,
} from '../lib/sound';
import {
  getNativeAudioDiagnostics,
  openNativeExactAlarmSettings,
  openNativeFullScreenIntentSettings,
  type AudioDiagnostics,
} from '../lib/nativeAudio';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ModernSelect } from '../components/ModernSelect';
import { ModernTimePicker } from '../components/ModernTimePicker';

interface AlarmsViewProps {
  alarms: AlarmItem[];
  tasks?: TaskReminderItem[];
  customAudioTones: CustomAudioTone[];
  defaultNotificationSoundId: string;
  onSaveAlarm: (alarm: AlarmItem) => Promise<void>;
  onDeleteAlarm: (id: string) => Promise<void>;
  onTestRingAlarm: (alarm: AlarmItem) => void;
  onSaveCustomTone: (tone: CustomAudioTone) => Promise<void>;
  onDeleteCustomTone: (id: string) => Promise<void>;
  onChangeDefaultNotificationSound: (soundId: string) => void;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const TONE_CATEGORIES: { id: AudioToneCategory; label: string }[] = [
  { id: 'alarm', label: 'Alarm Ringtone' },
  { id: 'reminder', label: 'Reminder Sound' },
  { id: 'notification', label: 'Notification Chime' },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function cleanAudioFilename(filename: string): string {
  return filename.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Custom Audio';
}

export const AlarmsView: React.FC<AlarmsViewProps> = ({
  alarms,
  tasks = [],
  customAudioTones,
  defaultNotificationSoundId,
  onSaveAlarm,
  onDeleteAlarm,
  onTestRingAlarm,
  onSaveCustomTone,
  onDeleteCustomTone,
  onChangeDefaultNotificationSound,
}) => {
  const [showAdd, setShowAdd] = useState(false);
  const [editingAlarm, setEditingAlarm] = useState<AlarmItem | null>(null);
  const [label, setLabel] = useState('');
  const [time, setTime] = useState('07:30');
  const [scheduleMode, setScheduleMode] = useState<'weekly' | 'monthly'>('weekly');
  const [repeatDays, setRepeatDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [repeatMonthDays, setRepeatMonthDays] = useState<number[]>([]);
  const [snoozeMinutes, setSnoozeMinutes] = useState(5);
  const [selectedSoundId, setSelectedSoundId] = useState<string>(BUILTIN_TONES[0].id);

  // Audio upload state
  const [uploadCategory, setUploadCategory] = useState<AudioToneCategory>('alarm');
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<AudioDiagnostics | null>(null);
  const [pendingDeleteAlarm, setPendingDeleteAlarm] = useState<AlarmItem | null>(null);
  const [pendingDeleteTone, setPendingDeleteTone] = useState<CustomAudioTone | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inlineFileInputRef = useRef<HTMLInputElement | null>(null);
  const inlineEditFormRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (editingAlarm?.id) {
      inlineEditFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [editingAlarm?.id]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const refreshDiag = () => {
      void getNativeAudioDiagnostics().then((d) => {
        if (d) setDiagnostics(d);
      });
    };
    refreshDiag();
    window.addEventListener('focus', refreshDiag);
    return () => {
      window.removeEventListener('focus', refreshDiag);
      stopSoundPreview();
    };
  }, []);

  useEffect(() => {
    return () => {
      stopSoundPreview();
    };
  }, []);

  const toggleDay = (dayIdx: number) => {
    setRepeatDays((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx].sort((a, b) => a - b)
    );
  };

  const toggleMonthDay = (dayNum: number) => {
    setRepeatMonthDays((prev) =>
      prev.includes(dayNum) ? prev.filter((d) => d !== dayNum) : [...prev, dayNum].sort((a, b) => a - b)
    );
  };

  const handleTogglePreview = (soundId: string) => {
    if (previewingId === soundId) {
      stopSoundPreview();
      setPreviewingId(null);
      return;
    }
    setPreviewingId(soundId);
    previewSoundTone(customAudioTones, soundId, () => {
      setPreviewingId((curr) => (curr === soundId ? null : curr));
    });
  };

  const handleAudioFilesUpload = async (
    files: FileList | null,
    category: AudioToneCategory,
    autoSelectInForm = false
  ) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    setUploadNotice(null);

    let addedCount = 0;
    let lastAddedId: string | null = null;

    for (const file of Array.from(files)) {
      if (!file.type.startsWith('audio/') && !/\.(mp3|wav|m4a|ogg|aac|flac|opus)$/i.test(file.name)) {
        setUploadError(`"${file.name}" is not a supported audio file.`);
        continue;
      }
      if (file.size > 25 * 1024 * 1024) {
        setUploadError(`"${file.name}" exceeds 25 MB. Choose a shorter audio clip.`);
        continue;
      }

      const tone: CustomAudioTone = {
        id: createId('tone'),
        name: cleanAudioFilename(file.name),
        mimeType: file.type || 'audio/mpeg',
        sizeBytes: file.size,
        blob: file,
        category,
        createdAt: new Date().toISOString(),
      };

      await onSaveCustomTone(tone);
      addedCount += 1;
      lastAddedId = tone.id;
    }

    if (addedCount > 0) {
      setUploadNotice(
        addedCount === 1
          ? 'Added custom audio to your local sanctuary library.'
          : `Added ${addedCount} custom audio files to your library.`
      );
      if (autoSelectInForm && lastAddedId) {
        setSelectedSoundId(lastAddedId);
      }
    }
  };

  const openAddForm = () => {
    setEditingAlarm(null);
    setLabel('');
    setTime('07:30');
    setScheduleMode('weekly');
    setRepeatDays([1, 2, 3, 4, 5]);
    setRepeatMonthDays([]);
    setSnoozeMinutes(5);
    setSelectedSoundId(BUILTIN_TONES[0].id);
    setShowAdd((v) => !v);
  };

  const openEditForm = (alarm: AlarmItem) => {
    const effective = resolveEffectiveAlarmSchedule(alarm, tasks);
    setShowAdd(false);
    setEditingAlarm(alarm);
    setLabel(alarm.label);
    setTime(alarm.time);
    if (effective.repeatMonthDays.length > 0) {
      setScheduleMode('monthly');
      setRepeatMonthDays(effective.repeatMonthDays);
      setRepeatDays([]);
    } else {
      setScheduleMode('weekly');
      setRepeatDays(effective.repeatDays);
      setRepeatMonthDays([]);
    }
    setSnoozeMinutes(alarm.snoozeMinutes || 5);
    setSelectedSoundId(alarm.soundId || BUILTIN_TONES[0].id);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!time) return;

    const nextRepeatDays = scheduleMode === 'weekly' ? [...repeatDays].sort((a, b) => a - b) : [];
    const nextRepeatMonthDays =
      scheduleMode === 'monthly' && repeatMonthDays.length > 0
        ? [...repeatMonthDays].sort((a, b) => a - b)
        : undefined;

    const nextDate =
      nextRepeatMonthDays && nextRepeatMonthDays.length > 0
        ? getNextMatchingDateFromToday({
            startDate: editingAlarm?.date || getTodayStr(),
            recurrence: 'Custom',
            customRecurrenceUnit: 'monthly',
            customRecurrenceMonthDays: nextRepeatMonthDays,
          }) || getTodayStr()
        : nextRepeatDays.length === 0
          ? editingAlarm?.date
          : undefined;

    const prevMonthStr = (editingAlarm?.repeatMonthDays || []).join(',');
    const nextMonthStr = (nextRepeatMonthDays || []).join(',');
    const scheduleChanged =
      !editingAlarm ||
      editingAlarm.time !== time ||
      editingAlarm.repeatDays.join(',') !== nextRepeatDays.join(',') ||
      prevMonthStr !== nextMonthStr;

    const nextRecurrence =
      nextRepeatDays.length === 7
        ? 'Daily'
        : nextRepeatDays.length > 0
          ? 'Custom'
          : nextRepeatMonthDays && nextRepeatMonthDays.length === 1
            ? 'Monthly'
            : nextRepeatMonthDays && nextRepeatMonthDays.length > 1
              ? 'Custom'
              : 'Once';

    await onSaveAlarm({
      ...(editingAlarm || {}),
      id: editingAlarm ? editingAlarm.id : createId('alarm'),
      label: label.trim() || 'Sanctuary Alarm',
      time,
      date: nextDate,
      enabled: editingAlarm ? editingAlarm.enabled : true,
      repeatDays: nextRepeatDays,
      recurrence: nextRecurrence,
      repeatMonthDays: nextRepeatMonthDays,
      snoozeMinutes: snoozeMinutes || 5,
      soundId: selectedSoundId,
      soundName: resolveSoundName(customAudioTones, selectedSoundId),
      lastTriggeredMinute: scheduleChanged ? undefined : editingAlarm?.lastTriggeredMinute,
      snoozedUntilDate: scheduleChanged ? undefined : editingAlarm?.snoozedUntilDate,
      snoozedUntilTime: scheduleChanged ? undefined : editingAlarm?.snoozedUntilTime,
      createdAt: editingAlarm ? editingAlarm.createdAt : new Date().toISOString(),
    });

    setEditingAlarm(null);
    setLabel('');
    setShowAdd(false);
  };

  const handleUpdateAlarmSound = async (alarm: AlarmItem, soundId: string) => {
    await onSaveAlarm({
      ...alarm,
      soundId,
      soundName: resolveSoundName(customAudioTones, soundId),
    });
  };

  const handleDeleteTone = async (toneId: string) => {
    if (previewingId === toneId) {
      stopSoundPreview();
      setPreviewingId(null);
    }
    if (selectedSoundId === toneId) {
      setSelectedSoundId(BUILTIN_TONES[0].id);
    }
    if (defaultNotificationSoundId === toneId) {
      onChangeDefaultNotificationSound(BUILTIN_TONES[1].id);
    }
    await onDeleteCustomTone(toneId);
  };

  const sortedAlarms = [...alarms].sort((a, b) => a.time.localeCompare(b.time));

  const renderAlarmForm = (isInlineEdit: boolean) => (
    <form
      ref={isInlineEdit ? inlineEditFormRef : undefined}
      onSubmit={handleSaveForm}
      className={`rounded-3xl bg-white/95 dark:bg-[#191D28]/95 border border-[#F2B8A2]/50 dark:border-[#F2B8A2]/30 p-5 sm:p-7 space-y-4 shadow-sm ${
        isInlineEdit ? 'md:col-span-2' : ''
      }`}
    >
      <h2 className="text-base font-semibold text-[#111827] dark:text-[#F1F3F6]">
        {editingAlarm ? 'Edit Alarm' : 'Configure Alarm'}
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Label (e.g. Take medicine, Morning routine)"
          className="sm:col-span-2 min-h-[44px] px-4 rounded-2xl bg-[#ECEFF3] dark:bg-[#1D212A] border border-slate-900/[0.10] dark:border-white/[0.08] text-sm text-[#111827] dark:text-[#F1F3F6]"
        />
        <ModernTimePicker
          ariaLabel="Alarm time"
          title="Alarm Time"
          accent="peach"
          value={time}
          onChange={setTime}
        />
      </div>

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[#5B6472] dark:text-[#98A2B3]">
            {scheduleMode === 'weekly'
              ? 'Repeat Days (leave all off for one-time)'
              : 'Monthly Dates (repeats every month on selected dates)'}
          </p>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#ECEFF3] dark:bg-[#151822] border border-slate-900/[0.08] dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => setScheduleMode('weekly')}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium transition-colors ${
                scheduleMode === 'weekly'
                  ? 'bg-[#F2B8A2] text-[#0F1115] font-semibold'
                  : 'text-[#5B6472] dark:text-[#98A2B3]'
              }`}
            >
              Weekly
            </button>
            <button
              type="button"
              onClick={() => {
                setScheduleMode('monthly');
                if (repeatMonthDays.length === 0) {
                  setRepeatMonthDays([new Date().getDate()]);
                }
              }}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium transition-colors ${
                scheduleMode === 'monthly'
                  ? 'bg-[#F2B8A2] text-[#0F1115] font-semibold'
                  : 'text-[#5B6472] dark:text-[#98A2B3]'
              }`}
            >
              Monthly Dates
            </button>
          </div>
        </div>

        {scheduleMode === 'weekly' ? (
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((day, idx) => {
              const active = repeatDays.includes(idx);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => toggleDay(idx)}
                  className={`min-w-[44px] min-h-[44px] rounded-2xl text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#F2B8A2] text-[#0F1115] font-semibold'
                      : 'bg-[#ECEFF3] dark:bg-[#1D212A] text-[#5B6472] dark:text-[#98A2B3] border border-slate-900/[0.08] dark:border-white/[0.06]'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: 31 }, (_, i) => i + 1).map((dayNum) => {
              const active = repeatMonthDays.includes(dayNum);
              return (
                <button
                  key={dayNum}
                  type="button"
                  onClick={() => toggleMonthDay(dayNum)}
                  className={`min-h-[38px] rounded-xl text-xs font-mono-tabular transition-colors ${
                    active
                      ? 'bg-[#F2B8A2] text-[#0F1115] font-semibold'
                      : 'bg-[#ECEFF3] dark:bg-[#1D212A] text-[#5B6472] dark:text-[#98A2B3] border border-slate-900/[0.08] dark:border-white/[0.06]'
                  }`}
                >
                  {dayNum}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-[#5B6472] dark:text-[#98A2B3] mb-1">
            Auto-Stop (1m) &amp; Snooze Default
          </label>
          <ModernSelect
            ariaLabel="Auto-Stop & Snooze Default"
            title="Auto-Stop & Snooze Default"
            accent="peach"
            value={String(snoozeMinutes)}
            onChange={(val) => setSnoozeMinutes(Number(val))}
            options={[
              { value: '5', label: '5 minutes (Default)' },
              { value: '10', label: '10 minutes' },
              { value: '15', label: '15 minutes' },
            ]}
          />
        </div>

        <div>
          <label className="block text-xs text-[#5B6472] dark:text-[#98A2B3] mb-1">Alarm Ringtone</label>
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <ModernSelect
                ariaLabel="Alarm Ringtone"
                title="Alarm Ringtone"
                accent="peach"
                value={selectedSoundId}
                onChange={setSelectedSoundId}
                options={[
                  ...BUILTIN_TONES.map((tone) => ({
                    value: tone.id,
                    label: tone.label,
                    group: 'Built-In Sanctuary Tones',
                  })),
                  ...customAudioTones.map((tone) => ({
                    value: tone.id,
                    label: tone.name,
                    group: 'Your Uploaded Audio Files',
                  })),
                ]}
              />
            </div>

            <button
              type="button"
              onClick={() => handleTogglePreview(selectedSoundId)}
              title={previewingId === selectedSoundId ? 'Stop preview' : 'Preview sound'}
              aria-label="Preview alarm sound"
              className="min-w-[44px] min-h-[44px] rounded-2xl bg-[#ECEFF3] dark:bg-[#1D212A] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.08] border border-slate-900/[0.10] dark:border-white/[0.08] text-[#2E6B48] dark:text-[#9EC5AB] flex items-center justify-center shrink-0"
            >
              {previewingId === selectedSoundId ? (
                <Square className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => inlineFileInputRef.current?.click()}
              title="Upload custom audio file"
              aria-label="Upload custom audio file"
              className="min-w-[44px] min-h-[44px] px-3 rounded-2xl bg-[#ECEFF3] dark:bg-[#1D212A] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.08] border border-slate-900/[0.10] dark:border-white/[0.08] text-xs font-medium text-[#255F8A] dark:text-[#9BC4E2] flex items-center gap-1.5 shrink-0"
            >
              <Upload className="w-4 h-4" />
              <span className="hidden md:inline">Upload</span>
            </button>
            <input
              ref={inlineFileInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
              onChange={(e) => {
                void handleAudioFilesUpload(e.target.files, 'alarm', true);
                e.target.value = '';
              }}
              className="hidden"
            />
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2.5 pt-2">
        <button
          type="button"
          onClick={() => {
            setShowAdd(false);
            setEditingAlarm(null);
          }}
          className="min-h-[44px] px-4 rounded-2xl bg-slate-900/[0.05] dark:bg-white/[0.05] text-sm text-[#334155] dark:text-[#D0D5DD]"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="min-h-[44px] px-5 rounded-2xl bg-[#F2B8A2] text-[#0F1115] text-sm font-semibold"
        >
          {editingAlarm ? 'Update Alarm' : 'Save Alarm'}
        </button>
      </div>
    </form>
  );

  return (
    <div className="space-y-6">
      <header className="rounded-3xl bg-gradient-to-br from-[#FDF1EB] via-[#FFF7F3] to-[#FDF6EB] dark:from-[#2C1E1B] dark:via-[#241A1A] dark:to-[#241E17] border border-[#F2B8A2]/45 dark:border-[#F2B8A2]/25 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 shadow-xs">
        <div>
          <p className="text-xs font-medium text-[#A6482D] dark:text-[#F2B8A2]">Dedicated Alarms & Custom Audio</p>
          <h1 className="font-display text-2xl sm:text-3xl font-medium text-[#111827] dark:text-[#F1F3F6] mt-1">
            Wake-Up, Medicine & Break Alarms
          </h1>
          <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-1">
            Each alarm rings up to 1 minute, auto-snoozes up to 5 times if untouched, then stops
            automatically. Upload your own audio for ringtones, reminders, and Event Calm alerts.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddForm}
          className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#F2B8A2] hover:bg-[#E7A890] text-[#0F1115] text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shadow-xs"
        >
          <Plus className="w-4 h-4" />
          New Alarm
        </button>
      </header>

      {diagnostics &&
        (!diagnostics.canExactAlarms ||
          diagnostics.canUseFullScreenIntent === false ||
          diagnostics.alarmVolume === 0) && (
        <div
          role="status"
          className="rounded-2xl bg-[#FDF4EB] dark:bg-[#261D17] border border-[#F2B8A2]/45 px-4 py-3 text-xs text-[#913B22] dark:text-[#F5C1AD] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="space-y-1">
            {diagnostics.alarmVolume === 0 && (
              <p className="font-medium">
                Phone Alarm volume is currently muted. Turn up Android Alarm volume so alarms, reminders, and Event Calm alerts ring clearly (independent of Media volume).
              </p>
            )}
            {!diagnostics.canExactAlarms && (
              <p className="font-medium">
                Exact Alarms permission is disabled in Android settings—enable it so alarms ring right on time when the screen is off.
              </p>
            )}
            {diagnostics.canUseFullScreenIntent === false && (
              <p className="font-medium">
                Full-screen lock-screen alarm permission is turned off in Android settings—enable it so ringing alarms appear directly over your lock screen with Snooze &amp; Dismiss.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
            {!diagnostics.canExactAlarms && (
              <button
                type="button"
                onClick={() => void openNativeExactAlarmSettings()}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#F2B8A2] text-[#0F1115] text-xs font-semibold whitespace-nowrap"
              >
                Allow Exact Alarms
              </button>
            )}
            {diagnostics.canUseFullScreenIntent === false && (
              <button
                type="button"
                onClick={() => void openNativeFullScreenIntentSettings()}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#9EC5AB] text-[#0F1115] text-xs font-semibold whitespace-nowrap"
              >
                Allow Lock-Screen Alarms
              </button>
            )}
          </div>
        </div>
      )}

      {showAdd && !editingAlarm && renderAlarmForm(false)}

      {sortedAlarms.length === 0 ? (
        <div className="rounded-3xl bg-white dark:bg-[#171A21] border border-slate-900/[0.08] dark:border-white/[0.07] p-10 text-center">
          <p className="text-sm text-[#5B6472] dark:text-[#98A2B3]">
            No alarms configured. Add a wake-up alarm or link one from Tasks & Reminders.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sortedAlarms.map((alarm) => {
            if (editingAlarm?.id === alarm.id) {
              return <React.Fragment key={alarm.id}>{renderAlarmForm(true)}</React.Fragment>;
            }
            const currentSoundId = alarm.soundId || BUILTIN_TONES[0].id;
            const todayStr = getTodayStr();
            const linkedTask = alarm.linkedReminderId
              ? tasks.find((t) => t.id === alarm.linkedReminderId)
              : undefined;
            const linkedDoneToday = linkedTask
              ? isTaskCompletedOnDate(linkedTask, todayStr)
              : false;
            const linkedMonthSkipped = linkedTask
              ? isTaskMonthSkipped(linkedTask, todayStr)
              : false;
            const nextLinkedDate =
              linkedTask && (linkedDoneToday || linkedMonthSkipped) && !linkedTask.completed
                ? getNextActiveTaskDate(linkedTask, todayStr)
                : null;
            return (
              <article
                key={alarm.id}
                className={`rounded-3xl bg-white dark:bg-[#171A21] border p-5 sm:p-6 flex flex-col justify-between gap-4 transition-opacity ${
                  alarm.enabled ? 'border-slate-900/[0.10] dark:border-white/[0.08]' : 'border-slate-900/[0.06] dark:border-white/[0.04] opacity-60'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] flex items-center gap-1.5">
                      <AlarmClock className="w-3.5 h-3.5 text-[#A6482D] dark:text-[#F2B8A2]" />
                      <span>
                        {alarm.linkedReminderId ? 'Linked Reminder Alarm' : 'Dedicated Alarm'} ·
                        Snooze {alarm.snoozeMinutes}m
                      </span>
                    </p>
                    <div className="font-mono-tabular text-3xl font-semibold text-[#111827] dark:text-[#F1F3F6] mt-1.5">
                      {formatTime12h(alarm.time)}
                    </div>
                    <h2 className="text-sm font-medium text-[#334155] dark:text-[#D0D5DD] mt-1 truncate">
                      {alarm.label}
                    </h2>
                    {linkedTask && (linkedTask.completed || linkedDoneToday || linkedMonthSkipped) && (
                      <p className="text-xs text-[#2E6B48] dark:text-[#9EC5AB] mt-1 font-medium">
                        {linkedTask.completed
                          ? 'Linked task completed'
                          : linkedMonthSkipped
                            ? `Done for this month${
                                nextLinkedDate
                                  ? ` · Resumes ${formatShortDate(nextLinkedDate)}`
                                  : ''
                              }`
                            : `Done today${
                                nextLinkedDate ? ` · Next: ${formatShortDate(nextLinkedDate)}` : ''
                              }`}
                      </p>
                    )}
                    {alarm.snoozedUntilTime && (
                      <p className="text-xs text-[#5B4D8A] dark:text-[#BEB4DC] mt-1 font-medium">
                        Snoozed · next ring at {formatTime12h(alarm.snoozedUntilTime)}
                      </p>
                    )}
                    {alarm.linkedReminderNotes && (
                      <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-1 line-clamp-2">
                        {alarm.linkedReminderNotes}
                      </p>
                    )}
                  </div>

                  {/* Toggle Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={alarm.enabled}
                    aria-label={`Toggle ${alarm.label}`}
                    onClick={() =>
                      onSaveAlarm({
                        ...alarm,
                        enabled: !alarm.enabled,
                        snoozedUntilDate: undefined,
                        snoozedUntilTime: undefined,
                      })
                    }
                    className={`w-14 h-8 rounded-full p-1 transition-colors shrink-0 ${
                      alarm.enabled ? 'bg-[#9EC5AB]' : 'bg-slate-900/[0.14] dark:bg-white/[0.12]'
                    }`}
                  >
                    <span
                      className={`block w-6 h-6 rounded-full bg-[#F4F6F8] dark:bg-[#0F1115] transition-transform ${
                        alarm.enabled ? 'translate-x-6' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Per-Alarm Sound Picker */}
                <div className="flex items-center gap-2">
                  <Music2 className="w-3.5 h-3.5 text-[#255F8A] dark:text-[#9BC4E2] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <ModernSelect
                      ariaLabel={`Ringtone for ${alarm.label}`}
                      title={`Ringtone · ${alarm.label}`}
                      accent="peach"
                      triggerClassName="min-h-[38px] rounded-xl text-xs"
                      value={currentSoundId}
                      onChange={(val) => void handleUpdateAlarmSound(alarm, val)}
                      options={[
                        ...BUILTIN_TONES.map((tone) => ({
                          value: tone.id,
                          label: tone.label,
                          group: 'Built-In Tones',
                        })),
                        ...customAudioTones.map((tone) => ({
                          value: tone.id,
                          label: tone.name,
                          group: 'Uploaded Audio',
                        })),
                      ]}
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-900/[0.08] dark:border-white/[0.06] flex items-center justify-between gap-3">
                  <p className="text-xs font-medium text-[#5B6472] dark:text-[#98A2B3]">
                    {formatAlarmScheduleLabel(alarm, tasks)}
                  </p>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onTestRingAlarm(alarm)}
                      className="min-h-[40px] px-3 rounded-xl hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.06] text-xs font-medium text-[#A6482D] dark:text-[#F2B8A2] flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <BellRing className="w-3.5 h-3.5" />
                      Test Ring
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(alarm)}
                      aria-label={`Edit ${alarm.label}`}
                      className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.06] text-[#5B6472] dark:text-[#98A2B3] hover:text-[#111827] dark:hover:text-[#F1F3F6] flex items-center justify-center"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteAlarm(alarm)}
                      aria-label="Delete alarm"
                      className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.06] text-[#5B6472] dark:text-[#98A2B3] hover:text-[#A6482D] dark:hover:text-[#F2B8A2] flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Custom Audio & Ringtones Library + Default Notification Sound */}
      <section className="rounded-3xl bg-white dark:bg-[#171A21] border border-slate-900/[0.08] dark:border-white/[0.07] p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs text-[#255F8A] dark:text-[#9BC4E2]">Local Audio Library · IndexedDB</p>
            <h2 className="font-display text-xl font-medium text-[#111827] dark:text-[#F1F3F6] mt-0.5">
              Custom Ringtones, Reminder & Notification Sounds
            </h2>
            <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-1">
              Upload MP3, WAV, M4A, OGG, or AAC files from your device. Everything stays stored
              locally in your sanctuary.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="min-w-[180px]">
              <ModernSelect
                ariaLabel="Category for uploaded audio"
                title="Upload Audio Category"
                accent="peach"
                value={uploadCategory}
                onChange={(val) => setUploadCategory(val as AudioToneCategory)}
                options={TONE_CATEGORIES.map((cat) => ({
                  value: cat.id,
                  label: cat.label,
                }))}
              />
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-4 rounded-2xl bg-[#9BC4E2] hover:bg-[#89B7DA] text-[#0F1115] text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              Upload Audio File
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
              onChange={(e) => {
                void handleAudioFilesUpload(e.target.files, uploadCategory);
                e.target.value = '';
              }}
              className="hidden"
            />
          </div>
        </div>

        {uploadError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#F2B8A2]/10 border border-[#F2B8A2]/30 px-4 py-3 text-xs text-[#A6482D] dark:text-[#F2B8A2]"
          >
            {uploadError}
          </div>
        )}

        {uploadNotice && (
          <p className="text-xs text-[#2E6B48] dark:text-[#9EC5AB]" role="status">
            {uploadNotice}
          </p>
        )}

        {/* Default Notification & Event Calm Chime Selector */}
        <div className="rounded-2xl bg-[#ECEFF3] dark:bg-[#1D212A] border border-slate-900/[0.08] dark:border-white/[0.06] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Volume2 className="w-4 h-4 text-[#2E6B48] dark:text-[#9EC5AB] mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-medium text-[#111827] dark:text-[#F1F3F6]">
                Default Notification & Event Calm Sound
              </p>
              <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] mt-0.5">
                Plays for Event Calm Mode check-ins and scheduled reminder notifications.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="w-[210px] sm:w-[230px]">
              <ModernSelect
                ariaLabel="Default notification sound"
                title="Default Notification & Event Calm Sound"
                accent="peach"
                triggerClassName="min-h-[42px] rounded-xl bg-white dark:bg-[#13161C] text-xs"
                value={defaultNotificationSoundId}
                onChange={onChangeDefaultNotificationSound}
                options={[
                  ...BUILTIN_TONES.map((tone) => ({
                    value: tone.id,
                    label: tone.label,
                    group: 'Built-In Chimes',
                  })),
                  ...customAudioTones.map((tone) => ({
                    value: tone.id,
                    label: tone.name,
                    group: 'Uploaded Audio',
                  })),
                ]}
              />
            </div>
            <button
              type="button"
              onClick={() => handleTogglePreview(defaultNotificationSoundId)}
              aria-label="Preview default notification sound"
              className="min-w-[42px] min-h-[42px] rounded-xl bg-white dark:bg-[#13161C] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.08] border border-slate-900/[0.10] dark:border-white/[0.08] text-[#2E6B48] dark:text-[#9EC5AB] flex items-center justify-center"
            >
              {previewingId === defaultNotificationSoundId ? (
                <Square className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Uploaded Custom Sounds List */}
        {customAudioTones.length === 0 ? (
          <p className="text-xs text-[#5B6472] dark:text-[#98A2B3] py-2">
            No custom audio files uploaded yet. Upload your favorite song snippet, calming chime, or
            voice reminder above to assign it to any alarm or reminder.
          </p>
        ) : (
          <div className="divide-y divide-slate-900/[0.08] dark:divide-white/[0.06] rounded-2xl bg-[#ECEFF3] dark:bg-[#1D212A] border border-slate-900/[0.08] dark:border-white/[0.06]">
            {customAudioTones.map((tone) => {
              const isPlaying = previewingId === tone.id;
              return (
                <div
                  key={tone.id}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => handleTogglePreview(tone.id)}
                      aria-label={isPlaying ? `Stop ${tone.name}` : `Play ${tone.name}`}
                      className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                        isPlaying
                          ? 'bg-[#9EC5AB] text-[#0F1115]'
                          : 'bg-white dark:bg-[#13161C] text-[#255F8A] dark:text-[#9BC4E2] hover:bg-slate-900/[0.08] dark:hover:bg-white/[0.08]'
                      }`}
                    >
                      {isPlaying ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#111827] dark:text-[#F1F3F6] truncate">{tone.name}</p>
                      <p className="text-xs text-[#5B6472] dark:text-[#98A2B3]">
                        {TONE_CATEGORIES.find((c) => c.id === tone.category)?.label || tone.category}{' '}
                        · {formatFileSize(tone.sizeBytes)}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPendingDeleteTone(tone)}
                    aria-label={`Delete ${tone.name}`}
                    className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.06] text-[#5B6472] dark:text-[#98A2B3] hover:text-[#A6482D] dark:hover:text-[#F2B8A2] flex items-center justify-center shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingDeleteAlarm)}
        title="Delete Alarm?"
        message={
          pendingDeleteAlarm
            ? `Are you sure you want to delete the alarm "${pendingDeleteAlarm.label}" (${formatTime12h(pendingDeleteAlarm.time)})?`
            : ''
        }
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!pendingDeleteAlarm) return;
          const id = pendingDeleteAlarm.id;
          setPendingDeleteAlarm(null);
          await onDeleteAlarm(id);
        }}
        onCancel={() => setPendingDeleteAlarm(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteTone)}
        title="Delete Custom Audio?"
        message={
          pendingDeleteTone
            ? `Are you sure you want to remove "${pendingDeleteTone.name}" from your custom sound library?`
            : ''
        }
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!pendingDeleteTone) return;
          const id = pendingDeleteTone.id;
          setPendingDeleteTone(null);
          await handleDeleteTone(id);
        }}
        onCancel={() => setPendingDeleteTone(null)}
      />
    </div>
  );
};
