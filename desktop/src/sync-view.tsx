// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { tr } from "./language";
import { Sheet } from "./ui";
import type { View } from "./types";
export function SyncView({
  data,
  run,
  setNotice,
  busy,
}: {
  data?: View;
  run: (fn: () => Promise<View>) => Promise<void>;
  setNotice: (s: string) => void;
  busy: boolean;
}) {
  const [pairings, setPairings] = useState<{ code: string; qr: string }[]>([]),
    [pairIndex, setPairIndex] = useState(0);
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <div className="syncPane">
        <section className="panel">
          <h2>{tr("Device pairing")}</h2>
          <p className="muted">
            Open Library Sync on Android and scan a new pairing code on the same
            network.
          </p>
          <div className="actions">
            <button
              className="primary"
              onClick={async () => {
                try {
                  const codes = await window.music.pairing();
                  setPairings(codes);
                  setPairIndex(0);
                  if (!codes.length)
                    setNotice(
                      "Connect the desktop to Wi-Fi or Ethernet first.",
                    );
                } catch (error) {
                  setNotice(String(error));
                }
              }}
            >
              {tr("New pairing code")}
            </button>
            {!!data?.server.paired && (
              <button className="secondary" onClick={() => setConfirm(true)}>
                {tr("Forget devices")}
              </button>
            )}
          </div>
          {pairings[pairIndex] && (
            <div className="pair">
              <img
                alt="Android pairing QR code"
                width="168"
                height="168"
                src={pairings[pairIndex]!.qr}
              />
              <div>
                {pairings.length > 1 && (
                  <select
                    aria-label="Network address"
                    value={pairIndex}
                    onChange={(event) =>
                      setPairIndex(Number(event.target.value))
                    }
                  >
                    {pairings.map(({ code }, index) => (
                      <option key={code} value={index}>
                        {new URL(code).host}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  aria-label="Pairing code"
                  readOnly
                  value={pairings[pairIndex]!.code}
                  onFocus={(event) => event.target.select()}
                />
              </div>
            </div>
          )}
        </section>
        <section className="panel">
          <h2>{tr("Library sync")}</h2>
          <p className="muted">
            {data?.server.lastSync
              ? "Last transfer " +
                new Date(data.server.lastSync).toLocaleString()
              : "Ready when the phone is connected."}
          </p>
          {data?.server.requested && (
            <p role="status">Waiting for Android Library Sync…</p>
          )}
          {data?.server.lastError && (
            <p role="alert" className="notice">
              {data.server.lastError}
            </p>
          )}
          <button
            className="primary"
            onClick={() => void run(window.music.requestSync)}
            disabled={busy || !data?.server.paired}
          >
            {tr("Sync library")}
          </button>
        </section>
        <section className="panel">
          <h2>{tr("Music folders")}</h2>
          <button
            className="chip"
            onClick={() => void run(window.music.addFolder)}
          >
            {tr("Add music folder")}
          </button>
          <p className="muted">{data?.downloads}</p>
          {data?.roots.map((root) => (
            <p key={root}>{root}</p>
          ))}
          {data?.errors.map((error, index) => (
            <p className="notice" key={index}>
              {error}
            </p>
          ))}
        </section>
      </div>
      {confirm && (
        <Sheet title="Forget paired devices?" close={() => setConfirm(false)}>
          <button
            className="danger"
            onClick={() => {
              setConfirm(false);
              void run(window.music.revoke);
            }}
          >
            {tr("Forget devices")}
          </button>
        </Sheet>
      )}
    </>
  );
}
