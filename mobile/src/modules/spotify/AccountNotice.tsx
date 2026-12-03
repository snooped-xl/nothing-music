// SPDX-License-Identifier: AGPL-3.0-only
import { Modal, ScrollView, View } from "react-native";
import Storage from "expo-sqlite/kv-store";
import { Button } from "~/components/next/base/button";
import { Text } from "~/components/next/base/typography";
import {
  SPOTIFY_ACCEPT,
  SPOTIFY_AGREEMENT_KEY,
  SPOTIFY_NOTICE_TITLE,
  spotifyAccountNotice,
} from "./account-notice";

export function acceptedAccountTerms(client: string) {
  try {
    return Storage.getItemSync(SPOTIFY_AGREEMENT_KEY) === client;
  } catch {
    return false;
  }
}
export function rememberAccountTerms(client: string) {
  try {
    Storage.setItemSync(SPOTIFY_AGREEMENT_KEY, client);
  } catch {
    /* This sign-in may continue after explicit acceptance; ask again next time. */
  }
}
export function forgetAccountTerms() {
  try {
    Storage.removeItemSync(SPOTIFY_AGREEMENT_KEY);
  } catch {}
}
export function AccountNotice({
  close,
  accept,
}: {
  close: () => void;
  accept?: () => void;
}) {
  return (
    <Modal transparent visible onRequestClose={close} animationType="slide">
      <View
        className="flex-1 justify-end bg-black/60 pt-safe-offset-4"
        accessibilityViewIsModal
      >
        <View className="max-h-full shrink gap-4 rounded-t-3xl bg-surfaceContainer px-5 pt-5 pb-safe-offset-4">
          <Text accessibilityRole="header" bold size="lg">
            {SPOTIFY_NOTICE_TITLE}
          </Text>
          <ScrollView
            className="shrink grow-0"
            contentContainerClassName="gap-4"
          >
            {spotifyAccountNotice("android").map((part) => (
              <View key={part.title} className="gap-1">
                <Text bold accessibilityRole="header" size="sm">
                  {part.title}
                </Text>
                <Text size="sm">{part.body}</Text>
              </View>
            ))}
          </ScrollView>
          <View className="flex-row flex-wrap justify-end gap-2">
            <Button accessibilityRole="button" onPress={close}>
              <Text>{accept ? "Cancel" : "Close"}</Text>
            </Button>
            {accept && (
              <Button
                accessibilityRole="button"
                intent="primary"
                onPress={accept}
              >
                <Text intent="primary" bold>
                  {SPOTIFY_ACCEPT}
                </Text>
              </Button>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}
