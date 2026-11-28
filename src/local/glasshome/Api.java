package local.glasshome;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;

/**
 * Android version differences. Glass Home runs on Fire OS 7 (Android 9) and on the older Fire TV
 * Stick's Fire OS 5 (Android 5.1, API 22), where permissions are granted at install, there are no
 * notification channels, and accessibility services cannot tap.
 */
final class Api {
    private Api() {
    }

    static boolean at(int sdk) {
        return Build.VERSION.SDK_INT >= sdk;
    }

    /** Android 5 grants permissions at install time, so they are always held there. */
    static boolean has(Context c, String permission) {
        return !at(23) || c.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    @SuppressWarnings("deprecation")
    static long version(PackageInfo p) {
        return at(28) ? p.getLongVersionCode() : p.versionCode;
    }
}
