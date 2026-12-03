// SPDX-License-Identifier: AGPL-3.0-only

export const receiverPage = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nothing Music · Spotify audio</title>
<style>body{color-scheme:dark;background:#101111;color:#f5f5f2;font:16px/1.5 system-ui;margin:0;min-height:100vh;display:grid;place-items:center}main{max-width:29rem;margin:1.5rem;padding:2rem;border:1px solid #414544;border-radius:1.5rem;background:#191b1a}h1{font:500 2rem/1.17 Georgia,serif;margin:0 0 1rem}p{color:#c0c7c2}button{border:0;background:#f3f4f1;color:#151917;border-radius:2rem;padding:.8rem 1.3rem;font:inherit;cursor:pointer}button:disabled{opacity:.5;cursor:default}</style>
<main><h1>Spotify audio</h1><p id="state" role="status">Connecting to Nothing Music…</p><button id="activate" disabled>Enable audio</button></main><script src="/receiver.js"></script></html>`;

export const receiverScript = `"use strict";
(async () => {
  const initial = location.hash.slice(1);
  history.replaceState(null, "", "/");
  const state = document.querySelector("#state"), button = document.querySelector("#activate");
  const show = text => { state.textContent = text; };
  let player, stopped = false;
  const end = text => { if (stopped) return; stopped = true; player?.disconnect(); button.disabled = true; show(text); };
  const post = (path, key) => fetch(path, {method:"POST", headers:{"X-Nothing-Playback":key}, cache:"no-store", redirect:"error"});
  let secret;
  try {
    const r = await post("/claim", initial);
    if (!r.ok) throw Error();
    secret = (await r.json()).key;
  } catch { end("Open browser audio again from the Spotify device menu in Nothing Music."); return; }
  void (async () => {
    try { while (!stopped) { const r = await post("/watch", secret); if (!r.ok) break; } }
    catch { /* The app closed the listener. */ }
    end("Browser audio has stopped. You can close this tab.");
  })();
  window.addEventListener("pagehide", () => {
    player?.disconnect();
    void fetch("/close", {method:"POST",headers:{"X-Nothing-Playback":secret},keepalive:true}).catch(()=>{});
  }, {once:true});
  window.onSpotifyWebPlaybackSDKReady = () => {
    if (stopped) return;
    player = new Spotify.Player({name:"Nothing Music · browser", volume:.75, getOAuthToken: async cb => {
      try {
        const r=await post("/token",secret);if (!r.ok) throw Error();
        const data=await r.json();if (!stopped) cb(data.token);
      } catch { end("Sign in to Spotify again in Nothing Music."); }
    }});
    player.addListener("ready", () => { button.hidden=true;show("Return to Nothing Music and choose Nothing Music · browser in the device menu. Keep this tab open while listening."); });
    player.addListener("not_ready", () => { if(!stopped) {button.hidden=false;button.disabled=false;show("The browser device went offline. Enable audio to reconnect.");} });
    for (const event of ["initialization_error", "authentication_error", "account_error", "playback_error"]) {
      player.addListener(event, () => end(event === "initialization_error" ? "Enable protected content in a supported browser, then reopen browser audio from Nothing Music." : event === "account_error" ? "Spotify Premium is required for browser audio. You can choose another Spotify device in Nothing Music." : "Spotify could not start playback. Reopen browser audio or choose a different Spotify device."));
    }
    button.disabled=false;show("Enable audio in this tab, then control playback from Nothing Music.");
    button.addEventListener("click", async () => {
      if(stopped) return;
      button.disabled=true;
      try { await player.activateElement();if (!await player.connect()) throw Error(); }
      catch { if(!stopped){button.disabled=false;show("Spotify could not connect. Try again or select an active Spotify device in Nothing Music.");} }
    });
  };
  const sdk=document.createElement("script"); sdk.src="https://sdk.scdn.co/spotify-player.js";
  sdk.onerror=()=>end("Spotify’s player could not load. Check your connection and reopen browser audio from Nothing Music.");
  document.head.append(sdk);
})();`;
