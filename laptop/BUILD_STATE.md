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
1. doing: plan, spikes (debugger bar shows even in full screen: only a last resort; YouTube TV UI works with a TV user agent).
2. todo: Glass Home in the browser (bridge, scaling, mouse, laptop wording, start screen, auto link).
3. todo: add-on (open, home, back, media, pointer, D-pad, typing, volume, overlay).
4. todo: phone page for the laptop + WebRTC link.
5. todo: in-page player (YouTube links, own videos), offline shell, setup page.
6. todo: tests (local fake backend + real Chrome; live check), code review, security review.
7. todo: deploy, guide, handover.

## Now
Stage 2.

## Blocked (needs JasMehr)
- Loading the add-on into Chrome on BATMINI (about a minute; guide on the setup page).

## How to run and test
- Build: `node laptop/build.mjs` (writes into E:/imp/projects/ASCEND/public/tv/home and the add-on zip).
- Tests: `node laptop/test/<name>.mjs` (playwright-core from E:/imp/projects/watch-party, scratch in E:/imp/scratch/glass).
