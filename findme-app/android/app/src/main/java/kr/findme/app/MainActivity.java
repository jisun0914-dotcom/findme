package kr.findme.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        /* 음성 인식·읽기 플러그인 (super.onCreate 전에 등록해야 브리지에 실립니다) */
        registerPlugin(FindmeVoicePlugin.class);
        /* 카톡 공유 카드(사진 + 문구) 플러그인 */
        registerPlugin(FindmeSharePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
