package kr.findme.app;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;

/**
 * 찾아줘 📤 — 상세 화면을 그린 카드 이미지를 카톡으로 보냅니다.
 *
 * 웹(Canvas)에서 만든 PNG 를 base64 로 받아 앱 캐시 폴더에 저장하고,
 * FileProvider(content://kr.findme.app.fileprovider/share/...) 로 안전하게 넘겨
 * Intent.ACTION_SEND 에 이미지(EXTRA_STREAM)와 위치 문구(EXTRA_TEXT)를 함께 담습니다.
 *
 *   shareCard({ base64, filename, mimeType, title, text, dialogTitle }) → { shared: true }
 *
 * 앱 밖으로 나가는 파일은 캐시 폴더의 카드 한 장뿐이고, 보낼 때마다 이전 카드는 지웁니다.
 * AndroidManifest 의 FileProvider(authorities ${applicationId}.fileprovider)와
 * res/xml/file_paths.xml 의 cache-path 를 그대로 씁니다.
 */
@CapacitorPlugin(name = "FindmeShare")
public class FindmeSharePlugin extends Plugin {

    private static final String AUTHORITY_SUFFIX = ".fileprovider";
    private static final String SHARE_DIR = "share";

    @PluginMethod
    public void shareCard(final PluginCall call) {
        String base64 = call.getString("base64");
        if (base64 == null || base64.trim().length() == 0) {
            call.reject("공유할 카드 이미지가 없어요.", "no_image");
            return;
        }
        /* data:image/png;base64,... 형태로 와도 그대로 받습니다 */
        if (base64.startsWith("data:")) {
            int comma = base64.indexOf(',');
            if (comma > 0) base64 = base64.substring(comma + 1);
        }
        final String filename = safeFileName(call.getString("filename", "findme-card.png"));
        final String mimeType = mimeType(call.getString("mimeType", "image/png"));
        final String title = call.getString("title", "찾아줘");
        final String text = call.getString("text", "");
        final String dialogTitle = call.getString("dialogTitle", "위치 안내 보내기");

        final byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("카드 이미지를 읽지 못했어요.", "bad_image", e);
            return;
        }
        if (bytes.length == 0) {
            call.reject("공유할 카드 이미지가 비어 있어요.", "no_image");
            return;
        }

        final Context context = getContext();
        final File file;
        try {
            File dir = new File(context.getCacheDir(), SHARE_DIR);
            if (!dir.exists() && !dir.mkdirs()) {
                call.reject("카드를 잠시 담아 둘 곳을 만들지 못했어요.", "io_failed");
                return;
            }
            /* 보내기 전에 지난 카드는 정리 (캐시가 쌓이지 않게) */
            File[] olds = dir.listFiles();
            if (olds != null) {
                for (File old : olds) {
                    if (old.isFile()) old.delete();
                }
            }
            file = new File(dir, filename);
            FileOutputStream out = new FileOutputStream(file);
            try {
                out.write(bytes);
            } finally {
                out.close();
            }
        } catch (Exception e) {
            call.reject("카드를 저장하지 못했어요.", "io_failed", e);
            return;
        }

        Runnable send = new Runnable() {
            @Override
            public void run() {
                try {
                    Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + AUTHORITY_SUFFIX, file);
                    Intent intent = new Intent(Intent.ACTION_SEND);
                    intent.setType(mimeType);
                    intent.putExtra(Intent.EXTRA_STREAM, uri);
                    if (text != null && text.length() > 0) intent.putExtra(Intent.EXTRA_TEXT, text);
                    if (title != null && title.length() > 0) intent.putExtra(Intent.EXTRA_SUBJECT, title);
                    /* 일부 앱은 ClipData 까지 있어야 사진 읽기 권한을 받습니다 */
                    intent.setClipData(ClipData.newRawUri("findme-card", uri));
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    Intent chooser = Intent.createChooser(intent, dialogTitle);
                    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    context.startActivity(chooser);
                    JSObject ret = new JSObject();
                    ret.put("shared", true);
                    call.resolve(ret);
                } catch (Exception e) {
                    call.reject("카드를 보내지 못했어요.", "share_failed", e);
                }
            }
        };

        if (getActivity() != null) {
            getActivity().runOnUiThread(send);
        } else {
            send.run();
        }
    }

    /** 파일 이름에 쓸 수 없는 글자만 정리합니다 (한글 이름은 그대로). */
    private String safeFileName(String name) {
        String s = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\r\\n\\t]", "_").trim();
        if (s.length() == 0) s = "findme-card.png";
        if (!s.contains(".")) s += ".png";
        return s;
    }

    private String mimeType(String type) {
        if (type == null) return "image/png";
        String t = type.trim().toLowerCase();
        if (t.equals("image/jpeg") || t.equals("image/jpg") || t.equals("image/png") || t.equals("image/webp")) return t;
        return "image/png";
    }
}
