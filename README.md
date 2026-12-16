# Video Maximizer (Brave / Chrome extension)

Fills the browser window with the video (YouTube or any site) and hides the site UI and most of the browser UI, while staying in windowed mode.

## Install
1. Open `brave://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and pick this folder

## Use
- **Alt+Shift+V**: maximize the video / restore it
- **Esc** or **double-click the video**: restore
- On YouTube: the button in the player controls, just left of the fullscreen button
- Also works by clicking the extension's toolbar icon
- Change the shortcut at `brave://extensions/shortcuts`

## What happens
- The biggest (playing) video on the page fills the whole page; everything else is hidden
- The tab moves into a bare popup window, same size and position, with no tabs, toolbar or bookmarks bar
- Restoring puts the tab back where it was
- YouTube keyboard keys (space, arrows, J/K/L, M) still work
- Move the mouse: a timeline shows at the bottom with a playhead, time, and YouTube's "most replayed" heat map; it fades after 2.5 s
- Click or drag on the timeline to seek
- Hold the left mouse button on the video and drag left / right to scrub (full window width = whole video)
