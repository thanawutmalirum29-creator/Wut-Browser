package dev.wut.nativehost;

import android.app.*;
import android.content.*;
import android.content.pm.*;
import android.hardware.display.*;
import android.os.*;
import android.view.Display;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.nio.channels.FileLock;
import java.nio.file.*;
import java.util.concurrent.TimeUnit;
import java.util.*;
import org.json.JSONObject;

/**
 * One shell process per owner-approved installation. The display belongs to
 * this process. No listener, WebView, arbitrary intents or shell commands.
 */
public final class Bridge {
    private static final DataOutputStream out = new DataOutputStream(new BufferedOutputStream(System.out));
    private final Context shell, profile;
    private final UserHandle user;
    private final int userId;
    private final String pkg, pin, device;
    private FileLock lease;
    private final ActivityManager tasks;
    private final KeyguardManager keyguard;
    private final UserManager users;
    private final PowerManager power;
    private VirtualDisplay display;
    private Controls controls;
    private Video video;
    private int id;
    private long lastPing, nextErrorCheck;
    private long ownedSince = -1;
    private int ownershipChecks;
    private int approvedUid;
    private boolean visible, canInput;

    static synchronized void send(JSONObject data, byte[] frame) throws IOException {
        byte[] json = data.toString().getBytes(StandardCharsets.UTF_8);
        out.writeInt(json.length);
        out.write(json);
        out.writeInt(frame == null ? 0 : frame.length);
        if (frame != null) out.write(frame);
        out.flush();
    }

    private Bridge(String[] args) throws Exception {
        if (android.os.Process.myUid() != 2000)
            throw new SecurityException("Authorize a non-root ADB shell (UID 2000)");
        Class<?> thread = Class.forName("android.app.ActivityThread");
        Context system = (Context) thread.getMethod("getSystemContext").invoke(thread.getMethod("systemMain").invoke(null));
        shell = system.createPackageContext("com.android.shell", 0);
        userId = Integer.parseInt(args[0]);
        user = UserHandle.getUserHandleForUid(Math.multiplyExact(userId,100000));
        profile = (Context) Context.class.getMethod("createContextAsUser", UserHandle.class, int.class)
            .invoke(shell, user, 0);
        tasks = shell.getSystemService(ActivityManager.class);
        keyguard = requireKeyguard(profile);
        users = shell.getSystemService(UserManager.class);
        power = shell.getSystemService(PowerManager.class);
        pkg = args[1];
        // Never derive a device identity from a reusable emulator port or ask
        // a headless process to read another application's secure settings.
        device = deviceIdentity(args.length == 2 || "owner".equals(args[2]));
        pin = fingerprint();
    }

    private static KeyguardManager requireKeyguard(Context context) {
        try {
            return Objects.requireNonNull(context.getSystemService(KeyguardManager.class));
        } catch (IllegalStateException e) {
            // Android 17 can cache the WindowManager binder before the first
            // KeyguardManager lookup fails reading the animator scale. A shell
            // process does not receive the normal app's shared-memory binding.
            // Ask the OS for the service once more. Never fake shared memory
            // or proceed without a real keyguard service and both lock checks.
            if (!"ApplicationSharedMemory not initialized".equals(e.getMessage())) throw e;
            return Objects.requireNonNull(context.getSystemService(KeyguardManager.class));
        }
    }

    private static String deviceIdentity(boolean approving) throws IOException {
        Path binding = Paths.get("/data/local/tmp/wut-device-v1");
        // Owner and managed profile can be approved by separate processes.
        // CREATE_NEW alone exposes a zero-length file until write() completes.
        if (approving && !Files.exists(binding)) {
            try (RandomAccessFile mutex = new RandomAccessFile(binding + ".lock", "rw");
                 FileLock guard = mutex.getChannel().lock()) {
                if (!Files.exists(binding, LinkOption.NOFOLLOW_LINKS)) {
                    Path pending = Files.createTempFile(binding.getParent(), "wut-binding-", ".tmp");
                    try {
                        Files.write(pending, UUID.randomUUID().toString().getBytes(StandardCharsets.US_ASCII));
                        Files.move(pending, binding, StandardCopyOption.ATOMIC_MOVE);
                    } finally {
                        Files.deleteIfExists(pending);
                    }
                }
            }
        }
        // Fail closed on missing or damaged bindings. Never rotate a prior ID.
        if (!Files.isRegularFile(binding, LinkOption.NOFOLLOW_LINKS) || Files.size(binding) != 36)
            throw new IOException("Invalid device binding");
        return UUID.fromString(new String(Files.readAllBytes(binding), StandardCharsets.US_ASCII)).toString();
    }

