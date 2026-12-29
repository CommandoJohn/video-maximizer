# Video Max (Brave / Edge / Chrome extension)

Fills the browser window with the video (YouTube, Twitch, Yle Areena, SharePoint and most other players) and hides the site UI and most of the browser UI, while staying in windowed mode.

## Install
- **Brave**: open `brave://extensions`, turn on **Developer mode** (top right), click **Load unpacked**, pick this folder
- **Edge**: open `edge://extensions`, turn on **Developer mode** (left side), click **Load unpacked**, pick this folder
- **Chrome**: same as Brave, at `chrome://extensions`

## Use
- **Alt+Shift+V**: maximize the video / restore it
- **Esc**, **double-click the video**, or (YouTube) the button at the bottom right corner: restore
- On YouTube: the button in the player controls, just left of the fullscreen button
- On YouTube: **double-click the video** to maximize (instead of YouTube fullscreen)
- **Double-click near the left / right edge** (about a quarter of the picture) to jump 5 s back / forward, maximized or not. On YouTube the area shows faintly for a moment when the mouse comes on it, and each further quick click jumps 5 s more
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
- YouTube: move the mouse and a timeline shows at the bottom with a playhead, time, and YouTube's "most replayed" heat map (when YouTube has one); it fades after 2.5 s
- YouTube: a preview thumbnail shows above the timeline when the mouse is on it, and while scrubbing
- YouTube: volume slider with percent and a mute button, at the bottom right under the timeline
- YouTube: **mouse wheel** down brings in the title, description and comments; the picture shrinks and stays at the top. Wheel up, Esc or a double-click on the picture brings it back to full size
- YouTube: **Shift + mouse wheel**, or the wheel on the volume slider, changes the volume (5 % per notch), with the percent shown big
- YouTube: play / pause and 10 s, 30 s and 2 min back / forward buttons under the timeline (30 s and 2 min only when the window is wide enough)
- YouTube: chapter borders on the timeline, and the chapter's name under the preview thumbnail
- YouTube: **CC** button (or C) turns subtitles on / off; they are shown in large text. Off by default, and the choice is remembered
- YouTube: every video plays in its best quality ("Premium" when your account has it), maximized or not. If you pick a quality in YouTube's own menu, that choice stays in the tab until you reload the page. The label is next to the camera button when maximized
- YouTube: the **lock** button gives the window the video's shape (no black bars). After you resize the window it snaps back to that shape. The choice is remembered
- YouTube: the **camera** button saves the current picture as a full-size PNG
- YouTube: sponsors, self-promotion, subscribe reminders and intros are skipped everywhere on YouTube, maximized or not, and shown in color on the timeline. The skip button in YouTube's player (or **SKIP** when maximized) chooses which. To watch one anyway, press **Undo** in the notice, go back or click into it. Marks come from [SponsorBlock](https://sponsor.ajay.app) (CC BY-NC-SA 4.0); only 4 characters of the video id's hash are sent there, not the id
- Click or drag on the timeline to seek
- Hold the left mouse button on the video and drag left / right to scrub (full window width = whole video)
- Hold **Shift** while dragging to scrub 10x slower, for precise positioning (works on the timeline too)
