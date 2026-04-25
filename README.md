# Instagram DM Reel Range Downloader (Chrome Extension)

This extension supports two download modes:

- DM mode: scans the currently open Instagram DM thread, finds reel links shared between a start and end date, then downloads the reel videos.
- Normal reels mode: starts from an open reel page, scrolls to next reels, and downloads the number of reels you set in the popup.

## What it does

- Works on `https://www.instagram.com/direct/*` pages.
- Lets you choose start/end date in the popup.
- Lets you switch between DM date-range mode and normal reels count mode.
- Remembers your last date range and settings.
- Scrolls up through chat history to collect reel links in the date range.
- Scrolls through normal reels and collects the requested count.
- Resolves reel video URLs and downloads `.mp4` files.
- Shows live scan and download progress in the popup (percent bars + activity feed).
- Shows scan status with chat name and diagnostics if no reels match (seen links, in-range links, missing timestamps).
- Job continues in the background even if popup is closed.

## Install

1. Open Chrome and go to `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this project folder.

## Use

1. Open Instagram web and log in.
2. Click the extension icon.
3. Choose mode:
4. DM mode: open the DM thread, set start/end date, click **Find & Download Reels**.
5. Normal reels mode: open a reel URL (for example `/reels/<id>/`), set reel count, optionally set **Max scroll steps** to control scan depth, then click **Scroll & Download Reels**.
6. Set **Download folder** (for example: `MyReels/FriendA`).
7. Optional: enable **Ask where to save each file**.

Downloads are saved to your Chrome Downloads location inside the folder you set in the popup.

## Location controls

- **Open Location**: opens your current Downloads folder.
- **Select Location**: opens Chrome download settings so you can change the main download directory.

## Notes and limitations

- Instagram frequently changes DOM structure. If the collector misses items, selectors in `src/content.js` may need adjustment.
- Some reels can fail if deleted, private, geo-restricted, or if Instagram changes page formats.
- If you ever see `Could not establish connection. Receiving end does not exist.`, refresh the Instagram DM tab and run again. This commonly happens right after loading/updating the extension.
- Chrome extensions cannot force an arbitrary absolute path on your PC for security reasons. They can save inside your configured Downloads folder (including subfolders).
- Use responsibly and respect Instagram terms and applicable copyright laws.