    private PackageInfo installation() throws Exception {
        PackageInfo item = profile.getPackageManager().getPackageInfo(pkg, 0);
        ApplicationInfo app = item.applicationInfo;
        if ((app.flags & ApplicationInfo.FLAG_SYSTEM) != 0 || !app.enabled ||
            !user.equals(UserHandle.getUserHandleForUid(app.uid)) || pkg.equals("dev.wut.browser"))
            throw new SecurityException("Not an eligible user installation");
        return item;
    }

    private String fingerprint() throws Exception {
        PackageInfo info = installation();
        long serial = users.getSerialNumberForUser(user);
        if (serial < 0) throw new SecurityException("Unknown user");
        String identity = device + "/" + serial + "/" + pkg + "/" + info.applicationInfo.uid
            + "/" + info.firstInstallTime + "/" + info.lastUpdateTime;
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(identity.getBytes(StandardCharsets.UTF_8));
        StringBuilder result = new StringBuilder();
        for (byte b : digest) result.append(String.format(Locale.ROOT, "%02x", b & 255));
        return result.toString();
    }

    private boolean unlocked() {
        return power.isInteractive() && !keyguard.isKeyguardLocked() && !keyguard.isDeviceLocked()
            && users.isUserUnlocked(user);
    }

    private Intent launcher() throws Exception {
        PackageManager pm = profile.getPackageManager();
        Intent intent = pm.getLaunchIntentForPackage(pkg);
        if (intent == null || intent.getComponent() == null || !pkg.equals(intent.getComponent().getPackageName())
            || !pm.getActivityInfo(intent.getComponent(), 0).exported)
            throw new SecurityException("No launcher activity");
        return intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_MULTIPLE_TASK);
    }

    private boolean allowed() {
        // ActivityManager can report the previous task as top again before
        // SurfaceFlinger has finished removing the departing window. Require
        // continuous ownership across multiple ticks before resuming either
        // video or input. Keep draining the ImageReader during this interval.
        if (!ownsDisplay()) {
            ownedSince = -1;
            ownershipChecks = 0;
            return false;
        }
        long now = SystemClock.elapsedRealtime();
        if (ownedSince < 0) ownedSince = now;
        if (ownershipChecks < 3) ownershipChecks++;
        return ownershipChecks >= 3 && now - ownedSince >= 1500;
    }

    private boolean ownsDisplay() {
        try {
            if (!unlocked() || !display.getDisplay().isValid() || !pin.equals(fingerprint())) return false;
            boolean found = false;
            for (ActivityManager.RunningTaskInfo task : tasks.getRunningTasks(Integer.MAX_VALUE)) {
                if (task.getClass().getField("displayId").getInt(task) != id) continue;
                if (task.topActivity == null || !pkg.equals(task.topActivity.getPackageName()) ||
                    task.getClass().getField("userId").getInt(task) != userId) return false;
                found = true;
            }
            return found;
        } catch (Exception denied) { return false; }
    }

    private boolean verifiedCounter(String expected) throws Exception {
        if (!"dev.wut.fixture".equals(pkg) || !expected.matches("[a-f0-9]{64}")) return false;
        ApplicationInfo app = installation().applicationInfo;
        if (app.splitSourceDirs != null && app.splitSourceDirs.length != 0) return false;
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new FileInputStream(app.sourceDir)) {
            byte[] bytes = new byte[8192];
            int n;
            while ((n = input.read(bytes)) != -1) digest.update(bytes, 0, n);
        }
        StringBuilder hash = new StringBuilder();
        for (byte b : digest.digest()) hash.append(String.format(Locale.ROOT, "%02x", b & 255));
        return expected.contentEquals(hash);
    }

    @android.annotation.SuppressLint("WrongConstant") // Shell-only AOSP display flags documented below.
    private void start(int width, int height, int density, String expected) throws Exception {
        if (!unlocked()) throw new SecurityException("Device or profile locked");
        // Some older ROMs can launch on a display but cannot prove task
        // ownership. Refuse before launching, never inspect the primary screen.
        ActivityManager.RunningTaskInfo.class.getField("displayId");
        ActivityManager.RunningTaskInfo.class.getField("userId");
        if (Build.VERSION.SDK_INT < 30) {
            java.lang.Process help = new ProcessBuilder("/system/bin/cmd", "activity", "help").start();
            boolean supported = false;
            try (BufferedReader lines = new BufferedReader(new InputStreamReader(help.getInputStream()))) {
                for (String line; (line = lines.readLine()) != null;)
                    if (line.contains("--display")) supported = true;
            }
            if (!supported || help.waitFor() != 0) throw new SecurityException("No display-specific launch");
        }
        // Never mirror, use a secure surface, show over keyguard or target display 0.
        // Additional flags are AOSP SUPPORTS_TOUCH and DESTROY_CONTENT_ON_REMOVAL.
        int flags = DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY | (1 << 6) | (1 << 8);
        video = new Video(width, height, this::allowed);
        display = shell.getSystemService(DisplayManager.class).createVirtualDisplay(
            "Wut " + UUID.randomUUID(), width, height, density, video.surface(), flags);
        Display target = display.getDisplay();
        id = target.getDisplayId();
        if (id <= 0 || (target.getFlags() & Display.FLAG_PRIVATE) == 0) throw new SecurityException();
        approvedUid = installation().applicationInfo.uid;
        try { controls = new Controls(id, width, height, approvedUid); }
        catch (ReflectiveOperationException | SecurityException unavailable) { controls = null; }
        // A task check cannot atomically bind an event to a UID. Only our
        // disposable Counter may exercise the older display-only API.
        canInput = controls != null && (controls.targeted() || verifiedCounter(expected));
        if (!pin.equals(fingerprint())) throw new SecurityException();
        // cmd supplies a real shell caller. Only the pinned launcher component
        // can be started. No receiver text or user-provided intent is executed.
        java.lang.Process launch = new ProcessBuilder("/system/bin/cmd","activity","start-activity",
            "--user",Integer.toString(userId),"--display",Integer.toString(id),
            "-a",Intent.ACTION_MAIN,"-c",Intent.CATEGORY_LAUNCHER,"-f","0x18000000",
            "-n",launcher().getComponent().flattenToString()).redirectErrorStream(true).start();
        if (!launch.waitFor(45,TimeUnit.SECONDS) || launch.exitValue()!=0)
            throw new IllegalStateException("Android refused display launch");
        send(new JSONObject().put("display", id).put("canInput", canInput)
            .put("targetedInput", controls != null && controls.targeted()).put("hardwareLimit", Video.hardwareLimit()), null);
        lastPing = SystemClock.elapsedRealtime();
    }

    private void releaseControls() {
        // Older Android can target only a display. Do not send even key-up
        // or cancel events to a different app during a transition.
        if (controls == null) return;
        if (!controls.targeted() && !ownsDisplay()) controls.forget();
        else controls.release();
    }

    private void tick() throws Exception {
        boolean current = allowed();
        long age = SystemClock.elapsedRealtime() - lastPing;
        if (!current || age > 3500) releaseControls();
        if (!current || age > 6000) video.pause(display);
        if (current != visible || age > 6000) {
            visible = current;
            send(new JSONObject().put("visible", current).put("idle",age > 6000), null);
        }
    }

    // Record only positive observations for the approved app. Shell may have
    // limited visibility. Never send process names, exception messages or traces.
    private String observedError() {
        try {
            List<ActivityManager.ProcessErrorStateInfo> errors = tasks.getProcessesInErrorState();
            if (errors != null) for (ActivityManager.ProcessErrorStateInfo error : errors) {
                if (error.uid != approvedUid || error.processName == null ||
                    !(pkg.equals(error.processName) || error.processName.startsWith(pkg + ":"))) continue;
                if (error.condition == ActivityManager.ProcessErrorStateInfo.NOT_RESPONDING) return "anr";
                if (error.condition == ActivityManager.ProcessErrorStateInfo.CRASHED) return "crash";
            }
        } catch (RuntimeException unavailable) { /* no observation */ }
        return null;
    }

    private void command(JSONObject msg) throws Exception {
        String action = msg.getString("op");
        if (action.equals("release")) releaseControls();
        else if (action.equals("pause")) { releaseControls(); video.pause(display); }
        else if (action.equals("ping")) {
            lastPing = SystemClock.elapsedRealtime();
            JSONObject health = new JSONObject().put("alive",true).put("visible", allowed());
            if (Build.VERSION.SDK_INT >= 29) health.put("thermal",power.getCurrentThermalStatus());
            if (lastPing >= nextErrorCheck) {
                nextErrorCheck = lastPing + 5000;
                health.put("observedError", observedError());
            }
            send(health,null);
        } else if (action.equals("video") && allowed()) {
            video.play(display, msg.getInt("height"), msg.getInt("fps"), msg.getBoolean("hardware"), msg.getLong("generation"));
        } else if (action.equals("event") && canInput && visible && video.active() && allowed()) {
            controls.accept(msg);
        }
    }

    private void run(String[] args) throws Exception {
        if (args.length == 2) {
            launcher();
            send(new JSONObject().put("pin",pin).put("model",Build.MODEL)
                .put("uid",installation().applicationInfo.uid)
                .put("app",installation().applicationInfo.loadLabel(profile.getPackageManager()).toString()), null);
            return;
        }
        // Local UI pins the profile serial and installation timestamp at selection.
        // It has no Counter input exception and no externally supplied commands.
        if ("owner".equals(args[2])) {
            if (users.getSerialNumberForUser(user) != Long.parseLong(args[3]) ||
                (!"slot".equals(args[4]) && installation().firstInstallTime != Long.parseLong(args[4])) ||
                installation().applicationInfo.uid != Integer.parseInt(args[8]) ||
                (userId == 0 && installation().lastUpdateTime != Long.parseLong(args[9]))) throw new SecurityException();
            args = new String[]{args[0], pkg, pin, args[5], args[6], args[7], ""};
        }
        if (!pin.equals(args[2])) throw new SecurityException("Installation changed");
        lease = new RandomAccessFile("/data/local/tmp/wut-lease-"+pin, "rw").getChannel().tryLock();
        if (lease == null) throw new IllegalStateException("Another owner session is active");
        if ("stop".equals(args[3])) {
            if (!unlocked()) throw new SecurityException();
            ActivityManager.class.getMethod("forceStopPackageAsUser", String.class, int.class)
                .invoke(tasks, pkg, userId);
            send(new JSONObject().put("stopped",true),null);
            return;
        }
        start(Integer.parseInt(args[3]),Integer.parseInt(args[4]),Integer.parseInt(args[5]),args[6]);
        Handler handler = new Handler(Looper.getMainLooper());
        handler.post(new Runnable() {
            @Override public void run() {
                try { tick(); handler.postDelayed(this, 500); }
                catch (Exception lost) { shutdown(); }
            }
        });
        new Thread(() -> {
            try (BufferedReader input = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
                String line;
                while ((line = input.readLine()) != null) {
                    if (line.length() > 2048) break;
                    JSONObject msg = new JSONObject(line);
                    handler.post(() -> {
                        try { command(msg); }
                        catch (Exception rejected) {
                            releaseControls();
                            if ("dev.wut.fixture".equals(pkg)) rejected.printStackTrace(System.err);
                        }
                    });
                }
            } catch (Exception lost) { /* The supervising broker has gone away. */ }
            handler.post(this::shutdown);
        }, "wut-control").start();
        Looper.loop();
    }

    private void shutdown() {
        try { releaseControls(); display.release(); video.close(); }
        finally { System.exit(0); }
    }

    public static void main(String[] args) {
        try {
            Looper.prepareMainLooper();
            new Bridge(args).run(args);
            System.exit(0);
        } catch (Throwable error) {
            error.printStackTrace(System.err);
            System.exit(1);
        }
    }
}
