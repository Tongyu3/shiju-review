package com.shiju.review;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Explicit BroadcastReceiver for notification bar media actions (Prev / Play-Pause / Next / Close)
 * and notification swipe-dismiss.
 *
 * Using PendingIntent.getBroadcast instead of PendingIntent.getService avoids Android 8+
 * BackgroundServiceStartNotAllowedException when playback is paused in background, and preserves
 * the Android 12+ notification-action Foreground Service start exemption when resuming playback.
 */
public class ShijuMediaActionReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null || intent.getAction() == null) return;
        String action = intent.getAction();

        if (ShijuPlaybackService.ACTION_STOP.equals(action)) {
            ShijuPlaybackService.dispatchActionStatic("stop");
            ShijuPlaybackService.stopDirect(context);
            return;
        }

        if (ShijuPlaybackService.ACTION_PREV.equals(action)) {
            ShijuPlaybackService.dispatchActionStatic("prev");
            return;
        }

        if (ShijuPlaybackService.ACTION_NEXT.equals(action)) {
            ShijuPlaybackService.dispatchActionStatic("next");
            return;
        }

        if (ShijuPlaybackService.ACTION_TOGGLE.equals(action)) {
            if (!ShijuPlaybackService.hasActiveListener()) {
                ShijuPlaybackService.stopDirect(context);
                return;
            }
            // If resuming from paused state while backgrounded, synchronously re-enter foreground
            // right inside the Android 12+ notification-action FGS exemption window!
            if (!ShijuPlaybackService.isCurrentlyPlaying()) {
                ShijuPlaybackService.promoteToForegroundFromNotification(context);
            }
            ShijuPlaybackService.dispatchActionStatic("toggle");
        }
    }
}
