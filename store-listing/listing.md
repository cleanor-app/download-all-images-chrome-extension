# Store listing: Download All Images

The API cannot write any of this. It is pasted into the dashboard by hand, once.

Target queries (Keyword Planner, extension-intent, 2026-07-14): the bulk-image-download
cluster is **14,040 searches a month across 11 keywords**: "chrome download images
extension", "chrome extension download image", "download image chrome extension", "web image
downloader", "bulk image downloader".

---

## Name (45 char limit)

```
Download All Images: Save Page Images to ZIP
```

## Short description (132 char limit)

```
Save every image on a page as one ZIP, in one click. Runs on your device, nothing is uploaded. No account, no watermark.
```

## Category

`Workflow & Planning`

## Detailed description

```
Save every image on a web page in one click.

Right-click the page and choose "Download all images on this page", press Alt+Shift+D, or use the toolbar button. The images are collected, named properly, and handed back as a single ZIP.

IT NAMES THE FILES PROPERLY

Most image URLs on a modern site carry no file extension at all, which is why other downloaders leave you with a folder full of files your computer cannot open. This one reads the content type, and if that is missing, the file's own magic bytes, so a PNG arrives as a .png and a WebP as a .webp. Anything that turns out not to be an image, an error page served in place of a picture, for example, is skipped rather than saved as junk.

It also picks the image the browser actually loaded from a responsive srcset, not the smallest placeholder.

PRIVATE BY DEFAULT

Everything happens on your device. The images are never uploaded, there is no server, and there is no account.

ABOUT SITE ACCESS, HONESTLY

The extension works with no access to your sites at all: it downloads each image straight from its address, one file at a time.

To pack them into a single ZIP it has to fetch the images itself, and that needs your permission. So it asks, once, and it tells you exactly what the permission buys. Say no and it still works, you just get separate files instead of an archive.

NO CATCHES

Free. No watermark. No sign-up. No trial. No upsell inside the extension.

Made by Cleanor Labs, which also makes a browser toolkit of 650+ image, PDF, video and text tools at cleanor.app, all of which run on your device too.
```

## Justification for the permissions (the review team reads this)

- `activeTab` + `scripting`: read the `<img>` and `<picture>` elements of the page the user
  invoked the extension on.
- `downloads`: save the ZIP, or the individual images.
- `contextMenus`: the right-click entry point.
- `storage`: remember one preference (save into a Cleanor subfolder or not).
- `<all_urls>` is **optional**, requested at runtime with an explanation, and only to fetch the
  images so they can be packed into one archive. The extension is fully functional without it.
  Say so in the justification: reviewers reject blanket host access, and rightly.

## Single purpose (required field)

```
Collect the images on the current web page and save them to the user's device, as one ZIP archive when permitted, or as individual files otherwise.
```
