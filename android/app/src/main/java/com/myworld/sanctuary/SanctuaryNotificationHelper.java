package com.myworld.sanctuary;

import android.app.AlarmManager;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONObject;

public final class SanctuaryNotificationHelper {
    public static final String CHANNEL_ALARMS = "sanctuary_alarms_v2";
    public static final String CHANNEL_REMINDERS = "sanctuary_reminders_v2";
    public static final String CHANNEL_CALM = "sanctuary_calm_v2";
    public static final String CHANNEL_HEALTH = "sanctuary_health_alerts_v1";
    public static final String CHANNEL_STEP_TRACKER = "sanctuary_step_tracker_v1";

    public static final String EXTRA_SCHEDULE_ID = "sanctuary_schedule_id";
    public static final String EXTRA_NOTIF_ID = "sanctuary_notif_id";
    public static final String EXTRA_KIND = "sanctuary_kind";
    public static final String EXTRA_ENTITY_ID = "sanctuary_entity_id";
    public static final String EXTRA_TITLE = "sanctuary_title";
    public static final String EXTRA_BODY = "sanctuary_body";
    public static final String EXTRA_SOUND_ID = "sanctuary_sound_id";
    public static final String EXTRA_SOUND_PATH = "sanctuary_sound_path";
    public static final String EXTRA_SOUND_NAME = "sanctuary_sound_name";
    public static final String EXTRA_ROUTE = "sanctuary_route";
    public static final String EXTRA_SNOOZE_MINUTES = "sanctuary_snooze_minutes";
    public static final String EXTRA_ACTION_TYPE = "sanctuary_action_type";
    public static final String EXTRA_IS_REPEATING = "sanctuary_is_repeating";
    public static final String EXTRA_AUTO_SNOOZE_COUNT = "sanctuary_auto_snooze_count";

    public static final int MAX_AUTO_SNOOZES = 5;

    public static final String ACTION_SNOOZE = "com.myworld.sanctuary.ACTION_SNOOZE";
    public static final String ACTION_DISMISS = "com.myworld.sanctuary.ACTION_DISMISS";
    public static final String ACTION_CLOSE_LOCK_UI = "com.myworld.sanctuary.ACTION_CLOSE_LOCK_UI";

    private SanctuaryNotificationHelper() {}

