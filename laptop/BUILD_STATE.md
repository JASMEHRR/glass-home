# Build state: Glass Home for the laptop (hotel TV over HDMI, phone as the remote)

Started 2026-12-25 7:26 AM IST. JasMehr lands about 10 AM and needs it by 1 to 2 PM the same day.

## Goal
On BATMINI (Windows 11, Smart App Control ON so no unsigned exe or script runs, Chrome 159, signed in to
Ascend), plugged into a hotel TV by HDMI: Glass Home on the TV, everything run from the phone (Nothing Phone 2,
Ascend's /tv page), on any Wi-Fi, also when the hotel keeps devices apart.
Finish line:
- `https://ascend-delta-sage.vercel.app/tv/home/` is Glass Home in the browser. Signed in to Ascend = linked by itself;
  otherwise a QR / 6-digit code.
- The Chrome add-on (zip from the same site, Load unpacked) lets the phone run YouTube, Netflix, Stremio, Hotstar,
  Prime and any site: play, pause, skip, seek, volume, move, click, scroll, type, back, home.
- Without the add-on: YouTube links, videos on the laptop and OnePieceIt still play inside the page, phone controlled.
- Phone page shows a TV picker, laptop controls, what is playing; commands go straight phone to laptop (WebRTC) and
  through Firestore when that is not possible.
- Tested here in real Chrome with the add-on loaded, and live through the real Ascend account.

## Pieces
- `laptop/web/`: bridge.js (window.GH for a browser), laptop.js (laptop screens and wording), player.js, link.js
  (WebRTC, shared with the phone page), start screen, setup page, manifest, service worker.
- `laptop/extension/`: manifest v3 add-on. bg.js (tabs, windows, TV display), home.js (page <-> add-on),
  remote.js (runs in the tab being watched), main.js (page-world helpers), offscreen audio.
- `assets/ui/`: the TV's own screens, shared. Laptop differences are behind GH.kind === 'laptop'.
- Ascend repo `public/tv/index.html`: the phone page. `laptop/build.mjs` copies everything into `ASCEND/public/tv/`.

## Stages
1. done: plan and spikes.
2. done: Glass Home in the browser (bridge, scaling, mouse, laptop wording, start panel, links itself).
3. done: add-on (open, home, back, media, pointer, arrows, typing, volume, overlay, TV plugged in).
4. done: phone page for the laptop, direct WebRTC link, Firestore as the fallback.
5. done: in-page player (YouTube links, own videos), offline copy, setup page.
6. done: tests, code review, security review.
7. done: live at https://ascend-delta-sage.vercel.app/tv/home/ ; checked there with the real account and the real download.

## Not checked (cannot be from here)
- Netflix, Prime Video and JioHotstar signed in. Signed out, their real players were run from the phone's commands on
  25 December 2026: a free film and a free series on Prime, a trailer on Netflix, a clip on JioHotstar (play, pause,
  skip, jump, subtitles, next episode on Prime, Back). Netflix's watch page itself needs an account.
- A real second screen: the TV being plugged in is tested with a stand-in for Chrome's list of screens. Real Chrome on
  Windows does flag a laptop's own panel as internal, which is what tells the TV apart.
- BATMINI itself (off until JasMehr lands).

## Blocked (needs JasMehr)
- Loading the add-on into Chrome on BATMINI (about a minute; guide on the setup page).

## How to run and test
- Build: `node laptop/build.mjs` (writes into E:/imp/projects/ASCEND/public/tv/home and the add-on zip).
- Tests: `node laptop/test/<name>.mjs` (playwright-core from E:/imp/projects/watch-party, scratch in E:/imp/scratch/glass),
  about a minute each, three at a time (seven made Chrome crash): addon, frames, phone, pair, player, appwin (installed
  as an app), volume, hidden (a film has covered Glass Home for long), untouched (a page that only the phone runs), services
  (stand-ins for the players of Prime, Netflix and JioHotstar), flows
  (Back across sites, sign-in windows, resting, two TVs), looks (pictures only), live (the real site and download).
- Every question Playwright asks a page (evaluate) counts as a real click on it, and Chrome lets a clicked page do more:
  sound, new windows, Back. Test anything that depends on that as untouched.mjs does, from the add-on's side.
  `node test/ui.test.js` covers the screens shared with the TV.
- After changing the add-on, raise "version" in laptop/extension/manifest.json: Glass Home then says a newer one is out.
