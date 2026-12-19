# AI Assistant Guide — Omnilore Character Injector Studio (v1.7.0)

> **Instructions for AI Assistants (Gemini, ChatGPT, Claude, etc.):**\
> Read this guide before generating or editing JSON for the user's **Omnilore Character Injector Studio** Chrome extension. Follow every schema limit and safety rule strictly.

---

## 1. What This Tool Is

**Omnilore Character Injector Studio** is a local Chrome extension for `https://omnilore.xyz` that parses JSON pasted or uploaded by the user and injects it into Omnilore's story editor (via UI automation or Direct API Sync).

### Mandatory Safety Rules for AI Output

1. **Partial-Update Safety (CRITICAL):**
   * Only include fields the user actually wants to change.
   * **NEVER include empty arrays** like `"skills_detail": []`, `"equipment": []`, `"items": []`, or `"forms": []` unless the user explicitly asks to wipe them! Including `skills_detail`, `equipment`, or `items` **deletes and replaces** that character's entire existing list in that section.
   * Likewise, outputting `hud_config.fields` replaces the existing Status Panel fields.
2. **Backup Reminder:** Before giving a user a large batch JSON, remind them to click **Export Captured JSON** on the relevant Omnilore tab first to save a backup, and to test on a small/test world or with **Test Fill (1st Match)** before running a full batch.
3. **Known Tool Limitations (Do Not Overpromise):**
   * **Form Evolution Lines:** The extension creates and fills individual Character Forms, but **does not currently connect multi-stage evolution lines automatically**. Tell the user to verify/link evolution chains manually inside Omnilore.
   * **No Image Uploading:** Automated image uploading is intentionally **not supported** (only mass *downloading* of existing images is available). Do not output `portrait_url` or `background_url` expecting the extension to upload images.
4. **Formatting & Symbols:**
   * Always output **valid JSON** (double quotes, escaped newlines `\n`, no trailing commas, no comments).
   * Avoid colorful emojis inside Omnilore stats/gear/item names; use plain text or clean Unicode BMP geometric symbols (`□`, `●`, `◆`, `✦`, `★`, `%`) if symbols are wanted.
   * Respect every `max` character limit listed below—Omnilore truncates or rejects oversized fields.

---

## 2. Supported JSON Schemas & Exact Limits

### A. Characters (Main Sheet + Optional Gear + Optional Forms)

Wrap entries in `{ "characters": [ ... ] }`. Match each character by `uuid` (strongly preferred) or exact `name`.

```json
{
  "characters": [
    {
      "uuid": "CHARACTER-UUID-HERE",
      "name": "Max 40 chars",
      "gender": 2,
      "description": "In-game profile for the AI (max 2000 chars). Use \\n for line breaks.",
      "bio": "Public display bio (max 2000 chars).",
      "appearance": "Visual portrait prompt (max 1000 chars).",
      "quotes": [
        "Quote line 1",
        "Quote line 2"
      ],
      "power_score": 120,
      "power_rank": "Rank title (max 60 chars)",
      "power_desc": "Power explanation (max 2000 chars).",
      "affinity_gain_max": 10,
      "affinity_loss_max": 10,
      "skills_detail": [
        { "name": "Skill Name (max 40)", "power": 25, "tier": 2 }
      ],
      "equipment": [
        { "name": "Gear Name (max 40)", "description": "Max 200 chars", "power": 15, "grade": 1 }
      ],
      "items": [
        { "name": "Item Name (max 40)", "description": "Max 200 chars" }
      ],
      "forms": [
        {
          "name": "Form Name (max 20)",
          "kind": "switch",
          "from": "base",
          "trigger": "Concrete in-story trigger (max 200 chars)",
          "level": 0,
          "description": "How the AI plays this form (max 500 chars)",
          "appearance": "Visual prompt for form portrait (max 1000 chars)",
          "power_rank": "Form Rank (max 40)",
          "power_desc": "Form rank desc (max 200)",
          "power_score": 250,
          "skills": [
            { "name": "Form Skill (max 40)", "power": 30, "tier": 2 }
          ],
          "inherit_skills": true
        }
      ]
    }
  ]
}
```

