import type {
  AlarmItem,
  AppNotificationItem,
  AppTheme,
  BirthdayEntry,
  CalendarEventItem,
  CreativeIdeaCard,
  CustomAudioTone,
  EncryptedVaultRecord,
  EventCalmSession,
  HealthProfile,
  MediaAlbum,
  MotivationalQuote,
  PersonalNote,
  PrivateMediaItem,
  SecuritySettings,
  TaskReminderItem,
} from '../types/sanctuary';
import { clearStoredBiometricData } from './biometrics';
import { clearSyncedTonePathCache } from './nativeAudio';
import {
  arrayBufferToBase64,
  base64ToUint8Array,
  deletePrivateMediaFile,
  readPrivateMediaBytes,
  restorePrivateMediaFromBytes,
} from './privateMediaStorage';
import {
  ALL_STORES,
  clearStore,
  getAllFromStore,
  getCalmMinutesByDate,
  getDailyQuoteSelection,
  getDailyStepsByDate,
  getDefaultNotificationSoundId,
  getHealthProfile,
  getLocalPreferredName,
  getNotificationHistory,
  getSavedTheme,
  getSetting,
  markSanctuarySeeded,
  putInStore,
  replaceDailyStepsMap,
  saveCalmMinutesMap,
  saveDailyQuoteSelection,
  saveHealthProfileLocal,
  saveLocalPreferredName,
  saveNotificationHistory,
  saveTheme,
  setDefaultNotificationSoundId,
  type DailyQuoteSelection,
} from './storage';

export const BACKUP_FORMAT_ID = 'my-world-sanctuary-backup';
export const BACKUP_SCHEMA_VERSION = 2;
export const BACKUP_APP_NAME = 'My World Local Sanctuary';

const MAX_IMPORT_FILE_BYTES = 80 * 1024 * 1024; // 80 MB
const MAX_BACKUP_MEDIA_BYTES = 16 * 1024 * 1024; // 16 MB raw media budget
const MAX_BACKUP_AUDIO_BYTES = 12 * 1024 * 1024; // 12 MB raw audio budget

const ALLOWED_JSON_MIME_TYPES = new Set([
  '',
  'application/json',
  'text/json',
  'text/plain',
  'application/octet-stream',
  'application/x-json',
]);

export interface SerializedPrivateMediaRecord {
  id: string;
  albumId: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'video';
  sizeBytes: number;
  createdAt: string;
  dataBase64: string;
}

export interface SerializedCustomAudioRecord {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  category: CustomAudioTone['category'];
  createdAt: string;
  dataBase64: string;
}

export interface ExportedSecuritySettings {
  id: 'security';
  pinHash: string;
  pinSalt: string;
  autoLockOnBackground: boolean;
  updatedAt: string;
}

export interface BackupPreferencesPayload {
  calmMinutesByDate?: Record<string, number>;
  defaultNotificationSoundId?: string;
  theme?: AppTheme;
  preferredName?: string;
  dailyQuoteSelection?: DailyQuoteSelection | null;
  notificationHistory?: AppNotificationItem[];
}

export interface BackupSummaryCounts {
  notes: number;
  tasks: number;
  alarms: number;
  calendar: number;
  birthdays: number;
  quotes: number;
  ideas: number;
  events: number;
  vault: number;
  albums: number;
  media: number;
  customAudioTones: number;
  hasHealthProfile: boolean;
  stepDays: number;
  calmDays: number;
  hasSecurityPin: boolean;
  totalItems: number;
}

export interface ValidatedSanctuaryBackup {
  backupFormat: string;
  schemaVersion: number;
  exportedAt: string;
  app: string;
  notes: PersonalNote[];
  vault: EncryptedVaultRecord[];
  quotes: MotivationalQuote[];
  tasks: TaskReminderItem[];
  birthdays: BirthdayEntry[];
  calendar: CalendarEventItem[];
  alarms: AlarmItem[];
  ideas: CreativeIdeaCard[];
  events: EventCalmSession[];
  albums: MediaAlbum[];
  media: SerializedPrivateMediaRecord[];
  customAudioTones: SerializedCustomAudioRecord[];
  healthProfile: HealthProfile | null;
  dailyStepsByDate: Record<string, number>;
  securitySettings: ExportedSecuritySettings | null;
  preferences: BackupPreferencesPayload;
}

