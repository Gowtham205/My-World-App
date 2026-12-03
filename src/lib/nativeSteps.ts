import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativeStepStatus {
  sensorAvailable: boolean;
  permissionGranted: boolean;
  todaySteps: number;
  date: string;
}

export interface NativeStepMilestoneEvent {
  milestone: number;
  reachedMilestones?: number[];
  todaySteps: number;
  date: string;
  dedupeKey: string;
  title: string;
  body: string;
  timestampMs: number;
}

interface SanctuaryStepsPluginContract {
  getStepStatus(): Promise<NativeStepStatus>;
  requestPermissionAndStart(): Promise<NativeStepStatus>;
  drainPendingMilestones(): Promise<{ milestones: NativeStepMilestoneEvent[] }>;
  syncHandledMilestones(options: { date: string; milestones: number[] }): Promise<void>;
  addListener(
    eventName: 'stepsUpdated',
    listenerFunc: (event: { todaySteps: number; date: string; sensorAvailable: boolean }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'stepMilestone',
    listenerFunc: (event: NativeStepMilestoneEvent) => void
  ): Promise<PluginListenerHandle>;
}

const SanctuarySteps = registerPlugin<SanctuaryStepsPluginContract>('SanctuarySteps');

export async function getNativeStepStatus(): Promise<NativeStepStatus> {
  if (!Capacitor.isNativePlatform()) {
    return {
      sensorAvailable: false,
      permissionGranted: false,
      todaySteps: 0,
      date: '',
    };
  }
  try {
    return await SanctuarySteps.getStepStatus();
  } catch {
    return {
      sensorAvailable: false,
      permissionGranted: false,
      todaySteps: 0,
      date: '',
    };
  }
}

export async function requestNativeStepTracking(): Promise<NativeStepStatus> {
  if (!Capacitor.isNativePlatform()) {
    return {
      sensorAvailable: false,
      permissionGranted: false,
      todaySteps: 0,
      date: '',
    };
  }
  try {
    return await SanctuarySteps.requestPermissionAndStart();
  } catch {
    return {
      sensorAvailable: false,
      permissionGranted: false,
      todaySteps: 0,
      date: '',
    };
  }
}

export async function drainNativeStepMilestones(): Promise<NativeStepMilestoneEvent[]> {
  if (!Capacitor.isNativePlatform()) return [];
  try {
    const res = await SanctuarySteps.drainPendingMilestones();
    return Array.isArray(res?.milestones) ? res.milestones : [];
  } catch {
    return [];
  }
}

export async function syncNativeHandledMilestones(
  date: string,
  milestones: number[]
): Promise<void> {
  if (!Capacitor.isNativePlatform() || milestones.length === 0) return;
  try {
    await SanctuarySteps.syncHandledMilestones({ date, milestones });
  } catch {
    // ignore on older bridge
  }
}

export function attachNativeStepsListener(
  onUpdate: (payload: { todaySteps: number; date: string; sensorAvailable: boolean }) => void,
  onMilestone?: (payload: NativeStepMilestoneEvent) => void
): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  let removed = false;
  const updateHandlePromise = SanctuarySteps.addListener('stepsUpdated', (ev) => {
    if (!removed) onUpdate(ev);
  }).catch(() => null);

  const milestoneHandlePromise = onMilestone
    ? SanctuarySteps.addListener('stepMilestone', (ev) => {
        if (!removed) onMilestone(ev);
      }).catch(() => null)
    : Promise.resolve(null);

  return () => {
    removed = true;
    void updateHandlePromise.then((h) => h?.remove());
    void milestoneHandlePromise.then((h) => h?.remove());
  };
}
