// SPDX-License-Identifier: AGPL-3.0-only
import { SPOTIFY_ACCEPT, SPOTIFY_AGREEMENT_KEY, SPOTIFY_NOTICE_TITLE, spotifyAccountNotice } from "../../mobile/src/modules/spotify/account-notice";
import { stored, save } from "./types";
import { Sheet } from "./ui";

export function acceptedAccountTerms(client: string) { return stored(SPOTIFY_AGREEMENT_KEY, "") === client; }
export function rememberAccountTerms(client: string) { save(SPOTIFY_AGREEMENT_KEY, client); }
export function forgetAccountTerms() { save(SPOTIFY_AGREEMENT_KEY, ""); }
export function SpotifyNoticeText() {
  return <div className="sp-form">{spotifyAccountNotice("desktop").map(part=>
    <section key={part.title}><h3>{part.title}</h3><p>{part.body}</p></section>
  )}</div>;
}
export function SpotifyConsent({close, accept}: {close:()=>void;accept:()=>void}) {
  return <Sheet title={SPOTIFY_NOTICE_TITLE} close={close}><div className="sp-form">
    <SpotifyNoticeText />
    <div className="actions"><button className="chip" onClick={close}>Cancel</button><button className="primary" onClick={accept}>{SPOTIFY_ACCEPT}</button></div>
  </div></Sheet>;
}
