// SPDX-License-Identifier: AGPL-3.0-only

import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View, useWindowDimensions } from "react-native";

import { usePlaybackLight } from "~/modules/customization/theme/PlaybackTheme";
import { useColor } from "~/modules/customization/theme/hooks";
import { withAlpha } from "~/utils/color";
import { preferenceStore, usePreferenceStore } from "~/stores/Preference/store";
import { VINYL_BACKGROUNDS } from "~/modules/vinyl-visuals";
import type { VinylBackground } from "~/modules/vinyl-visuals";
import type { VinylPalette } from "~/modules/vinyl-visuals/palette";
import { VinylScene } from "~/modules/vinyl-visuals/Scene.native";

import { cn } from "~/lib/style";
import { Icon } from "~/components/next/base/icon";
import type { SheetRef } from "~/components/next/base/sheet";
import {
  Sheet,
  SheetHeader,
  SheetLegendList,
} from "~/components/next/base/sheet";
import { Text } from "~/components/next/base/typography";
import * as List from "~/components/next/composed/list";
import { selectPlayerBackground } from "./background";

export function BackgroundPickerButton({ onPress }: { onPress: VoidFunction }) {
  const { t } = useTranslation();
  const mode = usePreferenceStore(selectPlayerBackground);
  return (
    <List.Item
      icon="mist"
      label={t("feat.nowPlayingDesign.extra.vinylBackground")}
      supporting={VINYL_BACKGROUNDS.find(({ id }) => id === mode)?.label}
      onPress={onPress}
    />
  );
}

export function BackgroundPickerSheet({ ref }: { ref: SheetRef }) {
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const selected = usePreferenceStore(selectPlayerBackground);
  const { palette } = usePlaybackLight();
  const rippleColor = useColor(undefined, "primary");
  const title = t("feat.nowPlayingDesign.extra.vinylBackground");
  const columns = Math.max(
    1,
    Math.min(4, Math.floor((width + 10) / (145 * fontScale + 10))),
  );
  const cardWidth = Math.floor((width - 10 * (columns - 1)) / columns);

  return (
    <Sheet
      ref={ref}
      snapTop
      header={
        <SheetHeader>
          <Text accessibilityRole="header" accent size="2xl" className="mb-3">
            {title}
          </Text>
        </SheetHeader>
      }
    >
      <SheetLegendList
        accessibilityRole="radiogroup"
        accessibilityLabel={title}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        numColumns={columns}
        estimatedItemSize={Math.min(cardWidth / 1.9, 110) + 48}
        columnWrapperStyle={{ gap: 10 }}
        data={cardWidth > 0 ? VINYL_BACKGROUNDS : []}
        keyExtractor={({ id }) => id}
        extraData={[selected, palette, cardWidth]}
        renderItem={({ item: { id, label } }) => (
          <Pressable
            accessibilityLabel={label}
            accessibilityRole="radio"
            accessibilityState={{ checked: id === selected }}
            onPress={() => {
              preferenceStore.setState({ vinylBackground: id });
              void ref.current?.dismiss();
            }}
            android_ripple={{
              color: withAlpha(rippleColor, 0.14),
              foreground: true,
            }}
            style={{ width: cardWidth }}
            className={cn(
              "overflow-hidden rounded-2xl border-2 bg-surfaceContainerLowest",
              id === selected ? "border-primary" : "border-transparent",
            )}
          >
            <Preview
              mode={id}
              palette={palette}
              width={Math.max(1, cardWidth - 4)}
            />
            <View className="min-h-11 flex-row items-center justify-between gap-1 px-2.5 py-2">
              <Text bold={selected === id} size="sm" className="flex-1">
                {label}
              </Text>
              {selected === id && (
                <Icon name="check" color="primary" size={18} />
              )}
            </View>
          </Pressable>
        )}
      />
    </Sheet>
  );
}

const Preview = memo(function Preview({
  mode,
  palette,
  width,
}: {
  mode: VinylBackground;
  palette?: VinylPalette;
  width: number;
}) {
  const height = Math.round(Math.min(width / 1.9, 110));
  return (
    <View
      pointerEvents="none"
      aria-hidden
      importantForAccessibility="no-hide-descendants"
    >
      <VinylScene
        mode={mode}
        palette={palette}
        width={width}
        height={height}
        cx={width / 2}
        cy={height / 2}
        radius={height * 0.3}
        preview
      />
    </View>
  );
});
