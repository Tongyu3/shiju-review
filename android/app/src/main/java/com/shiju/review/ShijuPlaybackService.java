package com.shiju.review;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.content.ContextCompat;

/**
 * Foreground MediaPlayback service that keeps Shiju recitation & ASMR playback alive in background,
 * maintains a PARTIAL_WAKE_LOCK during active playback, and exposes Android MediaStyle notification
 * + lockscreen + Bluetooth headset playback controls (Prev / Play-Pause / Next / Close).
 */
public class ShijuPlaybackService extends Service {

    public static final String ACTION_UPDATE = "com.shiju.review.action.UPDATE";
    public static final String ACTION_PREV = "com.shiju.review.action.PREV";
    public static final String ACTION_TOGGLE = "com.shiju.review.action.TOGGLE";
    public static final String ACTION_NEXT = "com.shiju.review.action.NEXT";
    public static final String ACTION_STOP = "com.shiju.review.action.STOP";

    public static final String EXTRA_TITLE = "extra_title";
    public static final String EXTRA_SUBTITLE = "extra_subtitle";
    public static final String EXTRA_PLAYING = "extra_playing";
    public static final String EXTRA_MODE = "extra_mode";
    public static final String EXTRA_STARTED_AS_FGS = "extra_started_as_fgs";

    private static final String CHANNEL_ID = "shiju_playback_channel";
    private static final int NOTIF_ID = 7001;
    private static final long WAKE_LOCK_TIMEOUT_MS = 4L * 60L * 60L * 1000L; // 4h safety cap

    public interface ActionListener {
        void onMediaAction(String action);
    }

    private static volatile ActionListener actionListener = null;
    private static volatile ShijuPlaybackService activeInstance = null;
    private static volatile boolean lastPlaying = false;
    private static volatile String lastTitle = "拾句 · 语音磨耳朵";
    private static volatile String lastSubtitle = "正在朗读复习...";
    private static volatile String lastMode = "standard";

    public static void setActionListener(ActionListener listener) {
        actionListener = listener;
    }

    public static boolean hasActiveListener() {
        return actionListener != null;
    }

    public static boolean isCurrentlyPlaying() {
        return lastPlaying;
    }

    public static void dispatchActionStatic(String action) {
        ActionListener listener = actionListener;
        if (listener != null) {
            listener.onMediaAction(action);
        }
    }

