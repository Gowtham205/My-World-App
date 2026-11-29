package com.myworld.sanctuary;

import android.Manifest;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.SystemClock;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.lang.ref.WeakReference;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

@CapacitorPlugin(
    name = "SanctuarySteps",
    permissions = {
        @Permission(
            alias = "activity",
            strings = { Manifest.permission.ACTIVITY_RECOGNITION }
        )
    }
)
public class SanctuaryStepsPlugin extends Plugin implements SensorEventListener {
    private static final String PREFS_NAME = "sanctuary_steps_prefs";
    private static final String KEY_SAVED_DATE = "saved_date";
    private static final String KEY_TODAY_STEPS = "today_steps";
    private static final String KEY_DAY_BASELINE = "day_baseline_cumulative";
    private static final String KEY_PRE_REBOOT_TODAY = "pre_reboot_today_steps";
    private static final String KEY_LAST_CUMULATIVE = "last_cumulative";
    private static final String KEY_LAST_CUMULATIVE_TIME = "last_cumulative_time_ms";
    private static final int MIDNIGHT_ALARM_REQ_CODE = 94102;
    private static final Object STEPS_LOCK = new Object();

    private static WeakReference<SanctuaryStepsPlugin> activeInstance = new WeakReference<>(null);

    private SensorManager sensorManager;
    private Sensor stepCounterSensor;
    private Sensor stepDetectorSensor;
    private boolean listenerRegistered = false;

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
        sensorManager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager != null) {
            stepCounterSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
            stepDetectorSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR);
        }
        scheduleNextMidnightSnapshot(getContext());
        if (hasActivityPermission(getContext())) {
            registerStepListeners();
            flushSensors();
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        scheduleNextMidnightSnapshot(getContext());
        if (hasActivityPermission(getContext())) {
            registerStepListeners();
            flushSensors();
        }
    }

    @Override
    protected void handleOnDestroy() {
        unregisterStepListeners();
        SanctuaryStepsPlugin current = activeInstance.get();
        if (current == this) {
            activeInstance = new WeakReference<>(null);
        }
        super.handleOnDestroy();
    }

    public static boolean hasActivityPermission(Context context) {
        if (context == null) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return true;
        }
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACTIVITY_RECOGNITION
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private void registerStepListeners() {
        if (listenerRegistered || sensorManager == null) return;
        boolean anyRegistered = false;
        if (stepCounterSensor != null) {
            anyRegistered |= sensorManager.registerListener(
                this,
                stepCounterSensor,
                SensorManager.SENSOR_DELAY_UI
            );
        } else if (stepDetectorSensor != null) {
            anyRegistered |= sensorManager.registerListener(
                this,
                stepDetectorSensor,
                SensorManager.SENSOR_DELAY_NORMAL
            );
        }
        listenerRegistered = anyRegistered;
    }

    private void flushSensors() {
        if (sensorManager != null && listenerRegistered) {
            try {
                sensorManager.flush(this);
            } catch (Exception ignored) {}
        }
    }

    private void unregisterStepListeners() {
        if (sensorManager != null && listenerRegistered) {
            try {
                sensorManager.unregisterListener(this);
            } catch (Exception ignored) {}
            listenerRegistered = false;
        }
    }

    private static String todayKey() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    private static long getTodayMidnightMs() {
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTimeInMillis();
    }

    public static void scheduleNextMidnightSnapshot(Context context) {
        if (context == null) return;
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Calendar nextMidnight = Calendar.getInstance();
        nextMidnight.add(Calendar.DAY_OF_MONTH, 1);
        nextMidnight.set(Calendar.HOUR_OF_DAY, 0);
        nextMidnight.set(Calendar.MINUTE, 0);
        nextMidnight.set(Calendar.SECOND, 5);
        nextMidnight.set(Calendar.MILLISECOND, 0);

        Intent intent = new Intent(context, SanctuaryStepsMidnightReceiver.class);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(
            context,
            MIDNIGHT_ALARM_REQ_CODE,
            intent,
            flags
        );
        long triggerAtMs = nextMidnight.getTimeInMillis();

        try {
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (canExact) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }
                return;
            }
        } catch (SecurityException ignored) {}

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
        } else {
            am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
        }
    }

    public static int readTodaySteps(Context context) {
        synchronized (STEPS_LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String today = todayKey();
            String savedDate = prefs.getString(KEY_SAVED_DATE, "");
            if (!today.equals(savedDate)) {
                prefs.edit()
                    .putString(KEY_SAVED_DATE, today)
                    .putInt(KEY_TODAY_STEPS, 0)
                    .putInt(KEY_PRE_REBOOT_TODAY, 0)
                    .putLong(KEY_DAY_BASELINE, -1L)
                    .apply();
                return 0;
            }
            return Math.max(0, prefs.getInt(KEY_TODAY_STEPS, 0));
        }
    }

    public static int resetDayWithoutSensor(Context context) {
        synchronized (STEPS_LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String today = todayKey();
            String savedDate = prefs.getString(KEY_SAVED_DATE, "");
            if (!today.equals(savedDate)) {
                prefs.edit()
                    .putString(KEY_SAVED_DATE, today)
                    .putInt(KEY_TODAY_STEPS, 0)
                    .putInt(KEY_PRE_REBOOT_TODAY, 0)
                    .putLong(KEY_DAY_BASELINE, -1L)
                    .apply();
                return 0;
            }
            return Math.max(0, prefs.getInt(KEY_TODAY_STEPS, 0));
        }
    }

    public static int recordHardwareCounter(Context context, long cumulative) {
        synchronized (STEPS_LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String today = todayKey();
            String savedDate = prefs.getString(KEY_SAVED_DATE, "");
            long dayBaseline = prefs.getLong(KEY_DAY_BASELINE, -1L);
            int preRebootToday = Math.max(0, prefs.getInt(KEY_PRE_REBOOT_TODAY, 0));
            int prevTodaySteps = Math.max(0, prefs.getInt(KEY_TODAY_STEPS, 0));
            long lastCumulative = prefs.getLong(KEY_LAST_CUMULATIVE, -1L);
            long lastCumTimeMs = prefs.getLong(KEY_LAST_CUMULATIVE_TIME, 0L);

            long nowMs = System.currentTimeMillis();
            long bootTimeMs = nowMs - SystemClock.elapsedRealtime();
            long todayMidnightMs = getTodayMidnightMs();

            int updatedSteps;
            if (!today.equals(savedDate)) {
                preRebootToday = 0;
                if (bootTimeMs >= todayMidnightMs) {
                    // Phone booted today, so every step in the hardware counter since boot happened today.
                    dayBaseline = 0L;
                    updatedSteps = (int) Math.min(250_000L, Math.max(0L, cumulative));
                } else {
                    // Fresh calendar day: anchor today's baseline to current cumulative count so
                    // yesterday's unrecorded evening steps never leak into today.
                    dayBaseline = cumulative;
                    updatedSteps = 0;
                }
            } else {
                boolean counterWrapped = lastCumulative >= 0L && cumulative < lastCumulative;
                boolean rebootedToday = counterWrapped
                    || (lastCumTimeMs > 0L && bootTimeMs > lastCumTimeMs + 60_000L);

                if (rebootedToday) {
                    preRebootToday = Math.max(preRebootToday, prevTodaySteps);
                    dayBaseline = 0L;
                } else if (dayBaseline < 0L) {
                    if (bootTimeMs >= todayMidnightMs) {
                        preRebootToday = 0;
                        dayBaseline = 0L;
                    } else {
                        // First reading after day reset fallback or mid-day upgrade: anchor baseline cleanly.
                        preRebootToday = prevTodaySteps;
                        dayBaseline = cumulative;
                    }
                }

                long sinceBaseline = Math.max(0L, cumulative - dayBaseline);
                if (sinceBaseline > 250_000L) {
                    sinceBaseline = 0L;
                    dayBaseline = cumulative;
                }
                updatedSteps = (int) Math.min(250_000L, preRebootToday + sinceBaseline);
            }

            prefs.edit()
                .putString(KEY_SAVED_DATE, today)
                .putInt(KEY_TODAY_STEPS, updatedSteps)
                .putLong(KEY_DAY_BASELINE, dayBaseline)
                .putInt(KEY_PRE_REBOOT_TODAY, preRebootToday)
                .putLong(KEY_LAST_CUMULATIVE, cumulative)
                .putLong(KEY_LAST_CUMULATIVE_TIME, nowMs)
                .apply();

            return updatedSteps;
        }
    }

    private static int recordFallbackDetectorStep(Context context, int stepIncrement) {
        synchronized (STEPS_LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String today = todayKey();
            String savedDate = prefs.getString(KEY_SAVED_DATE, "");
            int currentTodaySteps = today.equals(savedDate) ? Math.max(0, prefs.getInt(KEY_TODAY_STEPS, 0)) : 0;
            int updatedSteps = currentTodaySteps + Math.max(1, stepIncrement);
            prefs.edit()
                .putString(KEY_SAVED_DATE, today)
                .putInt(KEY_TODAY_STEPS, updatedSteps)
                .putInt(KEY_PRE_REBOOT_TODAY, 0)
                .apply();
            return updatedSteps;
        }
    }

    public static void notifyActiveInstanceSnapshot(Context context) {
        SanctuaryStepsPlugin instance = activeInstance.get();
        if (instance == null || context == null) return;
        instance.emitStepsUpdate(readTodaySteps(context));
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event == null || event.sensor == null) return;
        if (event.sensor.getType() == Sensor.TYPE_STEP_COUNTER && event.values.length > 0) {
            long cumulative = Math.max(0L, Math.round(event.values[0]));
            int updatedSteps = recordHardwareCounter(getContext(), cumulative);
            emitStepsUpdate(updatedSteps);
        } else if (event.sensor.getType() == Sensor.TYPE_STEP_DETECTOR && stepCounterSensor == null) {
            int updatedSteps = recordFallbackDetectorStep(getContext(), Math.max(1, event.values.length));
            emitStepsUpdate(updatedSteps);
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
        // No action required
    }

    private void emitStepsUpdate(int todaySteps) {
        if (!hasListeners("stepsUpdated")) return;
        JSObject payload = new JSObject();
        payload.put("todaySteps", todaySteps);
        payload.put("date", todayKey());
        payload.put("sensorAvailable", stepCounterSensor != null || stepDetectorSensor != null);
        notifyListeners("stepsUpdated", payload, false);
    }

    @PluginMethod
    public void getStepStatus(PluginCall call) {
        boolean available = stepCounterSensor != null || stepDetectorSensor != null;
        boolean granted = hasActivityPermission(getContext());
        if (granted && available) {
            registerStepListeners();
            flushSensors();
        }
        JSObject res = new JSObject();
        res.put("sensorAvailable", available);
        res.put("permissionGranted", granted);
        res.put("todaySteps", readTodaySteps(getContext()));
        res.put("date", todayKey());
        call.resolve(res);
    }

    @PluginMethod
    public void requestPermissionAndStart(PluginCall call) {
        scheduleNextMidnightSnapshot(getContext());
        if (hasActivityPermission(getContext())) {
            registerStepListeners();
            flushSensors();
            JSObject res = new JSObject();
            res.put("sensorAvailable", stepCounterSensor != null || stepDetectorSensor != null);
            res.put("permissionGranted", true);
            res.put("todaySteps", readTodaySteps(getContext()));
            res.put("date", todayKey());
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("activity", call, "activityPermissionCallback");
    }

    @PermissionCallback
    private void activityPermissionCallback(PluginCall call) {
        boolean granted = hasActivityPermission(getContext())
            || getPermissionState("activity") == PermissionState.GRANTED;
        if (granted) {
            registerStepListeners();
            flushSensors();
        }
        JSObject res = new JSObject();
        res.put("sensorAvailable", stepCounterSensor != null || stepDetectorSensor != null);
        res.put("permissionGranted", granted);
        res.put("todaySteps", readTodaySteps(getContext()));
        res.put("date", todayKey());
        call.resolve(res);
    }
}
