import { mkdir, readFile, writeFile } from 'node:fs/promises';

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
let manifest = await readFile(manifestPath, 'utf8');
const permissions = ['android.permission.FOREGROUND_SERVICE','android.permission.FOREGROUND_SERVICE_SPECIAL_USE','android.permission.WAKE_LOCK','android.permission.POST_NOTIFICATIONS'];
for (const permission of permissions) {
  const tag = '<uses-permission android:name="' + permission + '" />';
  if (!manifest.includes(tag)) manifest = manifest.replace('</manifest>', '    ' + tag + '\n</manifest>');
}
const serviceTag = '<service android:name=".KashaffAnalysisService" android:enabled="true" android:exported="false" android:stopWithTask="false" android:foregroundServiceType="specialUse"><property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="Long-running user-initiated chess engine analysis" /></service>';
if (!manifest.includes('KashaffAnalysisService')) manifest = manifest.replace('</application>', '    ' + serviceTag + '\n</application>');
await writeFile(manifestPath, manifest);

const javaDir = 'android/app/src/main/java/com/kashaff/chess';
await mkdir(javaDir, { recursive: true });
const mainPath = javaDir + '/MainActivity.java';
let main = await readFile(mainPath, 'utf8');
if (!main.includes('KashaffBackgroundPlugin.class')) {
  main = main.replace('import com.getcapacitor.BridgeActivity;', 'import com.getcapacitor.BridgeActivity;\nimport android.os.Bundle;');
  main = main.replace('public class MainActivity extends BridgeActivity {', 'public class MainActivity extends BridgeActivity {\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(KashaffBackgroundPlugin.class);\n        super.onCreate(savedInstanceState);\n    }');
  await writeFile(mainPath, main);
}
const plugin = String.raw\`package com.kashaff.chess;

import android.content.Intent;
import android.os.Build;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "KashaffBackground")
public class KashaffBackgroundPlugin extends Plugin {
    @PluginMethod public void start(PluginCall call) {
        Intent intent = new Intent(getContext(), KashaffAnalysisService.class);
        intent.setAction(KashaffAnalysisService.ACTION_START);
        intent.putExtra("title", call.getString("title", "KASHAFF — تحليل مباراة"));
        intent.putExtra("text", call.getString("text", "Stockfish يعمل في الخلفية"));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) getContext().startForegroundService(intent);
        else getContext().startService(intent);
        call.resolve();
    }
    @PluginMethod public void update(PluginCall call) {
        Intent intent = new Intent(getContext(), KashaffAnalysisService.class);
        intent.setAction(KashaffAnalysisService.ACTION_UPDATE);
        intent.putExtra("text", call.getString("text", "Stockfish يحلل المباراة"));
        intent.putExtra("progress", call.getInt("progress", 0));
        getContext().startService(intent);
        call.resolve();
    }
    @PluginMethod public void stop(PluginCall call) {
        Intent intent = new Intent(getContext(), KashaffAnalysisService.class);
        intent.setAction(KashaffAnalysisService.ACTION_STOP);
        getContext().startService(intent);
        call.resolve();
    }
}\`;
const service = String.raw\`package com.kashaff.chess;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

public class KashaffAnalysisService extends Service {
    public static final String ACTION_START = "com.kashaff.chess.ANALYSIS_START";
    public static final String ACTION_UPDATE = "com.kashaff.chess.ANALYSIS_UPDATE";
    public static final String ACTION_STOP = "com.kashaff.chess.ANALYSIS_STOP";
    private static final String CHANNEL = "kashaff_analysis";
    private static final int NOTIFICATION_ID = 7104;
    private PowerManager.WakeLock wakeLock;
    private String title = "KASHAFF — تحليل مباراة";
    private String text = "Stockfish يعمل في الخلفية";
    private int progress = 0;

    @Override public void onCreate() { super.onCreate(); createChannel(); }
    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "تحليل KASHAFF في الخلفية", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("إشعار مستمر أثناء تحليل مباريات الشطرنج");
            channel.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
        }
    }
    private Notification buildNotification() {
        Intent stopIntent = new Intent(this, KashaffAnalysisService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPending = PendingIntent.getService(this, 7105, stopIntent, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        builder.setSmallIcon(android.R.drawable.ic_media_play).setContentTitle(title).setContentText(text).setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_PROGRESS).setProgress(100, progress, false).addAction(android.R.drawable.ic_media_pause, "إيقاف التحليل", stopPending);
        return builder.build();
    }
    private void acquireCpuLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null && (wakeLock == null || !wakeLock.isHeld())) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "KASHAFF:Analysis");
                wakeLock.setReferenceCounted(false);
                wakeLock.acquire();
            }
        } catch (Exception ignored) {}
    }
    private void releaseCpuLock() {
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); } catch (Exception ignored) {}
        wakeLock = null;
    }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? ACTION_START : intent.getAction();
        if (ACTION_STOP.equals(action)) {
            releaseCpuLock(); stopForeground(true); stopSelf(); return START_NOT_STICKY;
        }
        if (intent != null) {
            if (intent.getStringExtra("title") != null) title = intent.getStringExtra("title");
            if (intent.getStringExtra("text") != null) text = intent.getStringExtra("text");
            progress = intent.getIntExtra("progress", progress);
        }
        if (ACTION_START.equals(action) || action == null) {
            acquireCpuLock();
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, buildNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(NOTIFICATION_ID, buildNotification());
        } else {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.notify(NOTIFICATION_ID, buildNotification());
        }
        return START_STICKY;
    }
    @Override public void onTaskRemoved(Intent rootIntent) {
        // Keep the foreground service alive when the user dismisses the app task.
        super.onTaskRemoved(rootIntent);
    }
    @Override public void onDestroy() { releaseCpuLock(); super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}\`;
for (const [name, content] of [['KashaffBackgroundPlugin.java', plugin], ['KashaffAnalysisService.java', service]]) {
  await writeFile(javaDir + '/' + name, content);
}
console.log('Patched Android foreground service and notification.');
