import React from 'react';
import { AlertTriangle, CheckCircle2, Layers, RefreshCw, ShieldAlert, X } from 'lucide-react';
import type { BackupSummaryCounts, ValidatedSanctuaryBackup } from '../lib/backup';

interface BackupRestorePreviewCardProps {
  filename: string;
  backup: ValidatedSanctuaryBackup;
  summary: BackupSummaryCounts;
  hasVaultPinConflictForMerge: boolean;
  importing: boolean;
  onConfirm: (mode: 'replace' | 'merge') => void;
  onCancel: () => void;
}

export const BackupRestorePreviewCard: React.FC<BackupRestorePreviewCardProps> = ({
  filename,
  backup,
  summary,
  hasVaultPinConflictForMerge,
  importing,
  onConfirm,
  onCancel,
}) => {
  const formattedExportDate = (() => {
    const parsed = new Date(backup.exportedAt);
    if (Number.isNaN(parsed.getTime())) return backup.exportedAt;
    return parsed.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  })();

  const summaryRows: Array<{ label: string; value: number | string }> = [
    { label: 'Notes', value: summary.notes },
    { label: 'Tasks & Reminders', value: summary.tasks },
    { label: 'Alarms', value: summary.alarms },
    { label: 'Calendar Events', value: summary.calendar },
    { label: 'Birthdays', value: summary.birthdays },
    { label: 'Quotes', value: summary.quotes },
    { label: 'Ideas', value: summary.ideas },
    { label: 'Event Calm', value: summary.events },
    { label: 'Vault Secrets', value: summary.vault },
    { label: 'Private Media', value: summary.media },
    { label: 'Custom Audio', value: summary.customAudioTones },
    { label: 'Health Profile', value: summary.hasHealthProfile ? 'Included' : 'None' },
  ];

  return (
    <div
      role="region"
      aria-label="Backup import preview"
      className="rounded-2xl bg-[#F4FAF6] dark:bg-[#16211D] border border-[#9EC5AB]/45 dark:border-[#9EC5AB]/30 p-4 space-y-3.5 text-xs shadow-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <CheckCircle2 className="w-4 h-4 text-[#245A3B] dark:text-[#9EC5AB] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-semibold text-[#111827] dark:text-[#F1F3F6] truncate">
              Valid My World Backup Ready
            </p>
            <p className="text-[11px] text-[#5B6472] dark:text-[#98A2B3] truncate mt-0.5">
              {filename} · Exported {formattedExportDate}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={importing}
          onClick={onCancel}
          aria-label="Cancel backup import"
          className="min-w-[32px] min-h-[32px] rounded-xl bg-white/80 dark:bg-[#1D212A] text-[#5B6472] dark:text-[#98A2B3] hover:text-[#111827] dark:hover:text-[#F1F3F6] flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5 rounded-xl bg-white/80 dark:bg-[#131722]/75 border border-slate-900/[0.06] dark:border-white/[0.06] px-3 py-2.5">
        {summaryRows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#5B6472] dark:text-[#98A2B3] truncate">{row.label}</span>
            <span className="font-semibold font-mono-tabular text-[#111827] dark:text-[#F1F3F6] shrink-0">
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {summary.hasSecurityPin && (
        <div className="flex items-start gap-2 rounded-xl bg-[#EDF5FB] dark:bg-[#16202C] border border-[#9BC4E2]/40 dark:border-[#9BC4E2]/25 px-3 py-2 text-[11px] text-[#1E5F8A] dark:text-[#9BC4E2]">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Vault secrets stay encrypted with your original Master PIN. After migrating to a new
            phone, unlock Vault with that PIN and re-enable Fingerprint in Settings.
          </span>
        </div>
      )}

      {hasVaultPinConflictForMerge && (
        <div className="flex items-start gap-2 rounded-xl bg-[#FCEEE9] dark:bg-[#2B1B18] border border-[#F2B8A2]/45 px-3 py-2 text-[11px] text-[#A6482D] dark:text-[#F2B8A2]">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            This phone uses a different Master PIN than the backup. Choose Replace &amp; Restore to
            import Vault secrets, or Merge to skip conflicting Vault entries.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          disabled={importing}
          onClick={() => onConfirm('replace')}
          className="flex-1 min-w-[175px] min-h-[42px] px-3.5 rounded-xl bg-[#9EC5AB] hover:bg-[#8EB89D] disabled:opacity-60 text-[#0F1115] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${importing ? 'animate-spin' : ''}`} />
          {importing ? 'Restoring...' : 'Replace & Restore All'}
        </button>
        <button
          type="button"
          disabled={importing}
          onClick={() => onConfirm('merge')}
          className="flex-1 min-w-[140px] min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#1D212A] hover:bg-slate-50 dark:hover:bg-white/[0.06] disabled:opacity-60 border border-slate-900/[0.1] dark:border-white/[0.1] text-[#111827] dark:text-[#F1F3F6] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
        >
          <Layers className="w-3.5 h-3.5 text-[#5B4D8A] dark:text-[#BEB4DC]" />
          Merge Into Current
        </button>
        <button
          type="button"
          disabled={importing}
          onClick={onCancel}
          className="min-h-[42px] px-3 rounded-xl bg-slate-900/[0.05] dark:bg-white/[0.06] text-xs font-medium text-[#5B6472] dark:text-[#98A2B3]"
        >
          Cancel
        </button>
      </div>
    </div>
  );
};
