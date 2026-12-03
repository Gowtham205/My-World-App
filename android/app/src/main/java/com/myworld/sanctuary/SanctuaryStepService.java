package com.myworld.sanctuary;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationManagerCompat;

/**
 * Lightweight background health foreground service that keeps TYPE_STEP_COUNTER
 * registered with zero batching latency (maxReportLatencyUs = 0) so step counts
 * and milestone alerts (1,000, 5,000, 10,000...) fire immediately even while walking
 * with the screen locked or app minimized.
 */
public class SanctuaryStepService extends Service implements SensorEventListener {
    public static final int TRACKER_NOTIF_ID = 94105;

    private SensorManager sensorManager;
    private Sensor stepCounterSensor;
    private Sensor stepDetectorSensor;
    private boolean registered = false;
    private int lastDisplayedSteps = -1;

    @Override
    public void onCreate() {
        super.onCreate();
        sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager != null) {
            stepCounterSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
            stepDetectorSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!SanctuaryStepsPlugin.hasActivityPermission(this)
            || (stepCounterSensor == null && stepDetectorSensor == null)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        int currentSteps = SanctuaryStepsPlugin.readTodaySteps(this);
        Notification notif = SanctuaryNotificationHelper.buildStepTrackerNotification(this, currentSteps);
        lastDisplayedSteps = currentSteps;

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(TRACKER_NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH);
            } else {
                startForeground(TRACKER_NOTIF_ID, notif);
            }
        } catch (SecurityException | IllegalStateException e) {
            stopSelf();
            return START_NOT_STICKY;
        }

        registerListeners();
        return START_STICKY;
    }

    private void registerListeners() {
        if (registered || sensorManager == null) return;
        boolean ok = false;
        if (stepCounterSensor != null) {
            ok |= sensorManager.registerListener(
                this,
                stepCounterSensor,
                SensorManager.SENSOR_DELAY_FASTEST,
                0
            );
        }
        if (stepDetectorSensor != null) {
            ok |= sensorManager.registerListener(
                this,
                stepDetectorSensor,
                SensorManager.SENSOR_DELAY_FASTEST,
                0
            );
        }
        registered = ok;
        if (registered) {
            try {
                sensorManager.flush(this);
            } catch (Exception ignored) {}
        }
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event == null || event.sensor == null) return;
        if (event.sensor.getType() == Sensor.TYPE_STEP_COUNTER && event.values.length > 0) {
            long cumulative = Math.max(0L, Math.round(event.values[0]));
            int updatedSteps = SanctuaryStepsPlugin.recordHardwareCounter(this, cumulative);
            SanctuaryStepsPlugin.notifyActiveInstanceSnapshot(this);
            updateTrackerNotification(updatedSteps);
        } else if (event.sensor.getType() == Sensor.TYPE_STEP_DETECTOR) {
            if (stepCounterSensor != null && sensorManager != null) {
                try {
                    sensorManager.flush(this);
                } catch (Exception ignored) {}
            } else {
                int updatedSteps = SanctuaryStepsPlugin.recordFallbackDetectorStep(
                    this,
                    Math.max(1, event.values.length)
                );
                SanctuaryStepsPlugin.notifyActiveInstanceSnapshot(this);
                updateTrackerNotification(updatedSteps);
            }
        }
    }

    private void updateTrackerNotification(int todaySteps) {
        if (todaySteps == lastDisplayedSteps) return;
        lastDisplayedSteps = todaySteps;
        try {
            Notification notif = SanctuaryNotificationHelper.buildStepTrackerNotification(this, todaySteps);
            NotificationManagerCompat.from(this).notify(TRACKER_NOTIF_ID, notif);
        } catch (SecurityException | IllegalStateException ignored) {}
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    @Override
    public void onDestroy() {
        if (sensorManager != null && registered) {
            try {
                sensorManager.unregisterListener(this);
            } catch (Exception ignored) {}
            registered = false;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
