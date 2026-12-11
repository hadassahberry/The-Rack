package com.therack;

import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.MessageDigest;

/**
 * Tells the web code which key this installed copy was signed with (SHA-1, as the Firebase console shows it). Google
 * sign-in only works if that fingerprint is registered there, and Google Play re-signs apps with its own key, so it is
 * shown when Google sign-in fails. A certificate fingerprint is public information.
 */
@CapacitorPlugin(name = "AppSignature")
public class AppSignaturePlugin extends Plugin {

    @PluginMethod
    @SuppressWarnings("deprecation")
    public void get(PluginCall call) {
        try {
            PackageManager packages = getContext().getPackageManager();
            String name = getContext().getPackageName();
            Signature[] signatures = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? packages.getPackageInfo(name, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo.getApkContentsSigners()
                : packages.getPackageInfo(name, PackageManager.GET_SIGNATURES).signatures;
            StringBuilder hex = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-1").digest(signatures[0].toByteArray())) {
                if (hex.length() > 0) hex.append(':');
                hex.append(String.format("%02X", b & 0xff));
            }
            JSObject result = new JSObject();
            result.put("sha1", hex.toString());
            call.resolve(result);
        } catch (Exception exception) {
            call.reject(exception.getMessage());
        }
    }
}