    /**
     * Synchronously promotes the service to foreground when the user taps Play on a paused
     * notification in background (invoked inside BroadcastReceiver.onReceive under the Android 12+
     * notification-action FGS start exemption).
     */
    public static void promoteToForegroundFromNotification(Context context) {
        if (context == null) return;
        lastPlaying = true;
        Intent svc = new Intent(context, ShijuPlaybackService.class);
        svc.setAction(ACTION_UPDATE);
        svc.putExtra(EXTRA_TITLE, lastTitle);
        svc.putExtra(EXTRA_SUBTITLE, lastSubtitle);
        svc.putExtra(EXTRA_PLAYING, true);
        svc.putExtra(EXTRA_MODE, lastMode);
        svc.putExtra(EXTRA_STARTED_AS_FGS, true);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(context, svc);
            } else {
                context.startService(svc);
            }
        } catch (Exception ignored) {
        }
    }

    /**
     * Updates the existing service/notification to paused state directly without calling
     * startService() from background (avoids Android 8+ IllegalStateException).
     */
    public static void updatePausedDirect(
        Context context,
        String title,
        String subtitle,
        String mode
    ) {
        String safeTitle = (title == null || title.trim().isEmpty()) ? "拾句 · 语音磨耳朵" : title;
        String safeSub = (subtitle == null || subtitle.trim().isEmpty()) ? "已暂停" : subtitle;
        String safeMode = (mode == null || mode.trim().isEmpty()) ? "standard" : mode;
        lastTitle = safeTitle;
        lastSubtitle = safeSub;
        lastMode = safeMode;
        lastPlaying = false;

        ShijuPlaybackService svc = activeInstance;
        if (svc != null) {
            svc.applyPausedState(safeTitle, safeSub, safeMode);
        }
    }

    /**
     * Stops the service and dismisses the notification safely even when app is backgrounded.
     */
    public static void stopDirect(Context context) {
        lastPlaying = false;
        ShijuPlaybackService svc = activeInstance;
        if (svc != null) {
            svc.stopAndDismiss();
            return;
        }
        if (context != null) {
            try {
                NotificationManager nm = (NotificationManager) context.getSystemService(
                    Context.NOTIFICATION_SERVICE
                );
                if (nm != null) {
                    nm.cancel(NOTIF_ID);
                }
            } catch (Exception ignored) {
            }
        }
    }

    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;
    private Bitmap largeIcon;
    private boolean isForeground = false;

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        createNotificationChannel();
        largeIcon = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Shiju::PlaybackWakeLock");
            wakeLock.setReferenceCounted(false);
        }

        mediaSession = new MediaSession(this, "ShijuPlaybackSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                if (!lastPlaying) {
                    promoteToForegroundFromNotification(ShijuPlaybackService.this);
                }
                dispatchActionStatic("play");
            }

            @Override
            public void onPause() {
                dispatchActionStatic("pause");
            }

            @Override
            public void onSkipToPrevious() {
                dispatchActionStatic("prev");
            }

            @Override
            public void onSkipToNext() {
                dispatchActionStatic("next");
            }

            @Override
            public void onStop() {
                dispatchActionStatic("stop");
                stopAndDismiss();
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            stopAndDismiss();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_PREV.equals(action)) {
            dispatchActionStatic("prev");
            return START_NOT_STICKY;
        }
        if (ACTION_TOGGLE.equals(action)) {
            dispatchActionStatic("toggle");
            return START_NOT_STICKY;
        }
        if (ACTION_NEXT.equals(action)) {
            dispatchActionStatic("next");
            return START_NOT_STICKY;
        }
        if (ACTION_STOP.equals(action)) {
            dispatchActionStatic("stop");
            stopAndDismiss();
            return START_NOT_STICKY;
        }

        if (ACTION_UPDATE.equals(action)) {
            String title = intent.getStringExtra(EXTRA_TITLE);
            String subtitle = intent.getStringExtra(EXTRA_SUBTITLE);
            boolean isPlaying = intent.getBooleanExtra(EXTRA_PLAYING, false);
            String mode = intent.getStringExtra(EXTRA_MODE);
            boolean startedAsFgs = intent.getBooleanExtra(EXTRA_STARTED_AS_FGS, false);

            if (title == null || title.trim().isEmpty()) {
                title = "拾句 · 语音磨耳朵";
            }
            if (subtitle == null || subtitle.trim().isEmpty()) {
                subtitle = isPlaying ? "正在朗读复习..." : "已暂停";
            }
            if (mode == null || mode.trim().isEmpty()) {
                mode = "standard";
            }

            lastTitle = title;
            lastSubtitle = subtitle;
            lastMode = mode;
            lastPlaying = isPlaying;

            updateMediaSession(title, subtitle, isPlaying, mode);
            Notification notification = buildNotification(title, subtitle, isPlaying, mode);

            if (isPlaying) {
                acquireWakeLock();
                startForegroundCompat(notification);
            } else {
                releaseWakeLock();
                // Only satisfy startForeground contract if actually launched via startForegroundService
                if (startedAsFgs && !isForeground) {
                    startForegroundCompat(notification);
                }
                detachForegroundAndNotify(notification);
            }
        }

        return START_NOT_STICKY;
    }

    private void applyPausedState(String title, String subtitle, String mode) {
        releaseWakeLock();
        updateMediaSession(title, subtitle, false, mode);
        Notification notification = buildNotification(title, subtitle, false, mode);
        detachForegroundAndNotify(notification);
    }

    private void detachForegroundAndNotify(Notification notification) {
        if (isForeground) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_DETACH);
            } else {
                stopForeground(false);
            }
            isForeground = false;
        }
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(NOTIF_ID, notification);
        }
    }

    private void updateMediaSession(String title, String subtitle, boolean isPlaying, String mode) {
        if (mediaSession == null) return;
        String artist = "asmr".equals(mode) ? "拾句 · 剧情 ASMR" : "拾句 · 语音磨耳朵";
        MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, subtitle);
        if (largeIcon != null) {
            metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, largeIcon);
        }
        mediaSession.setMetadata(metaBuilder.build());

        long actions = PlaybackState.ACTION_PLAY
            | PlaybackState.ACTION_PAUSE
            | PlaybackState.ACTION_PLAY_PAUSE
            | PlaybackState.ACTION_SKIP_TO_PREVIOUS
            | PlaybackState.ACTION_SKIP_TO_NEXT
            | PlaybackState.ACTION_STOP;
        int state = isPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        PlaybackState playbackState = new PlaybackState.Builder()
            .setActions(actions)
            .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, isPlaying ? 1.0f : 0f)
            .build();
        mediaSession.setPlaybackState(playbackState);
    }

    private Notification buildNotification(String title, String subtitle, boolean isPlaying, String mode) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(this, 100, openIntent, piFlags);

        PendingIntent prevPi = buildBroadcastActionIntent(ACTION_PREV, 101, piFlags);
        PendingIntent togglePi = buildBroadcastActionIntent(ACTION_TOGGLE, 102, piFlags);
        PendingIntent nextPi = buildBroadcastActionIntent(ACTION_NEXT, 103, piFlags);
        PendingIntent stopPi = buildBroadcastActionIntent(ACTION_STOP, 104, piFlags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        builder
            .setSmallIcon(R.drawable.ic_stat_shiju)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setSubText("asmr".equals(mode) ? "剧情 ASMR" : "语音磨耳朵")
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setContentIntent(contentPi)
            .setDeleteIntent(stopPi)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .setShowWhen(false);

        if (largeIcon != null) {
            builder.setLargeIcon(largeIcon);
        }

        builder.addAction(
            new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_media_previous),
                "上一句",
                prevPi
            ).build()
        );
        builder.addAction(
            new Notification.Action.Builder(
                Icon.createWithResource(
                    this,
                    isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play
                ),
                isPlaying ? "暂停" : "播放",
                togglePi
            ).build()
        );
        builder.addAction(
            new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_media_next),
                "下一句",
                nextPi
            ).build()
        );
        builder.addAction(
            new Notification.Action.Builder(
                Icon.createWithResource(this, android.R.drawable.ic_menu_close_clear_cancel),
                "关闭",
                stopPi
            ).build()
        );

        Notification.MediaStyle mediaStyle = new Notification.MediaStyle()
            .setShowActionsInCompactView(0, 1, 2);
        if (mediaSession != null) {
            mediaStyle.setMediaSession(mediaSession.getSessionToken());
        }
        builder.setStyle(mediaStyle);

        return builder.build();
    }

    private PendingIntent buildBroadcastActionIntent(String action, int reqCode, int piFlags) {
        Intent i = new Intent(this, ShijuMediaActionReceiver.class);
        i.setAction(action);
        return PendingIntent.getBroadcast(this, reqCode, i, piFlags);
    }

    private void startForegroundCompat(Notification notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIF_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(NOTIF_ID, notification);
            }
            isForeground = true;
        } catch (Exception ignored) {
            // Fall back to regular notification if OEM restricts foreground promotion
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIF_ID, notification);
            }
        }
    }

    private void stopAndDismiss() {
        lastPlaying = false;
        releaseWakeLock();
        if (isForeground) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
            isForeground = false;
        }
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(NOTIF_ID);
        }
        stopSelf();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "拾句语音朗读控制",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("后台语音磨耳朵与剧情 ASMR 播放保活及通知栏控制");
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(channel);
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        dispatchActionStatic("stop");
        stopAndDismiss();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        lastPlaying = false;
        releaseWakeLock();
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Exception ignored) {
            }
            mediaSession = null;
        }
        isForeground = false;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
