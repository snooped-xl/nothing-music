// SPDX-License-Identifier: AGPL-3.0-only
import { useFocusEffect } from "@react-navigation/native";
import {
  QueryClient,
  QueryClientProvider,
  useInfiniteQuery,
  useQuery,
} from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, FlatList, Keyboard, View } from "react-native";
import { Button } from "~/components/next/base/button";
import { Icon } from "~/components/next/base/icon";
import { IconButton } from "~/components/next/base/button-icon";
import { TextInput } from "~/components/next/base/input";
import { Ripple } from "~/components/next/base/ripple";
import { Text } from "~/components/next/base/typography";
import { RootToolbar } from "~/navigation/components/BottomActions/RootToolbar";
import { useBottomActionsOffset } from "~/navigation/components/BottomActions/useBottomActions";
import {
  acceptedAccountTerms,
  AccountNotice,
  forgetAccountTerms,
  rememberAccountTerms,
} from "./AccountNotice";
import { GuestPlayer } from "./GuestPlayer";
import { spotifyNativeAuth } from "./nativeAuth";
import {
  cancelSpotifyLogin,
  connectSpotify,
  disconnectSpotify,
  errorText,
  restoreSpotifySession,
  spotifyApi,
  useSpotifySession,
} from "./session";
import type { SpotifyTrack } from "./api";
import {
  loadSpotifyPage,
  sectionTitle,
  type LibraryRow,
  type Section,
} from "./library";
import { Cover, SpotifyPlayer } from "./SpotifyPlayer";
import { TrackOptions } from "./TrackOptions";
import { useSpotifyController } from "./useController";

export default function SpotifyView() {
  const state = useSpotifySession();
  useEffect(() => {
    void restoreSpotifySession();
  }, []);
  return (
    <>
      <RootToolbar spotify />
      {state.status === "ready" ? (
        <Account key={state.generation} />
      ) : (
        <SignIn />
      )}
    </>
  );
}

function SignIn() {
  const state = useSpotifySession();
  const [id, setId] = useState(state.clientId);
  const [review, setReview] = useState(false);
  const [editing, setEditing] = useState(false);
  const [redirect, setRedirect] = useState("");
  const [error, setError] = useState("");
  const bottom = useBottomActionsOffset();
  useEffect(() => {
    if (editing)
      void spotifyNativeAuth
        .redirectUri()
        .then(setRedirect)
        .catch((e) => setError(errorText(e)));
  }, [editing]);
  const clientId = editing ? id.trim() : state.clientId;
  function signIn() {
    setError("");
    void connectSpotify(clientId).catch((e) => setError(errorText(e)));
  }
  return (
    <FlatList
      data={[]}
      renderItem={() => null}
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-4 px-4 pt-safe-offset-12"
      contentContainerStyle={{ paddingBottom: bottom }}
      ListHeaderComponent={
        <View className="gap-5">
          <Text accent accessibilityRole="header">
            Spotify
          </Text>
          <GuestPlayer />
          {review && (
            <AccountNotice
              close={() => setReview(false)}
              accept={() => {
                rememberAccountTerms(clientId);
                setReview(false);
                signIn();
              }}
            />
          )}
          <View className="gap-3 rounded-xl bg-surfaceContainer p-4">
            <Text bold accessibilityRole="header">
              Your Spotify library
            </Text>
            {state.clientId || editing ? (
              <Text size="sm">
                Sign in to search the catalogue, open your playlists and control
                playback on your phone or a Connect device.
              </Text>
            ) : (
              <Text muted size="sm">
                Account sign-in is unavailable in this build. The public player
                above works without an account connection.
              </Text>
            )}
            {editing && (
              <View className="gap-2">
                <Text size="sm">
                  For developers using their own Spotify app, register this
                  redirect URI with Web API and Android SDK enabled.
                </Text>
                {redirect ? (
                  <Text selectable size="sm">
                    {redirect}
                  </Text>
                ) : null}
                <TextInput.Pill
                  accessibilityLabel="Spotify Client ID"
                  placeholder="Spotify app Client ID"
                  value={id}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={setId}
                />
              </View>
            )}
            {state.status === "connecting" ? (
              <Button
                onPress={() =>
                  void cancelSpotifyLogin().catch((e) => setError(errorText(e)))
                }
              >
                <Text>Cancel sign-in</Text>
              </Button>
            ) : clientId || editing ? (
              <Button
                disabled={
                  state.status === "loading" ||
                  !/^[a-f0-9]{32}$/i.test(clientId)
                }
                intent="primary"
                onPress={() => {
                  if (acceptedAccountTerms(clientId)) signIn();
                  else setReview(true);
                }}
              >
                <Text intent="primary" bold>
                  {state.status === "loading"
                    ? "Loading account…"
                    : "Sign in to Spotify"}
                </Text>
              </Button>
            ) : null}
            {state.status === "setup" && (
              <Button
                onPress={() => {
                  if (!editing) setId(state.clientId);
                  setEditing(!editing);
                }}
                className="self-start px-3 py-2"
              >
                <Text muted size="sm">
                  {editing ? "Close developer setup" : "Developer setup"}
                </Text>
              </Button>
            )}
            {state.error || error ? (
              <Text accessibilityLiveRegion="polite">
                {state.error || error}
              </Text>
            ) : null}
          </View>
        </View>
      }
    />
  );
}