    public static boolean isDeviceLockedOrScreenOff(Context context) {
        if (context == null) return false;
        try {
            KeyguardManager km = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            boolean locked = km != null && (km.isKeyguardLocked() || km.isDeviceLocked());
            boolean screenOff = pm != null && !pm.isInteractive();
            return locked || screenOff;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static Intent buildLockScreenIntent(
        Context context,
        int notifId,
        String scheduleId,
        String kind,
        String entityId,
        String title,
        String body,
        String route,
        int snoozeMinutes,
        String soundName,
        int autoSnoozeCount
    ) {
        String cleanBody = body != null ? body.trim() : "";
        Intent lockIntent = new Intent(context, SanctuaryAlarmLockActivity.class);
        lockIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_NO_USER_ACTION
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        lockIntent.putExtra(EXTRA_SCHEDULE_ID, scheduleId != null ? scheduleId : "manual");
        lockIntent.putExtra(EXTRA_NOTIF_ID, notifId);
        lockIntent.putExtra(EXTRA_KIND, kind != null ? kind : "alarm");
        lockIntent.putExtra(EXTRA_ENTITY_ID, entityId != null ? entityId : "");
        lockIntent.putExtra(EXTRA_TITLE, title != null ? title : "My World");
        lockIntent.putExtra(EXTRA_BODY, cleanBody);
        lockIntent.putExtra(EXTRA_ROUTE, route != null ? route : "alarms");
        lockIntent.putExtra(EXTRA_SNOOZE_MINUTES, snoozeMinutes > 0 ? snoozeMinutes : 5);
        lockIntent.putExtra(EXTRA_SOUND_NAME, soundName != null ? soundName : "");
        lockIntent.putExtra(EXTRA_AUTO_SNOOZE_COUNT, Math.max(0, autoSnoozeCount));
        return lockIntent;
    }

    public static void launchLockScreenAlarmUi(
        Context context,
        int notifId,
        String scheduleId,
        String kind,
        String entityId,
        String title,
        String body,
        String route,
        int snoozeMinutes,
        String soundName,
        int autoSnoozeCount
    ) {
        if (context == null) return;
        try {
            Intent lockIntent = buildLockScreenIntent(
                context,
                notifId,
                scheduleId,
                kind,
                entityId,
                title,
                body,
                route,
                snoozeMinutes,
                soundName,
                autoSnoozeCount
            );
            context.startActivity(lockIntent);
        } catch (Exception ignored) {}
    }

    public static void sendCloseLockUiBroadcast(Context context, int notifId) {
        if (context == null) return;
        try {
            Intent closeIntent = new Intent(ACTION_CLOSE_LOCK_UI);
            closeIntent.setPackage(context.getPackageName());
            closeIntent.putExtra(EXTRA_NOTIF_ID, notifId);
            context.sendBroadcast(closeIntent);
        } catch (Exception ignored) {}
    }

    public static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return;

        // Channels have silent system sound because SanctuaryRingtoneService plays audio
        // via MediaPlayer on USAGE_ALARM so alarms stay independent of Media volume.
        NotificationChannel alarms = new NotificationChannel(
            CHANNEL_ALARMS,
            "My World Alarms",
            NotificationManager.IMPORTANCE_HIGH
        );
        alarms.setDescription("High-priority alarms and task-linked alarms.");
        alarms.enableVibration(true);
        alarms.setSound(null, null);
        alarms.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(alarms);

        NotificationChannel reminders = new NotificationChannel(
            CHANNEL_REMINDERS,
            "My World Smart Reminders",
            NotificationManager.IMPORTANCE_HIGH
        );
        reminders.setDescription("Scheduled task reminder alerts.");
        reminders.enableVibration(true);
        reminders.setSound(null, null);
        reminders.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(reminders);

        NotificationChannel calm = new NotificationChannel(
            CHANNEL_CALM,
            "Event Calm Check-Ins",
            NotificationManager.IMPORTANCE_HIGH
        );
        calm.setDescription("Scheduled Event Calm grounding prompt notifications.");
        calm.enableVibration(true);
        calm.setSound(null, null);
        calm.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(calm);

        NotificationChannel health = new NotificationChannel(
            CHANNEL_HEALTH,
            "Health & Step Milestones",
            NotificationManager.IMPORTANCE_HIGH
        );
        health.setDescription("Instant notifications when you reach daily step milestones and health check-ins.");
        health.enableVibration(true);
        health.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(health);

        NotificationChannel stepTracker = new NotificationChannel(
            CHANNEL_STEP_TRACKER,
            "Live Step Counter",
            NotificationManager.IMPORTANCE_LOW
        );
        stepTracker.setDescription("Quiet background counter keeping daily steps and milestones accurate.");
        stepTracker.setSound(null, null);
        stepTracker.enableVibration(false);
        stepTracker.setShowBadge(false);
        nm.createNotificationChannel(stepTracker);
    }

    public static void postStepMilestoneNotification(Context context, int milestone, String todayDate) {
        if (context == null || milestone <= 0) return;
        ensureChannels(context);

        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        tapIntent.putExtra(EXTRA_ROUTE, "health");
        int contentFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            contentFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        int notifId = ("health:steps:" + todayDate).hashCode();
        PendingIntent contentPi = PendingIntent.getActivity(context, notifId, tapIntent, contentFlags);

        String formattedMilestone = String.format(java.util.Locale.US, "%,d", milestone);
        String nextTarget = String.format(java.util.Locale.US, "%,d", milestone == 1000 ? 5000 : milestone + 5000);
        String title = formattedMilestone + " Steps Reached Today";
        String body = milestone == 1000
            ? "Great first 1,000 steps! Your daily movement rhythm is underway. Next milestone: 5,000 steps."
            : "Awesome stride — you crossed " + formattedMilestone + " steps today! Next milestone: " + nextTarget + " steps.";

        Notification notification = new NotificationCompat.Builder(context, CHANNEL_HEALTH)
            .setSmallIcon(R.drawable.ic_stat_sanctuary)
            .setColor(Color.parseColor("#9EC5AB"))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setOnlyAlertOnce(false)
            .setContentIntent(contentPi)
            .build();

        try {
            NotificationManagerCompat.from(context).notify(notifId, notification);
        } catch (SecurityException ignored) {}
    }

    public static Notification buildStepTrackerNotification(Context context, int todaySteps) {
        ensureChannels(context);

        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        tapIntent.putExtra(EXTRA_ROUTE, "health");
        int contentFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            contentFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentPi = PendingIntent.getActivity(context, 94105, tapIntent, contentFlags);

        int safeSteps = Math.max(0, todaySteps);
        int nextMilestone = safeSteps < 1000
            ? 1000
            : (safeSteps < 5000 ? 5000 : ((safeSteps / 5000) + 1) * 5000);
        String stepsLabel = String.format(java.util.Locale.US, "%,d", safeSteps);
        String nextLabel = String.format(java.util.Locale.US, "%,d", nextMilestone);

        return new NotificationCompat.Builder(context, CHANNEL_STEP_TRACKER)
            .setSmallIcon(R.drawable.ic_stat_sanctuary)
            .setColor(Color.parseColor("#9EC5AB"))
            .setContentTitle("Today’s Steps: " + stepsLabel)
            .setContentText("Next milestone alert at " + nextLabel + " steps")
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setContentIntent(contentPi)
            .build();
    }

    public static Notification buildPlaybackNotification(
        Context context,
        int notifId,
        String scheduleId,
        String kind,
        String entityId,
        String title,
        String body,
        String route,
        int snoozeMinutes,
        boolean ongoing,
        boolean showPlayingSymbol
    ) {
        return buildPlaybackNotification(
            context,
            notifId,
            scheduleId,
            kind,
            entityId,
            title,
            body,
            route,
            snoozeMinutes,
            ongoing,
            showPlayingSymbol,
            false,
            "",
            0
        );
    }

    public static Notification buildPlaybackNotification(
        Context context,
        int notifId,
        String scheduleId,
        String kind,
        String entityId,
        String title,
        String body,
        String route,
        int snoozeMinutes,
        boolean ongoing,
        boolean showPlayingSymbol,
        boolean useFullScreenLockUi,
        String soundName,
        int autoSnoozeCount
    ) {
        ensureChannels(context);

        String channelId = CHANNEL_REMINDERS;
        if ("alarm".equals(kind)) {
            channelId = CHANNEL_ALARMS;
        } else if ("calm".equals(kind)) {
            channelId = CHANNEL_CALM;
        }

        String displayTitle = showPlayingSymbol ? ("\u25B6 " + title) : title;
        String cleanBody = body != null ? body.trim() : "";

        // Tapping notification body opens the app at the target route
        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        tapIntent.putExtra(EXTRA_ROUTE, route != null ? route : "home");
        int contentFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            contentFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentPi = PendingIntent.getActivity(context, notifId, tapIntent, contentFlags);

        boolean isAlarmCategory = "alarm".equals(kind) || "calm".equals(kind);
        boolean attachFullScreen = useFullScreenLockUi && isAlarmCategory;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.ic_stat_sanctuary)
            .setColor(Color.parseColor("#9EC5AB"))
            .setContentTitle(displayTitle)
            .setContentText(cleanBody.isEmpty() ? "My World" : cleanBody)
            .setPriority(isAlarmCategory ? NotificationCompat.PRIORITY_MAX : NotificationCompat.PRIORITY_HIGH)
            .setCategory(isAlarmCategory ? NotificationCompat.CATEGORY_ALARM : NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setOngoing(ongoing)
            .setAutoCancel(!ongoing)
            .setOnlyAlertOnce(!attachFullScreen)
            .setContentIntent(contentPi);

        if (attachFullScreen) {
            Intent lockIntent = buildLockScreenIntent(
                context,
                notifId,
                scheduleId,
                kind,
                entityId,
                title,
                cleanBody,
                route,
                snoozeMinutes,
                soundName,
                autoSnoozeCount
            );

            PendingIntent fullScreenPi = PendingIntent.getActivity(
                context,
                notifId * 31 + 3,
                lockIntent,
                contentFlags
            );
            builder.setFullScreenIntent(fullScreenPi, true);
        }

        if (!cleanBody.isEmpty()) {
            builder.setStyle(new NotificationCompat.BigTextStyle().bigText(cleanBody));
        }

        // Action buttons use PendingIntent.getBroadcast so tapping Snooze/Dismiss works
        // directly from the notification drawer WITHOUT opening the app!
        int broadcastFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            broadcastFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        if ("alarm".equals(kind) || "reminder".equals(kind) || "calm".equals(kind)) {
            int safeSnooze = snoozeMinutes > 0 ? snoozeMinutes : 5;
            Intent snoozeIntent = new Intent(context, SanctuaryActionReceiver.class);
            snoozeIntent.setAction(ACTION_SNOOZE);
            snoozeIntent.putExtra(EXTRA_ACTION_TYPE, "snooze");
            snoozeIntent.putExtra(EXTRA_SCHEDULE_ID, scheduleId);
            snoozeIntent.putExtra(EXTRA_NOTIF_ID, notifId);
            snoozeIntent.putExtra(EXTRA_KIND, kind);
            snoozeIntent.putExtra(EXTRA_ENTITY_ID, entityId);
            snoozeIntent.putExtra(EXTRA_TITLE, title);
            snoozeIntent.putExtra(EXTRA_BODY, cleanBody);
            snoozeIntent.putExtra(EXTRA_ROUTE, route);
            snoozeIntent.putExtra(EXTRA_SNOOZE_MINUTES, safeSnooze);
            PendingIntent snoozePi = PendingIntent.getBroadcast(
                context,
                notifId * 31 + 1,
                snoozeIntent,
                broadcastFlags
            );
            builder.addAction(0, "Snooze " + safeSnooze + "m", snoozePi);

            Intent dismissIntent = new Intent(context, SanctuaryActionReceiver.class);
            dismissIntent.setAction(ACTION_DISMISS);
            dismissIntent.putExtra(EXTRA_ACTION_TYPE, "dismiss");
            dismissIntent.putExtra(EXTRA_SCHEDULE_ID, scheduleId);
            dismissIntent.putExtra(EXTRA_NOTIF_ID, notifId);
            dismissIntent.putExtra(EXTRA_KIND, kind);
            dismissIntent.putExtra(EXTRA_ENTITY_ID, entityId);
            dismissIntent.putExtra(EXTRA_TITLE, title);
            dismissIntent.putExtra(EXTRA_BODY, cleanBody);
            dismissIntent.putExtra(EXTRA_ROUTE, route);
            PendingIntent dismissPi = PendingIntent.getBroadcast(
                context,
                notifId * 31 + 2,
                dismissIntent,
                broadcastFlags
            );
            builder.addAction(0, "Dismiss", dismissPi);
        } else {
            Intent dismissIntent = new Intent(context, SanctuaryActionReceiver.class);
            dismissIntent.setAction(ACTION_DISMISS);
            dismissIntent.putExtra(EXTRA_ACTION_TYPE, "dismiss");
            dismissIntent.putExtra(EXTRA_SCHEDULE_ID, scheduleId);
            dismissIntent.putExtra(EXTRA_NOTIF_ID, notifId);
            dismissIntent.putExtra(EXTRA_KIND, kind);
            dismissIntent.putExtra(EXTRA_ENTITY_ID, entityId);
            dismissIntent.putExtra(EXTRA_TITLE, title);
            dismissIntent.putExtra(EXTRA_BODY, cleanBody);
            dismissIntent.putExtra(EXTRA_ROUTE, route);
            PendingIntent dismissPi = PendingIntent.getBroadcast(
                context,
                notifId * 31 + 2,
                dismissIntent,
                broadcastFlags
            );
            builder.addAction(0, "Got it", dismissPi);
        }

        return builder.build();
    }

    public static void cancelNotification(Context context, int notifId) {
        NotificationManagerCompat.from(context).cancel(notifId);
    }

    public static PendingIntent buildAlarmTriggerPendingIntent(Context context, JSONObject schedule) {
        int notifId = schedule.optInt("notifId", schedule.optString("id").hashCode());
        Intent intent = new Intent(context, SanctuaryAlarmReceiver.class);
        intent.putExtra(EXTRA_SCHEDULE_ID, schedule.optString("id"));
        intent.putExtra(EXTRA_NOTIF_ID, notifId);
        intent.putExtra(EXTRA_KIND, schedule.optString("kind", "alarm"));
        intent.putExtra(EXTRA_ENTITY_ID, schedule.optString("entityId", ""));
        intent.putExtra(EXTRA_TITLE, schedule.optString("title", "My World"));
        intent.putExtra(EXTRA_BODY, schedule.optString("body", ""));
        intent.putExtra(EXTRA_SOUND_ID, schedule.optString("soundId", "builtin:sanctuary-chime"));
        intent.putExtra(EXTRA_SOUND_PATH, schedule.optString("soundPath", ""));
        intent.putExtra(EXTRA_SOUND_NAME, schedule.optString("soundName", "Sanctuary Chime"));
        intent.putExtra(EXTRA_ROUTE, schedule.optString("route", "alarms"));
        intent.putExtra(EXTRA_SNOOZE_MINUTES, schedule.optInt("snoozeMinutes", 5));
        intent.putExtra(EXTRA_IS_REPEATING, schedule.optBoolean("repeating", false));
        intent.putExtra(EXTRA_AUTO_SNOOZE_COUNT, schedule.optInt("autoSnoozeCount", 0));

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, notifId, intent, flags);
    }

