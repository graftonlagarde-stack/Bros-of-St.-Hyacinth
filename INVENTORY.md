# Inventory: everything the site does

Taken from the original at 37b51ad. "Hidden" items are things a visitor never sees directly.
Each line is checked against the rebuild before it is called done.

## Shared (hidden)
- S1 usePolling: timed refresh, skipped while the tab is hidden, runs at once on return, stops on leaving.
- S2 useIsMobile: phone layout at 768 px or less, follows resizing.
- S3 Push notifications: phone layout only, signed in only; registers service-worker.js, fetches key, asks permission, subscribes, posts the subscription.
- S4 `store`: window.storage first, then localStorage.
- S5 Sign-in token in localStorage `auth_token`; bad token cleared on load.
- S6 Every request path in `api` (see src list); server errors shown using `error` text.
- S7 "Today" is worked out in the visitor's own time zone (`tz`).

## App frame
- F1 Nothing drawn until the saved sign-in is checked; signed out shows the sign-in screen.
- F2 Six panels plus the user's name; new unapproved users see only Workout, Bible and their profile.
- F3 Orb opens/closes the menu; logo size and spacing change with it on desktop.
- F4 Phone: orb centred on the menu, recentred on resize and when the user changes.
- F5 Phone: touch lights a panel at once (`pressedId`), before the click.
- F6 Phone swipes: left closes menu, then moves to the chapter screen; right goes back, then opens menu. 60 px minimum, mostly horizontal, ignored inside sideways-scrolling areas.
- F7 Page change scrolls to top, resets the chapter screen.
- F8 (hidden) Badges cleared: Chat clears global-chat + reaction, Meet clears meeting, Profile clears chapter-chat; also when the window regains focus on Chat; app-icon badge cleared only when nothing remains.
- F9 Landscape blocker on phones.
- F10 Last Bible track remembered (`player:lastTrackId`).
- F11 Meet stays alive, hidden, while a call is running on any page; figure for Meet hidden during calls; `in-call` class.
- F12 "Log body weight" on Top Charts goes to Workout and scrolls to the weight box (`bodyWeightScrollPending`).

## Scene
- V1 Chat phone-call figure, Meet talking figure, Top Charts warm-up figure; Bible praying intro then idle, with flickering cross; Workout idle-to-push-up then push-ups; Rule statue + halo + 14 bubbles + 2 caustic layers.
- V2 Figure restarts from its first frame when its page opens; fades in to 0.85 after 250 ms over 500 ms, fades out over 500 ms.
- V3 Pauses when hidden. Position worked out from the same camera on phone/desktop, follows resizing (video path).
- V4 Safari draws live 3D from the GLB files; everyone else plays transparent WebM. Safari orb is live 3D, others the video.
- V5 Frame rate held to 30.
- V6 Safari details: praying bounce, breathing, foot lock, random sway; push-up root-bone alignment; statue dancing lights; colours/angles differ on phones.

## Chat
- C1 50 messages at a time, older ones load near the top, no duplicates; new ones every 8 s with `since`.
- C2 Global and chapter chats; chapter only if approved; chapter tab polls only when open; clears chapter-chat badge.
- C3 Same-author same-day grouping; system messages styled apart.
- C4 Reactions: quick bar of 11 most used per user (`emoji_usage_<name>`), full picker, search, 8 categories, swipe-down close on phones, backdrop, close animation.
- C5 Tap own reaction removes it; tap others' shows who.
- C6 Attach: 3 files, 100 MB, warning for 3 s, upload state, preview, remove.
- C7 Enter sends, Shift+Enter new line; box grows to 140/120 px.
- C8 (hidden) Phone keyboard: chat height follows the visible area, page scroll reset when it closes, scroll to bottom only when the chat box opened it.
- C9 Delete: arch-admin anywhere, chapter admin in chapter; hover on desktop, long press/double tap on phone; confirm first; closes on outside tap.
- C10 Arch-admin sees real names behind aliases.
- C11 Link cards; picture, video (closes with native fullscreen), audio viewer with waveform and scrubbing; old base64 media turned into blobs and freed.
- C12 (hidden) blob addresses, audio contexts, observers, timers released on leaving.

## Bible audio and player
- P1 73 books, two lists, now playing/paused marks, attributions.
- P2 Position saved about every 5 s, on switching and on lock-screen pause; restored unless within 5 s of the end; cleared at the end; next book starts itself.
- P3 Previous/next, 15 s skips, five speeds, drag and touch scrubbing, lock-screen controls (10 s skips), artwork, position.
- P4 Keeps playing across pages; hidden when the menu is retracted.

## Workout
- W1 Today's sets, stat tiles (sessions counted by day, empty days left out), pending-approval notice.
- W2 26 exercises in 6 groups; weighted, bodyweight and timed forms; repeat a set 1 to 50 times.
- W3 New-PR flash for 3 s; deleting a set refreshes history and PRs; today's sets refresh every 30 s.
- W4 Progress chart: PR or volume, 1m/3m/1y/all; old dates without a year get this year.
- W5 Pull-up/dip/back-extension maximums include body weight; quick weigh-in box when none is on file.
- W6 Body weight panel: 50 to 700 lb, no future dates, 30-day change, chart, delete. Date box drawn by the app over the phone's own picker.
- W7 Body fat panel: ranges checked, height remembered from the last entry, stats and ideal by age.