export interface ExportBackupResult {
  json: string;
  filename: string;
  summary: BackupSummaryCounts;
  skippedMediaCount: number;
  skippedAudioCount: number;
}

export type ValidateBackupResult =
  | {
      ok: true;
      backup: ValidatedSanctuaryBackup;
      summary: BackupSummaryCounts;
      hasVaultPinConflictForMerge: boolean;
    }
  | {
      ok: false;
      error: string;
    };

export interface ImportBackupResult {
  importedCounts: BackupSummaryCounts;
  skippedMediaCount: number;
  skippedVaultCount: number;
  restoredSecurityPin: boolean;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isValidBase64(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  const clean = value.includes(',') ? value.split(',')[1] || '' : value;
  if (!clean || clean.length % 4 === 1) return false;
  return /^[A-Za-z0-9+/=\r\n]+$/.test(clean);
}

function sanitizeNumberMap(raw: unknown): Record<string, number> {
  if (!isPlainObject(raw)) return {};
  const clean: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(key) &&
      typeof val === 'number' &&
      Number.isFinite(val) &&
      val >= 0
    ) {
      clean[key] = Math.round(val);
    }
  }
  return clean;
}

function summarizeBackup(backup: ValidatedSanctuaryBackup): BackupSummaryCounts {
  const stepDays = Object.keys(backup.dailyStepsByDate).length;
  const calmDays = Object.keys(backup.preferences.calmMinutesByDate || {}).length;
  const totalItems =
    backup.notes.length +
    backup.tasks.length +
    backup.alarms.length +
    backup.calendar.length +
    backup.birthdays.length +
    backup.quotes.length +
    backup.ideas.length +
    backup.events.length +
    backup.vault.length +
    backup.albums.length +
    backup.media.length +
    backup.customAudioTones.length +
    (backup.healthProfile ? 1 : 0);

  return {
    notes: backup.notes.length,
    tasks: backup.tasks.length,
    alarms: backup.alarms.length,
    calendar: backup.calendar.length,
    birthdays: backup.birthdays.length,
    quotes: backup.quotes.length,
    ideas: backup.ideas.length,
    events: backup.events.length,
    vault: backup.vault.length,
    albums: backup.albums.length,
    media: backup.media.length,
    customAudioTones: backup.customAudioTones.length,
    hasHealthProfile: Boolean(backup.healthProfile),
    stepDays,
    calmDays,
    hasSecurityPin: Boolean(backup.securitySettings),
    totalItems,
  };
}

