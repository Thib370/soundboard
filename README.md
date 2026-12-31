# DAMY (formerly Soundboard Mic)

Windows soundboard (Electron) that plays sounds into a **virtual microphone**, so Discord / Teams / any call app hears them. Plays local files or audio downloaded from YouTube / web URLs.

## Features
- Sound grid: add local files (mp3, wav, ogg, m4a, flac) or paste a YouTube/web URL (downloaded with `yt-dlp`, auto-fetched on first use).
- Click a sound to play, click again to stop. Per-sound **■ stop**, **Stop all** (cuts immediately).
- **Folders**: tabs (All / Unsorted / your folders) to show only the sounds you want; create, rename, delete folders (deleting moves sounds to Unsorted); move a sound with its dropdown. **List view** toggle (compact rows) or grid. New sounds, recordings and imports go into the folder you are viewing. Hotkeys still follow the global order of all sounds.
- **rename** a sound (Enter saves, Esc cancels, empty name ignored).
- **● Record**: record your own sample from the selected Real mic (max 60 s, optional name); it is saved as a new sound.
- Per-sound **boost** slider (×0.2 to ×4, default ×1.2, saved) for quiet samples that don't trigger voice detection; a limiter on the mic path prevents clipping.
- Outputs: **Send to mic** (virtual cable), **Monitor** (what you hear in your headphones: Off / Sounds only / Sounds + my voice / My voice only), volume.
- **Mix my real mic**: on by default and remembered. Sends your voice with the sounds to the virtual mic. What you hear is set separately by **Monitor**; including your voice there needs headphones (speakers would feed back).
- Live routing diagram: what plays, where it goes, level meters, real device names, and the input name Discord/Teams must select.
- No global hotkeys (nothing is captured while other software has focus). Mic mute: 🎤 button (call, optional headphones too), voice "mute my mic", `sb.js micmute|micunmute`.

## Hub: tray, Home dashboard, background services
- **Tray**: closing the window hides DAMY to the tray (menu: show/hide, Home, stop sounds, *Start with Windows*, Quit). `Ctrl+Alt+D` shows/hides it from anywhere. Single instance: launching it again just shows the window. Autostart starts it hidden (`--hidden`).
- **Home tab** (first tab, `Ctrl+1`; Soundboard `Ctrl+2`, PROne `Ctrl+3`): services (PROne backend, opencode serve, bridge, Teams), alerts (Teams mentions + PROne `/api/status` warnings), GitHub (review requests, my PRs, last CI runs of the 4 most recently pushed repos or `dashboard.repos` in config.json), now playing, quick actions.
- **Services**: every 15 s DAMY health-checks `127.0.0.1:8000/api/health` and `127.0.0.1:4096`; when down it runs `wsl.exe -e systemctl --user start prone-backend|opencode-serve` with backoff (10 s doubling, max 10 min). It never stops or kills anything; the units keep their own bind addresses. Disable per service with `"dashboard": {"services": {"prone": {"autoStart": false}}}`. Log: `%APPDATA%\soundboard-mic\services.log`.
- **GitHub** is read-only through `gh` inside WSL (its own login); the token never enters DAMY, links open only for `https://github.com/`.
- Code layout: `src/models` (state/services), `src/controllers` (IPC, tray), `views` (renderer pieces). `npm test` runs the node:test suite.

