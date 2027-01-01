# Video Max (Brave / Edge / Chrome extension)

Fills the browser window with the video (YouTube, Twitch, Yle Areena, SharePoint and most other players) and hides the site UI and most of the browser UI. The video goes full screen on the monitor the browser window is on.

## Install
- **Brave**: open `brave://extensions`, turn on **Developer mode** (top right), click **Load unpacked**, pick this folder
- **Edge**: open `edge://extensions`, turn on **Developer mode** (left side), click **Load unpacked**, pick this folder
- **Chrome**: same as Brave, at `chrome://extensions`

## Update
When a newer version is out, a notice shows on YouTube. (The extension reads the version number from this GitHub repo at most every 6 hours.)

Press **Install the update** in the notice. The extension downloads the new files from this repo, writes them into its own folder and restarts.

The first time, the browser needs two things:
- **Brave only**: open `brave://flags/#file-system-access-api`, choose **Enabled** and press **Relaunch** (the update page has a button for this)
- Choose the folder Video Max is in. If the browser asks later, choose **Allow on every visit** and then **Save changes**

In a git folder the replaced files are kept in `old-version`.

By hand:
1. Download [the newest version](https://github.com/CommandoJohn/video-maximizer/archive/refs/heads/main.zip) and unzip it
2. Copy the files over the old ones, into the same folder
3. Go back to YouTube and press **Restart now** in the notice. (Or press the reload arrow on the extensions page and reload YouTube)

## Use
- **Alt+Shift+V**: maximize the video / restore it
- **Esc**, **double-click the video**, or (YouTube) the button at the bottom right corner: restore
- On YouTube: the button in the player controls, just left of the fullscreen button
- On YouTube: **double-click the video** to maximize (instead of YouTube fullscreen)
- **Double-click near the left / right edge** (about a fifth of the picture) to jump 5 s back / forward, maximized or not. On YouTube the area shows faintly as long as the mouse is on it, and each further quick click jumps 5 s more
- Also works by clicking the extension's toolbar icon
- Change the shortcut at `brave://extensions/shortcuts` (Edge: `edge://extensions/shortcuts`)

## What happens
- The biggest (playing) video on the page fills the whole page; everything else is hidden
- YouTube: the bare video fills the window, with the extension's own timeline
- Other sites (Twitch, Yle Areena, SharePoint / Stream, ...): the site's whole player fills the window, so its own controls and subtitles keep working
- Videos inside iframes (embedded players) and inside shadow DOM are found too
- Netflix, Disney+, Prime Video and HBO Max: dragging and edge double-clicks do not seek, because their players can stop with an error. Use the site's own controls; a double-click anywhere restores
- Twitch: a streamer's own add-ons on the picture can be seen but not clicked while maximized
- Live streams: drag-scrubbing is off (nothing to scrub)
- The tab moves into a bare full screen window on the same monitor: no tabs, toolbar, title bar or taskbar. Going back restores the browser window's old size and place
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
- YouTube: **thumbs up / down** with numbers and the share of likes. They press YouTube's own buttons, so the vote goes to your account. YouTube does not publish dislikes: that number is an estimate from [Return YouTube Dislike](https://returnyoutubedislike.com)
- YouTube: **save to a playlist**. The arrow opens all the playlists of your own YouTube account, and the star there chooses the quick list. The ribbon button saves the video to the quick list or removes it; before you have chosen one, it opens the playlists
- YouTube front page and search: likes and the share of likes on each video's thumbnail (green from 95 %, orange under 80 %; not on shorts or playlists), also from Return YouTube Dislike. The service is sent the ids of the videos you maximize and of the thumbnails on your screen, without cookies
- YouTube: the **lock** button gives the window the video's shape (no black bars). After you resize the window it snaps back to that shape. The choice is remembered
- **Right-click** while maximized: a menu of the most used actions (copy link, copy link from this point, save to the quick list, all playlists, save picture, subtitles, like, leave). Only what works on the site is listed. **Shift + right-click** opens the browser's own menu
- **Copy the link**: the link button copies the video's address, and the one next to it ("from 1:23") a link that starts from this point. On YouTube they are in the row under the timeline, on other sites at the top right when the mouse moves. Starting from a point works on YouTube, Twitch recordings, Vimeo and SharePoint / Stream; on other sites the plain link is copied and a message says so
- YouTube: the **camera** button saves the current picture as a full-size PNG in the folder `Video Max` inside the browser's download folder (extensions cannot save anywhere else). To have the pictures in Pictures instead, make a folder link once per computer:
  - Windows (PowerShell): `mkdir "$HOME\Pictures\Video Max"; New-Item -ItemType Junction -Path "$HOME\Downloads\Video Max" -Target "$HOME\Pictures\Video Max"`
  - Mac: `mkdir -p ~/Pictures/"Video Max" && ln -s ~/Pictures/"Video Max" ~/Downloads/"Video Max"`
- YouTube: sponsors, self-promotion, subscribe reminders and intros are skipped everywhere on YouTube, maximized or not, and shown in color on the timeline. The skip button in YouTube's player (or **SKIP** when maximized) chooses which. To watch one anyway, press **Undo** in the notice, go back or click into it. Marks come from [SponsorBlock](https://sponsor.ajay.app) (CC BY-NC-SA 4.0); only 4 characters of the video id's hash are sent there, not the id
- Click or drag on the timeline to seek
- Hold the left mouse button on the video and drag left / right to scrub (full window width = a quarter of the video, 2 to 15 minutes). Going to the end stops there and does not start the next video
- Hold **Shift** while dragging to scrub 10x slower, for precise positioning (works on the timeline too)
