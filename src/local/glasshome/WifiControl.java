package local.glasshome;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiConfiguration;
import android.net.wifi.WifiEnterpriseConfig;
import android.net.wifi.WifiManager;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The TV's Wi-Fi from the phone, for when there is no remote: see what it is on, list the networks
 * it can see, join one (home, college, a username-and-password network) or just remember one (the
 * phone's hotspot, so the stick joins it by itself anywhere). Android 9 (Glass Home targets it) still
 * lets apps add networks. Passwords are never logged or stored by Glass Home; Android keeps them
 * like any saved Wi-Fi.
 */
@SuppressWarnings("deprecation") // WifiConfiguration and NetworkInfo: the only way on Android 9
final class WifiControl {
    private static final String TAG = "GlassHome";

    private WifiControl() {
    }

    /** {"connected":true,"ssid":"Home","ip":"192.168.1.5","hotspot":"Pixel"} */
    static String status(Context c) {
        JSONObject o = new JSONObject();
        try {
            ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
            NetworkInfo ni = cm == null ? null : cm.getActiveNetworkInfo();
            boolean on = ni != null && ni.isConnected();
            String ssid = "";
            if (on && ni.getType() == ConnectivityManager.TYPE_WIFI) ssid = unquote(ni.getExtraInfo());
            if (ssid.isEmpty() || "<unknown ssid>".equals(ssid)) {
                WifiManager wm = wifi(c);
                if (wm != null && wm.getConnectionInfo() != null) ssid = unquote(wm.getConnectionInfo().getSSID());
            }
            if ("<unknown ssid>".equals(ssid)) ssid = "";
            o.put("connected", on).put("ssid", ssid).put("ip", on ? PhoneService.lanAddress() : "")
                    .put("hotspot", Prefs.get(c).get("hotspot.ssid", ""));
        } catch (JSONException | RuntimeException e) {
            Log.w(TAG, "wifi status: " + e);
        }
        return o.toString();
    }

    /**
     * Networks the TV can see, strongest first: [{"ssid","security":"open|psk|eap","level"}]. Android
     * only shares these with apps that have the location permission; without it the list is empty
     * and the phone page asks for the name instead.
     */
    static String scan(Context c) {
        JSONArray out = new JSONArray();
        WifiManager wm = wifi(c);
        if (wm == null) return out.toString();
        try {
            wm.startScan(); // results from the last scan come back at once; a fresh one lands a few seconds later
            Map<String, ScanResult> best = new HashMap<>();
            for (ScanResult r : wm.getScanResults()) {
                if (r.SSID == null || r.SSID.isEmpty()) continue;
                ScanResult b = best.get(r.SSID);
                if (b == null || r.level > b.level) best.put(r.SSID, r);
            }
            List<ScanResult> list = new ArrayList<>(best.values());
            java.util.Collections.sort(list, (x, y) -> y.level - x.level);
            for (ScanResult r : list.subList(0, Math.min(25, list.size()))) {
                out.put(new JSONObject().put("ssid", r.SSID).put("security", security(r.capabilities))
                        .put("level", WifiManager.calculateSignalLevel(r.level, 5)));
            }
        } catch (JSONException | RuntimeException e) {
            Log.w(TAG, "wifi scan: " + e);
        }
        return out.toString();
    }

    /**
     * Saves a network and, when join is true, switches to it now (the phone page loses the TV if it
     * was talking over the old network). identity: the username for college or office networks.
     */
    static boolean add(Context c, String ssid, String password, String identity, boolean join) {
        WifiManager wm = wifi(c);
        if (wm == null || ssid == null || ssid.isEmpty() || ssid.length() > 32) return false;
        String pass = password == null ? "" : password;
        String user = identity == null ? "" : identity.trim();
        if (!wm.isWifiEnabled()) wm.setWifiEnabled(true);
        WifiConfiguration w = new WifiConfiguration();
        w.SSID = quote(ssid);
        w.hiddenSSID = true; // also finds networks that do not announce their name
        if (!user.isEmpty()) { // college or office: username and password (PEAP / MSCHAPv2, the usual kind)
            w.allowedKeyManagement.set(WifiConfiguration.KeyMgmt.WPA_EAP);
            w.allowedKeyManagement.set(WifiConfiguration.KeyMgmt.IEEE8021X);
            WifiEnterpriseConfig e = new WifiEnterpriseConfig();
            e.setEapMethod(WifiEnterpriseConfig.Eap.PEAP);
            e.setPhase2Method(WifiEnterpriseConfig.Phase2.MSCHAPV2);
            e.setIdentity(user);
            e.setPassword(pass);
            w.enterpriseConfig = e;
        } else if (pass.isEmpty()) {
            w.allowedKeyManagement.set(WifiConfiguration.KeyMgmt.NONE);
        } else {
            if (pass.length() < 8 || pass.length() > 63) return false; // WPA passwords are 8 to 63 characters
            w.allowedKeyManagement.set(WifiConfiguration.KeyMgmt.WPA_PSK);
            w.preSharedKey = quote(pass);
        }
        // replace an older copy of the same network (its password may have changed)
        try {
            List<WifiConfiguration> saved = wm.getConfiguredNetworks();
            if (saved != null) for (WifiConfiguration s : saved) if (w.SSID.equals(s.SSID)) wm.removeNetwork(s.networkId);
        } catch (RuntimeException ignored) {
            // cannot list saved networks: adding still works
        }
        int id = wm.addNetwork(w);
        if (id < 0) {
            Log.w(TAG, "wifi: Android refused the network " + ssid);
            return false;
        }
        boolean ok = wm.enableNetwork(id, join); // join: switch now; otherwise only remembered (joins when in range)
        wm.saveConfiguration();
        if (join) wm.reconnect();
        Log.i(TAG, "wifi: " + (join ? "joining " : "remembered ") + ssid + (ok ? "" : " (not enabled)"));
        return ok;
    }

    private static WifiManager wifi(Context c) {
        return (WifiManager) c.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    }

    private static String security(String caps) {
        String s = caps == null ? "" : caps;
        if (s.contains("EAP")) return "eap";
        if (s.contains("PSK") || s.contains("WEP") || s.contains("SAE")) return "psk";
        return "open";
    }

    private static String quote(String s) {
        return "\"" + s.replace("\"", "") + "\"";
    }

    private static String unquote(String s) {
        if (s == null) return "";
        return s.length() >= 2 && s.startsWith("\"") && s.endsWith("\"") ? s.substring(1, s.length() - 1) : s;
    }
}