function Account() {
  const [cache] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, staleTime: 45000 },
          mutations: { retry: false },
        },
      }),
  );
  useEffect(() => () => cache.clear(), [cache]);
  return (
    <QueryClientProvider client={cache}>
      <Library />
    </QueryClientProvider>
  );
}

const tabs: Section[] = [
  { kind: "home" },
  { kind: "playlists" },
  { kind: "liked" },
];
function Library() {
  const [history, setHistory] = useState<Section[]>([{ kind: "home" }]);
  const section = history[history.length - 1]!;
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<SpotifyTrack | null>(null);
  const [accountMenu, setAccountMenu] = useState(false);
  const [review, setReview] = useState(false);
  const bottom = useBottomActionsOffset();
  const list = useRef<FlatList<LibraryRow>>(null);
  const controller = useSpotifyController();
  const profile = useQuery({
    queryKey: ["profile"],
    queryFn: () => spotifyApi("me", undefined),
  });
  const browse = section.kind !== "playlist" || section.item.canBrowse;
  const results = useInfiniteQuery({
    queryKey: ["library", section],
    queryFn: ({ pageParam }) => loadSpotifyPage(spotifyApi, section, pageParam),
    enabled: browse,
    initialPageParam: 0,
    getNextPageParam: (p) => p.nextOffset,
  });
  const rows = results.data?.pages.flatMap((p) => p.items) ?? [];
  const go = (page: Section, base = false) => {
    setHistory((old) => (base ? [page] : [...old, page]));
    setAccountMenu(false);
  };
  const back = useCallback(() => {
    if (history.length <= 1) return false;
    setHistory((old) => old.slice(0, -1));
    return true;
  }, [history.length]);
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", back);
      return () => sub.remove();
    }, [back]),
  );
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [section]);
  useEffect(() => {
    if (controller.scrollToDevices || controller.error)
      list.current?.scrollToOffset({ offset: 0, animated: true });
  }, [controller.scrollToDevices, controller.error]);
  const search = () => {
    const query = input.trim();
    if (!query) return;
    Keyboard.dismiss();
    go({ kind: "search", query, filter: "tracks" }, true);
  };
  const row = (item: LibraryRow) => {
    if (item.kind === "heading")
      return (
        <Text bold accessibilityRole="header" className="pt-4 pb-2">
          {item.title}
        </Text>
      );
    const data = item.item;
    const supporting =
      item.kind === "track"
        ? item.item.artist
        : item.kind === "playlist"
          ? item.item.owner
          : item.kind === "album"
            ? item.item.artist
            : "Artist";
    const open = () => {
      if (item.kind === "track")
        controller.play(
          item.item,
          section.kind === "album"
            ? { albumId: section.item.id }
            : section.kind === "playlist"
              ? { playlistId: section.item.id }
              : undefined,
        );
      else if (item.kind === "album") go({ kind: "album", item: item.item });
      else if (item.kind === "artist") go({ kind: "artist", item: item.item });
      else go({ kind: "playlist", item: item.item });
    };
    return (
      <View className="flex-row items-center gap-1">
        <Ripple
          accessibilityLabel={data.title + " · " + supporting}
          onPress={open}
          className="min-w-0 flex-1 flex-row items-center gap-3 rounded-lg py-1.5"
        >
          <Cover uri={data.cover} />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text numberOfLines={2} bold size="sm">
              {data.title}
            </Text>
            <Text muted numberOfLines={1}>
              {supporting}
            </Text>
          </View>
        </Ripple>
        {item.kind === "track" && (
          <IconButton
            accessibilityLabel={"Options for " + data.title}
            icon="more-horiz"
            onPress={() => setOptions(item.item)}
          />
        )}
      </View>
    );
  };
  const searchTypes = ["tracks", "albums", "artists", "playlists"] as const;
  return (
    <>
      <FlatList
        ref={list}
        data={rows}
        keyExtractor={(r, i) =>
          r.kind === "heading" ? r.title : r.kind + r.item.id + i
        }
        renderItem={({ item }) => row(item)}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="px-4 pt-safe-offset-12"
        contentContainerStyle={{ paddingBottom: bottom }}
        ListHeaderComponent={
          <View className="gap-3 pb-1">
            <View className="flex-row items-center justify-between">
              <Text accent accessibilityRole="header">
                Spotify
              </Text>
              <Button
                onPress={() => setAccountMenu(!accountMenu)}
                className="shrink rounded-full px-3 py-2"
              >
                <Icon name="artist" size={16} />
                <Text numberOfLines={1} size="sm">
                  {profile.data?.name || "Account"}
                </Text>
              </Button>
            </View>
            {review && <AccountNotice close={() => setReview(false)} />}
            {accountMenu && (
              <View className="gap-2">
                <Button
                  accessibilityRole="button"
                  onPress={() => setReview(true)}
                >
                  <Text>Spotify account terms and privacy</Text>
                </Button>
                <Button
                  onPress={() => {
                    forgetAccountTerms();
                    void disconnectSpotify();
                  }}
                >
                  <Text>Disconnect Spotify</Text>
                </Button>
              </View>
            )}
            <TextInput.Pill
              value={input}
              onChangeText={setInput}
              placeholder="Search Spotify"
              accessibilityLabel="Search Spotify"
              leadingIcon="search"
              returnKeyType="search"
              onSubmitEditing={search}
              TrailingActions={
                <IconButton
                  icon="east"
                  accessibilityLabel="Search Spotify catalogue"
                  disabled={!input.trim()}
                  onPress={search}
                />
              }
            />
            <View className="flex-row flex-wrap gap-1">
              {tabs.map((t) => (
                <Button
                  key={t.kind}
                  onPress={() => go(t, true)}
                  intent={t.kind === section.kind ? "primary" : "muted"}
                  className="min-h-9 rounded-full px-3 py-1"
                >
                  <Text
                    size="sm"
                    intent={t.kind === section.kind ? "primary" : "unset"}
                  >
                    {sectionTitle(t)}
                  </Text>
                </Button>
              ))}
            </View>
            <SpotifyPlayer {...controller} onTrack={controller.play} />
            {controller.error ? (
              <Text accessibilityLiveRegion="polite">{controller.error}</Text>
            ) : null}
            {profile.error && accountMenu ? (
              <Text>{errorText(profile.error)}</Text>
            ) : null}
            {section.kind !== "home" && (
              <View className="flex-row items-center gap-2">
                {history.length > 1 && (
                  <IconButton
                    accessibilityLabel="Back in Spotify"
                    icon="arrow-back"
                    onPress={back}
                  />
                )}
                {"item" in section && (
                  <Cover uri={section.item.cover} size={60} />
                )}
                <Text bold size="lg" className="flex-1">
                  {sectionTitle(section)}
                </Text>
                {(section.kind === "playlist" || section.kind === "album") && (
                  <IconButton
                    accessibilityLabel={"Play " + section.item.title}
                    icon="play-arrow-filled"
                    onPress={() => controller.play(section.item)}
                  />
                )}
              </View>
            )}
            {section.kind === "search" && (
              <View className="flex-row flex-wrap gap-1">
                {searchTypes.map((filter) => (
                  <Button
                    key={filter}
                    className="min-h-8 rounded-full px-3 py-1"
                    intent={section.filter === filter ? "secondary" : "muted"}
                    onPress={() =>
                      setHistory((h) => [
                        ...h.slice(0, -1),
                        { ...section, filter },
                      ])
                    }
                  >
                    <Text
                      size="sm"
                      className="capitalize"
                      intent={section.filter === filter ? "secondary" : "unset"}
                    >
                      {filter}
                    </Text>
                  </Button>
                ))}
              </View>
            )}
          </View>
        }
        ListFooterComponent={
          <View className="gap-2 pt-3">
            {!browse ? (
              <Text muted size="sm">
                Spotify allows browsing playlist contents for your own and
                collaborative playlists. You can still play this playlist.
              </Text>
            ) : results.error ? (
              <>
                <Text accessibilityLiveRegion="polite">
                  {errorText(results.error)}
                </Text>
                <Button onPress={() => void results.refetch()}>
                  <Text>Retry</Text>
                </Button>
              </>
            ) : results.isPending ? (
              <Text muted>Loading…</Text>
            ) : !rows.length ? (
              <Text muted size="sm">
                {section.kind === "search"
                  ? "No results."
                  : "Nothing here yet."}
              </Text>
            ) : null}
            {results.data?.pages.some((p) => p.partial) && (
              <Button onPress={() => void results.refetch()}>
                <Text>Retry unavailable sections</Text>
              </Button>
            )}
            {results.hasNextPage && (
              <Button
                disabled={results.isFetchingNextPage}
                onPress={() => void results.fetchNextPage()}
              >
                <Text>Load more</Text>
              </Button>
            )}
          </View>
        }
      />
      {options && (
        <TrackOptions
          key={options.id}
          track={options}
          deviceId={controller.deviceId}
          userId={profile.data?.id}
          close={() => setOptions(null)}
        />
      )}
    </>
  );
}
