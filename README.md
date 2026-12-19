# Omnilore Character Injector Studio (v1.7.1)

A free, browser-based Chrome extension for **[Omnilore](https://omnilore.xyz)** story creators that lets you **batch-fill, batch-save, export, rename, and download images** for your story worlds without manually clicking and copy-pasting through dozens of forms.

Includes an **English (default)** and **Traditional Chinese (`繁體中文`)** UI toggle (completely machine translated, sorry if it is terrible) in the top-right corner of the panel.

---

## ⚠️ Read These Warnings Before Using

1. **It overwrites existing data—and replaces Skills, Equipment, Items, and HUD fields:**
   * Any field included in your JSON **will overwrite** what is currently saved in Omnilore.
   * Specifically, if your JSON includes `skills_detail`, `equipment`, or `items` for a character, the extension **deletes and replaces** that character's entire existing Skills, Equipment, or Items list with what is in your JSON. (Omitted fields and omitted sections are left untouched.)
   * Likewise, loading a Status Panel (`hud_config`) replaces existing HUD fields with the ones in your JSON.
2. **Test on a small / test world first:**
   * Do **not** run your first batch on a major finished story. Create a tiny test world (or test on 1 character with **Test Fill (1st Match)**) so you can see exactly how the tool behaves before touching real projects.
3. **ALWAYS back up your world first using `Export Captured JSON`:**
   * Open your story in Omnilore and visit the tab you plan to edit (**Characters**, **Chapters**, **Monsters**, **Locations**, or **Status Panel**).
   * Open **✦ Omnilore Studio** (bottom-right gold button) and check the log at the bottom for `Captured ... list (...)`.
   * Click **Export Captured JSON** and save the `.json` file to a safe backup folder on your computer.
   * Repeat for each tab you plan to edit so you always have a clean backup if anything goes wrong.
4. **Known Limitations:**
   * **Cannot Create New Characters:** This tool can only edit **existing** characters slots already in your Omnilore story. It cannot create new ones. You can mass convert old characters into new ones by using the rename tool first then the main tool second, but you cannot make 45 characters turn into 50.
   * **Form Evolution Lines:** The extension can create and fill Character Forms individually, but **it does not currently know how to reliably connect multi-stage form evolution lines automatically**. Plan to double-check or link your evolution chains manually inside Omnilore.
   * **No Image Uploading:** Automated image uploading was **intentionally left out** of this tool. Only mass *downloading* of existing images is supported.

---

## What This Tool Does

Omnilore Character Injector Studio adds a floating **✦ Omnilore Studio** panel on `https://omnilore.xyz` that works across **7 Omnilore editor sections** plus two utility tools:

1. **Characters (Main Sheet):** Name, Gender, In-game profile (`description`), Display bio (`bio`), Appearance, Quotes, Power score/rank/description, and Affinity gain/loss caps.
2. **Skills, Equipment & Items:** Batch-fills Skills (name, power, tier 1–3), Equipment (name, description, power, grade), and Items (name, description).
3. **Character Forms:** Creates and fills Evolutions (`evolve`) and Switchable Forms (`switch`) with trigger, level, description, appearance, rank, power, and form skills (note: connect evolution chains manually).
4. **Status Panel (HUD):** Title, General rules, and up to 30 fields (`text`, `num`, `bar`, `list`, data source, initial value, group, hidden, update rule).
5. **Chapters:** Title, Outline (`summary`), Plot (`detail`), Cast chips (up to 8 characters), and Location chip.
6. **Monsters:** Name, Description, and Strength (Difficulty or Fixed power). Supports both creating new monsters and updating existing ones.
7. **Locations & Areas (Subplaces):** Automatically **creates new locations if missing** (with diamond art generation strictly OFF) or edits existing ones, and adds up to 12 Areas/Subplaces per location directly in the UI without duplicating existing ones.
8. **Mass Renaming System:** Feed a JSON list of `{ uuid, old_name, new_name }` to automatically open each sheet, rename it, click Save, confirm Omnilore's **"Confirm rename"** popup, and move to the next sheet.
9. **Mass Image Downloader:** Downloads Character Portraits, Monster Portraits, and Location Backgrounds into organized subfolders inside your Chrome Downloads folder:
   * `Downloads/Omnilore_Images/Portraits/`
   * `Downloads/Omnilore_Images/Monsters/`
   * `Downloads/Omnilore_Images/Locations/`

---

## How to Install (Chrome / Edge / Brave)

1. Download **`omnilore-character-injector.zip`** from the **Releases** section on the right side of this GitHub page.
2. **Unzip** it to a permanent folder on your computer (do not delete the folder after installing).
3. Open Chrome and go to `chrome://extensions`.
4. Turn **ON** **Developer mode** (toggle in the top-right corner).
5. Click **Load unpacked** (top-left) and select the unzipped `omnilore-character-injector` folder.
6. Open or refresh **<https://omnilore.xyz>** — you will see a gold **✦ Omnilore Studio** button in the bottom-right corner.

> **Updating later:** Unzip the new version over your old folder, go to `chrome://extensions`, click the circular **Reload** icon on Omnilore Character Injector Studio, and refresh Omnilore.

---

## Basic Workflow

1. **Back up first:** Visit your Characters / Chapters / Monsters / Locations / HUD tab and click **Export Captured JSON**.
2. **Generate or edit your JSON:** You can edit your exported JSON by hand or give **`AI_GUIDE.md`** (included in this repo) to an AI assistant (Gemini, ChatGPT, Claude, etc.) so it formats valid JSON for you.
3. **Load your JSON:** Paste it into **1. Load Data** and click **Load Pasted Data** (or click **Load .json/.txt File**).
4. **Test first:** Click **Test Fill (1st Match)** to preview how the first matched entry fills without auto-saving.
5. **Run the batch:**
   * **▶ UI Batch Auto-Save** clicks through each matched sheet automatically in the browser UI.
   * **⚡ Direct API Sync** sends saves directly in the background (unlock it by saving 1 item manually in Omnilore first).
   * **✎ Run Mass Rename** runs a dedicated rename batch (`{ "renames": [...] }`) and confirms the rename popup automatically.
   * **■ Stop Batch** safely stops any running batch after the current item.

---

## Using This With AI Assistants

Upload or paste **`AI_GUIDE.md`** into your AI chat alongside your exported backup JSON. It teaches the AI every exact field name, character limit, and safety rule so it outputs clean, ready-to-paste JSON without accidentally wiping your characters' skills or items.

---

## Privacy & Safety Note

* Runs **100% locally in your browser** on `https://omnilore.xyz`.
* Does **not** send your story data, login cookies, or files to any external server.
* Only requests Chrome's `downloads` permission (used strictly for the **Mass Image Downloader**).
