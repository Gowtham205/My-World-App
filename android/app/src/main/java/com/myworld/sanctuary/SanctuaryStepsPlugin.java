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
import com.getcapacitor.JSArray;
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
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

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
    private static final String KEY_NOTIFIED_MILESTONES_PREFIX = "notified_milestones_";
    private static final String KEY_PENDING_MILESTONES = "pending_milestones_json";
    private static final int MIDNIGHT_ALARM_REQ_CODE = 94102;
    private static final Object STEPS_LOCK = new Object();

    private static WeakReference<SanctuaryStepsPlugin> activeInstance = new WeakReference<>(null);

    private SensorManager sensorManager;
    private Sensor stepCounterSensor;
    private Sensor stepDetectorSensor;
    private boolean listenerRegistered = false;
    private volatile boolean isResumed = false;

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
            ensureStepServiceRunning(getContext());
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        isResumed = true;
        scheduleNextMidnightSnapshot(getContext());
        if (hasActivityPermission(getContext())) {
            registerStepListeners();
            flushSensors();
            ensureStepServiceRunning(getContext());
        }
    }

    @Override
    protected void handleOnPause() {
        isResumed = false;
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        isResumed = false;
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

    public static void ensureStepServiceRunning(Context context) {
        if (context == null || !hasActivityPermission(context)) return;
        Context appContext = context.getApplicationContext();
        SensorManager sm = (SensorManager) appContext.getSystemService(Context.SENSOR_SERVICE);
        if (sm == null) return;
        boolean hasSensor = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) != null
            || sm.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR) != null;
        if (!hasSensor) return;

        try {
            Intent svc = new Intent(appContext, SanctuaryStepService.class);
            ContextCompat.startForegroundService(appContext, svc);
        } catch (Throwable ignored) {}
    }

    private void registerStepListeners() {
        if (listenerRegistered || sensorManager == null) return;
        boolean anyRegistered = false;
        if (stepCounterSensor != null) {
            anyRegistered |= sensorManager.registerListener(
                this,
                stepCounterSensor,
                SensorManager.SENSOR_DELAY_FASTEST,
                0
            );
        }
        if (stepDetectorSensor != null) {
            anyRegistered |= sensorManager.registerListener(
                this,
                stepDetectorSensor,
                SensorManager.SENSOR_DELAY_FASTEST,
                0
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

    private static List<Integer> getReachedMilestones(int steps) {
        List<Integer> list = new ArrayList<>();
        if (steps < 1000) return list;
        list.add(1000);
        for (int m = 5000; m <= steps && m <= 100000; m += 5000) {
            list.add(m);
        }
        return list;
    }

    private static Set<Integer> readNotifiedMilestones(SharedPreferences prefs, String dateStr) {
        Set<Integer> set = new HashSet<>();
        String raw = prefs.getString(KEY_NOTIFIED_MILESTONES_PREFIX + dateStr, "");
        if (raw == null || raw.isEmpty()) return set;
        for (String part : raw.split(",")) {
            String trimmed = part.trim();
            if (trimmed.isEmpty()) continue;
            try {
                set.add(Integer.parseInt(trimmed));
            } catch (NumberFormatException ignored) {}
        }
        return set;
    }

    private static void saveNotifiedMilestones(
        SharedPreferences prefs,
        String today,
        Set<Integer> set
    ) {
        StringBuilder sb = new StringBuilder();
        for (Integer m : set) {
            if (sb.length() > 0) sb.append(",");
            sb.append(m);
        }
        SharedPreferences.Editor editor = prefs.edit();
        String currentKey = KEY_NOTIFIED_MILESTONES_PREFIX + today;
        editor.putString(currentKey, sb.toString());

        Map<String, ?> all = prefs.getAll();
        for (String key : all.keySet()) {
            if (key.startsWith(KEY_NOTIFIED_MILESTONES_PREFIX) && !key.equals(currentKey)) {
                editor.remove(key);
            }
        }
        editor.apply();
    }

    private static void queuePendingMilestone(SharedPreferences prefs, JSONObject ev) {
        String raw = prefs.getString(KEY_PENDING_MILESTONES, "[]");
        JSONArray arr;
        try {
            arr = new JSONArray(raw);
        } catch (JSONException e) {
            arr = new JSONArray();
        }
        arr.put(ev);
        if (arr.length() > 30) {
            JSONArray trimmed = new JSONArray();
            for (int i = arr.length() - 30; i < arr.length(); i++) {
                trimmed.put(arr.opt(i));
            }
            arr = trimmed;
        }
        prefs.edit().putString(KEY_PENDING_MILESTONES, arr.toString()).apply();
    }

    private static void checkAndDispatchMilestones(
        Context context,
        SharedPreferences prefs,
        String today,
        int updatedSteps
    ) {
        if (context == null || updatedSteps < 1000) return;
        List<Integer> reached = getReachedMilestones(updatedSteps);
        if (reached.isEmpty()) return;

        Set<Integer> alreadyNotified = readNotifiedMilestones(prefs, today);
        List<Integer> newlyReached = new ArrayList<>();
        for (Integer milestone : reached) {
            if (!alreadyNotified.contains(milestone)) {
                alreadyNotified.add(milestone);
                newlyReached.add(milestone);
            }
        }
        if (newlyReached.isEmpty()) return;

        saveNotifiedMilestones(prefs, today, alreadyNotified);

        int highest = newlyReached.get(newlyReached.size() - 1);
        SanctuaryNotificationHelper.postStepMilestoneNotification(context, highest, today);

        String formattedMilestone = String.format(Locale.US, "%,d", highest);
        String nextTarget = String.format(Locale.US, "%,d", highest == 1000 ? 5000 : highest + 5000);
        String title = formattedMilestone + " Steps Reached Today";
        String body = highest == 1000
            ? "Great first 1,000 steps! Your daily movement rhythm is underway. Next milestone: 5,000 steps."
            : "Awesome stride — you crossed " + formattedMilestone + " steps today! Next milestone: " + nextTarget + " steps.";

        try {
            JSONObject ev = new JSONObject();
            ev.put("milestone", highest);
            JSONArray arr = new JSONArray();
            for (Integer m : newlyReached) {
                arr.put(m);
            }
            ev.put("reachedMilestones", arr);
            ev.put("todaySteps", updatedSteps);
            ev.put("date", today);
            ev.put("dedupeKey", "health:steps:" + today + ":" + highest);
            ev.put("title", title);
            ev.put("body", body);
            ev.put("timestampMs", System.currentTimeMillis());

            SanctuaryStepsPlugin instance = activeInstance.get();
            if (instance != null && instance.isResumed && instance.hasListeners("stepMilestone")) {
                JSObject payload = JSObject.fromJSONObject(ev);
                instance.notifyListeners("stepMilestone", payload, false);
            } else {
                queuePendingMilestone(prefs, ev);
            }
        } catch (JSONException ignored) {}
    }

    public static int recordHardwareCounter(Context context, long cumulative) {
        synchronized (STEPS_LOCK) {
            SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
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
                    dayBaseline = 0L;
                    updatedSteps = (int) Math.min(250_000L, Math.max(0L, cumulative));
                } else {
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

            checkAndDispatchMilestones(context, prefs, today, updatedSteps);
            return updatedSteps;
        }
    }

    public static int recordFallbackDetectorStep(Context context, int stepIncrement) {
        synchronized (STEPS_LOCK) {
            SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String today = todayKey();
            String savedDate = prefs.getString(KEY_SAVED_DATE, "");
            int currentTodaySteps = today.equals(savedDate) ? Math.max(0, prefs.getInt(KEY_TODAY_STEPS, 0)) : 0;
            int updatedSteps = currentTodaySteps + Math.max(1, stepIncrement);
            prefs.edit()
                .putString(KEY_SAVED_DATE, today)
                .putInt(KEY_TODAY_STEPS, updatedSteps)
                .putInt(KEY_PRE_REBOOT_TODAY, 0)
                .apply();
            checkAndDispatchMilestones(context, prefs, today, updatedSteps);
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
        } else if (event.sensor.getType() == Sensor.TYPE_STEP_DETECTOR) {
            if (stepCounterSensor != null && sensorManager != null) {
                flushSensors();
            } else {
                int updatedSteps = recordFallbackDetectorStep(getContext(), Math.max(1, event.values.length));
                emitStepsUpdate(updatedSteps);
            }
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
            ensureStepServiceRunning(getContext());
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
            ensureStepServiceRunning(getContext());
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
            ensureStepServiceRunning(getContext());
        }
        JSObject res = new JSObject();
        res.put("sensorAvailable", stepCounterSensor != null || stepDetectorSensor != null);
        res.put("permissionGranted", granted);
        res.put("todaySteps", readTodaySteps(getContext()));
        res.put("date", todayKey());
        call.resolve(res);
    }

    @PluginMethod
    public void drainPendingMilestones(PluginCall call) {
        synchronized (STEPS_LOCK) {
            SharedPreferences prefs = getContext().getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_PENDING_MILESTONES, "[]");
            prefs.edit().putString(KEY_PENDING_MILESTONES, "[]").apply();
            JSArray milestonesArr = new JSArray();
            try {
                JSONArray stored = new JSONArray(raw);
                for (int i = 0; i < stored.length(); i++) {
                    JSONObject obj = stored.optJSONObject(i);
                    if (obj != null) {
                        milestonesArr.put(JSObject.fromJSONObject(obj));
                    }
                }
            } catch (JSONException ignored) {}
            JSObject res = new JSObject();
            res.put("milestones", milestonesArr);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void syncHandledMilestones(PluginCall call) {
        String date = call.getString("date", todayKey());
        JSArray arr = call.getArray("milestones");
        synchronized (STEPS_LOCK) {
            SharedPreferences prefs = getContext().getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            Set<Integer> set = readNotifiedMilestones(prefs, date);
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    int m = arr.optInt(i, -1);
                    if (m > 0) set.add(m);
                }
            }
            saveNotifiedMilestones(prefs, date, set);
        }
        call.resolve();
    }
}
