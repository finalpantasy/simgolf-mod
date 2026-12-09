## 0.1.45 - 2026-12-09

A mod browser, controller and Steam Deck play, golfer careers with a Hall of Fame, and course sharing.

- A new Mod browser (Mods screen, Browse mods) lists mods from the project's mod index. Pick one to see its description and picture, then install, update or uninstall it with a click. Every download is checked against its size and sha256 before it is installed, and uninstalling only removes mods the browser installed.
- Controller and Steam Deck play: a gamepad moves a cursor with the left stick, clicks with A, pans the course with the right stick and runs the usual actions from its buttons. Button hints show while a controller is in use and hide when you touch the mouse. The interface scales to the Deck's 1280x800 screen. Options > Controls has controller on or off, button hints and cursor speed (`[controller]` in mods.ini sets the same). See docs/CONTROLLER.md.
- Golfer careers and a Hall of Fame. The club keeps rounds, best round, average score, holes-in-one, eagles, birdies and tournaments for every golfer. Course records and season summaries sit in a Records & Hall of Fame panel behind the new trophy button next to the bell on the Frosted HUD. Golfers who reach a milestone enter the Hall of Fame with a news item, and the Frosted golfer profile shows career highlights.
- Careers live in `<save>.sve.career.txt` next to the save; the .sve file is unchanged. Optional aging (off by default) gives golfers a birthday each game year and retires very old regulars. Settings are in `[gameplay]`: `career_stats`, `career_aging` and the Hall of Fame limits.
- Course sharing: export your course as one `.sgcourse` file and import courses other players send you (Options > Share, Shift+F11, or the Share button on the start menu). Imports open as a sandbox visit, never replace a save, and a damaged or unsafe file is refused with the reason. See docs/SHARING_COURSES.md.
- The Original-style golfer profile page shows the example sayings as plain words instead of DATA(word) marks, and the "How'd you like that shot" example uses the golfer's own name.
- Developer tools: tools/release/qa.sh is now the release gate (build, unit tests, package checks, scripted game runs and screenshot comparison, with an HTML report), `sgctl shot hd=1` takes the picture the HD presenter shows, and the `.career.txt` and `.shared.json` companions follow saves in `sgctl launch`.

## 0.1.44 - 2026-12-09

Clothing colors on the Original-style golfer page, and a sturdier build for modders.

- The Original-style golfer profile page now has the clothing color picker too. A "Clothes: any color" row of Shirt, Pants and Hat buttons sits under the bio, each with a swatch of the chosen color, and opens the same picker in the page's cream and navy colors. Your choices share one save file with the Frosted Mint page, so they carry over when you switch styles. [appearance] rgb_picker=0 hides the buttons on both pages.
- Large new courses start with less work: terrain normals and heights are computed once and reused while the course is generated.
- Screenshots saved with a .png name are now real PNG files.
- Developer tools: a fresh clone can now be built from the repository (see docs/BUILDING.md and tools/bootstrap.sh), sgctl scripts gained repeat/until loops and bit tests, and a scripted nine-hole tournament test checks the arrival fix from 0.1.43.

## 0.1.43 - 2026-12-08

Golfer clothing colors, a fix for vanishing golfers, and faster new courses.

- On the Frosted Mint golfer profile, Shirt, Pants and Hat now have an "any color" picker with a color square, hue bar and Red, Green and Blue sliders. Folds and highlights keep their shading. Your choices are saved beside the save file (a .sve.clothing.txt file) and come back when you load it. Newly generated golfers also wear a wider range of shirt and pants colors. Settings under [appearance] in mods.ini: rgb_picker=0 hides the picker, golfer_variety=0 brings back the original ten outfits.
- A new arrival no longer replaces a slow golfer who is still playing the course. This was a bug in the original game. [fixes] arrival_slots=0 restores the original behavior.
- With Camera glide off, dragging the map now follows the mouse exactly and stops when you let go.
- Starting a new course is faster: the first tick of a new Sandbox game dropped from about 620 ms to about 370 ms in our test.
- Developer tools: SIMGOLF_PROF writes a profile of the game thread, and sgctl newgame reports how many milliseconds the course took to become ready.

## 0.1.42 - 2026-12-08

Safer course purchases.

- With "Own several courses" on, buying another property now checks that the recovery save of your current course was written before any money is taken. If the save fails, the purchase is blocked and the world map stays as it was. This covers both the original and the Frosted Mint world map.
- Developer tool: sgctl can queue a game call and poll its result, so tests can drive modal screens such as the world map.

## 0.1.41 - 2026-12-08

Steam Deck and Linux install.

