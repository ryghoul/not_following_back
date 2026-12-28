# not_following_back

A small Python script that reads your Instagram data export and lists the accounts you follow that don't follow you back.

It runs entirely on your own computer. It doesn't log in to Instagram, and it doesn't need your password or any API access.

## Easiest way: use the website

**👉 [ryghoul.github.io/not_following_back](https://ryghoul.github.io/not_following_back/)**

Download your data from Instagram (see [Step 1](#step-1-request-your-data-from-instagram) below), then drop the `.zip` onto the page. You don't need to install anything. The file is read in your browser and never uploaded. You can check this in [`index.html`](index.html) and [`core.js`](core.js).

The rest of this README covers the Python version, for anyone who prefers to run it from a terminal.

## Requirements

- Python 3.10 or newer
- Nothing to install: the script only uses Python's standard library.

## Step 1: Request your data from Instagram

Use the **Instagram app**:

1. Go to your profile and tap the **☰** menu in the top right.
2. Tap **Accounts Center**, then **Your information and permissions**.
3. Tap **Download your information**, then **Download or transfer information**.
4. Select your Instagram account and tap **Next**.
5. Choose **Some of your information**.
6. Scroll to the **Connections** section, tick **Followers and following**, and tap **Next**. You can leave everything else unticked.
7. Choose **Download to device**.
8. Set the options:

   | Option | Set it to | Why |
   |---|---|---|
   | **Date range** | **All time** | Any other range leaves out older followers, and those people then wrongly show up as "not following you back". |
   | **Format** | **JSON** | The default is HTML, and the script can't read HTML. |
   | **Media quality** | Any | It doesn't matter for this export. |

9. Tap **Create files**.

On a computer, open <https://accountscenter.instagram.com/info_and_permissions/> and follow the same steps from step 3.

> **Tip:** don't choose "All available information". That export includes all your photos, videos and DMs, can be well over 1 GB, and takes much longer to prepare. Picking only "Followers and following" gives you a file of under 1 MB.

## Step 2: Download the export

Instagram emails you when the export is ready, usually within minutes to an hour. Go back to **Download your information** and download the `.zip` file. The download link expires after a few days.

There's no need to unzip it.

## Step 3: Run the script

```bash
python not_following_back.py path/to/instagram-yourname-date.zip
```

You can also point it at an unzipped export folder.

### Options

| Option | What it does |
|---|---|
| `-o FILE`, `--output FILE` | Saves the results to `FILE` instead of the default `not_following_back.txt` |
| `--fans` | Also lists people who follow you that you don't follow back |

Examples:

```bash
python not_following_back.py export.zip --fans
python not_following_back.py export.zip -o my_list.txt
```

## Example output

The results are printed in the terminal and saved to `not_following_back.txt` in the folder you ran the command from:

```
Followers: 1759   Following: 1861

Not following you back (2)
------------------------------
bob                              https://www.instagram.com/bob  (since 2024-03-09)
dave                             https://www.instagram.com/dave
```

Each row has the username, a link to the profile and, when the export includes it, the date you followed them. The list is sorted alphabetically. Each run overwrites the previous results file.

## Troubleshooting

**The followers count is much lower than on your profile.** The export was probably made with a date range other than **All time**. Request a new export with **All time** selected.

**The following count is a little higher than on your profile.** The export can still list accounts that have since been deactivated, deleted or banned. Their profile links will show "page not available".

**`Error: no followers_*.json file found`.** The export was probably made in HTML format, or without the "Followers and following" section. Request a new one with **Format: JSON**.

## How it works

The script looks inside the export for `followers_1.json` (plus `followers_2.json` and so on for large accounts) and `following.json`, wherever they are in the folder or zip. It reads the usernames from both and lists everyone in your following list who isn't in your followers list. It handles both the older and newer layouts Instagram has used for these files.

## Privacy

Your export contains personal information. Don't commit it, or your results file, to a public repository. This repo's `.gitignore` already excludes `.zip`, `.json` and `.txt` files.
