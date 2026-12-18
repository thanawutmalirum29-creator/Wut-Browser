package dev.wut.browser.games;

import android.os.ParcelFileDescriptor;

// Shizuku user service. No arbitrary command, APK path, intent or URL arguments.
interface IGameShell {
    void destroy() = 16777114;
    ParcelFileDescriptor screen(String pkg, long serial, int uid, long installed, long updated, int height, boolean stop, String slot) = 1;
    int createProfile(String pkg, long updated, String kind, String slot) = 2;
    long slotSerial(int user, String slot) = 3;
}
