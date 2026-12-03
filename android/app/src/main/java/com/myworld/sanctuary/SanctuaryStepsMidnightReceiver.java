package com.myworld.sanctuary;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;

/**
 * Fires right after midnight (00:00:05 local time) to capture the hardware
 * TYPE_STEP_COUNTER cumulative baseline for the new calendar date, ensuring
 * daily steps reset cleanly at midnight and stay synced with the device's built-in step counter.
 */
public class SanctuaryStepsMidnightReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null) return;
        final Context appContext = context.getApplicationContext();

        SanctuaryStepsPlugin.scheduleNextMidnightSnapshot(appContext);

        if (!SanctuaryStepsPlugin.hasActivityPermission(appContext)) {
            SanctuaryStepsPlugin.resetDayWithoutSensor(appContext);
            SanctuaryStepsPlugin.notifyActiveInstanceSnapshot(appContext);
            return;
        }

        final SensorManager sm = (SensorManager) appContext.getSystemService(Context.SENSOR_SERVICE);
        final Sensor stepCounter = sm != null ? sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) : null;
        if (sm == null || stepCounter == null) {
            SanctuaryStepsPlugin.resetDayWithoutSensor(appContext);
            SanctuaryStepsPlugin.notifyActiveInstanceSnapshot(appContext);
            return;
        }

        final PendingResult pendingResult = goAsync();
        PowerManager.WakeLock wl = null;
        try {
            PowerManager pm = (PowerManager) appContext.getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MyWorld:MidnightStepSnapshot");
                wl.acquire(4500L);
            }
        } catch (Exception ignored) {}
        final PowerManager.WakeLock wakeLock = wl;

        final Handler handler = new Handler(Looper.getMainLooper());
        final boolean[] completed = new boolean[] { false };
        final SensorEventListener[] listenerRef = new SensorEventListener[1];

        final Runnable finishSafely = () -> {
            if (completed[0]) return;
            completed[0] = true;
            try {
                if (listenerRef[0] != null) {
                    sm.unregisterListener(listenerRef[0]);
                }
            } catch (Exception ignored) {}
            SanctuaryStepsPlugin.resetDayWithoutSensor(appContext);
            SanctuaryStepsPlugin.notifyActiveInstanceSnapshot(appContext);
            try {
                if (wakeLock != null && wakeLock.isHeld()) {
                    wakeLock.release();
                }
            } catch (Exception ignored) {}
            try {
                pendingResult.finish();
            } catch (Exception ignored) {}
        };

        listenerRef[0] = new SensorEventListener() {
            @Override
            public void onSensorChanged(SensorEvent event) {
                if (completed[0] || event == null || event.values == null || event.values.length == 0) {
                    return;
                }
                completed[0] = true;
                handler.removeCallbacks(finishSafely);
                long cumulative = Math.max(0L, Math.round(event.values[0]));
                SanctuaryStepsPlugin.recordHardwareCounter(appContext, cumulative);
                SanctuaryStepsPlugin.notifyActiveInstanceSnapshot(appContext);
                try {
                    sm.unregisterListener(this);
                } catch (Exception ignored) {}
                try {
                    if (wakeLock != null && wakeLock.isHeld()) {
                        wakeLock.release();
                    }
                } catch (Exception ignored) {}
                try {
                    pendingResult.finish();
                } catch (Exception ignored) {}
            }

            @Override
            public void onAccuracyChanged(Sensor sensor, int accuracy) {}
        };

        try {
            boolean registered = sm.registerListener(
                listenerRef[0],
                stepCounter,
                SensorManager.SENSOR_DELAY_FASTEST,
                0,
                handler
            );
            if (!registered) {
                finishSafely.run();
                return;
            }
            try {
                sm.flush(listenerRef[0]);
            } catch (Exception ignored) {}
            handler.postDelayed(finishSafely, 2500L);
        } catch (Exception e) {
            finishSafely.run();
        }
    }
}
