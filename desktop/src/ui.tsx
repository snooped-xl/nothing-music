// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, type ReactNode } from "react";
import { tr } from "./language";
import { playerIcons } from "./player-icons";
import { coverURL, type Track } from "./types";
export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  const glyph = playerIcons[name];
  if (glyph) {
    return (
      <svg aria-hidden="true" focusable="false" className="glyph vector-icon"
        width={size} height={size} viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        {glyph}
      </svg>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="glyph"
      style={{
        width: size,
        height: size,
        maskImage: 'url("/icons/' + name + '.svg")',
      }}
    />
  );
}
export function IconButton({
  icon,
  label,
  onClick,
  active = false,
  disabled = false,
  cls = "",
  size = 22,
}: {
  icon: string;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  cls?: string;
  size?: number;
}) {
  return (
    <button
      type="button"
      className={"icon " + cls + (active ? " selected" : "")}
      aria-label={tr(label)}
      title={tr(label)}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}
export function Cover({
  track,
  version = 0,
  group = "",
  cls = "",
}: {
  track?: Track;
  version?: number;
  group?: string;
  cls?: string;
}) {
  const src = track?.available
    ? coverURL(track.hash, version, group)
    : "/music-glyph.png";
  return (
    <img
      key={src}
      className={"cover " + cls}
      loading="lazy"
      alt=""
      draggable={false}
      src={src}
      onError={(e) => {
        if (!e.currentTarget.src.endsWith("/music-glyph.png"))
          e.currentTarget.src = "/music-glyph.png";
      }}
    />
  );
}
export function Sheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const el = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = el.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
    };
  }, []);
  return (
    <dialog
      className="sheet"
      ref={el}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === el.current) {
          const r = el.current!.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close();
        }
      }}
      aria-label={title}
    >
      <header>
        <h2>{tr(title)}</h2>
        <IconButton icon="close" label="Close" onClick={close} />
      </header>
      {children}
    </dialog>
  );
}
export function Action({
  icon,
  children,
  onClick,
  disabled = false,
}: {
  icon: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="action"
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} />
      <span>{typeof children === "string" ? tr(children) : children}</span>
    </button>
  );
}
