package com.myworld.sanctuary;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

/**
 * Full-screen native lock-screen alarm & Event Calm screen displayed automatically
 * when an alarm triggers while the phone screen is locked or off.
 */
public class SanctuaryAlarmLockActivity extends AppCompatActivity {
    private String scheduleId = "";
    private int notifId = 88001;
    private String kind = "alarm";
    private String entityId = "";
    private String alarmTitle = "My World Alarm";
    private String alarmBody = "";
    private String route = "alarms";
    private int snoozeMinutes = 5;
    private String soundName = "Sanctuary Chime";
    private int autoSnoozeCount = 0;

    private TextView badgeView;
    private TextView titleView;
    private TextView bodyView;
    private TextView metaView;
    private Button snoozeBtn;
    private Button dismissBtn;

    private final BroadcastReceiver closeReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            int targetNotifId = intent.getIntExtra(SanctuaryNotificationHelper.EXTRA_NOTIF_ID, -1);
            if (targetNotifId == -1 || targetNotifId == notifId) {
                finishCleanly();
            }
        }
    };
    private boolean receiverRegistered = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        enableLockScreenDisplay();
        setVolumeControlStream(AudioManager.STREAM_ALARM);
        setContentView(R.layout.activity_alarm_lock);

        applySystemBarColors();

        View root = findViewById(R.id.alarm_lock_root);
        if (root != null) {
            final int baseLeft = root.getPaddingLeft();
            final int baseTop = root.getPaddingTop();
            final int baseRight = root.getPaddingRight();
            final int baseBottom = root.getPaddingBottom();
            ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
                Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                v.setPadding(
                    baseLeft + bars.left,
                    baseTop + bars.top,
                    baseRight + bars.right,
                    baseBottom + bars.bottom
                );
                return insets;
            });
            ViewCompat.requestApplyInsets(root);
        }

        badgeView = findViewById(R.id.tv_alarm_kind_badge);
        titleView = findViewById(R.id.tv_alarm_title);
        bodyView = findViewById(R.id.tv_alarm_body);
        metaView = findViewById(R.id.tv_alarm_meta);
        snoozeBtn = findViewById(R.id.btn_alarm_snooze);
        dismissBtn = findViewById(R.id.btn_alarm_dismiss);

        bindIntentData(getIntent());

        snoozeBtn.setOnClickListener(v -> {
            SanctuaryActionReceiver.performSnooze(
                getApplicationContext(),
                scheduleId,
                notifId,
                kind,
                entityId,
                alarmTitle,
                alarmBody,
                route,
                snoozeMinutes,
                false,
                0
            );
            finishCleanly();
        });

        dismissBtn.setOnClickListener(v -> {
            SanctuaryActionReceiver.performDismiss(
                getApplicationContext(),
                scheduleId,
                notifId,
                kind,
                entityId,
                alarmTitle,
                alarmBody,
                route
            );
            finishCleanly();
        });

        // Prevent accidental back-swipe from hiding the ringing alarm without Snooze or Dismiss
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                // Intentionally kept open until user taps Snooze or Dismiss
            }
        });

        IntentFilter filter = new IntentFilter(SanctuaryNotificationHelper.ACTION_CLOSE_LOCK_UI);
        ContextCompat.registerReceiver(this, closeReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        receiverRegistered = true;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        bindIntentData(intent);
    }

    @Override
    protected void onDestroy() {
        if (receiverRegistered) {
            try {
                unregisterReceiver(closeReceiver);
            } catch (Exception ignored) {}
            receiverRegistered = false;
        }
        super.onDestroy();
    }

    private void bindIntentData(Intent intent) {
        if (intent == null) return;
        scheduleId = nonNull(intent.getStringExtra(SanctuaryNotificationHelper.EXTRA_SCHEDULE_ID), "");
        notifId = intent.getIntExtra(SanctuaryNotificationHelper.EXTRA_NOTIF_ID, 88001);
        kind = nonNull(intent.getStringExtra(SanctuaryNotificationHelper.EXTRA_KIND), "alarm");
        entityId = nonNull(intent.getStringExtra(SanctuaryNotificationHelper.EXTRA_ENTITY_ID), "");
        alarmTitle = nonNull(intent.getStringExtra(SanctuaryNotificationHelper.EXTRA_TITLE), "My World Alarm");
        alarmBody = nonNull(intent.getStringExtra(SanctuaryNotificationHelper.EXTRA_BODY), "").trim();
        route = nonNull(intent.getStringExtra(SanctuaryNotificationHelper.EXTRA_ROUTE), "alarms");
        snoozeMinutes = intent.getIntExtra(SanctuaryNotificationHelper.EXTRA_SNOOZE_MINUTES, 5);
        if (snoozeMinutes <= 0) snoozeMinutes = 5;
        soundName = nonNull(intent.getStringExtra(SanctuaryNotificationHelper.EXTRA_SOUND_NAME), "Sanctuary Chime");
        autoSnoozeCount = Math.max(
            0,
            intent.getIntExtra(SanctuaryNotificationHelper.EXTRA_AUTO_SNOOZE_COUNT, 0)
        );

        boolean isCalm = "calm".equals(kind);
        badgeView.setText(isCalm ? "MY WORLD · EVENT CALM" : "MY WORLD · ALARM");
        titleView.setText(alarmTitle);

        if (!alarmBody.isEmpty()) {
            bodyView.setText(alarmBody);
            bodyView.setVisibility(View.VISIBLE);
        } else {
            bodyView.setVisibility(View.GONE);
        }

        StringBuilder meta = new StringBuilder();
        if (!soundName.trim().isEmpty()) {
            meta.append(soundName.trim());
        } else {
            meta.append("Alarm Sound");
        }
        if (autoSnoozeCount > 0) {
            meta.append(" · Auto-snooze ")
                .append(autoSnoozeCount)
                .append(" of ")
                .append(SanctuaryNotificationHelper.MAX_AUTO_SNOOZES);
        } else {
            meta.append(" · Auto-snooze after 1m");
        }
        metaView.setText(meta.toString());

        snoozeBtn.setText("Snooze " + snoozeMinutes + " min");
    }

    @SuppressWarnings("deprecation")
    private void enableLockScreenDisplay() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            );
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    @SuppressWarnings("deprecation")
    private void applySystemBarColors() {
        Window window = getWindow();
        if (window == null) return;
        WindowCompat.setDecorFitsSystemWindows(window, false);
        int bg = Color.parseColor("#0B0F19");
        window.setStatusBarColor(bg);
        window.setNavigationBarColor(bg);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
    }

    private void finishCleanly() {
        if (isFinishing()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            finishAndRemoveTask();
        } else {
            finish();
        }
    }

    private static String nonNull(String val, String fallback) {
        return val != null ? val : fallback;
    }
}
