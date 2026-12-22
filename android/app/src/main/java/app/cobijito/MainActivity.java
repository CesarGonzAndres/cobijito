package app.cobijito;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** Action chosen from a launcher shortcut (long-press the icon); the web app picks it up with WidgetBridge.takeQuick(). */
    static volatile String pendingQuick;

    private void grabQuick(Intent i) {
        Uri d = i == null ? null : i.getData();
        if (d != null && "cobijito".equals(d.getScheme()) && "quick".equals(d.getHost()) && d.getLastPathSegment() != null) {
            pendingQuick = d.getLastPathSegment().replaceAll("[^a-z-]", "");
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        grabQuick(intent);
        if (pendingQuick != null && getBridge() != null) getBridge().eval("window.__quickNative && window.__quickNative()", null);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetBridge.class);
        grabQuick(getIntent());
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