## Top Charts
- T1 Global/chapter boards, medals, bars, rank card, percentile, all-exercise table, chart; refresh every 45 s.
- T2 Prompt to log body weight when it's needed to rank.

## Meet and calls
- M1 List refreshes every 30 s except during a call; create, invite (people, whole chapter, search), RSVP, decline confirm, cancel, join.
- M2 Camera and mic asked for at join; page scrolling locked during a call, released after.
- M3 (hidden) One shared call object (`window.__dailyCallInstance`), reused if already joined, destroyed only if joined; survives page changes.
- M4 (hidden) Video capped at 150 kbps / 15 fps, audio given priority; screen kept awake; rejoin after sleep; paused audio resumed.
- M5 Bubble layouts for 1 to 9 people and a grid beyond, turned for phones; voice ring (up to 6 others); glow not cut off; self view; mute, camera, flip (phone), leave.
- M6 (hidden) Leaving tells the server; a finished meeting is removed for everyone.

## Rule
- R1 Sections from the server; starter text only if never saved; blank sections stay blank.
- R2 Arch-admin editor: toolbar, pictures, add, rename (double-click), move, delete with confirm, save all.

## Profile and admin
- A1 Details, photo with crop (drag, zoom), chat nickname and photo with preview, log out, delete account (password twice).
- A2 Chapters: join, leave, members, requests, refresh every 30 s; create, edit, delete, assign admin.
- A3 Admin list: approve, change role, delete, who-can-delete rules, pending box.
- A4 (hidden) Opening it clears chapter-membership and new-member badges.

## Sign-in
- L1 Welcome, log in, register (Cloudflare check), forgot, reset link (`?reset=`), verify link (`?verify=`), resend. Address bar cleaned after use.
- L2 Turning rings with Chi-Rho, grid floor, fixed title and glowing bar.

## Service worker (hidden)
- N1 Shows notifications, sets the icon badge, click focuses or opens the site. No page caching.

## Server (server.js, kept byte for byte)
- D1 Storage cleanup on start and every 6 h: removes Cloudinary files nothing uses (never bible-audio or profile/alias photos), clears dead alias-photo records, then at 90% full deletes the oldest messages down to 80%, never more than 20% of messages a run, with a dry-run switch.
- D2 Uploads never sent are deleted after 30 min, checked every 15 min.
- D3 Every 60 s: 15-minute meeting reminders; meetings 2 h past with 2+ joiners removed with their rooms.
- D4 Meeting removed when the last person leaves after its start time.
- D5 Deleting a message deletes its chat files only.
- D6 Start-up database upgrades, old lift-log import, date repair, body-weight PR recalculation.
- D7 Push to devices, dead subscriptions removed, unread counts by type.
- D8 Sign-in limits, resend limits, token versions, refused leaked keys, escaping, link-preview address blocking, upload ownership.
- D9 Serves /public and /build; anything else gets build/index.html. The build folder must stay named `build`.

## Pressing a notification
- Opens the place it is about: the global, chapter or private chat (reactions too), the call on Meet, or the section on Profile (waiting members, join requests, chapter requests, reported messages, own chapter). The server names the place in the notification's address ("/?go=..."); public/service-worker.js and src/lib/go.js take it there. A new kind of notification needs its own "go" address.

## Where callers sit on a call
- src/pages/meet/places.js: places are filled in a fixed order around the first person, and the group is as large as the space clear of the edges, the buttons and the member's own picture allows. Newcomers take the next place; when someone leaves, the last in the order takes theirs. Bubbles glide (not when only the window is resized, nor with reduced motion). Callers are never reordered on the page itself, because moving a video there stops it.

## Easter egg: "just do it"
- Shia LaBeouf as a hologram in the figure's place, on every page with a figure. src/lib/egg.js decides when, src/scene/shia.js draws him, easterEgg.js (server) remembers who has had which message. Films: public/shia (WebM; .mov for Safari), fetched only when he is called, at their own volume.
- Five quick presses on the figure bring him for that person alone. A chat message saying only "just do it" brings him for everyone in that chat the first time it is on their screen, once per account, the same film for all.
- Each new such message cuts in with another film; people who open the chat later get one visit, for the newest. A run from one person buzzes phones once a minute but still counts as unread.
- A press on him or Escape sends him away, and he stays out of that chat for five minutes. Never during a call (he comes after it). The Bible pauses while he speaks. If the browser blocks sound he waits for the first press.

## Files nobody uses today
- Every .mov in Pre-Render: no code refers to them (Safari uses the GLB files).

## How the figure videos were made (measured by matching frames)
- Each figure video is one of the small GLB models: pure cyan (#00ffff) wireframe, 35 mm-type lens (distance 802.6, view height 825, centred at 143.4 in the app's own units), video frame n = clip frame n+1.
- Turned 5 degrees for Talking, Warming Up and Cell Phone; -20 for the push-ups; -170 for Praying.
- Praying Intro (3 s) is clip frames 1 to 46 slowed down; Praying Idle holds near frame 46.