- The download now includes setup.sh, an installer for Steam Deck and other Linux PCs. Setup.cmd needs PowerShell, which Wine and Proton do not have; setup.sh does the same job with Linux tools and runs only the bundled game installer through Wine or Proton. INSTALL.txt has a new Steam Deck section. Requested in #111.
- Windows installs are unchanged: Setup.cmd and the in-game updater work as before.

## 0.1.40 - 2026-12-05

More room for graphics. SimGolf Remastered can now use up to 4 GB of address space on 64-bit Windows.

- The extra address space gives graphics drivers more room and addresses the crash reported on Intel Arc graphics in #112. The game remains a 32-bit application.

## 0.1.39 - 2026-12-04

Two crash fixes, and golfers who quit can come back.

- Fixes a crash when saving a course for a championship. The saved file also gets the course type and fun rating, which were missing. Fix from simgolf-web (RichardAtCT/simgolf-web, MIT).
- Move/Eject no longer crashes on female golfers (also from simgolf-web).
- Placing a tee now switches the terrain tool to the green, since the green is the next thing you build for a hole, the way simgolf-web does it.
- A golfer who quits or resigns in a huff no longer stays away for good: each month, each one has a 1 in 4 chance to come back as a visitor. Turn it off under Options > Gameplay > Golfers who quit come back. Idea from OpenSG (crspytopgn/opensgolf).
- Original-game bugs listed by OpenSG, fixed in our code:
  - The 16th match against a pro paid nothing; it now pays.
  - Painting over a leftover tee tile could close a hole and remove its tee, even when that tile was not one of the hole's two tees. Only the hole's own back and forward tees count now.
  - Classic interface: building upgrades stayed grayed out one unlock too long.

## 0.1.38 - 2026-12-03

The game now watches its own memory and frees graphics memory before it runs short, and crash reports say more about what happened.

