// SPDX-License-Identifier: AGPL-3.0-only
import {
  priorityWeight,
  shuffleWeighted,
  artistKey,
} from "../../mobile/src/modules/library-sync/model";
import { AudioEffects, defaultEffects, type Effects } from "./effects";
import { save, stored, type Track, type View } from "./types";
type Entry = { key: string; id: string };
type QueueState = {
  entries: Entry[];
  current: string;
  order: string[];
  nextKeys: string[];
  shuffle: boolean;
  repeat: "off" | "all" | "one";
  position: number;
  from: string;
};
const empty: QueueState = {
  entries: [],
  current: "",
  order: [],
  nextKeys: [],
  shuffle: false,
  repeat: "off",
  position: 0,
  from: "Library",
};
function restoreQueue(): QueueState {
  const queue = { ...empty, ...stored<QueueState>("queue", empty) };
  const retired = queue.entries.filter((entry) => /^yt-[\w-]{11}$/.test(entry.id));
  if (!retired.length && queue.from !== "YouTube Music") return queue;
  const removed = new Set(retired.map((entry) => entry.key));
  const index = queue.entries.findIndex((entry) => entry.key === queue.current);
  const next = queue.entries.slice(index + 1).find((entry) => !removed.has(entry.key));
  queue.entries = queue.entries.filter((entry) => !removed.has(entry.key));
  queue.order = queue.order.filter((key) => !removed.has(key));
  queue.nextKeys = queue.nextKeys.filter((key) => !removed.has(key));
  if (removed.has(queue.current)) {
    queue.current = next?.key ?? queue.entries.at(-1)?.key ?? "";
    queue.position = 0;
  }
  if (queue.from === "YouTube Music") queue.from = "Library";
  save("queue", queue);
  return queue;
}
export const newEntry = (id: string): Entry => ({
  id,
  key: crypto.randomUUID(),
});
export class Player {
  audio = new Audio();
  effects = { ...defaultEffects, ...stored<Partial<Effects>>("effects", {}) };
  private graph = new AudioEffects(this.audio);
  queue = restoreQueue();
  restoreVolume = stored("restoreVolume", true);
  volume = this.restoreVolume ? stored("volume", 1) : 1;
  priority = stored(
    "priorityShuffle",
    !location.search.includes("priority=off"),
  );
  smooth = stored("smooth", true);
  private prepared?: { key: string; hash: string; audio: HTMLAudioElement };
  aware = stored("aware", true);
  keepRepeat = stored("keepRepeat", false);
  reshuffle = stored("reshuffle", false);
  finishTrack = stored("finishTrack", false);
  private initial = true;
  delay = stored("playbackDelay", 0);
  restore = stored("restore", true);
  private waiting?: ReturnType<typeof setTimeout>;
  private sleepTimeout?: ReturnType<typeof setTimeout>;
  sleep = stored<number | "track" | null>("sleep", null);
  tracks = new Map<string, Track>();
  artists = new Set<string>();
  private failed = new Set<string>();
  recent = stored<{ id: string; at: number; seconds: number }[]>(
    "listening",
    [],
  );
  private session?: { id: string; at: number; seconds: number };
  private lastTick = 0;
  private lastSave = 0;
  private loaded = "";
  private requested = false;
  private listeners = new Set<() => void>();
  private revision = 0;
  message = "";
  time = 0;
  duration = 0;
  playing = false;
  private carryTheme = false;
  get themePlaying() {
    if (!this.track || !this.requested || this.audio.error) return false;
    if (!this.audio.ended) return this.carryTheme || this.playing;
    return !this.delay && this.sleep !== "track" &&
      (this.queue.repeat !== "off" || this.index < this.queue.entries.length - 1);
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.revision;
  emit = () => {
    this.revision++;
    this.listeners.forEach((fn) => fn());
  };
  get index() {
    return this.queue.entries.findIndex((e) => e.key === this.queue.current);
  }
  get track() {
    const id = this.queue.entries[this.index]?.id;
    return id ? this.tracks.get(id) : undefined;
  }
  constructor() {
    this.audio.preload = "metadata";
    this.bindAudio();
    if (typeof this.sleep === "number")
      this.setSleep(this.sleep > Date.now() ? this.sleep : null);
    window.addEventListener("beforeunload", () => this.persist());
    if ("mediaSession" in navigator) {
      const actions: Partial<
        Record<MediaSessionAction, MediaSessionActionHandler>
      > = {
        play: () => this.play(),
        pause: () => this.pause(),
        nexttrack: () => this.next(1),
        previoustrack: () => this.next(-1),
        seekto: (d) => this.seek(d.seekTime ?? 0),
        seekforward: (d) => this.seek(this.time + (d.seekOffset ?? 10)),
        seekbackward: (d) => this.seek(this.time - (d.seekOffset ?? 10)),
        stop: () => {
          this.pause();
          this.seek(0);
        },
      };
      for (const [action, fn] of Object.entries(actions))
        try {
          navigator.mediaSession.setActionHandler(
            action as MediaSessionAction,
            fn!,
          );
        } catch {}
    }
  }
  private discardPrepared() {
    if (!this.prepared) return;
    this.prepared.audio.removeAttribute("src");
    this.prepared.audio.load();
    this.prepared = undefined;
  }
  private prepareNext() {
    const upcoming =
      this.queue.entries[this.index + 1] ??
      (this.queue.repeat === "all" ? this.queue.entries[0] : undefined);
    const t = upcoming && this.tracks.get(upcoming.id);
    if (
      !this.smooth ||
      !t ||
      !upcoming ||
      this.delay ||
      this.sleep === "track" ||
      this.queue.repeat === "one"
    ) {
      this.discardPrepared();
      return;
    }
    if (this.prepared?.key === upcoming.key && this.prepared.hash === t.hash)
      return;
    this.discardPrepared();
    const audio = new Audio();
    audio.preload = "auto";
    audio.src = location.origin + "/audio/" + t.hash;
    this.prepared = { key: upcoming.key, hash: t.hash, audio };
    audio.load();
  }
  private bindAudio() {
    this.audio.volume = Math.min(1, Math.max(0, this.volume));
    this.audio.onloadedmetadata = () => {
      this.duration = Number.isFinite(this.audio.duration)
        ? this.audio.duration
        : this.track?.duration ?? 0;
      if (this.queue.position > 0 && this.duration)
        this.audio.currentTime = Math.min(this.queue.position, this.duration);
      this.audio.playbackRate = this.effects.speed;
      this.emit();
    };
    this.audio.onplay = () => {
      this.carryTheme = false;
      this.playing = true;
      this.graph.wake();
      this.lastTick = performance.now();
      this.media();
      this.emit();
    };
    this.audio.onpause = () => {
      this.playing = false;
      this.persist();
      this.media();
      this.emit();
    };
    this.audio.ontimeupdate = () => {
      this.time = this.audio.currentTime;
      if (this.playing && this.duration > 0 && this.duration - this.time < 6)
        this.prepareNext();
      const now = performance.now();
      if (!this.audio.paused && this.session)
        this.session.seconds += Math.min(
          1,
          Math.max(0, (now - this.lastTick) / 1000),
        );
      this.lastTick = now;
      if (now - this.lastSave > 4000) {
        this.persist();
        this.lastSave = now;
      }
      this.emit();
    };
    this.audio.onended = () => {
      // Browsers emit pause before ended. Carry continuous playback across automatic advances, too.
      this.carryTheme = this.themePlaying;
      if (this.sleep === "track") {
        this.setSleep(null);
        this.pause();
        return;
      }
      if (this.queue.repeat === "one") {
        this.seek(0);
        void this.play();
        return;
      }
      if (this.delay > 0) {
        this.waiting = setTimeout(() => this.next(1, true), this.delay * 1000);
      } else this.next(1, true);
    };
    this.audio.onerror = () => {
      if (!this.loaded || !this.audio.error || !this.track) return;
      this.carryTheme = false;
      this.message = "Couldn’t play " + this.track.title + ".";
      this.failed.add(this.track.id);
      if (this.requested) this.next(1, true, true);
      else this.emit();
    };
  }
  persist() {
    if (this.loaded && this.audio.readyState >= 1)
      this.queue.position = this.audio.currentTime;
    save("queue", this.queue);
    save("listening", this.recent);
  }
  private changed() {
    this.persist();
    this.emit();
  }
  private media() {
    if (!("mediaSession" in navigator)) return;
    const t = this.track;
    navigator.mediaSession.playbackState = this.playing ? "playing" : "paused";
    navigator.mediaSession.metadata = t
      ? new MediaMetadata({
          title: t.title,
          artist: t.artist,
          album: t.album,
          artwork: [{ src: location.origin + "/cover/" + t.hash }],
        })
      : null;
  }
  update(view: View) {
    this.tracks = new Map(view.tracks.map((t) => [t.id, t]));
    this.artists = new Set(view.artists);
    if (view.scanning) return;
    const old = this.index;
    const wasPlaying =
      this.requested && (this.playing || this.waiting !== undefined);
    const before = this.queue.entries.length;
    this.queue.entries = this.queue.entries.filter((e) => {
      const t = this.tracks.get(e.id);
      return t?.available && !t.trash && !t.hidden;
    });
    if (this.initial && this.tracks.size) {
      this.initial = false;
      if (this.reshuffle && this.queue.shuffle && this.index >= 0) {
        const cut = this.index + 1;
        this.queue.entries = [
          ...this.queue.entries.slice(0, cut),
          ...shuffleWeighted(this.queue.entries.slice(cut), (e) =>
            this.weight(e.id),
          ),
        ];
        this.queue.nextKeys = [];
      }
    }
    if (this.index < 0 && this.queue.entries.length)
      this.select(
        Math.max(0, Math.min(old, this.queue.entries.length - 1)),
        wasPlaying,
      );
    else if (this.track && this.loaded !== this.track.hash)
      this.load(wasPlaying, this.restore ? this.queue.position : 0);
    else if (!this.track && this.loaded) this.clear();
    if (before !== this.queue.entries.length) this.changed();
  }
  private weight(id: string) {
    if (!this.priority) return 1;
    const t = this.tracks.get(id)!;
    const recent = this.recent.slice(0, 8).some((e) => e.id === id);
    return (
      priorityWeight(
        t.priority,
        t.favourite ||
          this.artists.has(artistKey(t.artist)) ||
          t.artistNames?.some((a) => this.artists.has(artistKey(a))) === true,
      ) * (recent ? 0.45 : 1)
    );
  }
  start(tracks: Track[], id?: string, shuffle = false, from = "Library") {
    const entries = tracks
      .filter((t) => t.available && !t.trash && !t.hidden)
      .map((t) => newEntry(t.id));
    if (!entries.length) return;
    this.failed.clear();
    this.queue = {
      ...empty,
      repeat: this.queue.repeat,
      entries: shuffle
        ? shuffleWeighted(entries, (e) => this.weight(e.id))
        : entries,
      order: entries.map((e) => e.key),
      nextKeys: [],
      shuffle,
      from,
    };
    this.select(
      id
        ? Math.max(
            0,
            this.queue.entries.findIndex((e) => e.id === id),
          )
        : 0,
      true,
    );
  }
  enqueue(tracks: Track[], next: boolean) {
    const entries = tracks
      .filter((t) => t.available && !t.trash && !t.hidden)
      .map((t) => newEntry(t.id));
    if (!entries.length) return;
    if (this.index < 0) {
      this.start(tracks);
      return;
    }
    const keys = entries.map((e) => e.key);
    let after = this.index + 1;
    if (next && this.aware)
      while (this.queue.nextKeys.includes(this.queue.entries[after]?.key))
        after++;
    const at = next ? after : this.queue.entries.length;
    const ahead = this.queue.entries[at]?.key;
    this.queue.entries.splice(at, 0, ...entries);
    const original = ahead ? this.queue.order.indexOf(ahead) : -1;
    this.queue.order.splice(
      original >= 0 ? original : this.queue.order.length,
      0,
      ...keys,
    );
    if (next) this.queue.nextKeys.push(...keys);
    this.changed();
  }
  private load(autoplay: boolean, resume = 0) {
    clearTimeout(this.waiting);
    this.waiting = undefined;
    const t = this.track;
    if (!t) return;
    // A continuous skip briefly pauses the old element while the next one loads.
    this.carryTheme = autoplay && (this.playing || this.carryTheme);
    this.requested = autoplay;
    this.loaded = t.hash;
    this.time = resume;
    this.queue.position = resume;
    this.duration = t.duration ?? 0;
    this.session = undefined;
    const warmed = this.prepared;
    if (
      warmed?.key === this.queue.current &&
      warmed.hash === t.hash &&
      !warmed.audio.error
    ) {
      const old = this.audio;
      old.onloadedmetadata =
        old.onplay =
        old.onpause =
        old.ontimeupdate =
        old.onended =
        old.onerror =
          null;
      old.pause();
      old.removeAttribute("src");
      old.load();
      this.graph.dispose();
      this.prepared = undefined;
      this.audio = warmed.audio;
      this.graph = new AudioEffects(this.audio);
      this.bindAudio();
      if (this.audio.readyState >= 1) {
        this.duration = this.audio.duration;
        this.audio.currentTime = resume;
      }
    } else {
      this.discardPrepared();
      this.audio.src = location.origin + "/audio/" + t.hash;
      this.audio.load();
    }
    this.media();
    save("queue", this.queue);
    this.emit();
    if (autoplay) void this.play();
  }
  select(index: number, autoplay = true) {
    const entry = this.queue.entries[index];
    if (!entry) return;
    this.queue.current = entry.key;
    this.queue.nextKeys = this.queue.nextKeys.filter(
      (k) => this.queue.entries.findIndex((e) => e.key === k) > index,
    );
    this.load(autoplay);
  }
  async play() {
    if (!this.track) return;
    clearTimeout(this.waiting);
    this.waiting = undefined;
    this.requested = true;
    if (this.audio.ended) {
      this.seek(0);
    }
    const key = this.queue.current;
    this.graph.wake();
    try {
      await this.graph.apply(
        this.effects,
        this.track?.trackGain ?? this.track?.albumGain ?? null,
        this.track?.peak ?? null,
      );
      if (key !== this.queue.current || !this.requested) return;
      await this.audio.play();
      if (key === this.queue.current && !this.session) {
        this.session = { id: this.track.id, at: Date.now(), seconds: 0 };
        this.recent.unshift(this.session);
        this.recent = this.recent.slice(0, 10000);
      }
    } catch (e) {
      if (
        key === this.queue.current &&
        (e as DOMException).name !== "AbortError"
      ) {
        this.requested = false;
        this.carryTheme = false;
        this.message = String((e as Error).message);
        this.emit();
      }
    }
  }
  pause() {
    this.carryTheme = false;
    this.requested = false;
    clearTimeout(this.waiting);
    this.waiting = undefined;
    this.audio.pause();
    this.changed();
  }
  toggle() {
    if (this.playing || this.waiting !== undefined) this.pause();
    else void this.play();
  }
  next(delta: number, ended = false, skipFailed = false) {
    clearTimeout(this.waiting);
    this.waiting = undefined;
    if (delta < 0 && this.time > 10) {
      this.seek(0);
      return;
    }
    if (!ended && !this.keepRepeat && this.queue.repeat === "one")
      this.queue.repeat = "all";
    let i = this.index;
    for (let tries = 0; tries < this.queue.entries.length; tries++) {
      i += delta;
      if (i < 0 || i >= this.queue.entries.length) {
        if (delta > 0 && this.queue.repeat !== "all") {
          this.pause();
          if (!skipFailed) this.select(0, false);
          return;
        }
        i = delta > 0 ? 0 : this.queue.entries.length - 1;
      }
      if (!skipFailed || !this.failed.has(this.queue.entries[i].id)) {
        this.select(i);
        return;
      }
    }
    this.pause();
  }
  seek(time: number) {
    if (!Number.isFinite(time) || !this.duration) return;
    const target = Math.min(this.duration, Math.max(0, time));
    this.time = target;
    this.queue.position = this.time;
    if (this.audio.readyState >= 1) this.audio.currentTime = this.time;
    this.emit();
  }
  repeat() {
    this.queue.repeat =
      this.queue.repeat === "off"
        ? "all"
        : this.queue.repeat === "all"
          ? "one"
          : "off";
    this.changed();
  }
  shuffle() {
    const q = this.queue;
    if (!q.entries.length) return;
    const split = this.index + 1,
      played = q.entries.slice(0, split),
      future = q.entries.slice(split);
    q.shuffle = !q.shuffle;
    const next = future.filter((e) => q.nextKeys.includes(e.key)),
      rest = future.filter((e) => !q.nextKeys.includes(e.key));
    if (q.shuffle) {
      q.order = q.entries.map((e) => e.key);
      q.entries = [
        ...played,
        ...next,
        ...shuffleWeighted(rest, (e) => this.weight(e.id)),
      ];
    } else {
      const ord = new Map(q.order.map((k, i) => [k, i]));
      q.entries = [
        ...played,
        ...next,
        ...rest.sort((a, b) => (ord.get(a.key) ?? 0) - (ord.get(b.key) ?? 0)),
      ];
    }
    this.changed();
  }
  move(from: number, to: number) {
    const q = this.queue;
    if (
      from < 0 ||
      to < 0 ||
      to >= q.entries.length ||
      from >= q.entries.length
    )
      return;
    q.entries.splice(to, 0, q.entries.splice(from, 1)[0]);
    q.order = q.entries.map((e) => e.key);
    q.nextKeys = [];
    this.changed();
  }
  remove(at: number) {
    const e = this.queue.entries[at];
    if (!e) return;
    const current = e.key === this.queue.current;
    this.queue.entries.splice(at, 1);
    this.queue.order = this.queue.order.filter((k) => k !== e.key);
    this.queue.nextKeys = this.queue.nextKeys.filter((k) => k !== e.key);
    if (!this.queue.entries.length) this.clear();
    else if (current)
      this.select(Math.min(at, this.queue.entries.length - 1), this.playing);
    else this.changed();
  }
  clear() {
    this.carryTheme = false;
    this.discardPrepared();
    this.requested = false;
    clearTimeout(this.waiting);
    this.waiting = undefined;
    this.loaded = "";
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    this.time = this.duration = 0;
    this.queue = {
      ...empty,
      entries: [],
      order: [],
      nextKeys: [],
      repeat: this.queue.repeat,
    };
    this.session = undefined;
    this.media();
    this.changed();
  }
  toggleMute() {
    if (this.volume > 0) {
      this.setVolume(0);
      return;
    }
    const previous = stored("volumeBeforeMute", 1);
    this.setVolume(Number.isFinite(previous) && previous > 0 && previous <= 1 ? previous : 1);
  }
  setVolume(value: number) {
    if (!Number.isFinite(value)) return;
    const volume = Math.max(0, Math.min(1, value));
    if (volume === 0 && this.volume > 0) save("volumeBeforeMute", this.volume);
    this.audio.volume = this.volume = volume;
    save("volume", volume);
    this.emit();
  }
  setSleep(end: number | "track" | null) {
    clearTimeout(this.sleepTimeout);
    this.sleep = end;
    save("sleep", end);
    if (typeof end === "number")
      this.sleepTimeout = setTimeout(
        () => {
          if (this.finishTrack && this.playing) {
            this.setSleep("track");
            return;
          }
          this.setSleep(null);
          this.pause();
        },
        Math.max(0, end - Date.now()),
      );
    this.emit();
  }
  openSpectrum() {
    return this.graph.openSpectrum();
  }
  setEffects(next: Effects) {
    this.effects = next;
    save("effects", next);
    void this.graph
      .apply(
        next,
        this.track?.trackGain ?? this.track?.albumGain ?? null,
        this.track?.peak ?? null,
      )
      .catch((e) => {
        this.message = String(e.message);
        this.emit();
      });
    this.emit();
  }
}
