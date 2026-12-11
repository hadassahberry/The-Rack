package com.therack;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

// Links to other websites open in WebPageActivity instead of a browser (some phones have none). The app's own pages,
// and non-web links such as mailto:, are left to Capacitor.
@CapacitorPlugin(name = "InAppLinks")
public class InAppLinksPlugin extends Plugin {
    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        String scheme = url.getScheme();
        boolean web = "http".equals(scheme) || "https".equals(scheme);
        if (!web || bridge.getHost().equals(url.getHost())) return null;
        getContext().startActivity(new Intent(getActivity(), WebPageActivity.class).setData(url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        return true;
    }
}