    public static void scheduleTrigger(Context context, JSONObject schedule) {
        long triggerAtMs = schedule.optLong("triggerAtMs", 0L);
        if (triggerAtMs <= System.currentTimeMillis() + 500L) return;

        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        PendingIntent pi = buildAlarmTriggerPendingIntent(context, schedule);
        String kind = schedule.optString("kind", "alarm");
        boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();

        try {
            if (("alarm".equals(kind) || "calm".equals(kind)) && canExact) {
                Intent showIntent = new Intent(context, MainActivity.class);
                showIntent.putExtra(EXTRA_ROUTE, schedule.optString("route", "calm".equals(kind) ? "events" : "alarms"));
                int showFlags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    showFlags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent showPi = PendingIntent.getActivity(
                    context,
                    schedule.optInt("notifId", 9001),
                    showIntent,
                    showFlags
                );
                AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAtMs, showPi);
                am.setAlarmClock(info, pi);
                return;
            }
            if (canExact) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }
                return;
            }
        } catch (SecurityException ignored) {
            // Fall back to inexact allowWhileIdle below
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
        } else {
            am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
        }
    }

    public static void cancelTriggerByNotifId(Context context, int notifId) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent intent = new Intent(context, SanctuaryAlarmReceiver.class);
        int flags = PendingIntent.FLAG_NO_CREATE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(context, notifId, intent, flags);
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    public static void cancelAllRegisteredTriggers(Context context) {
        JSONArray current = SanctuaryScheduleStore.getSchedules(context);
        for (int i = 0; i < current.length(); i++) {
            JSONObject item = current.optJSONObject(i);
            if (item == null) continue;
            int notifId = item.optInt("notifId", item.optString("id").hashCode());
            cancelTriggerByNotifId(context, notifId);
        }
    }

    public static void rescheduleAllFromStore(Context context) {
        JSONArray schedules = SanctuaryScheduleStore.getSchedules(context);
        long now = System.currentTimeMillis();
        for (int i = 0; i < schedules.length(); i++) {
            JSONObject item = schedules.optJSONObject(i);
            if (item == null) continue;
            long triggerAt = item.optLong("triggerAtMs", 0L);
            if (triggerAt > now + 1000L) {
                scheduleTrigger(context, item);
            } else if (item.optBoolean("repeating", false)) {
                long next = computeNextOccurrenceMs(item, now);
                if (next > now + 1000L) {
                    try {
                        item.put("triggerAtMs", next);
                        SanctuaryScheduleStore.upsertSchedule(context, item);
                        scheduleTrigger(context, item);
                    } catch (Exception ignored) {}
                }
            }
        }
    }

    public static long computeNextOccurrenceMs(JSONObject schedule, long afterMs) {
        String hhmm = schedule.optString("hhmm", "");
        JSONArray repeatDays = schedule.optJSONArray("repeatDays");
        JSONArray repeatMonthDays = schedule.optJSONArray("repeatMonthDays");
        boolean hasWeekdays = repeatDays != null && repeatDays.length() > 0;
        boolean hasMonthDays = repeatMonthDays != null && repeatMonthDays.length() > 0;
        if (hhmm.isEmpty() || (!hasWeekdays && !hasMonthDays)) return -1L;
        String[] parts = hhmm.split(":");
        if (parts.length != 2) return -1L;
        int hour;
        int minute;
        try {
            hour = Integer.parseInt(parts[0]);
            minute = Integer.parseInt(parts[1]);
        } catch (NumberFormatException e) {
            return -1L;
        }

        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(afterMs + 60_000L);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        cal.set(Calendar.HOUR_OF_DAY, hour);
        cal.set(Calendar.MINUTE, minute);
        if (cal.getTimeInMillis() <= afterMs + 30_000L) {
            cal.add(Calendar.DAY_OF_MONTH, 1);
        }

        if (hasMonthDays) {
            for (int offset = 0; offset < 370; offset++) {
                int dayOfMonth = cal.get(Calendar.DAY_OF_MONTH);
                for (int i = 0; i < repeatMonthDays.length(); i++) {
                    if (repeatMonthDays.optInt(i, -1) == dayOfMonth) {
                        return cal.getTimeInMillis();
                    }
                }
                cal.add(Calendar.DAY_OF_MONTH, 1);
            }
            return -1L;
        }

        for (int offset = 0; offset < 8; offset++) {
            int jsDay = cal.get(Calendar.DAY_OF_WEEK) - 1; // 0=Sun..6=Sat
            for (int i = 0; i < repeatDays.length(); i++) {
                if (repeatDays.optInt(i, -1) == jsDay) {
                    return cal.getTimeInMillis();
                }
            }
            cal.add(Calendar.DAY_OF_MONTH, 1);
        }
        return -1L;
    }

    /**
     * Resolves an audio file on disk inside context.getFilesDir():
     * uses uploaded custom file if available, otherwise synthesizes a rich,
     * loud built-in WAV tone (0.88 peak amplitude) once and caches it.
     */
    public static File resolveOrBuildAudioFile(Context context, String soundId, String soundPath) {
        if (soundPath != null && !soundPath.isEmpty()) {
            File custom = new File(context.getFilesDir(), soundPath);
            if (custom.exists() && custom.length() > 0) {
                return custom;
            }
        }

        String normalizedId = (soundId != null && !soundId.isEmpty())
            ? soundId
            : "builtin:sanctuary-chime";

        File tonesDir = new File(context.getFilesDir(), "sanctuary_tones");
        if (!tonesDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            tonesDir.mkdirs();
        }

        String safeName = normalizedId.replaceAll("[^a-zA-Z0-9_-]", "_") + "_v2.wav";
        File wavFile = new File(tonesDir, safeName);
        if (wavFile.exists() && wavFile.length() > 1024) {
            return wavFile;
        }

        try {
            writeLoudBuiltinWav(wavFile, normalizedId);
            return wavFile;
        } catch (Exception e) {
            return null;
        }
    }

    private static void writeLoudBuiltinWav(File target, String soundId) throws Exception {
        final int sampleRate = 22050;
        final double durationSec = 2.6;
        final int numSamples = (int) (sampleRate * durationSec);
        final int dataBytes = numSamples * 2;
        byte[] wav = new byte[44 + dataBytes];
        ByteBuffer buf = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN);

        buf.put(new byte[] { 'R', 'I', 'F', 'F' });
        buf.putInt(36 + dataBytes);
        buf.put(new byte[] { 'W', 'A', 'V', 'E' });
        buf.put(new byte[] { 'f', 'm', 't', ' ' });
        buf.putInt(16);
        buf.putShort((short) 1);
        buf.putShort((short) 1);
        buf.putInt(sampleRate);
        buf.putInt(sampleRate * 2);
        buf.putShort((short) 2);
        buf.putShort((short) 16);
        buf.put(new byte[] { 'd', 'a', 't', 'a' });
        buf.putInt(dataBytes);

        final double[] notes;
        final boolean triangle;
        final double peakAmp;
        if ("builtin:calm-chime".equals(soundId)) {
            notes = new double[] { 432.0, 540.0, 648.0 };
            triangle = false;
            peakAmp = 0.78;
        } else if ("builtin:sunrise-harp".equals(soundId)) {
            notes = new double[] { 392.0, 493.88, 587.33, 783.99 };
            triangle = true;
            peakAmp = 0.86;
        } else {
            notes = new double[] { 523.25, 659.25, 783.99, 1046.5 };
            triangle = false;
            peakAmp = 0.88;
        }

        for (int i = 0; i < numSamples; i++) {
            double t = (double) i / sampleRate;
            double sample = 0.0;
            for (int n = 0; n < notes.length; n++) {
                double localT = t - (n * 0.19);
                if (localT >= 0.0 && localT <= 1.65) {
                    double attack = Math.min(1.0, localT / 0.035);
                    double decay = Math.exp(-localT * 2.1);
                    double phase = notes[n] * localT;
                    double fundamental = triangle
                        ? (2.0 * Math.abs(2.0 * (phase - Math.floor(phase + 0.5))) - 1.0)
                        : Math.sin(2.0 * Math.PI * phase);
                    double overtone = 0.28 * Math.sin(2.0 * Math.PI * (notes[n] * 2.0) * localT);
                    sample += (fundamental + overtone) * attack * decay * (peakAmp * 0.52);
                }
            }
            double clamped = Math.max(-0.96, Math.min(0.96, sample));
            buf.putShort((short) Math.round(clamped * 32767.0));
        }

        try (FileOutputStream fos = new FileOutputStream(target)) {
            fos.write(wav);
            fos.flush();
        }
    }
}
