# Video Maximizer (Brave / Edge / Chrome extension)

Fills the browser window with the video (YouTube, Twitch, Yle Areena, SharePoint and most other players) and hides the site UI and most of the browser UI, while staying in windowed mode.

## Install
- **Brave**: open `brave://extensions`, turn on **Developer mode** (top right), click **Load unpacked**, pick this folder
- **Edge**: open `edge://extensions`, turn on **Developer mode** (left side), click **Load unpacked**, pick this folder
- **Chrome**: same as Brave, at `chrome://extensions`

## Use
- **Alt+Shift+V**: maximize the video / restore it
- **Esc** or **double-click the video**: restore
- On YouTube: the button in the player controls, just left of the fullscreen button
- On YouTube: **double-click the video** to maximize (instead of YouTube fullscreen)
- Also works by clicking the extension's toolbar icon
- Change the shortcut at `brave://extensions/shortcuts` (Edge: `edge://extensions/shortcuts`)

## What happens
- The biggest (playing) video on the page fills the whole page; everything else is hidden
- YouTube: the bare video fills the window, with the extension's own timeline
- Other sites (Twitch, Yle Areena, SharePoint / Stream, ...): the site's whole player fills the window, so its own controls and subtitles keep working
- Videos inside iframes (embedded players) and inside shadow DOM are found too
- Live streams: drag-scrubbing is off (nothing to scrub)
- The tab moves into a bare popup window, same size and position, with no tabs, toolbar or bookmarks bar
- Restoring puts the tab back where it was
- YouTube keyboard keys (space, arrows, J/K/L, M) still work
- YouTube: move the mouse and a timeline shows at the bottom with a playhead, time, and YouTube's "most replayed" heat map; it fades after 2.5 s
- Click or drag on the timeline to seek
- Hold the left mouse button on the video and drag left / right to scrub (full window width = whole video)
- Hold **Shift** while dragging to scrub 10x slower, for precise positioning (works on the timeline too)
