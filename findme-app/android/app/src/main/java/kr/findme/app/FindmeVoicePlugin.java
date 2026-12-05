package kr.findme.app;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.Locale;

/**
 * 찾아줘 🎤 — 안드로이드 기본 음성 인식 + 한국어 읽기(TTS)
 *
 * 웹뷰 안의 webkitSpeechRecognition 은 안드로이드 앱에서 마이크를 열지 못합니다.
 * 그래서 안드로이드가 제공하는 SpeechRecognizer(ko-KR) 와 TextToSpeech(Locale.KOREAN) 를
 * 그대로 감싼 Capacitor 플러그인을 직접 만들어 씁니다 (서드파티 플러그인 없이).
 *
 *   startListening()  → { text }  (듣는 동안 partialResult / listening / endOfSpeech 이벤트)
 *   stopListening()   → 듣기 멈춤 (남은 말을 마저 들어 결과는 startListening 쪽으로 옴)
 *   cancelListening() → 듣기 즉시 취소 ('그만' 버튼)
 *   speak({ text })   → 한국어로 읽어 줌
 *
 * 마이크 권한은 Capacitor 권한 API(별칭 microphone = RECORD_AUDIO)로 요청합니다.
 * SpeechRecognizer 를 쓸 수 없는 폰에서는 RecognizerIntent(구글 음성 입력 화면)로 대신합니다.
 */
@CapacitorPlugin(name = "FindmeVoice", permissions = {
    @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
})
public class FindmeVoicePlugin extends Plugin {

    private static final String LANG = "ko-KR";

    /* 듣기 상태 */
    private SpeechRecognizer recognizer = null;
    private PluginCall listenCall = null;
    private boolean listening = false;

    /* 읽기(TTS) 상태 */
    private TextToSpeech tts = null;
    private boolean ttsReady = false;
    private boolean ttsFailed = false;
    private String pendingText = null;
    private PluginCall pendingSpeakCall = null;

    private final Handler main = new Handler(Looper.getMainLooper());

    /* ================================================================ 듣기 */

