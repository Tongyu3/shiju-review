package com.shiju.review;

import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.util.Locale;

public class MainActivity extends BridgeActivity {

    private int lastTopDp = 0;
    private int lastBottomDp = 0;
    private int lastKbDp = 0;
    private boolean lastImeVisible = false;

    private TextToSpeech nativeTts = null;
    private boolean ttsReady = false;
    private MediaPlayer nativePlayer = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Seamless edge-to-edge translucent status & navigation bars
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);

        // Default light-theme dark status bar icons
        updateSystemBarAppearance(false);

        // Initialize real Android native TextToSpeech (Android WebView speechSynthesis is silent)
        initNativeTts();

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

        // Allow async <audio> playback without user-gesture blocks + expose native audio & TTS bridges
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
                public String getSafeAreaDp() {
                    int effBottom = lastImeVisible ? 0 : lastBottomDp;
                    return lastTopDp + "," + effBottom + "," + lastKbDp;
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

    private void notifyTtsDone(String utteranceId, boolean ok) {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        String safeId = utteranceId == null ? "" : utteranceId.replace("'", "");
        final String js =
            "window.dispatchEvent(new CustomEvent('shiju-tts-done',{detail:{id:'"
                + safeId
                + "',ok:"
                + ok
                + "}}));";
        this.bridge.getWebView().post(() ->
            this.bridge.getWebView().evaluateJavascript(js, null)
        );
    }

    private void notifyAudioDone(String playbackId, boolean ok, String err) {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        String safeId = playbackId == null ? "" : playbackId.replace("'", "");
        String safeErr = err == null ? "" : err.replace("'", "").replace("\n", " ");
        final String js =
            "window.dispatchEvent(new CustomEvent('shiju-audio-done',{detail:{id:'"
                + safeId
                + "',ok:"
                + ok
                + ",err:'"
                + safeErr
                + "'}}));";
        this.bridge.getWebView().post(() ->
            this.bridge.getWebView().evaluateJavascript(js, null)
        );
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
        releaseNativePlayer();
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