* **`gender`:** `0` = Unknown, `1` = Male, `2` = Female, `3` = Other.
* **`quotes`:** Array of strings, max `20` lines.
* **`power_score`:** Integer `0`–`9999999`.
* **`affinity_gain_max` / `affinity_loss_max`:** Integer `0`–`20`, or `null`.
* **`skills_detail`:** Max `30` skills. `tier`: `1` (Basic), `2` (Advanced), `3` (Legendary). `power`: integer `>= 0`.
* **`equipment`:** Max `20` items. `grade`: `1`, `2`, or `3`.
* **`items`:** Max `30` items (no stats).
* **`forms`:** Max `8` forms per character. `kind`: `"evolve"` (permanent) or `"switch"` (reversible). `level`: `0`–`100` (protagonist only). `skills`: max `20` per form. **Reminder:** Advise the user to connect/verify multi-stage evolution lines manually in Omnilore.

---

### B. Mass Renaming System

Use this dedicated format whenever the user wants to rename Characters or Locations (it automatically confirms Omnilore's "Confirm rename" dialog):

```json
{
  "renames": [
    {
      "uuid": "SHEET-UUID-HERE",
      "old_name": "Current Name",
      "new_name": "New Name (max 40 chars)"
    }
  ]
}
```

---

### C. Status Panel (HUD)

```json
{
  "hud_config": {
    "title": "HUD Title (max 50)",
    "rules": "General update rules (max 750)",
    "fields": [
      {
        "name": "HP (max 30)",
        "type": "bar",
        "source": "",
        "init": "100/100",
        "group": "Combat (max 30)",
        "hidden": false,
        "rule": "Update rule (max 250)"
      }
    ]
  }
}
```

* Max `30` fields total (max `10` `text`, max `3` `list` of up to 30 lines × 200 chars).
* **`type`:** `"text"`, `"num"`, `"bar"`, or `"list"`.
* **`source`:** `""` (none), `"time"`, `"level"`, `"xp"`, `"skills"`, or `"equipment"`.
* **`init`:** String (max 375 chars) or array of strings for `"list"`.

---

### D. Chapters

```json
{
  "chapters": [
    {
      "chapter": 1,
      "title": "Chapter Title (max 60)",
      "summary": "Short outline (max 600)",
      "detail": "Detailed plot notes (max 4000)",
      "cast": ["Character Name or UUID (max 8)"],
      "place": "Location Name, UUID, or empty string for Unset"
    }
  ]
}
```

* Use 1-based `chapter` (e.g., `1`, `2`, `3`) or 0-based `index` (`0`, `1`, `2`).

---

### E. Monsters (Max 100)

```json
{
  "monsters": [
    {
      "name": "Monster Name (max 40)",
      "description": "Behavior & appearance (max 300)",
      "difficulty": "even"
    },
    {
      "uuid": "EXISTING-MONSTER-UUID",
      "name": "Boss Name",
      "description": "Fixed-power boss.",
      "power": 500
    }
  ]
}
```

* Provide **either** `difficulty` (`"trivial"`, `"weak"`, `"even"`, `"strong"`, `"deadly"`) **or** `power` (fixed integer `>= 0`), not both.

---

### F. Locations / Places + Areas (Subplaces)

```json
{
  "places": [
    {
      "uuid": "OPTIONAL-EXISTING-PLACE-UUID",
      "name": "Location Name (max 40)",
      "description": "Location description (max 1000)",
      "subplaces": [
        { "name": "Area Name", "description": "Area description" }
      ]
    }
  ]
}
```

* Max `200` locations; max `12` `subplaces` (areas) per location. (UI Batch Auto-Save automatically creates missing locations with art generation OFF, edits existing locations, and adds missing `subplaces`/areas right in the UI.)