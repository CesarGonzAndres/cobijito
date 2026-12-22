package app.cobijito;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Lets the web app hand the home-screen widget its latest times and ask Android to redraw it. */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridge extends Plugin {
    /** Returns (once) the launcher shortcut that opened the app, e.g. "diaper-pee", or "". */
    @PluginMethod
    public void takeQuick(PluginCall call) {
        String q = MainActivity.pendingQuick;
        MainActivity.pendingQuick = null;
        JSObject r = new JSObject();
        r.put("name", q == null ? "" : q);
        call.resolve(r);
    }

    @PluginMethod
    public void update(PluginCall call) {
        String json = call.getString("json", "{}");
        Context ctx = getContext();
        ctx.getSharedPreferences(CobijitoWidget.PREFS, Context.MODE_PRIVATE).edit().putString("data", json).apply();
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, CobijitoWidget.class));
        if (ids.length > 0) CobijitoWidget.draw(ctx, mgr, ids);
        call.resolve();
    }
}