export async function exportFullSanctuaryBackup(): Promise<ExportBackupResult> {
  const [
    notes,
    vault,
    quotes,
    tasks,
    birthdays,
    calendar,
    alarms,
    ideas,
    events,
    albums,
    mediaItems,
    customAudioTones,
    healthProfile,
    security,
  ] = await Promise.all([
    getAllFromStore<PersonalNote>('notes'),
    getAllFromStore<EncryptedVaultRecord>('vault'),
    getAllFromStore<MotivationalQuote>('quotes'),
    getAllFromStore<TaskReminderItem>('tasks'),
    getAllFromStore<BirthdayEntry>('birthdays'),
    getAllFromStore<CalendarEventItem>('calendar'),
    getAllFromStore<AlarmItem>('alarms'),
    getAllFromStore<CreativeIdeaCard>('ideas'),
    getAllFromStore<EventCalmSession>('events'),
    getAllFromStore<MediaAlbum>('albums'),
    getAllFromStore<PrivateMediaItem>('media'),
    getAllFromStore<CustomAudioTone>('custom_audio'),
    getHealthProfile(),
    getSetting<SecuritySettings>('security'),
  ]);

  // Serialize custom audio tones within safe memory cap
  const serializedAudio: SerializedCustomAudioRecord[] = [];
  let audioByteSum = 0;
  let skippedAudioCount = 0;
  for (const tone of customAudioTones) {
    try {
      if (!tone.blob) {
        skippedAudioCount += 1;
        continue;
      }
      const buf = await tone.blob.arrayBuffer();
      if (audioByteSum + buf.byteLength > MAX_BACKUP_AUDIO_BYTES) {
        skippedAudioCount += 1;
        continue;
      }
      audioByteSum += buf.byteLength;
      serializedAudio.push({
        id: tone.id,
        name: tone.name,
        mimeType: tone.mimeType || tone.blob.type || 'audio/mpeg',
        sizeBytes: buf.byteLength || tone.sizeBytes,
        category: tone.category || 'alarm',
        createdAt: tone.createdAt,
        dataBase64: arrayBufferToBase64(buf),
      });
    } catch {
      skippedAudioCount += 1;
    }
  }

  // Serialize Private Media items (images & smaller files first, within safe JSON cap)
  const sortedMedia = [...mediaItems].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'image' ? -1 : 1;
    return (a.sizeBytes || 0) - (b.sizeBytes || 0);
  });
  const serializedMedia: SerializedPrivateMediaRecord[] = [];
  let mediaByteSum = 0;
  let skippedMediaCount = 0;

  for (const item of sortedMedia) {
    try {
      const bytes = await readPrivateMediaBytes(item);
      if (!bytes || bytes.byteLength === 0) {
        skippedMediaCount += 1;
        continue;
      }
      if (mediaByteSum + bytes.byteLength > MAX_BACKUP_MEDIA_BYTES) {
        skippedMediaCount += 1;
        continue;
      }
      mediaByteSum += bytes.byteLength;
      const ab = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(ab).set(bytes);
      serializedMedia.push({
        id: item.id,
        albumId: item.albumId,
        name: item.name,
        mimeType:
          item.mimeType || (item.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
        kind: item.kind,
        sizeBytes: bytes.byteLength,
        createdAt: item.createdAt,
        dataBase64: arrayBufferToBase64(ab),
      });
    } catch {
      skippedMediaCount += 1;
    }
  }

  const securitySettings: ExportedSecuritySettings | null =
    security && security.pinHash && security.pinSalt
      ? {
          id: 'security',
          pinHash: security.pinHash,
          pinSalt: security.pinSalt,
          autoLockOnBackground: Boolean(security.autoLockOnBackground ?? true),
          updatedAt: security.updatedAt || new Date().toISOString(),
        }
      : null;

  const dailyStepsByDate = getDailyStepsByDate();
  const calmMinutesByDate = getCalmMinutesByDate();
  const defaultNotificationSoundId = getDefaultNotificationSoundId();
  const theme = getSavedTheme();
  const preferredName = getLocalPreferredName();
  const dailyQuoteSelection = getDailyQuoteSelection();
  const notificationHistory = getNotificationHistory();

  const exportedAt = new Date().toISOString();
  const payload: ValidatedSanctuaryBackup = {
    backupFormat: BACKUP_FORMAT_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt,
    app: BACKUP_APP_NAME,
    notes,
    vault,
    quotes,
    tasks,
    birthdays,
    calendar,
    alarms,
    ideas,
    events,
    albums,
    media: serializedMedia,
    customAudioTones: serializedAudio,
    healthProfile,
    dailyStepsByDate,
    securitySettings,
    preferences: {
      calmMinutesByDate,
      defaultNotificationSoundId,
      theme,
      preferredName,
      dailyQuoteSelection,
      notificationHistory,
    },
  };

  const filename = `my-world-backup-${exportedAt.slice(0, 10)}.json`;
  return {
    json: JSON.stringify(payload, null, 2),
    filename,
    summary: summarizeBackup(payload),
    skippedMediaCount,
    skippedAudioCount,
  };
}