- SimGolf Remastered is a 32-bit program, so it has 2 GB of memory space, and the graphics driver uses part of that space too. The game now checks every two seconds how much is free, and when it gets low it shrinks its cache of upscaled art so the driver has room. A crash report on Intel graphics showed the driver failing after that space ran out. Reported on GitHub (#112).
- On integrated graphics (chips that share the PC's main memory), the upscaled-art cache is capped at 256 MB from the start.
- golf.log now names your graphics card and its driver version. Crash and freeze reports add the game version, the part of the game that stopped, and how much memory space was left.

## 0.1.37 - 2026-11-12

The land-sale map shows each tract in the right place again.

- Fixes the land-sale map (the year-end tract offer and I.M. Picky's "big plans" offer), which showed tracts 2 and 4, 3 and 7, and 6 and 8 in each other's places. The tract you pick or point at is now filled in on the map, and only tracts for sale are numbered. Reported on Reddit.
- The staff view of the course map rings your own character's work area again, as in the original game.

## 0.1.36 - 2026-11-05

Golfer snapshot popups show their message again, and VIP visits show the visitor's face.

- Fixes golfer snapshot popups (a new skill, a lost skill or a memorable shot) that showed only the date. The message now appears below the snapshot's date. Reported on Reddit.
- News about a golfer shows that golfer's face again, as in the original game, so visits from J.P. Bigdome, Ivana Richman and I.M. Picky stand out. The news card is wider for these and shows the whole message. Requested by a player.

## 0.1.35 - 2026-10-30

Optional multiple owned courses: keep every property you buy and switch between them on the World map.

- Adds Own several courses (Options > Gameplay), off by default: buying another property keeps your current course, and the World map switches between owned courses. Each course keeps its layout, staff, clock and progress; cash, golfers and memberships travel with you. Off keeps the original one-course game. From PR #108.

## 0.1.34 - 2026-10-29

Smoother large-course rendering, graphics recovery, safer shot previews, save sorting and optional Sandbox tools.

- Recovers the renderer when Windows graphics-device recreation fails without an SDL reset notification, retaining golfer-card text and input.
- Bounds shot-preview terrain reads outside map storage and incorporates the validated sprite-queue and texture-eviction improvements from PRs #98, #104 and #105.
- Reduces distant upscaled world-sprite texture churn and bounds queued decoded artwork. The full-resolution path remains available through performance.sprite_texture_lod=0.
- Adds Recent, Fun and Skill save sorting while preserving the selected file for preview, loading and deletion.
- Adds independently switchable empty and flat Sandbox generation options, both off by default; existing courses and Career generation are preserved.
- Adds optional underwater fish scenery for realistic water, off by default.
- Embeds the supplied Windows icon in the game, installer worker and updater, with explicit shortcut icon selection.

## 0.1.33 - 2026-10-28

Clearer membership ranks and SGA grades.

- Makes Member, Silver Member, and Gold Member ranks distinct with matching symbols and colored badges in the membership roster and legend.
- Keeps membership status labels visible, including Visitor and Resigned, without changing membership progression.
- Moves the SGA evaluation grade above the ratings column, as requested in issue #96, while retaining tournament first-prize information.
- Adds regression coverage for membership markers and signed HUD skill ratings.
- Retains the save, artwork, menu-weather, payroll, and updater repairs from 0.1.32.

## 0.1.32 - 2026-10-28

Safer saves and artwork, newest saves first, and clearer reports.

- Prevents an artwork-cache crash when Windows cannot allocate a replacement cache table.
- Prevents long filenames from referring to a different save. Unsupported long names are hidden with a message asking you to shorten them; your files are not changed.
- Lists saved games newest first while keeping preview, load, and delete tied to the selected file.
- Stops course rain and storm sounds after returning to the main menu on wide screens.
- Restores passing SGA grades and tournament first-prize information in the modern report.
- Clarifies championship payroll as payments per month, rather than a money amount.
- Prevents obsolete updater backups after several updates within the same second.
- Retains the 0.1.31 championship path-search fix, saved games, settings, and remastered defaults.

## 0.1.31 - 2026-10-28

Fixes golfers getting stranded on expanded courses during championships.

- Completes path searches that exceed the original 1,024-entry queue, allowing the leading pair and waiting golfers to continue naturally.
- Preserves path costs, movement priorities, fatigue, saved games and settings. Allocation failures safely retry on later searches.
- Retains the 0.1.30 freeze diagnostics. The separate global freeze report in issue 69 remains under investigation.

## 0.1.30 - 2026-10-23

Stops false freeze reports while a message waits for a click.

- When a message such as tournament commentary waited for a click, 0.1.29 could wrongly write a freeze report after 30 seconds. The report now watches whether the screen is still updating, so only real freezes are recorded.
- Retains all 0.1.29 features, saves, settings, assets and remastered defaults.

# SimGolf Remastered for Windows

## 0.1.29 - 2026-10-23

Records where the game is stuck when it stops responding.

- When the picture freezes for 20 to 30 seconds while the game is still running, the game now writes golf.log.freeze.txt next to golf.log with exactly where it is stuck, so a freeze can be reported and fixed. The game keeps running. [fixes] freeze_report=0 turns it off.
- Retains all 0.1.28 features, saves, settings, assets and remastered defaults. Controlled stall tests pass; the reported championship freeze itself is not yet diagnosed.

## 0.1.28 - 2026-10-22

Safer artwork, input and audio handling.

- Fixes path-overlay storage when switching between rectangular course sizes and safely retries failed allocations.
- Makes HD art and menu/report artwork publication transactional, preserving the last complete image until a retry succeeds; fixes a D3D11 reference leak during renderer recovery.
- Cancels stuck camera dragging when a modal report opens or a UI layer consumes the real mouse release.
- Keeps music and sound-effect volume categories separate from voice limits and WAV size, including credits music and ambience.
- Clarifies manual Path view controls and the automatic placement overlay. Automatic placement visibility is unchanged.
- Restores full-screen page precedence over Options course retention while preserving the complete course behind ordinary Options.
- Retains existing saves, settings, assets and remastered defaults. Controlled tests pass; affected-player and physical device-loss acceptance remain pending.

## 0.1.27 - 2026-10-21

Restores speed when zoomed out on large courses.

- Fixes a slowdown when zoomed out on large, busy courses that 0.1.26 introduced. Checking the game's lighting data for every shaded sprite made each frame several times slower; the check is cheap again, and a draw that reads released memory is still skipped without HD art instead of crashing.
- Retains all 0.1.26 features, saves, settings, assets and remastered defaults, including the zoom-out crash fix. Controlled zoom tests pass; confirmation on the affected player's PC remains pending.

## 0.1.26 - 2026-10-21

Fixes a crash when zooming out on large courses.

- Fixes a crash when zooming out on large courses with HD art. The game could read lighting data it had already released; it now checks that memory each time and skips HD art for a draw instead of crashing.
- Retains all 0.1.25 features, saves, settings, assets and remastered defaults. A controlled zoom test that crashed 0.1.25 now passes; confirmation on the affected player's PC remains pending.

## 0.1.25 - 2026-10-20

Crash recovery, readable golfer cards, and water that respects raised land.

- Fixes the sound-allocation crash identified in the #69 follow-up. Decoded sounds now have a bounded cache, and allocation failures no longer escape into the game.
- Golfer-card and menu text retry failed font loading, texture uploads and drawing. Smaller uploads reduce memory pressure, and graphics resets rebuild missing text.
- HD water and waterfalls no longer paint across raised landmark foundations and cliffs, which could make landmarks look like they were floating. Original water remains available.
- Adds a per-round **Start a story: On/Off** choice when pairing golfers in the Clubhouse. On keeps the original story selection; Off starts the pair without a story.
- Repairs negative skill ratings, selected match portraits, shot skill previews, pair compatibility, ranking and Home Site counters, and departure notices in message history.
- Improves Options text wrapping, numbered land-tract selection with a separate Buy confirmation, cut-content help, and the indication when weather is disabled.
- Fixes the clipped award legend on short-course reports and handles map-render allocation failure safely.
- Retains all 0.1.24 features, saves, settings, assets and remastered defaults. Controlled native tests cover the fixes; confirmation on the affected players' PCs remains pending.

## 0.1.24 - 2026-10-19

Faster play on large, busy courses with HD art.

- Fixes the slowdown on large, busy courses with HD art reported in #73. A memory safety check ran for every HD sprite in every frame; it now reuses its result within a frame. On the reported course, game speed returns to normal.
- Mod profile names with quotes or other special characters now save and load correctly. A load order file that cannot be read is kept as a backup instead of being replaced.
- The game now starts from install folders named in other alphabets, such as Japanese or Cyrillic, on the main Windows drive.
- Very large courses handle low memory more safely: ground, water and HD art keep the last complete picture instead of failing.
- Ground textures retry a failed graphics upload and keep the working picture meanwhile.
- Retains all 0.1.23 features, saves, settings, assets and remastered defaults.

## 0.1.23 - 2026-10-19

Safer Practice Round starts and smoother clubhouse loading.

- Practice Round now safely reports when a playing partner is unavailable. Retry after a group finishes; failed attempts preserve existing golfers and course state.
- Prevents the original clubhouse appearing briefly before its replacement finishes loading.
- Adds recovery for graphics resets, including rebuilding text, terrain and artwork and cancelling an interrupted zoom effect. This addresses the graphics target path seen in crash reports; confirmation on affected PCs remains pending.
- Restores only visible artwork after graphics resets, reducing memory pressure on large courses. Off-screen artwork loads when needed.
- Keeps original-water texture updates bounded across resets and preserves switching back to HD water.
- Improves crash reports with loaded-module information and protects font and interface asset paths across threads.
- Retains all 0.1.22 features, saves, settings, assets and remastered defaults.

## 0.1.22 - 2026-10-18

Repair repeated course welcome messages in notification history.

- Course welcome messages appear once in message history, including Carolina. Display-timer changes no longer add extra copies; genuine later notices remain available. Fixes #71.

## 0.1.21 - 2026-10-17

Player-report repairs, in-game mod configuration and optional joined bunkers.

- Professional accomplishments now include remaining goals. Pro profiles show matching skill bars, and live matches include the direct opponent's scorecard.
- Golfer cards describe skills as abilities. Clothing colours remain stable during play, and new unedited visitors retain the original multi-skill assignment used for hole qualification.
- Staff coverage circles follow their assigned spot, with Staff and Aura coverage on the Routing Map.
- New courses reset landmark unlocks. Parkland rock gaps use matching rough, and shot analysis preserves tree lighting.
- Added prominent green Configure controls and named settings inside the Mods screen, preserving existing choices and Vanilla behavior.
- Optional joined pot bunkers combine adjacent sand with rounded edges and a steep outer rim. Original sand colours are retained; the feature is off by default.
- Retains the remastered construction menu default, Living Club, sharp legacy text, path styles, optional course lamps and all previous release features.

## 0.1.20 - 2026-10-17

Restore the remastered construction menu as the default.

- Corrected the accidental classic-menu default in 0.1.19. Fresh installs and upgrades open the remastered menu unless the player explicitly selected classic controls.
- The original construction wheel and trays remain optional in Options. Explicit menu preferences are preserved.
- Retains the sharp legacy text fixes and all previously shipped features.

## 0.1.19 - 2026-10-17

Classic construction controls and sharp legacy interface text.

- Restored the classic construction wheel and trays with a live, persisted Options switch to the modern Course palette.
- Legacy original and modern fonts render at display resolution on Windows, with clipping, copied text and overlap handling.
- Existing optional HD artwork supplies the original construction panels. Original HUD, bitmap text and vanilla remain reachable.

## 0.1.18 - 2026-10-17

New course-building choices, optional lamps, and refined sunlight and reflections.

- Choose from 18 cosmetic path materials in a compact picture picker. Materials survive saving and loading; the original look remains available.
- The Course build menu groups the terrain tools together, with Trees, Extras and optional Lights kept accessible.
- Added six optional course-light designs with day/night artwork and saved placement. They are off by default.
- Refined optional sunlight clarity, water reflections and directional shadows, including stable lighting while paused. Rainbows remain off by default.
- Optional click-and-drag placement keeps the original per-tile prices and rules. Individual placement remains the default.
- Preserves the 0.1.17 golfer roster, Living Club, clubhouse, save-name, construction, pro-shot and updater fixes.
- Keeps original visitor skill progression, mood reactions and weather gameplay effects as the default. Optional appearance and gameplay switches remain independent.
- Includes compatibility delivery of lamp assets and data for existing updater versions.


## 0.1.17 - 2026-10-16

A larger cast, optional living-course features and a batch of interface repairs.

- Added 45 authored golfer identities and portraits, with original ordinary visitor skill progression by default. New arrival skill mixes are optional.
- Added switchable Living Club personalities, dialogue, memories and stories. Extra mood reactions are opt-in.
- Added optional lighting and regional weather. Effects on ball rolls and arriving golfers are opt-in.
- Bundled the approved Parkland clubhouse. New authored terrain is a separate optional Terrain Mod download; original textures and independent art switches remain available.
- Fixed clubhouse layer loading, retention while Options is open, and the original falling construction animation.
- Fixed pro shot readouts and shot choices in Practice and matches, with original-text controls retained.
- Modernised Routing Map, remembered the selected theme and added Space pause under the modern keyboard profile.
- Fixed Save-name selection and quiet cancellation. Empty submitted names still produce the original warning.
- Fixed duplicate welcome history, welcome wording and truncation of longer welcome messages.
- Added real updater byte progress and a visible verification phase while protecting player settings, mods and saves.
- Retained staff placement repairs for expanded courses and camera/scrolling fixes.

New gameplay additions are independently switchable. Original energy, mood and weed balance remains the default. Manual par editing and drag-to-build are not included. No original game files are bundled.

## 0.1.16 - 2026-10-16

- Bundled clubhouse art is delivered through the existing updater while preserving user HD packs.
- Added the approved Parkland clubhouse model and garden, with all four views and original-cadence animated flags and birdbath water. Existing HD art stays available; Original textures retain the original building.

- Restored the original assigned golfer clothing colours after repairing lost palette-call arguments in the translated game.
- Saved courses open over the clubhouse, with tee and map-centre fallbacks when needed, avoiding empty black starting views on expanded courses.
- Modern course hints and placement, purchase and removal labels now use the readable native typography. Original text options remain available.

Existing loading improvements, HD chooser pictures and landmark benefit descriptions are retained. Original energy, mood and weed balance is unchanged. Original game data is not included.

# Changelog

## 0.1.14 - 2026-10-15

Faster startup and course creation, with smooth loading progress.

- Removed avoidable pauses and repeated work while loading game assets.
- Reduced new-course loading time by 34 percent in repeated warm 4K tests, from a median 2.0 to 1.3 seconds compared with the preceding fast-loading candidate.
- Reused terrain calculations within each rebuild and decoded initial ground images in parallel, preserving course generation, random state and full image quality.
- Loading bars now move smoothly between real progress updates without adding a minimum wait.
- Original loading paths remain available through the performance switches.

Controlled cold-cache timings are not available. Generated maps and simulation state, save/reload and serial-versus-parallel image results were checked. No original game files are included.

## 0.1.13 - 2026-10-15

Original landmark benefits are visible again.

- Fixed: the modern landmark chooser shows the original benefit alongside the name and price, and in hover tips for available and locked designs.
- Original prices, unlock requirements and landmark effects are preserved. The previous modern text remains available with fixes.landmark_perks=0.

Original energy, mood and weed balance is preserved. Qualification uses focused checks and hidden game runs; the full 91-stage regression remains incomplete at 35/91.

## 0.1.12 - 2026-10-15

Sharper object pictures in the build interface.

- Fixed: bench, landmark, flower-bed, scenic-tree and scenic-bridge choosers use the existing HD art pack when available.
- Fixed: Course > Extras uses complete object pictures for the five design buttons.
- Original art and interface choices remain available. Original dark golfer labels are retained by design.

Original energy, mood and weed balance is preserved. No new artwork or original game data is bundled.

## 0.1.11 - 2026-10-15

Cleaner reports, Home Site previews and dialogs.

- Fixed: report tabs keep their modern panel visible while opening the next page.
- Fixed: Home Site shows the original lot value, clearing cost, preparation cost and profit in the modern placement card.
- Fixed: Hire and Save dialogs suppress old purple panels underneath the modern interface.
- Fixed: rapid Your pro/Staff switching and repeated Practice clicks keep old controls out of the modern interface.

Original energy, mood and weed balance is preserved. Qualification uses focused checks and hidden game runs. The full 91-stage regression remains incomplete at 35/91. AI/crowding, timing, energy, weeds, art preferences and other unresolved reports remain open. Original-interface behavior remains available.

## 0.1.10 - 2026-10-15

Pro scorecards and steady placement.

- Fixed: Your pro can open the live scorecard while playing, including the current stroke count on the back nine.
- Fixed: modern shot choices stay visible and respond when Your pro is reopened while paused; pause stays active.
- Fixed: landmarks and scenic bridges remain selected for repeated placement. Set ui.repeat_amenities=0 to restore single placement.

Qualification uses focused checks and hidden game runs. The full 91-stage regression remains incomplete at 35/91. AI/crowding, timing, energy, weeds, report transitions and other unresolved reports remain open. Original-interface behavior remains available.

## 0.1.9 - 2026-10-15

Practice screens and shot choices stay clear.

- Fixed: Practice no longer draws legacy skill text beneath the modern course interface.
- Fixed: the modern pro shot-choice tray stays open through a shot, keeping the next shot's choices available. Escape and explicit dismissal remain available.
- Fixed: the active target hole keeps its original blinking highlight with HD artwork, preserving its brightening effect.

Qualification uses focused checks and hidden game runs. The full 91-stage regression remains incomplete at 35/91. AI/crowding, timing, energy, weeds and other unresolved reports remain open. Original-interface behavior remains available.

## 0.1.8 - 2026-10-15

Clearer pro and report screens, with safer updates.

- Changed: Top Ten Designers uses a native panel while preserving the original scores and original-mode board.
- Fixed: clubhouse pairing shows each golfer once and keeps selection, Cancel and Start working through the original match logic.
- Fixed: the Skills page opened before a Match clears old HUD badges before drawing.
- Fixed: Hole Stats transitions keep the native panel and world labels consistent.
- Fixed: the updater rejects empty or unreadable staged programs and verifies both installed launcher copies.
- Fixed: failed stage cleanup stops preparation; incomplete rollback retains recovery files and does not restart a partially restored game.
- Fixed: manual setup preserves existing mod profiles and custom mod files while installing missing defaults.

Updating from 0.1.4, 0.1.5 or 0.1.6: download this ZIP and run Setup.cmd manually once, choosing your existing Remastered install folder. If your current game executable is empty, use the same manual install path.

The game checks GitHub for update metadata automatically unless update checks are disabled. Download and installation happen only after you choose Update now. Game files and saves are not uploaded.

Qualification uses focused checks and hidden game runs. The full 91-stage regression remains incomplete at 35/91. AI/crowding and other open reports remain under investigation. Updater checks do not establish power-loss or hard-kill durability.

## 0.1.7 - 2026-10-15

Updater repairs, clean shadows and clearer original-interface controls.

- Fixed: the updater can finish applying files and restart the game after the native launcher exits.
- Fixed: the dark rectangular patch beneath the practice flag and golfer highlights now follows the original oval shadow mask.
- Fixed: the cart-path control stays below the original money, fun and skill bars at different rendering sizes.
- Added: a Rotate (Tab) button beside the original building tray. Tab and Escape retain their original actions.
- Changed: the end-of-year summary uses a centered Frosted Mint page with a working Continue button.
- Added: an optional community-theme importer for the supplied story, pro and celebrity ZIPs. It validates files, protects existing themes and keeps the original content available.

Updating from 0.1.5 or 0.1.6: download this ZIP and run Setup.cmd manually once, choosing your existing Remastered install folder. The older in-game updater can exit before it applies an update.

Qualification uses focused checks and hidden game runs. The full 91-stage regression remains incomplete. AI/crowding and other open reports remain under investigation.

## 0.1.6 - 2026-10-14

Clearer shot previews and fixes for Options, dialogs and award signs.

- Fixed: HD course textures stay stable while Options is open, through rapid tab changes and when closing it.
- Fixed: shot previews reach the native renderer after the original game has calculated their flight points.
- Changed: the modern shot buttons keep a clearer white flight path, visible sample points and a small landing marker. The arrow stops at its actual final point.
- Fixed: shot availability reads the ball's actual terrain position.
- Fixed: award plaques retain their colors and draw a shadow instead of a bright green patch.
- Fixed: numeric date hints display a readable calendar date in a compact popup.
- Fixed: golfer profile category labels no longer open the saying editor. The saying text remains editable.
- Changed: the exit option says Return to Main Menu.
- Fixed: archive extraction failures reach clear recovery instructions in Windows PowerShell, including Windows versions without LZMA support. Extract those archives with 7-Zip and select their disc image.

## 0.1.5 - 2026-10-14

Clearer building controls and more reliable rendering and settings.

- Fixed: long water-path bridges, corners and shore joins stay connected in every camera rotation.
- Fixed: the first real custom theme folder is discovered, and long theme lists scroll with reachable selection buttons.

- Fixed: build-tab and Escape transitions retain the last complete course frame instead of briefly showing a different texture layer.
- Fixed: the old golfer-card artwork no longer appears behind its native replacement, including HD textures.
- Fixed: resent terrain textures replace their existing cache entry after a successful upload, avoiding duplicate allocations.
- Fixed: failed UI texture uploads preserve the previous image and retry; font, text-buffer and PNG allocation failures are handled safely.
- Fixed: Windows file listings include courses and files beyond the old 512-entry cutoff.
- Fixed: mod profiles, overrides and options preserve the previous file when writing or replacement fails.
- Fixed: malformed WAV format chunks and invalid sample rates are rejected; local mix recordings finish their headers on shutdown.
- Fixed: save/snapshot routing matches complete directory names. Similar names remain in the game folder.
- Fixed: installer image parsing rejects incomplete records and invalid PE headers without changing the existing-folder installation workflow.
- Fixed: construction tray retention follows the armed tool; ordinary course clicks and explicit Escape still dismiss controls.
- Added: translation refuses mismatched portrait-fix anchors instead of silently dropping those repairs.
- Reviewed: all 15 open contributor PRs. Useful changes from #2, #3, #4, #5, #6, #7, #10 and #12 were adapted; existing fixes and unverified developer tools were kept separate.

- Changed: cart-path help uses a lighter tint and leaves buildings and the course background unobscured. Building connection warnings remain readable.

- Changed: one supported course layout, retaining the selected Corners toolbar and stats. Alternate toolbar and course-screen layout choices are removed from Options.
- Fixed: selecting a building no longer draws a second placement/Rotate card over its open tray. Placement help remains available when the tray is closed.

- Fixed: rapid zoom changes remain smooth through short rendering delays.

- Fixed: message history remains readable and clickable while cart-path help is enabled. Closing history restores the path controls.

- Fixed: closely spaced notices are preserved in message history, including repeated accepted notices.

- Fixed: pathway and landmark placement outlines stay aligned with the ground after smooth camera movement. The same correction applies to screen-space guide lines.
- Fixed: employee work zones support coordinates 128 and above on large maps, while preserving legacy negative targets and existing save bytes.

## 0.1.4 - 2026-10-13

Staff expansion and safer play. More setup choices, cleaner controls, and fixes for saves, reports and course details.

- Changed: staff starts at the original limit of 20. Options > Gameplay can raise it to 100; existing staff survive lowering the limit and saving/loading
- Fixed: a busy save-name box no longer shows the old moving text strip
- Fixed: temporary text strings are terminated before font measurements, preventing a verified invalid read
- Fixed: failed mod-record writes no longer emit a successful completion receipt
- Fixed: Esc closes the active layer in order, build trays stay open after placement, cart shadows align, and uncovered weeds offer an Open staff notice
- Fixed: tee-to-cup lines align at both ends, pro profiles distinguish adults and children, and the Best Hole award plaque is readable
- New: setup can use an existing SimGolf installation folder as well as a disc image, with checked files and a separate required version 1.02 program
- Fixed: tournament camera cleanup restores the original course tiles, including after save/load; Career can place the clubhouse automatically or leave it for manual placement
- Fixed: the pro shot readout and pro export use the current game values and chosen save name
- Fixed: No thanks on the land-purchase page keeps your money, with the pointer held on the intended exit control
- Fixed: additional verified table, animation and shot-cache bounds guards (switch fixes.re_bounds)

- Fixed: the browser development build compiles with the default pro skill settings again

- Fixed: the first dialogs and reports now use the new interface from their first visible frame

- New: a Mod Manager (Mods on the start menu, in Options,): search, sort, filters, load order, profiles, conflict and missing-mod warnings, changes apply on restart
- The property map legend says "Can't afford" instead of "Too dear"
- New: an Updates panel on the start menu shows what is new and can check for a new version (Update now checks the download before installing; turn the check off in Options)
- Fixed: a building being placed hung off to one side of the mouse; the middle of the building now sits under the pointer ([ui] place_center=0 keeps golf's corner placement). Buildings that turn get a Rotate button while placing
- New: 16 painted badges for the properties on the map list ([ui] map_badges=original keeps golf's emblems)
- Changed: the pro works like the original game again: no pro popup at a career start, Edit pro from People, Practice opens the skill page; Look buttons (skin, hair, shirt, pants) on Create your pro now work, and the old profile and skill screens no longer show behind the new pages
- Fixed: Time to Play in the course report climbed every game year (past 5 hours on small courses, so the tournament check failed). Hole 1's start time read only one byte of the game clock. Found and diagnosed by cvanderlinden (issue #2, PR #3). Saves with an inflated hole 1 are repaired when they load, and golfers already on hole 1 have truncated start ticks re-stamped (switch fixes.hole_time)
- Fixed: a few sounds that never played because their file names differ a little from the installed files (lake, alligator, marshal and others)
- Fixed: three counters in the course map summary were read as one byte, wrong above 127 on big maps
- Fixed: updating replaced your own mods.ini; an update now keeps it and ships the new defaults as mods.ini.default
- Fixed: a crash or power cut while saving could wreck the old save; saves are written to a temporary file and swapped in only when complete ([fixes] safe_saves)
- Fixed: a crash when quitting (the same translation fault sat at 29 places in the game)
- Fixed: sound went silent for good after unplugging headphones or changing speakers ([fixes] audio_recover)
- Fixed: memory overruns when every staff slot is full, with a very long save-file list, or with a broken sprite or head number ([fixes] bounds)
- Fixed: the No Dandelion landmark checked the wrong spot when weeds grew, so it did not protect the tiles around it ([fixes] no_dandelion)
- Fixed: robustness: clicks are never dropped under heavy input, text is never cut mid-character, art that fails to load retries, stricter mod setting numbers, and the installer refuses damaged discs instead of crashing
- Fixed: the old 2002 menu and loading screen flashed at startup and after choosing a property (Build here). A clean loading card now covers every frame until the new screens are ready

## 0.1.3 - 2026-10-13

Playability fixes: everything from the original game reachable in the new interface.

- Fixed: no way to create your pro or spend skill points in the new HUD. A new career now opens pro creation, People has a "Your pro" tab (Create pro, Profile, Skills, Practice, Match, Tournament), and accomplishments offer the three skill points again
- Fixed: the pro profile at a career start was slow (about a second per click) and led to the tiny old skill screen. It is now "Create your pro" with clear steps, clicks register at once, and a new skill points page has big - and + buttons and a points counter
- New: each accomplishment gets a clean page (trophy name, a photo of your course with its date, Continue to your 3 new skill points) instead of the half-screen wooden board; a crash when the trophy history was full is fixed
- New: an HD golf-ball globe on the property map, in the new look
- Fixed: backing out of the theme packs reset the theme; menus lay out text much faster
- Fixed: the female head crash from the official 1.03 patch, ported
- Fixed: dark see-through blobs at cliff corners with the HD art (rock chips drawn as shadows)
- Fixed: a dark wedge behind waterfalls; golf's own waterfall spray is back
- Fixed: an old popup frame showing beside the new Options menu
- Fixed: a dark pixelated dot following the ball; the ball shadow is softer
- Fixed: trees, palms and forests vanished at the farthest zoom
- Fixed: the People tab had no golfer or staff list. Golfers now lists everyone with their mood and hole (click to jump to them), and Staff lists every employee with Hire, Fire, Move and Rename
- Fixed: landmarks could not be placed, and benches, flower beds, scenic trees and bridges gave a random design. A chooser now shows a picture of every design, with Rotate (Tab); greens and the clubhouse get Rotate too
- Fixed: building upgrades greyed out one level early; the N key (cancel match) was taken by the name tags toggle (name tags are now Shift+N)
- New: cart path help (path view on Y, no-path markers), a tiny ball splash in water
- Pro skills can grow past 100 percent on 18-hole courses

## 0.1.2 - 2026-10-12

Crash fix.

- Fixed: the game could crash a minute or two after loading a course, while drawing golfer portraits (also in 0.1.0 and 0.1.1)

## 0.1.1 - 2026-10-12

Fixes and small upgrades.

- Fixed: with the HD art on, parts of the old 2002 HUD showed underneath the new course HUD
- New HD start menu logo with Remastered built in ([ui] logo=original brings back the old one)
- New golfer profile page (Profile button on the golfer card): edit the bio, see everything the golfer says; the year-end land purchase map in the new look
- Smaller golf ball (about 25 percent), each golfer plays their own ball colour, smooth fading trail; Options, Gameplay has Ball size, Ball colours and Ball trail

## 0.1.0 - 2026-10-12

First public build.

- Native Windows program for the translated game: runs at any resolution, borderless full screen, smooth scrolling and zoom
- Frosted Mint menus, dialogs, report panel and course HUD; Options page
- Round HD golf ball, golfer names and speech bubbles
- Optional HD art pack (separate download)
- Mods: data tables for prices, personalities and difficulty
- One-click installer that unpacks your own game files
