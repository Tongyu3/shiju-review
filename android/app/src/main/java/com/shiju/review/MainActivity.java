package com.shiju.review;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

public class MainActivity extends BridgeActivity {

    private static final int REQ_POST_NOTIFICATIONS = 9001;

    private int lastTopDp = 0;
    private int lastBottomDp = 0;
    private int lastKbDp = 0;
    private boolean lastImeVisible = false;

    private TextToSpeech nativeTts = null;
    private boolean ttsReady = false;
    private MediaPlayer nativePlayer = null;
    private WebView activePrintWebView = null;

    // Background keep-alive & AudioFocus state
    private volatile boolean backgroundPlaybackActive = false;
    private volatile boolean pausedByTransientFocusLoss = false;
    private boolean askedNotificationPermission = false;
    private AudioManager audioManager = null;
    private AudioFocusRequest audioFocusRequest = null;
    private boolean noisyReceiverRegistered = false;

    private final AudioManager.OnAudioFocusChangeListener audioFocusChangeListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
            pausedByTransientFocusLoss = false;
            if (backgroundPlaybackActive) {
                notifyMediaAction("pause");
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if (backgroundPlaybackActive) {
                pausedByTransientFocusLoss = true;
                notifyMediaAction("pause");
            }
        } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            runOnUiThread(() -> {
                if (nativePlayer != null) {
                    try {
                        nativePlayer.setVolume(0.25f, 0.25f);
                    } catch (Exception ignored) {
                    }
                }
            });
        } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            runOnUiThread(() -> {
                if (nativePlayer != null) {
                    try {
                        nativePlayer.setVolume(1.0f, 1.0f);
                    } catch (Exception ignored) {
                    }
                }
            });
            if (pausedByTransientFocusLoss) {
                pausedByTransientFocusLoss = false;
                notifyMediaAction("play");
            }
        }
    };

    private final BroadcastReceiver becomingNoisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                if (backgroundPlaybackActive) {
                    notifyMediaAction("pause");
                }
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Seamless edge-to-edge translucent status & navigation bars
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);

        // Default light-theme dark status bar icons
        updateSystemBarAppearance(false);

        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);

        // Wire notification bar / lockscreen / Bluetooth media button callbacks to WebView JS
        ShijuPlaybackService.setActionListener(action -> {
            if ("stop".equals(action)) {
                backgroundPlaybackActive = false;
                abandonAudioFocus();
            } else if ("pause".equals(action)) {
                backgroundPlaybackActive = false;
            }
            notifyMediaAction(action);
        });

        try {
            ContextCompat.registerReceiver(
                this,
                becomingNoisyReceiver,
                new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                ContextCompat.RECEIVER_NOT_EXPORTED
            );
            noisyReceiverRegistered = true;
        } catch (Exception ignored) {
        }

        // Initialize real Android native TextToSpeech (Android WebView speechSynthesis is silent)
        initNativeTts();

        // Intercept Android system back gesture / button so JS closes modals, exits Focus Mode,
        // navigates back to Home, or minimizes to background while audio plays instead of killing the app!
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (MainActivity.this.bridge != null && MainActivity.this.bridge.getWebView() != null) {
                    MainActivity.this.bridge.getWebView().post(() ->
                        MainActivity.this.bridge
                            .getWebView()
                            .evaluateJavascript("window.dispatchEvent(new CustomEvent('shiju-back'));", null)
                    );
                } else {
                    finish();
                }
            }
        });

        View rootView = findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(rootView, (v, windowInsets) -> {
            Insets sysBars = windowInsets.getInsets(
                WindowInsetsCompat.Type.statusBars()
                    | WindowInsetsCompat.Type.displayCutout()
                    | WindowInsetsCompat.Type.navigationBars()
            );
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            boolean imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());
            int kbPx = imeVisible ? Math.max(0, ime.bottom) : 0;

            if (v.getPaddingBottom() != kbPx) {
                v.setPadding(0, 0, 0, kbPx);
            }

            float density = getResources().getDisplayMetrics().density;
            lastTopDp = Math.round(sysBars.top / density);
            lastBottomDp = Math.round(sysBars.bottom / density);
            lastKbDp = Math.round(kbPx / density);
            lastImeVisible = imeVisible;

            injectSafeAreaCss();
            return windowInsets;
        });

        // Allow async <audio> playback without user-gesture blocks + expose native bridges
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView wv = this.bridge.getWebView();
            WebSettings settings = wv.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);

            wv.addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void setDarkMode(boolean isDark) {
                    runOnUiThread(() -> updateSystemBarAppearance(isDark));
                }

                @JavascriptInterface
                public void moveAppToBackground() {
                    runOnUiThread(() -> moveTaskToBack(true));
                }

                @JavascriptInterface
                public void finishApp() {
                    runOnUiThread(() -> finish());
                }

                @JavascriptInterface
                public String getSafeAreaDp() {
                    int effBottom = lastImeVisible ? 0 : lastBottomDp;
                    return lastTopDp + "," + effBottom + "," + lastKbDp;
                }

                @JavascriptInterface
                public void updateMediaNotification(
                    String title,
                    String subtitle,
                    boolean isPlaying,
                    String mode
                ) {
                    backgroundPlaybackActive = isPlaying;
                    runOnUiThread(() -> {
                        if (isPlaying) {
                            pausedByTransientFocusLoss = false;
                            requestNotificationPermissionIfNeeded();
                            requestAudioFocus();
                            ensureWebViewTimersActive();

                            Intent svc = new Intent(MainActivity.this, ShijuPlaybackService.class);
                            svc.setAction(ShijuPlaybackService.ACTION_UPDATE);
                            svc.putExtra(ShijuPlaybackService.EXTRA_TITLE, title);
                            svc.putExtra(ShijuPlaybackService.EXTRA_SUBTITLE, subtitle);
                            svc.putExtra(ShijuPlaybackService.EXTRA_PLAYING, true);
                            svc.putExtra(ShijuPlaybackService.EXTRA_MODE, mode);
                            svc.putExtra(ShijuPlaybackService.EXTRA_STARTED_AS_FGS, true);
                            try {
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                    ContextCompat.startForegroundService(MainActivity.this, svc);
                                } else {
                                    startService(svc);
                                }
                            } catch (Exception ignored) {
                            }
                        } else {
                            // Keep audio focus listener registered during transient focus loss so AUDIOFOCUS_GAIN can auto-resume!
                            if (!pausedByTransientFocusLoss) {
                                abandonAudioFocus();
                            }
                            ShijuPlaybackService.updatePausedDirect(
                                MainActivity.this,
                                title,
                                subtitle,
                                mode
                            );
                        }
                    });
                }

                @JavascriptInterface
                public void stopMediaNotification() {
                    backgroundPlaybackActive = false;
                    pausedByTransientFocusLoss = false;
                    runOnUiThread(() -> {
                        abandonAudioFocus();
                        ShijuPlaybackService.stopDirect(MainActivity.this);
                    });
                }

                @JavascriptInterface
                public boolean shareTextFile(String filename, String mimeType, String content) {
                    if (filename == null || content == null) return false;
                    try {
                        String sanitized = filename.replaceAll("[\\\\/:*?\"<>|]", "_");
                        final String safeName = sanitized.trim().isEmpty() ? "shiju_export.txt" : sanitized;
                        File exportDir = new File(getCacheDir(), "exports");
                        if (!exportDir.exists()) exportDir.mkdirs();
                        File outFile = new File(exportDir, safeName);
                        try (FileOutputStream fos = new FileOutputStream(outFile)) {
                            fos.write(content.getBytes(StandardCharsets.UTF_8));
                            fos.flush();
                        }
                        Uri uri = FileProvider.getUriForFile(
                            MainActivity.this,
                            getPackageName() + ".fileprovider",
                            outFile
                        );
                        String cleanMime = (mimeType == null || mimeType.trim().isEmpty())
                            ? "text/plain"
                            : mimeType.split(";")[0].trim();

                        runOnUiThread(() -> {
                            try {
                                Intent shareIntent = new Intent(Intent.ACTION_SEND);
                                shareIntent.setType(cleanMime);
                                shareIntent.putExtra(Intent.EXTRA_STREAM, uri);
                                shareIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
                                shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                                Intent chooser = Intent.createChooser(shareIntent, "导出或分享文档");
                                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                                startActivity(chooser);
                            } catch (Exception ignored) {
                            }
                        });
                        return true;
                    } catch (Exception e) {
                        return false;
                    }
                }

                @JavascriptInterface
                public boolean printHtmlDocument(String jobName, String htmlContent) {
                    if (htmlContent == null || htmlContent.trim().isEmpty()) return false;
                    final String safeJob = (jobName == null || jobName.trim().isEmpty())
                        ? "拾句复习资料"
                        : jobName.trim();
                    runOnUiThread(() -> {
                        try {
                            WebView printWv = new WebView(MainActivity.this);
                            activePrintWebView = printWv;
                            printWv.setWebViewClient(new WebViewClient() {
                                @Override
                                public void onPageFinished(WebView view, String url) {
                                    try {
                                        PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                                        if (pm != null) {
                                            PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(safeJob);
                                            pm.print(safeJob, adapter, new PrintAttributes.Builder().build());
                                        }
                                    } catch (Exception ignored) {
                                    }
                                }
                            });
                            printWv.loadDataWithBaseURL(null, htmlContent, "text/html", "UTF-8", null);
                        } catch (Exception ignored) {
                        }
                    });
                    return true;
                }

                @JavascriptInterface
                public boolean playBase64Audio(String base64Audio, float speed, String playbackId) {
                    if (base64Audio == null || base64Audio.isEmpty()) {
                        notifyAudioDone(playbackId, false, "音频数据为空");
                        return false;
                    }
                    runOnUiThread(() -> {
                        try {
                            releaseNativePlayer();
                            requestAudioFocus();
                            byte[] audioBytes = Base64.decode(base64Audio, Base64.DEFAULT);
                            File tempFile = new File(getCacheDir(), "shiju_tts_play.mp3");
                            try (FileOutputStream fos = new FileOutputStream(tempFile)) {
                                fos.write(audioBytes);
                                fos.flush();
                            }

                            MediaPlayer mp = new MediaPlayer();
                            mp.setAudioAttributes(
                                new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_MEDIA)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                    .build()
                            );
                            mp.setDataSource(tempFile.getAbsolutePath());
                            mp.setOnPreparedListener(player -> {
                                try {
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                                        float clamped = Math.max(0.5f, Math.min(2.0f, speed));
                                        PlaybackParams params = player.getPlaybackParams();
                                        params.setSpeed(clamped);
                                        player.setPlaybackParams(params);
                                    }
                                } catch (Exception ignored) {
                                }
                                player.setVolume(1.0f, 1.0f);
                                player.start();
                            });
                            mp.setOnCompletionListener(player -> {
                                releaseNativePlayer();
                                notifyAudioDone(playbackId, true, "");
                            });
                            mp.setOnErrorListener((player, what, extra) -> {
                                releaseNativePlayer();
                                notifyAudioDone(playbackId, false, "MediaPlayer(" + what + "," + extra + ")");
                                return true;
                            });
                            nativePlayer = mp;
                            mp.prepareAsync();
                        } catch (Exception e) {
                            releaseNativePlayer();
                            notifyAudioDone(playbackId, false, e.getMessage());
                        }
                    });
                    return true;
                }

                @JavascriptInterface
                public void stopNativeAudio() {
                    runOnUiThread(() -> releaseNativePlayer());
                }

                @JavascriptInterface
                public boolean speakNative(
                    String text,
                    String lang,
                    float rate,
                    float pitch,
                    String utteranceId
                ) {
                    if (!ttsReady || nativeTts == null || text == null || text.trim().isEmpty()) {
                        notifyTtsDone(utteranceId, false);
                        return false;
                    }
                    runOnUiThread(() -> {
                        try {
                            requestAudioFocus();
                            Locale locale = "en".equalsIgnoreCase(lang) || "en-US".equalsIgnoreCase(lang)
                                ? Locale.US
                                : Locale.SIMPLIFIED_CHINESE;
                            int langResult = nativeTts.setLanguage(locale);
                            if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                                nativeTts.setLanguage(Locale.getDefault());
                            }
                            nativeTts.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));
                            nativeTts.setPitch(Math.max(0.6f, Math.min(1.6f, pitch)));
                            Bundle params = new Bundle();
                            params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f);
                            nativeTts.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
                        } catch (Exception e) {
                            notifyTtsDone(utteranceId, false);
                        }
                    });
                    return true;
                }

                @JavascriptInterface
                public void stopNativeSpeak() {
                    runOnUiThread(() -> {
                        if (nativeTts != null) {
                            try {
                                nativeTts.stop();
                            } catch (Exception ignored) {
                            }
                        }
                    });
                }
            }, "ShijuNative");
        }
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !askedNotificationPermission) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                askedNotificationPermission = true;
                ActivityCompat.requestPermissions(
                    this,
                    new String[] { Manifest.permission.POST_NOTIFICATIONS },
                    REQ_POST_NOTIFICATIONS
                );
            }
        }
    }

    private void requestAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (audioFocusRequest == null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build();
                    audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(audioFocusChangeListener)
                        .setAcceptsDelayedFocusGain(false)
                        .build();
                }
                audioManager.requestAudioFocus(audioFocusRequest);
            } else {
                audioManager.requestAudioFocus(
                    audioFocusChangeListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN
                );
            }
        } catch (Exception ignored) {
        }
    }

    private void abandonAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (audioFocusRequest != null) {
                    audioManager.abandonAudioFocusRequest(audioFocusRequest);
                }
            } else {
                audioManager.abandonAudioFocus(audioFocusChangeListener);
            }
        } catch (Exception ignored) {
        }
    }

    private void ensureWebViewTimersActive() {
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView wv = this.bridge.getWebView();
            try {
                wv.onResume();
                wv.resumeTimers();
            } catch (Exception ignored) {
            }
        }
    }

    private void releaseNativePlayer() {
        if (nativePlayer != null) {
            try {
                if (nativePlayer.isPlaying()) nativePlayer.stop();
            } catch (Exception ignored) {
            }
            try {
                nativePlayer.release();
            } catch (Exception ignored) {
            }
            nativePlayer = null;
        }
    }

    private void initNativeTts() {
        nativeTts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS && nativeTts != null) {
                ttsReady = true;
                nativeTts.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                );
                nativeTts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                nativeTts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {}

                    @Override
                    public void onDone(String utteranceId) {
                        notifyTtsDone(utteranceId, true);
                    }

                    @Override
                    public void onError(String utteranceId) {
                        notifyTtsDone(utteranceId, false);
                    }

                    @Override
                    public void onError(String utteranceId, int errorCode) {
                        notifyTtsDone(utteranceId, false);
                    }
                });
            }
        });
    }

    private String escapeJsSingleQuoted(String raw) {
        if (raw == null) return "";
        return raw
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\r", " ")
            .replace("\n", " ");
    }

    private void notifyMediaAction(String action) {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        String safeAction = escapeJsSingleQuoted(action);
        final String js =
            "window.dispatchEvent(new CustomEvent('shiju-media-action',{detail:{action:'"
                + safeAction
                + "'}}));";
        this.bridge.getWebView().post(() -> {
            ensureWebViewTimersActive();
            this.bridge.getWebView().evaluateJavascript(js, null);
        });
    }

    private void notifyTtsDone(String utteranceId, boolean ok) {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        String safeId = escapeJsSingleQuoted(utteranceId);
        final String js =
            "window.dispatchEvent(new CustomEvent('shiju-tts-done',{detail:{id:'"
                + safeId
                + "',ok:"
                + ok
                + "}}));";
        this.bridge.getWebView().post(() -> {
            if (backgroundPlaybackActive) ensureWebViewTimersActive();
            this.bridge.getWebView().evaluateJavascript(js, null);
        });
    }

    private void notifyAudioDone(String playbackId, boolean ok, String err) {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        String safeId = escapeJsSingleQuoted(playbackId);
        String safeErr = escapeJsSingleQuoted(err);
        final String js =
            "window.dispatchEvent(new CustomEvent('shiju-audio-done',{detail:{id:'"
                + safeId
                + "',ok:"
                + ok
                + ",err:'"
                + safeErr
                + "'}}));";
        this.bridge.getWebView().post(() -> {
            if (backgroundPlaybackActive) ensureWebViewTimersActive();
            this.bridge.getWebView().evaluateJavascript(js, null);
        });
    }

    @Override
    public void onPause() {
        super.onPause();
        // CRITICAL: Prevent Capacitor/WebView from freezing JS timers & audio queue while background playback runs!
        if (backgroundPlaybackActive) {
            ensureWebViewTimersActive();
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        if (backgroundPlaybackActive) {
            ensureWebViewTimersActive();
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().postDelayed(this::injectSafeAreaCss, 250);
        }
    }

    @Override
    public void onDestroy() {
        backgroundPlaybackActive = false;
        ShijuPlaybackService.setActionListener(null);
        if (noisyReceiverRegistered) {
            try {
                unregisterReceiver(becomingNoisyReceiver);
            } catch (Exception ignored) {
            }
            noisyReceiverRegistered = false;
        }
        abandonAudioFocus();
        ShijuPlaybackService.stopDirect(this);
        releaseNativePlayer();
        if (activePrintWebView != null) {
            try {
                activePrintWebView.destroy();
            } catch (Exception ignored) {
            }
            activePrintWebView = null;
        }
        if (nativeTts != null) {
            try {
                nativeTts.stop();
                nativeTts.shutdown();
            } catch (Exception ignored) {
            }
            nativeTts = null;
        }
        super.onDestroy();
    }

    private void updateSystemBarAppearance(boolean isDark) {
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(!isDark);
            controller.setAppearanceLightNavigationBars(!isDark);
        }
    }

    private void injectSafeAreaCss() {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        final int effBottom = lastImeVisible ? 0 : lastBottomDp;
        final String js =
            "document.documentElement.style.setProperty('--safe-top','" + lastTopDp + "px');"
                + "document.documentElement.style.setProperty('--safe-bottom','" + effBottom + "px');"
                + "document.documentElement.style.setProperty('--kb-height','" + lastKbDp + "px');"
                + "window.dispatchEvent(new CustomEvent('shiju-kb',{detail:{open:" + lastImeVisible + ",heightDp:" + lastKbDp + "}}));";
        this.bridge.getWebView().post(() ->
            this.bridge.getWebView().evaluateJavascript(js, null)
        );
    }
}