export async function validateAndParseBackupFile(
  file: File
): Promise<ValidateBackupResult> {
  if (!file) {
    return { ok: false, error: 'Please select a My World backup (.json) file.' };
  }

  const cleanName = (file.name || '').trim();
  if (!/\.json$/i.test(cleanName)) {
    return {
      ok: false,
      error:
        'Unsupported file format. Only My World backup files ending in .json are accepted.',
    };
  }

  const normalizedMime = (file.type || '').trim().toLowerCase();
  if (normalizedMime && !ALLOWED_JSON_MIME_TYPES.has(normalizedMime)) {
    return {
      ok: false,
      error:
        'Unsupported file type. Please choose the .json backup file exported from My World.',
    };
  }

  if (file.size <= 0) {
    return { ok: false, error: 'The selected .json file is empty.' };
  }

  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return {
      ok: false,
      error: 'The selected backup file exceeds the 80 MB safety limit.',
    };
  }

  let rawText = '';
  try {
    rawText = (await file.text()).replace(/^\uFEFF/, '').trim();
  } catch {
    return { ok: false, error: 'Could not read the selected file.' };
  }

  if (!rawText) {
    return { ok: false, error: 'The selected .json file is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error:
        'Invalid JSON syntax. Please select an unmodified My World .json backup file.',
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      error: 'This .json file does not match the My World backup structure.',
    };
  }

  const collectionKeys = [
    'notes',
    'vault',
    'quotes',
    'tasks',
    'birthdays',
    'calendar',
    'alarms',
    'ideas',
    'events',
    'albums',
    'media',
    'customAudioTones',
  ] as const;

  // Reject any explicitly present collection field that isn't an array
  for (const key of collectionKeys) {
    if (key in parsed && parsed[key] !== undefined && !Array.isArray(parsed[key])) {
      return {
        ok: false,
        error: `Backup file structure is invalid ("${key}" must be a list).`,
      };
    }
  }

  const hasValidFormat = parsed.backupFormat === BACKUP_FORMAT_ID;
  const hasValidLegacyHeader =
    parsed.app === BACKUP_APP_NAME &&
    (typeof parsed.exportedAt === 'string' ||
      collectionKeys.some((k) => Array.isArray(parsed[k])));

  if (!hasValidFormat && !hasValidLegacyHeader) {
    return {
      ok: false,
      error:
        'This .json file is not a recognized My World backup. Please select a file exported by My World.',
    };
  }

  const asValidRecords = <T extends { id: string }>(
    val: unknown,
    predicate: (item: Record<string, unknown>) => boolean
  ): T[] => {
    if (!Array.isArray(val)) return [];
    const out: T[] = [];
    for (const entry of val) {
      if (isPlainObject(entry) && typeof entry.id === 'string' && entry.id.trim() && predicate(entry)) {
        out.push(entry as unknown as T);
      }
    }
    return out;
  };

  const notes = asValidRecords<PersonalNote>(
    parsed.notes,
    (item) => typeof item.title === 'string' || typeof item.content === 'string'
  );
  const vault = asValidRecords<EncryptedVaultRecord>(
    parsed.vault,
    (item) => typeof item.iv === 'string' && typeof item.ciphertext === 'string'
  );
  const quotes = asValidRecords<MotivationalQuote>(
    parsed.quotes,
    (item) => typeof item.text === 'string'
  );
  const tasks = asValidRecords<TaskReminderItem>(
    parsed.tasks,
    (item) => typeof item.title === 'string'
  ).map((t) => ({
    ...t,
    completedDates: Array.isArray(t.completedDates)
      ? t.completedDates.filter(
          (d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
        )
      : undefined,
    skippedMonthKeys: Array.isArray(t.skippedMonthKeys)
      ? t.skippedMonthKeys.filter(
          (m): m is string => typeof m === 'string' && /^\d{4}-\d{2}$/.test(m)
        )
      : undefined,
  }));
  const birthdays = asValidRecords<BirthdayEntry>(
    parsed.birthdays,
    (item) => typeof item.name === 'string' && typeof item.birthDate === 'string'
  );
  const calendar = asValidRecords<CalendarEventItem>(
    parsed.calendar,
    (item) => typeof item.title === 'string' && typeof item.date === 'string'
  );
  const alarms = asValidRecords<AlarmItem>(
    parsed.alarms,
    (item) => typeof item.time === 'string'
  );
  const ideas = asValidRecords<CreativeIdeaCard>(
    parsed.ideas,
    (item) => typeof item.title === 'string' || typeof item.body === 'string'
  );
  const events = asValidRecords<EventCalmSession>(
    parsed.events,
    (item) => typeof item.eventName === 'string' && typeof item.date === 'string'
  );
  const albums = asValidRecords<MediaAlbum>(
    parsed.albums,
    (item) => typeof item.name === 'string'
  );

  const media: SerializedPrivateMediaRecord[] = [];
  if (Array.isArray(parsed.media)) {
    for (const entry of parsed.media) {
      if (
        isPlainObject(entry) &&
        typeof entry.id === 'string' &&
        entry.id.trim() &&
        typeof entry.name === 'string' &&
        (entry.kind === 'image' || entry.kind === 'video') &&
        isValidBase64(entry.dataBase64)
      ) {
        media.push({
          id: entry.id,
          albumId:
            typeof entry.albumId === 'string' && entry.albumId
              ? entry.albumId
              : 'album_sanctuary',
          name: entry.name,
          mimeType:
            typeof entry.mimeType === 'string' && entry.mimeType
              ? entry.mimeType
              : entry.kind === 'video'
                ? 'video/mp4'
                : 'image/jpeg',
          kind: entry.kind,
          sizeBytes: typeof entry.sizeBytes === 'number' ? entry.sizeBytes : 0,
          createdAt:
            typeof entry.createdAt === 'string'
              ? entry.createdAt
              : new Date().toISOString(),
          dataBase64: entry.dataBase64,
        });
      }
    }
  }

  const customAudioTones: SerializedCustomAudioRecord[] = [];
  if (Array.isArray(parsed.customAudioTones)) {
    for (const entry of parsed.customAudioTones) {
      if (
        isPlainObject(entry) &&
        typeof entry.id === 'string' &&
        entry.id.trim() &&
        typeof entry.name === 'string' &&
        isValidBase64(entry.dataBase64)
      ) {
        const category =
          entry.category === 'reminder' || entry.category === 'notification'
            ? entry.category
            : 'alarm';
        customAudioTones.push({
          id: entry.id,
          name: entry.name,
          mimeType:
            typeof entry.mimeType === 'string' && entry.mimeType
              ? entry.mimeType
              : 'audio/mpeg',
          sizeBytes: typeof entry.sizeBytes === 'number' ? entry.sizeBytes : 0,
          category,
          createdAt:
            typeof entry.createdAt === 'string'
              ? entry.createdAt
              : new Date().toISOString(),
          dataBase64: entry.dataBase64,
        });
      }
    }
  }

  let healthProfile: HealthProfile | null = null;
  if (isPlainObject(parsed.healthProfile)) {
    const hp = parsed.healthProfile;
    if (
      typeof hp.weightKg === 'number' &&
      Number.isFinite(hp.weightKg) &&
      typeof hp.heightCm === 'number' &&
      Number.isFinite(hp.heightCm) &&
      typeof hp.dob === 'string'
    ) {
      healthProfile = {
        ...(hp as unknown as HealthProfile),
        id: 'health_profile',
      };
    }
  }

  let securitySettings: ExportedSecuritySettings | null = null;
  if (isPlainObject(parsed.securitySettings)) {
    const sec = parsed.securitySettings;
    if (typeof sec.pinHash === 'string' && sec.pinHash && typeof sec.pinSalt === 'string' && sec.pinSalt) {
      securitySettings = {
        id: 'security',
        pinHash: sec.pinHash,
        pinSalt: sec.pinSalt,
        autoLockOnBackground:
          typeof sec.autoLockOnBackground === 'boolean' ? sec.autoLockOnBackground : true,
        updatedAt:
          typeof sec.updatedAt === 'string' ? sec.updatedAt : new Date().toISOString(),
      };
    }
  }

  const rawPrefs = isPlainObject(parsed.preferences) ? parsed.preferences : {};
  const preferences: BackupPreferencesPayload = {
    calmMinutesByDate: sanitizeNumberMap(rawPrefs.calmMinutesByDate),
    defaultNotificationSoundId:
      typeof rawPrefs.defaultNotificationSoundId === 'string'
        ? rawPrefs.defaultNotificationSoundId
        : undefined,
    theme: rawPrefs.theme === 'light' || rawPrefs.theme === 'dark' ? rawPrefs.theme : undefined,
    preferredName:
      typeof rawPrefs.preferredName === 'string' ? rawPrefs.preferredName : undefined,
    dailyQuoteSelection:
      isPlainObject(rawPrefs.dailyQuoteSelection) &&
      typeof rawPrefs.dailyQuoteSelection.date === 'string' &&
      typeof rawPrefs.dailyQuoteSelection.quoteId === 'string'
        ? {
            date: rawPrefs.dailyQuoteSelection.date,
            quoteId: rawPrefs.dailyQuoteSelection.quoteId,
          }
        : undefined,
    notificationHistory: Array.isArray(rawPrefs.notificationHistory)
      ? asValidRecords<AppNotificationItem>(
          rawPrefs.notificationHistory,
          (item) => typeof item.title === 'string' && typeof item.dedupeKey === 'string'
        )
      : undefined,
  };

  const validated: ValidatedSanctuaryBackup = {
    backupFormat:
      typeof parsed.backupFormat === 'string' ? parsed.backupFormat : BACKUP_FORMAT_ID,
    schemaVersion:
      typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 1,
    exportedAt:
      typeof parsed.exportedAt === 'string'
        ? parsed.exportedAt
        : new Date().toISOString(),
    app: typeof parsed.app === 'string' ? parsed.app : BACKUP_APP_NAME,
    notes,
    vault,
    quotes,
    tasks,
    birthdays,
    calendar,
    alarms,
    ideas,
    events,
    albums,
    media,
    customAudioTones,
    healthProfile,
    dailyStepsByDate: sanitizeNumberMap(parsed.dailyStepsByDate),
    securitySettings,
    preferences,
  };

  let hasVaultPinConflictForMerge = false;
  if (validated.vault.length > 0) {
    try {
      const existingSec = await getSetting<SecuritySettings>('security');
      if (
        existingSec?.pinSalt &&
        (!validated.securitySettings ||
          validated.securitySettings.pinSalt !== existingSec.pinSalt)
      ) {
        hasVaultPinConflictForMerge = true;
      }
    } catch {
      // ignore read check
    }
  }

  return {
    ok: true,
    backup: validated,
    summary: summarizeBackup(validated),
    hasVaultPinConflictForMerge,
  };
}

