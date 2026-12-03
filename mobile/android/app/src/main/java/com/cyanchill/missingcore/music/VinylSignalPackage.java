// SPDX-License-Identifier: AGPL-3.0-only
package com.cyanchill.missingcore.music;

import com.facebook.react.BaseReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;
import com.facebook.react.uimanager.ViewManager;
import java.util.Collections;
import java.util.List;
import java.util.HashMap;
import java.util.Map;

public final class VinylSignalPackage extends BaseReactPackage {
    @Override public List<ViewManager> createViewManagers(ReactApplicationContext context) {
        return Collections.singletonList(new SpotifyEmbedManager());
    }

    @Override public NativeModule getModule(String name, ReactApplicationContext context) {
        if (SpotifyAuthModule.NAME.equals(name)) return new SpotifyAuthModule(context);
        return VinylSignalModule.NAME.equals(name) ? new VinylSignalModule(context) : null;
    }

    @Override public ReactModuleInfoProvider getReactModuleInfoProvider() {
        return () -> {
            Map<String, ReactModuleInfo> modules = new HashMap<>();
            modules.put(VinylSignalModule.NAME, info(VinylSignalModule.NAME, VinylSignalModule.class));
            modules.put(SpotifyAuthModule.NAME, info(SpotifyAuthModule.NAME, SpotifyAuthModule.class));
            return modules;
        };
    }

    private static ReactModuleInfo info(String name, Class<?> module) {
        return new ReactModuleInfo(name, module.getName(), false, false, false, false);
    }
}