    @PluginMethod
    public void startListening(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
            return;
        }
        beginListening(call);
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        if (call == null) return;
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            beginListening(call);
        } else {
            call.reject("마이크 권한을 허용해 주셔야 말로 찾을 수 있어요.", "permission_denied");
        }
    }

    private void beginListening(final PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("앱이 아직 준비되지 않았어요. 잠시 뒤에 다시 해 주세요.", "not_available");
            return;
        }
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                stopRecognizer();          /* 앞서 듣던 것이 있으면 정리 */
                listenCall = call;
                listening = true;
                try {
                    if (SpeechRecognizer.isRecognitionAvailable(activity)) {
                        startWithSpeechRecognizer(activity);
                    } else {
                        startWithRecognizerIntent(call);
                    }
                } catch (Exception e) {
                    finishWithError("not_available", "이 폰에서는 음성 인식을 쓸 수 없어요. 검색창에 이름을 적어 주세요.");
                }
            }
        });
    }

    private void startWithSpeechRecognizer(Activity activity) {
        recognizer = SpeechRecognizer.createSpeechRecognizer(activity);
        recognizer.setRecognitionListener(new ListenListener());
        recognizer.startListening(recognizerIntent(activity));
    }

    /** SpeechRecognizer 를 못 쓰는 폰: 구글 음성 입력 화면을 띄워 결과만 받아 옵니다. */
    private void startWithRecognizerIntent(PluginCall call) {
        try {
            startActivityForResult(call, recognizerIntent(getContext()), "recognizerIntentResult");
        } catch (Exception e) {
            finishWithError("not_available", "이 폰에서는 음성 인식을 쓸 수 없어요. 검색창에 이름을 적어 주세요.");
        }
    }

    @ActivityCallback
    private void recognizerIntentResult(PluginCall call, ActivityResult result) {
        listenCall = null;
        listening = false;
        if (call == null) return;
        if (result != null && result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> list = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (list != null && !list.isEmpty() && list.get(0) != null && list.get(0).trim().length() > 0) {
                JSObject ret = new JSObject();
                ret.put("text", list.get(0).trim());
                call.resolve(ret);
                return;
            }
        }
        call.reject("잘 안 들렸어요. 한 번 더 말해 주세요.", "no_speech");
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        final Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (recognizer != null && listening) {
                        try {
                            recognizer.stopListening();      /* 남은 말을 마저 들어 결과를 내도록 */
                        } catch (Exception ignored) {}
                    }
                }
            });
        }
        call.resolve();
    }

    /** '그만' — 듣기를 즉시 취소합니다 (인식기가 멈춰 있어도 예외 없이 정리). */
    @PluginMethod
    public void cancelListening(PluginCall call) {
        final Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    cancelInternal();
                }
            });
        } else {
            cancelInternal();
        }
        call.resolve();
    }

    private void cancelInternal() {
        PluginCall pending = listenCall;
        listenCall = null;
        listening = false;
        stopRecognizer();
        if (pending != null) {
            try {
                pending.reject("듣기를 그만두었어요.", "cancelled");
            } catch (Exception ignored) {}
        }
    }

    private Intent recognizerIntent(Context context) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, LANG);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, LANG);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
        if (context != null) {
            intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.getPackageName());
        }
        return intent;
    }

    private class ListenListener implements RecognitionListener {

        @Override
        public void onReadyForSpeech(Bundle params) {
            emit("listening", "");
        }

        @Override
        public void onBeginningOfSpeech() {}

        @Override
        public void onRmsChanged(float rmsdB) {}

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {
            emit("endOfSpeech", "");
        }

        @Override
        public void onError(int error) {
            String code = errorCode(error);
            finishWithError(code, messageFor(code));
        }

        @Override
        public void onResults(Bundle results) {
            String text = bestResult(results);
            if (text.length() > 0) {
                finishWithText(text);
            } else {
                finishWithError("no_speech", messageFor("no_speech"));
            }
        }

        @Override
        public void onPartialResults(Bundle partialResults) {
            String text = bestResult(partialResults);
            if (text.length() > 0) emit("partialResult", text);
        }

        @Override
        public void onEvent(int eventType, Bundle params) {}
    }

    private String bestResult(Bundle bundle) {
        if (bundle == null) return "";
        try {
            ArrayList<String> list = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (list != null && !list.isEmpty() && list.get(0) != null) {
                return list.get(0).trim();
            }
        } catch (Exception ignored) {}
        return "";
    }

    private void emit(String eventName, String text) {
        try {
            JSObject data = new JSObject();
            data.put("text", text == null ? "" : text);
            data.put("event", eventName);
            notifyListeners(eventName, data);
        } catch (Exception ignored) {}
    }

    private void finishWithText(String text) {
        PluginCall call = listenCall;
        listenCall = null;
        listening = false;
        stopRecognizer();
        if (call == null) return;
        JSObject ret = new JSObject();
        ret.put("text", text);
        call.resolve(ret);
    }

    private void finishWithError(String code, String message) {
        PluginCall call = listenCall;
        listenCall = null;
        listening = false;
        stopRecognizer();
        if (call == null) return;
        emit("error", message);
        call.reject(message, code);
    }

    private void stopRecognizer() {
        if (recognizer == null) return;
        SpeechRecognizer r = recognizer;
        recognizer = null;
        try {
            r.cancel();
        } catch (Exception ignored) {}
        try {
            r.destroy();
        } catch (Exception ignored) {}
    }

    private String errorCode(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_AUDIO:
                return "audio";
            case SpeechRecognizer.ERROR_CLIENT:
                return "client";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "permission_denied";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "network";
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "no_speech";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "busy";
            case SpeechRecognizer.ERROR_SERVER:
                return "server";
            default:
                return "error";
        }
    }

    private String messageFor(String code) {
        if ("permission_denied".equals(code)) return "마이크를 쓸 수 없어요. 설정에서 마이크 권한을 허용해 주세요.";
        if ("network".equals(code) || "server".equals(code)) return "음성 인식 서버에 연결하지 못했어요. 인터넷을 확인해 주세요.";
        if ("no_speech".equals(code)) return "잘 안 들렸어요. 한 번 더 말해 주세요.";
        if ("busy".equals(code)) return "음성 인식을 마저 하고 있어요. 잠깐 뒤에 다시 말씀해 주세요.";
        if ("audio".equals(code)) return "마이크를 열지 못했어요. 다른 앱이 마이크를 쓰고 있지 않은지 확인해 주세요.";
        return "음성 인식을 하지 못했어요. 한 번 더 말해 주세요.";
    }

    /* ================================================================ 읽기 */

    @PluginMethod
    public void speak(final PluginCall call) {
        String text = call.getString("text");
        if (text == null || text.trim().length() == 0) {
            call.resolve();
            return;
        }
        final String say = text.trim();
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("읽어 주지 못했어요.", "tts_failed");
            return;
        }
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                speakOnMain(call, say);
            }
        });
    }

    private void speakOnMain(PluginCall call, String text) {
        if (tts == null) {
            ttsReady = false;
            ttsFailed = false;
            pendingText = text;
            pendingSpeakCall = call;
            try {
                tts = new TextToSpeech(getContext(), new TextToSpeech.OnInitListener() {
                    @Override
                    public void onInit(int status) {
                        final int s = status;
                        main.post(new Runnable() {
                            @Override
                            public void run() {
                                onTtsInit(s);
                            }
                        });
                    }
                });
            } catch (Exception e) {
                tts = null;
                ttsFailed = true;
                pendingText = null;
                PluginCall c = pendingSpeakCall;
                pendingSpeakCall = null;
                if (c != null) c.reject("읽어 주지 못했어요.", "tts_failed");
                return;
            }
            /* 준비가 너무 늦으면 기다리지 않고 웹 쪽으로 넘깁니다 */
            main.postDelayed(new Runnable() {
                @Override
                public void run() {
                    if (!ttsReady && pendingText != null) {
                        ttsFailed = true;
                        PluginCall c = pendingSpeakCall;
                        pendingSpeakCall = null;
                        pendingText = null;
                        if (c != null) c.reject("읽어 주지 못했어요.", "tts_failed");
                    }
                }
            }, 3000);
            return;
        }
        if (!ttsReady) {
            /* 아직 준비 중 — 마지막 문장만 읽습니다 */
            PluginCall old = pendingSpeakCall;
            pendingText = text;
            pendingSpeakCall = call;
            if (old != null && old != call) {
                try {
                    old.resolve();
                } catch (Exception ignored) {}
            }
            return;
        }
        doSpeak(text, call);
    }

    private void onTtsInit(int status) {
        ttsReady = (status == TextToSpeech.SUCCESS) && tts != null;
        if (ttsReady) {
            try {
                int res = tts.setLanguage(Locale.KOREAN);
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(Locale.getDefault());
                }
                tts.setSpeechRate(0.95f);
            } catch (Exception ignored) {}
        } else {
            ttsFailed = true;
            if (tts != null) {
                try {
                    tts.shutdown();
                } catch (Exception ignored) {}
                tts = null;      /* 다음에 읽을 때 다시 준비해 봅니다 */
            }
        }
        String text = pendingText;
        PluginCall call = pendingSpeakCall;
        pendingText = null;
        pendingSpeakCall = null;
        if (text == null) return;
        if (ttsReady) {
            doSpeak(text, call);
        } else if (call != null) {
            call.reject("읽어 주지 못했어요.", "tts_failed");
        }
    }

    private void doSpeak(String text, PluginCall call) {
        boolean ok = false;
        try {
            if (tts != null) {
                tts.stop();
                String utteranceId = "findme-" + System.currentTimeMillis();
                ok = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId) == TextToSpeech.SUCCESS;
            }
        } catch (Exception ignored) {}
        if (call == null) return;
        if (ok) {
            call.resolve();
        } else {
            call.reject("읽어 주지 못했어요.", "tts_failed");
        }
    }

    /* ================================================================ 정리 */

    @Override
    protected void handleOnDestroy() {
        stopRecognizer();
        listenCall = null;
        listening = false;
        if (tts != null) {
            try {
                tts.stop();
            } catch (Exception ignored) {}
            try {
                tts.shutdown();
            } catch (Exception ignored) {}
            tts = null;
        }
        ttsReady = false;
        super.handleOnDestroy();
    }
}