function cleanAlarmForRestore(alarm: AlarmItem): AlarmItem {
  return {
    ...alarm,
    snoozedUntilDate: undefined,
    snoozedUntilTime: undefined,
    autoSnoozeCount: 0,
    lastTriggeredMinute: undefined,
  };
}

export async function importSanctuaryBackup(
  backup: ValidatedSanctuaryBackup,
  mode: 'replace' | 'merge'
): Promise<ImportBackupResult> {
  let skippedMediaCount = 0;
  let skippedVaultCount = 0;
  let restoredSecurityPin = false;

  if (mode === 'replace') {
    const existingMedia = await getAllFromStore<PrivateMediaItem>('media');
    for (const item of existingMedia) {
      await deletePrivateMediaFile(item);
    }

    for (const store of ALL_STORES) {
      await clearStore(store);
    }
    await clearStoredBiometricData();

    if (backup.securitySettings) {
      const secRecord: SecuritySettings = {
        id: 'security',
        pinHash: backup.securitySettings.pinHash,
        pinSalt: backup.securitySettings.pinSalt,
        biometricEnabled: false, // Hardware biometric must be re-enrolled on new device
        autoLockOnBackground: backup.securitySettings.autoLockOnBackground,
        updatedAt: backup.securitySettings.updatedAt,
      };
      await putInStore('settings', secRecord);
      restoredSecurityPin = true;
    }

    for (const rec of backup.vault) {
      await putInStore('vault', rec);
    }
  } else {
    // Merge mode: handle Vault + Master PIN safely
    const existingSec = await getSetting<SecuritySettings>('security');
    if (!existingSec && backup.securitySettings) {
      const secRecord: SecuritySettings = {
        id: 'security',
        pinHash: backup.securitySettings.pinHash,
        pinSalt: backup.securitySettings.pinSalt,
        biometricEnabled: false,
        autoLockOnBackground: backup.securitySettings.autoLockOnBackground,
        updatedAt: backup.securitySettings.updatedAt,
      };
      await putInStore('settings', secRecord);
      restoredSecurityPin = true;
      for (const rec of backup.vault) {
        await putInStore('vault', rec);
      }
    } else if (existingSec && backup.vault.length > 0) {
      if (
        backup.securitySettings &&
        backup.securitySettings.pinSalt === existingSec.pinSalt
      ) {
        for (const rec of backup.vault) {
          await putInStore('vault', rec);
        }
      } else {
        skippedVaultCount = backup.vault.length;
      }
    }
  }

  for (const n of backup.notes) await putInStore('notes', n);
  for (const q of backup.quotes) await putInStore('quotes', q);
  for (const t of backup.tasks) await putInStore('tasks', t);
  for (const b of backup.birthdays) await putInStore('birthdays', b);
  for (const c of backup.calendar) await putInStore('calendar', c);
  for (const a of backup.alarms) await putInStore('alarms', cleanAlarmForRestore(a));
  for (const idea of backup.ideas) await putInStore('ideas', idea);
  for (const ev of backup.events) await putInStore('events', ev);
  for (const al of backup.albums) await putInStore('albums', al);

  // Restore custom uploaded audio tones
  clearSyncedTonePathCache();
  for (const toneMeta of backup.customAudioTones) {
    try {
      const bytes = base64ToUint8Array(toneMeta.dataBase64);
      const safeBytes = new Uint8Array(bytes.byteLength);
      safeBytes.set(bytes);
      const blob = new Blob([safeBytes.buffer], { type: toneMeta.mimeType });
      const restoredTone: CustomAudioTone = {
        id: toneMeta.id,
        name: toneMeta.name,
        mimeType: toneMeta.mimeType,
        sizeBytes: bytes.byteLength || toneMeta.sizeBytes,
        category: toneMeta.category,
        createdAt: toneMeta.createdAt,
        blob,
      };
      await putInStore('custom_audio', restoredTone);
    } catch {
      // skip corrupted audio tone
    }
  }

  // Restore Private Media Gallery items
  for (const mediaMeta of backup.media) {
    try {
      const bytes = base64ToUint8Array(mediaMeta.dataBase64);
      const restoredItem = await restorePrivateMediaFromBytes(
        {
          id: mediaMeta.id,
          albumId: mediaMeta.albumId,
          name: mediaMeta.name,
          mimeType: mediaMeta.mimeType,
          kind: mediaMeta.kind,
          sizeBytes: mediaMeta.sizeBytes,
          createdAt: mediaMeta.createdAt,
        },
        bytes
      );
      await putInStore('media', restoredItem);
    } catch {
      skippedMediaCount += 1;
    }
  }

  // Restore Health Profile & Daily Steps
  if (backup.healthProfile) {
    if (mode === 'replace') {
      await saveHealthProfileLocal(backup.healthProfile);
    } else {
      const existingHp = await getHealthProfile();
      if (!existingHp || backup.healthProfile.updatedAt > existingHp.updatedAt) {
        await saveHealthProfileLocal(backup.healthProfile);
      }
    }
  }

  if (mode === 'replace') {
    replaceDailyStepsMap(backup.dailyStepsByDate);
    saveCalmMinutesMap(backup.preferences.calmMinutesByDate || {});
    if (backup.preferences.defaultNotificationSoundId) {
      setDefaultNotificationSoundId(backup.preferences.defaultNotificationSoundId);
    }
    if (backup.preferences.theme) {
      saveTheme(backup.preferences.theme);
    }
    if (backup.preferences.preferredName !== undefined) {
      saveLocalPreferredName(backup.preferences.preferredName);
    }
    if (backup.preferences.dailyQuoteSelection) {
      saveDailyQuoteSelection(
        backup.preferences.dailyQuoteSelection.date,
        backup.preferences.dailyQuoteSelection.quoteId
      );
    }
    if (backup.preferences.notificationHistory) {
      saveNotificationHistory(backup.preferences.notificationHistory);
    }
  } else {
    // Merge steps & calm minutes keeping highest value per date
    const existingSteps = getDailyStepsByDate();
    const mergedSteps: Record<string, number> = { ...existingSteps };
    for (const [d, steps] of Object.entries(backup.dailyStepsByDate)) {
      mergedSteps[d] = Math.max(mergedSteps[d] || 0, steps);
    }
    replaceDailyStepsMap(mergedSteps);

    const existingCalm = getCalmMinutesByDate();
    const mergedCalm: Record<string, number> = { ...existingCalm };
    for (const [d, mins] of Object.entries(
      backup.preferences.calmMinutesByDate || {}
    )) {
      mergedCalm[d] = Math.max(mergedCalm[d] || 0, mins);
    }
    saveCalmMinutesMap(mergedCalm);

    if (!getLocalPreferredName() && backup.preferences.preferredName) {
      saveLocalPreferredName(backup.preferences.preferredName);
    }
  }

  markSanctuarySeeded();

  return {
    importedCounts: summarizeBackup(backup),
    skippedMediaCount,
    skippedVaultCount,
    restoredSecurityPin,
  };
}