## PROne tab
Top bar: **Soundboard** (default) | **PROne** (`Ctrl+1` / `Ctrl+2`), plus an always-visible **■ STOP**. The PROne tab embeds the PROne site in a sandboxed view (own persistent profile, no access to the app). Addresses (LAN, Tailscale…) are set with ⚙ (comma separated, stored in `config.json` `prone.urls`, default `http://192.168.1.11`); the first one that answers is used, the dropdown switches manually, ⟳ retries. Each address is added to the bridge allow-list and the page is opened already paired. Other sites open in the system browser.
**Audio → soundboard** (⚙ checkbox, on by default): `<audio>`/`<video>` playback of the PROne page is captured as PCM and mixed into the Sounds path, so *Send to mic*, *Monitor*, volume, mute and STOP/Esc apply. Playback uses a ring-buffer worklet (drift compensation, rebuffer on underrun). Limits: cross-origin media without CORS (e.g. YouTube iframe) and Web Audio games stay on the default output; ~300 ms added latency (grows up to 1 s on underruns).
**Detachable windows**: **⧉ Pad** (top bar) opens a floating sound pad: always on top, does not take focus (click a sample while gaming or in a call), one folder per pad (picker in the pad, or *All sounds*), its own **■** stop, **–** collapse to a title strip and **✕** close (frameless: drag by the ⠿ strip, resize from the edges; OS minimize/close buttons don't work on non-focusable windows). Open as many as you like; position, size and folder are saved and restored at launch, closing a pad forgets it. Samples play through the main window's engine (routing, volume, STOP apply). **⧉** next to ⟳ pops the PROne view out into its own window (audio routing kept); closing that window docks it back. Closing the main window closes all of them.

## Teams mention approval (local, free)
Three cards: **Teams** (connection status + Run / Plugin buttons), **Alerts** (messages that mention you, newest first) and **Current call** (call name, a warning when your Teams mic is muted, and quick-play buttons for your reply samples). All settings are under *Advanced Teams settings*. The app attaches to a Chrome you start with its button (debug port 9222, own profile in `%APPDATA%\soundboard-mic\chrome-teams`), reads Teams **live captions** through `playwright-core`, and when an alias (Thib, Thibault, ...) is spoken by someone else it shows an always-on-top popup: **Approve** plays the first sample of the chosen *Reply folder*, other samples can be clicked, **Cancel** dismisses. Keys: `Ctrl+Alt+Enter` approve, `Ctrl+Alt+Backspace` cancel. Nothing is ever sent without approval. Cooldown and popup timeout are configurable; "Ignore my own name" uses your Teams display name. No model, no API, nothing leaves the PC.
One click: **▶ Run Teams** connects to Teams through your Brave browser (steps are shown in the app the first time) and turns listening on; **■ Stop Teams** disconnects.
**▶ Run Teams** (default) uses your own browser (Brave) through the *Playwright MCP Bridge* extension: the app starts `npx @playwright/mcp --extension` and reads the Teams tab through it (needs Node/npx and the extension; approve the connection in the browser if asked, or paste the extension token in *Advanced Teams settings > Plugin token*, stored only in your local config). Same popup, same approval. Caption selectors may need updating when Teams changes its page. Voice approve/cancel (local) is not built yet.

## Live-call layout
A sticky bar always shows the send state: **MIC OFF** (grey), **ON AIR** (pulsing red: send is on and Teams shows you in a call and unmuted), **SEND ON · MUTED IN TEAMS** (amber), **SEND TO MIC ON** (Teams call not detected). The big red **STOP** (bottom right) and the **Esc** key cut all sounds. Per-sound boost / move / rename / remove are hidden until you click **✎ Edit** (remove asks for confirmation). Double-clicks on a sample are ignored for 250 ms. Setup, import and folders are in a collapsed section at the bottom.

## ☀ Morning brief (Teams, local and free)
At app start (switch: *Advanced Teams settings > Brief at app start*) the app opens Brave, Edge or Chrome (first found) with its own profile, reads Teams and shows a card: **unread chats** (via Teams' own *Unread* filter, put back afterwards), **today's meetings** (Calendar app, then back to your previous view; meetings with a Teams link are marked 🔗) and a short **summary from a local model** (Ollama, `qwen2.5:7b`; change it with `teams.model` in `config.json`). If Ollama or the model is missing you just get the plain list. Nothing leaves the PC and the brief is not saved to disk. First time: sign in to Teams in the opened browser. **refresh** re-reads. Calendar is read only in *Run Teams* mode, not through the plugin.
Install Ollama once: `winget install Ollama.Ollama`, then `ollama pull qwen2.5:7b` (about 4.7 GB).

## WSL-only mode (no Electron, no audio): `daemon.js`
If you only need the Teams connection, run from WSL: `cd /mnt/d/DEV/soundboard-mic && node daemon.js` (or `npm run daemon`). It starts your Windows Brave/Edge/Chrome with its debug port (same profile as the app, so you stay signed in; WSL reaches Windows ports through mirrored networking), reads Teams, builds the morning brief with Ollama, tracks mentions in live captions, and serves the PROne Soundboard page through the bridge (it prints the pairing link). `node daemon.js --once` (`npm run brief`) just prints the brief and exits. Settings: `~/.config/soundboard-daemon/config.json` (aliases, model, endpoint). Needs only `playwright-core` and `ws`, no Electron. There is no audio or hotkey in this mode: for samples into a call you still need the Windows app with VB-Cable.

## PROne website bridge
The app runs a small server on `127.0.0.1:8790` (falls back to 8791/8792; this PC only). In *Setup > PROne website link* it shows a pairing code and a **Copy link** button. Opening that link in your browser pairs the PROne Soundboard page, which then mirrors the app (Teams state, alerts, call, your samples) and plays samples **through the app** (so they reach the virtual mic). Allowed page origins: the NAS (`http://192.168.1.11`), `localhost:4200`, plus any you add with **Allow**. The bridge also refuses any request whose Host header is not loopback (DNS-rebinding guard). The page can only play a known sample or stop everything. Bridge settings live in `bridge.json` next to `config.json`. If two instances run, the page tries the next port when one refuses its code. The morning brief also shows on the page, for the Admin and Tib profiles only (interface filter, not a security barrier).

## Requirements
- Windows 10/11
- [Node.js](https://nodejs.org) 22 or newer (tested with 26)
- [VB-Cable](https://vb-audio.com/Cable/) virtual audio device (free, install as administrator, then reboot)

## Install and run
```
git clone https://github.com/Thib370/soundboard.git
cd soundboard
npm install
npm start
```
Run these from **Windows** (PowerShell), not WSL: `node_modules` holds the platform's Electron binary, so installing from WSL breaks it on Windows.

Optional: `npm run dist` builds a portable `.exe` (not tested). A desktop shortcut can point to `node_modules\electron\dist\electron.exe` with argument `.` and "Start in" set to the project folder.

## Setup (once)
The sound must go **into the cable**, not to your headset. Pick the plain `CABLE Input` entry (not "Default - …" / "Communications - …").

| Where | Setting | Value |
| --- | --- | --- |
| App | Virtual mic output | `CABLE Input (VB-Audio Virtual Cable)` |
| App | Send to mic | ticked |
| App | Monitor + Headphones | *Sounds only* (or your preference), your real headset/speakers |
| App | Mix my real mic + Real mic | ticked, your real microphone (so others hear your voice too) |
| Discord (Voice & Video) / Teams (Devices) | Input / Microphone | `CABLE Output (VB-Audio Virtual Cable)` |
| Discord / Teams | Output / Speaker | your real headset (never the cable) |

Also turn off noise suppression, echo cancellation and automatic input sensitivity in Discord/Teams for that input. If a sample is too quiet to trigger voice detection, raise its **boost** slider.

The two cable names look reversed but are correct: the app sends into *CABLE Input*, call apps read *CABLE Output*.
The app's routing diagram confirms it: the yellow line should read `Discord/Teams input must be: CABLE Output (…)`. If it says "Output is not the cable", the virtual mic output is still on a real device.

## Test the mic path
1. `Win+R` → `mmsys.cpl` → **Recording** tab → *CABLE Output* → **Listen** → tick *Listen to this device* → pick your headphones.
2. In the app, set **Monitor** to *Off*, tick **Send to mic**, click a sound: you should hear it and see the CABLE Output bar move. Untick *Listen to this device* afterwards.

## Troubleshooting
- "No virtual cable found": VB-Cable not installed, or no reboot since the install.
- `Electron failed to install correctly`: delete `node_modules`, run `npm install` again from Windows (check `npm config get ignore-scripts` is `false`).
- Nobody hears the sounds: Virtual mic output is not `CABLE Input`, Send to mic is unticked, or Discord/Teams input is not `CABLE Output`.
- Sounds fail to load / empty grid: delete `%APPDATA%\soundboard-mic\config.json` (a saved device that no longer exists can break startup).
- URL import fails: click **Update yt-dlp**; YouTube changes break old versions.
- Config and sounds live in `%APPDATA%\soundboard-mic` (open with `Win+R`).
  - `config.json`: sound list, names, boost values, settings.
  - `sounds\`: recordings (`rec-<id>.webm`) and URL downloads. The sound's name is only in `config.json`, not the filename.
  - Files added with **+ Add files** are not copied, only their path is kept: moving/deleting the original breaks that sound.
  - **remove** only removes the sound from the grid; its file stays in `sounds\` until you delete it by hand.

## Limits
- Windows only for real routing; WSL/Linux has no equivalent virtual device here.
- URL import has no start/end trim (would need `ffmpeg`).
- Download only audio you have the right to use.

## Voice commands (local)
The 🎙 button starts/stops recording the selected real mic → local Whisper (`%APPDATA%\soundboard-mic\whisper`: `Release\whisper-cli.exe` from whisper.cpp v1.8.2 + `ggml-base.bin`) → command parser (regex, Ollama fallback) → router → connector (`connectors/teams.js`; `connectors/discord.js` is a slot).
Examples: "in the guignole chat say hello", "play MIAOU", "mute", "unmute", "leave", "join the daily meeting". Chat send, join and leave are read back (Windows voice, your headphones) and wait for a spoken "yes". Typed commands: the box under the button, or `node sb.js voice "text"`. Log: `voice.log`.

## Teams on demand
Teams/the Playwright plugin no longer start with the app (`teams.autoStart` false). The first action that needs Teams (chat send, brief, join, leave, mute) connects, and the app disconnects after 5 min idle. ▶ Run Teams still connects manually. Speech runs in `voice-server.js` (plain Node, 127.0.0.1:8795; sherpa-onnx cannot load inside Electron).

## Speech-to-text engine
Primary: whisper.cpp `whisper-server` (CUDA build, `ggml-large-v3-turbo-q5_0`, port 8796, GPU) with a prompt for a French speaker (FR/EN, accented English) + the vocabulary hint. Fallbacks: Parakeet v3 (`voice-server.js`), then Whisper small/base CLI. Files in `%APPDATA%\soundboard-mic\whisper\` (`cuda\Release\whisper-server.exe`). First launch after a CUDA update can take ~45 s (JIT).

## Training tab
Guided FR/EN sentences (≈10 min): each recording is saved in `%APPDATA%\soundboard-mic\training\wav` and scored (WER) with every installed engine (whisper turbo GPU, Parakeet v3, Canary 180M, Cohere Transcribe). "Use best" picks the engine for your voice. Personal glossary (heard → meant) is applied to every transcript and fed to the model as a hint. Voice print (WeSpeaker CAM++ via the speech service): enroll from the recordings, optional "only react to my voice" with a threshold. Export a copy to any folder (e.g. the NAS) from the tab. Recordings never go in git.
