(() => {
  if (window.__OMNILORE_STUDIO_CONTENT_LOADED__) return;
  window.__OMNILORE_STUDIO_CONTENT_LOADED__ = true;

  const CHANNEL = "OMNILORE_STUDIO_V1";
  const STORAGE_KEY_CHARS = "omnilore_studio_preload_v1";
  const STORAGE_KEY_HUD = "omnilore_studio_hud_v1";
  const STORAGE_KEY_CHAPTERS = "omnilore_studio_chapters_v1";
  const STORAGE_KEY_MONSTERS = "omnilore_studio_monsters_v1";
  const STORAGE_KEY_PLACES = "omnilore_studio_places_v1";
  const STORAGE_KEY_RENAMES = "omnilore_studio_renames_v1";
  const STORAGE_KEY_LANG = "omnilore_studio_lang_v1";
  let uiLang = localStorage.getItem(STORAGE_KEY_LANG) === "zh-TW" ? "zh-TW" : "en";

  let preloadedChars = [];
  let preloadedHud = null;
  let preloadedChapters = [];
  let preloadedMonsters = [];
  let preloadedPlaces = [];
  let preloadedRenames = [];

  let autoFillEnabled = false;
  let batchRunning = false;
  let stopRequested = false;

  let apiReady = false;
  let formsApiReady = false;
  let apiEndpointInfo = null;
  let hudApiReady = false;
  let hudEndpointInfo = null;
  let chapterApiReady = false;
  let chapterEndpointInfo = null;
  let monsterSaveApiReady = false;
  let monsterCreateApiReady = false;
  let placeSaveApiReady = false;
  let placeCreateApiReady = false;
  let subplaceCreateApiReady = false;

  let capturedList = null;
  let capturedHud = null;
  let capturedChapters = null;
  let capturedMonsters = null;
  let capturedPlaces = null;

  let activeCharContext = null;
  let lastFilledMainSig = "";
  let lastFilledGearSig = "";
  let lastFilledFormsSig = "";
  let lastFilledHudSig = "";
  let lastFilledChapterSig = "";
  let lastFilledMonsterSig = "";
  let lastFilledPlaceSig = "";
  let nextNewMonsterCursor = 0;
  let nextNewPlaceCursor = 0;

  let pendingApiResolvers = new Map();
  let reqSeq = 1;

  // ---------- Helpers ----------
  function normName(str) {
    return String(str || "")
      .replace(/★/g, "")
      .replace(/\bLead\b/gi, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function isUuid(str) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(str || "").trim());
  }

  function parseGender(val) {
    if (val === undefined || val === null || val === "") return undefined;
    if (typeof val === "number" && [0, 1, 2, 3].includes(val)) return val;
    const s = String(val).trim().toLowerCase();
    if (s === "0" || s === "unknown" || s === "none") return 0;
    if (s === "1" || s === "male" || s === "m" || s === "man" || s === "boy") return 1;
    if (s === "2" || s === "female" || s === "f" || s === "woman" || s === "girl") return 2;
    if (s === "3" || s === "other" || s === "nb" || s === "non-binary") return 3;
    return undefined;
  }

  function parseTier(val) {
    if (val === undefined || val === null || val === "") return 1;
    if (typeof val === "number" && [1, 2, 3].includes(val)) return val;
    const s = String(val).trim().toLowerCase();
    if (s === "2" || s === "advanced" || s === "adv") return 2;
    if (s === "3" || s === "legendary" || s === "leg") return 3;
    return 1;
  }

  function parseGrade(val) {
    if (val === undefined || val === null || val === "") return 1;
    const n = Number(val);
    if (!Number.isNaN(n) && n >= 1) return Math.floor(n);
    return parseTier(val);
  }

  function normalizeSkills(raw) {
    if (raw.skills_detail === undefined && raw.skills === undefined) return null;
    const source = Array.isArray(raw.skills_detail)
      ? raw.skills_detail
      : Array.isArray(raw.skills)
      ? raw.skills
      : [];

    const detail = [];
    for (const item of source) {
      if (typeof item === "string") {
        const name = item.trim();
        if (name) detail.push({ name, power: 0, tier: 1 });
      } else if (item && typeof item === "object" && item.name) {
        const name = String(item.name).trim();
        if (!name) continue;
        const p = Number(item.power ?? 0);
        detail.push({ name, power: Number.isNaN(p) || p < 0 ? 0 : Math.floor(p), tier: parseTier(item.tier) });
      }
    }
    return { skills_detail: detail, skills: detail.map((s) => s.name) };
  }

  function normalizeEquipment(rawList) {
    if (!Array.isArray(rawList)) return [];
    const out = [];
    for (const item of rawList) {
      if (typeof item === "string") {
        const name = item.trim();
        if (name) out.push({ name, description: "", power: 0, grade: 1 });
      } else if (item && typeof item === "object" && item.name) {
        const name = String(item.name).trim();
        if (!name) continue;
        const p = Number(item.power ?? 0);
        out.push({
          name,
          description: item.description !== undefined ? String(item.description) : "",
          power: Number.isNaN(p) || p < 0 ? 0 : Math.floor(p),
          grade: parseGrade(item.grade ?? item.tier),
        });
      }
    }
    return out;
  }

  function normalizeItems(rawList) {
    if (!Array.isArray(rawList)) return [];
    const out = [];
    for (const item of rawList) {
      if (typeof item === "string") {
        const name = item.trim();
        if (name) out.push({ name, description: "" });
      } else if (item && typeof item === "object" && item.name) {
        const name = String(item.name).trim();
        if (!name) continue;
        out.push({ name, description: item.description !== undefined ? String(item.description) : "" });
      }
    }
    return out;
  }

  function normalizeForms(rawList) {
    if (!Array.isArray(rawList)) return [];
    const out = [];
    for (const f of rawList.slice(0, 8)) {
      if (!f || typeof f !== "object") continue;
      const name = String(f.name || "").trim();
      if (!name) continue;
      const kindRaw = String(f.kind || "evolve").trim().toLowerCase();
      const kind = kindRaw === "switch" || kindRaw === "switchable" ? "switch" : "evolve";
      const fromVal = f.from !== undefined && f.from !== null ? String(f.from).trim() : (kind === "evolve" ? "base" : "");
      const lvl = Number(f.level ?? 0);
      const pScore = Number(f.power_score ?? f.power ?? 0);
      const skillSrc = Array.isArray(f.skills) ? f.skills : (Array.isArray(f.skills_detail) ? f.skills_detail : []);
      const skills = [];
      for (const s of skillSrc.slice(0, 20)) {
        if (typeof s === "string" && s.trim()) skills.push({ name: s.trim(), power: 0, tier: 1 });
        else if (s && typeof s === "object" && s.name) {
          const sp = Number(s.power ?? 0);
          skills.push({ name: String(s.name).trim(), power: Number.isNaN(sp) || sp < 0 ? 0 : Math.floor(sp), tier: parseTier(s.tier) });
        }
      }
      out.push({
        name,
        kind,
        from: fromVal,
        trigger: f.trigger !== undefined ? String(f.trigger) : "",
        level: Number.isNaN(lvl) || lvl < 0 ? 0 : Math.min(100, Math.floor(lvl)),
        description: f.description !== undefined ? String(f.description) : "",
        appearance: f.appearance !== undefined ? String(f.appearance) : "",
        power_rank: String(f.power_rank ?? f.rank ?? ""),
        power_desc: String(f.power_desc ?? f.rank_desc ?? f.rank_description ?? ""),
        power_score: Number.isNaN(pScore) || pScore < 0 ? 0 : Math.min(9999999, Math.floor(pScore)),
        skills,
        inherit_skills: f.inherit_skills !== undefined ? Boolean(f.inherit_skills) : true,
      });
    }
    return out;
  }

  function normalizeCharacterEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const out = {};
    if (raw.uuid) out.uuid = String(raw.uuid).trim();
    if (raw.name !== undefined) out.name = String(raw.name).trim();

    const desc = raw.description ?? raw.in_game_profile ?? raw.ingame_profile ?? raw.profile;
    if (desc !== undefined) out.description = String(desc);

    const bio = raw.bio ?? raw.display_bio;
    if (bio !== undefined) out.bio = String(bio);

    const app = raw.appearance ?? raw.visual ?? raw.visual_prompt;
    if (app !== undefined) out.appearance = String(app);

    const gender = parseGender(raw.gender);
    if (gender !== undefined) out.gender = gender;

    if (raw.quotes !== undefined) {
      if (Array.isArray(raw.quotes)) out.quotes = raw.quotes.map((q) => String(q).trim()).filter(Boolean);
      else if (typeof raw.quotes === "string") out.quotes = raw.quotes.split(/\r?\n/).map((q) => q.trim()).filter(Boolean);
    }

    const pScore = raw.power_score ?? raw.powerScore;
    if (pScore !== undefined && pScore !== null && pScore !== "") {
      const n = Number(pScore);
      if (!Number.isNaN(n)) out.power_score = n;
    }

    const pRank = raw.power_rank ?? raw.powerRank;
    if (pRank !== undefined) out.power_rank = String(pRank);

    const pDesc = raw.power_desc ?? raw.power_description ?? raw.powerDesc;
    if (pDesc !== undefined) out.power_desc = String(pDesc);

    const affGain = raw.affinity_gain_max ?? raw.affinityGainMax;
    if (affGain !== undefined) out.affinity_gain_max = affGain === null || affGain === "" ? null : Number(affGain);

    const affLoss = raw.affinity_loss_max ?? raw.affinityLossMax;
    if (affLoss !== undefined) out.affinity_loss_max = affLoss === null || affLoss === "" ? null : Number(affLoss);

    const normSkills = normalizeSkills(raw);
    if (normSkills) {
      out.skills = normSkills.skills;
      out.skills_detail = normSkills.skills_detail;
    }
    if (raw.equipment !== undefined) out.equipment = normalizeEquipment(raw.equipment);
    if (raw.items !== undefined) out.items = normalizeItems(raw.items);
    if (Array.isArray(raw.forms)) out.forms = normalizeForms(raw.forms);
    if (raw.portrait_url) out.portrait_url = String(raw.portrait_url).trim();

    if (!out.uuid && !out.name) return null;
    return out;
  }

  function normalizeHudConfig(raw) {
    if (!raw || typeof raw !== "object") return null;
    const src = raw.hud_config && typeof raw.hud_config === "object" ? raw.hud_config : raw;
    if (!Array.isArray(src.fields) && src.title === undefined && src.rules === undefined) return null;

    const out = {};
    if (src.title !== undefined) out.title = String(src.title);
    if (src.rules !== undefined) out.rules = String(src.rules);
    if (Array.isArray(src.fields)) {
      out.fields = src.fields.map((f) => {
        const typeRaw = String(f.type || "text").toLowerCase();
        const type = ["text", "num", "bar", "list"].includes(typeRaw) ? typeRaw : "text";
        let init = f.init;
        if (type === "list") {
          if (Array.isArray(init)) init = init.map((x) => String(x));
          else if (typeof init === "string") init = init.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
          else init = [];
        } else {
          init = init === undefined || init === null ? "" : String(init);
        }
        const field = {
          name: String(f.name || ""),
          type,
          init,
          hidden: Boolean(f.hidden),
          group: f.group !== undefined && f.group !== null ? String(f.group) : "",
          rule: f.rule !== undefined && f.rule !== null ? String(f.rule) : "",
          max_editable: Boolean(f.max_editable),
        };
        if (f.source !== undefined && f.source !== null) field.source = String(f.source);
        return field;
      });
    }
    return out;
  }

  function normalizeChapterEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const out = {};
    if (raw.index !== undefined && raw.index !== null && raw.index !== "") {
      const idx = Number(raw.index);
      if (!Number.isNaN(idx) && idx >= 0) {
        out.index = Math.floor(idx);
        out.chapter = out.index + 1;
      }
    }
    if (raw.chapter !== undefined && raw.chapter !== null && raw.chapter !== "") {
      const ch = Number(raw.chapter);
      if (!Number.isNaN(ch) && ch >= 1) {
        out.chapter = Math.floor(ch);
        if (out.index === undefined) out.index = out.chapter - 1;
      }
    }
    if (raw.title !== undefined) out.title = String(raw.title);
    const sum = raw.summary ?? raw.outline;
    if (sum !== undefined) out.summary = String(sum);
    const det = raw.detail ?? raw.plot;
    if (det !== undefined) out.detail = String(det);

    if (raw.cast !== undefined) {
      out.cast = Array.isArray(raw.cast) ? raw.cast.map((x) => String(x).trim()).filter(Boolean) : [];
    } else if (raw.cast_names !== undefined && Array.isArray(raw.cast_names)) {
      out.cast = raw.cast_names.map((x) => String(x).trim()).filter(Boolean);
    }

    if (raw.place !== undefined) out.place = raw.place === null ? "" : String(raw.place).trim();
    else if (raw.place_name !== undefined) out.place = raw.place_name === null ? "" : String(raw.place_name).trim();
    else if (raw.location !== undefined) out.place = raw.location === null ? "" : String(raw.location).trim();

    if (out.index === undefined && out.title === undefined) return null;
    return out;
  }

  function normalizeMonsterEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const out = {};
    if (raw.uuid) out.uuid = String(raw.uuid).trim();
    if (raw.name !== undefined) out.name = String(raw.name).trim();
    if (raw.description !== undefined) out.description = String(raw.description);
    if (raw.portrait_url) out.portrait_url = String(raw.portrait_url).trim();

    const validDiffs = ["trivial", "weak", "even", "strong", "deadly"];
    if (raw.difficulty !== undefined) {
      if (raw.difficulty === null || raw.difficulty === "") out.difficulty = null;
      else {
        const d = String(raw.difficulty).trim().toLowerCase();
        if (validDiffs.includes(d)) out.difficulty = d;
      }
    }
    if (raw.power !== undefined) {
      if (raw.power === null || raw.power === "") out.power = null;
      else {
        const p = Number(raw.power);
        if (!Number.isNaN(p) && p >= 0) out.power = Math.floor(p);
      }
    }

    if (!out.uuid && !out.name) return null;
    return out;
  }

  function normalizePlaceEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const out = {};
    if (raw.uuid) out.uuid = String(raw.uuid).trim();
    if (raw.name !== undefined) out.name = String(raw.name).trim();
    if (raw.description !== undefined) out.description = String(raw.description);
    if (raw.background_url) out.background_url = String(raw.background_url).trim();

    const rawSubs = raw.subplaces ?? raw.areas;
    if (Array.isArray(rawSubs)) {
      out.subplaces = rawSubs
        .map((s) => {
          if (typeof s === "string") return { name: s.trim(), description: "" };
          if (s && typeof s === "object" && s.name) {
            return {
              uuid: s.uuid ? String(s.uuid).trim() : undefined,
              name: String(s.name).trim(),
              description: s.description !== undefined ? String(s.description) : "",
            };
          }
          return null;
        })
        .filter((s) => s && s.name);
    }

    if (!out.uuid && !out.name) return null;
    return out;
  }

  function looksLikeChapterObj(obj) {
    if (!obj || typeof obj !== "object") return false;
    return "summary" in obj || "outline" in obj || "detail" in obj || "plot" in obj || ("chapter" in obj && typeof obj.chapter === "number") || ("index" in obj && "title" in obj);
  }

  function looksLikeMonsterObj(obj) {
    if (!obj || typeof obj !== "object") return false;
    return "difficulty" in obj || ("power" in obj && !("power_score" in obj) && !("bio" in obj) && !("appearance" in obj));
  }

  function looksLikePlaceObj(obj) {
    if (!obj || typeof obj !== "object") return false;
    return "subplaces" in obj || "areas" in obj || "background_url" in obj;
  }

  function looksLikeRenameObj(obj) {
    if (!obj || typeof obj !== "object") return false;
    return (
      "new_name" in obj ||
      "newName" in obj ||
      ("old_name" in obj && ("name" in obj || "to" in obj)) ||
      ("oldName" in obj && ("name" in obj || "to" in obj)) ||
      ("from" in obj && "to" in obj)
    );
  }

  function normalizeRenameEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const uuid = String(raw.uuid ?? raw.sheet_id ?? raw.sheetId ?? raw.id ?? "").trim();
    const oldName = String(raw.old_name ?? raw.oldName ?? raw.current_name ?? raw.from ?? "").trim();
    const newName = String(raw.new_name ?? raw.newName ?? raw.to ?? (oldName ? raw.name : "") ?? "").trim();
    if (!newName || (!uuid && !oldName)) return null;
    const out = { new_name: newName };
    if (uuid) out.uuid = uuid;
    if (oldName) out.old_name = oldName;
    if (raw.type) out.type = String(raw.type).trim().toLowerCase();
    return out;
  }

  function hasMainFields(entry) {
    const keys = [
      "gender", "description", "bio", "appearance", "quotes",
      "power_score", "power_rank", "power_desc", "affinity_gain_max", "affinity_loss_max",
    ];
    return keys.some((k) => entry[k] !== undefined);
  }

  function hasGearFields(entry) {
    return entry.skills_detail !== undefined || entry.equipment !== undefined || entry.items !== undefined;
  }
  function hasFormsFields(entry) {
    return Array.isArray(entry.forms) && entry.forms.length > 0;
  }

  function parseFormattedText(text) {
    const blocks = text.split(/(?:\r?\n\s*---+\s*\r?\n|\r?\n(?=\s*(?:\*\*)?Name\s*:))/i);
    const results = [];
    const fieldMap = [
      { key: "uuid", re: /^(?:\*\*)?UUID(?:\*\*)?\s*:\s*(.*)$/i },
      { key: "name", re: /^(?:\*\*)?Name(?:\*\*)?\s*:\s*(.*)$/i },
      { key: "gender", re: /^(?:\*\*)?Gender(?:\*\*)?\s*:\s*(.*)$/i },
      { key: "description", re: /^(?:\*\*)?(?:In-game profile|Description|Profile)(?:\*\*)?\s*:\s*(.*)$/i },
      { key: "bio", re: /^(?:\*\*)?(?:Display bio|Bio)(?:\*\*)?\s*:\s*(.*)$/i },
      { key: "appearance", re: /^(?:\*\*)?Appearance(?:\*\*)?\s*:\s*(.*)$/i },
      { key: "quotes", re: /^(?:\*\*)?Quotes(?:\*\*)?\s*:\s*(.*)$/i },
      { key: "power_score", re: /^(?:\*\*)?Power score(?:\*\*)?\s*:\s*(.*)$/i },
      { key: "power_rank", re: /^(?:\*\*)?Power rank(?:\*\*)?\s*:\s*(.*)$/i },
      { key: "power_desc", re: /^(?:\*\*)?Power description(?:\*\*)?\s*:\s*(.*)$/i },
      { key: "affinity_gain_max", re: /^(?:\*\*)?(?:Max \+ per change|Affinity gain max)(?:\*\*)?\s*:\s*(.*)$/i },
      { key: "affinity_loss_max", re: /^(?:\*\*)?(?:Max [-−] per change|Affinity loss max)(?:\*\*)?\s*:\s*(.*)$/i },
    ];

    for (const block of blocks) {
      const lines = block.split(/\r?\n/);
      const obj = {};
      let currentKey = null;
      for (const rawLine of lines) {
        const line = rawLine.trimEnd();
        let matched = false;
        for (const f of fieldMap) {
          const m = line.match(f.re);
          if (m) { currentKey = f.key; obj[currentKey] = m[1].trim(); matched = true; break; }
        }
        if (!matched && currentKey) {
          const trimmed = line.trim();
          if (trimmed) obj[currentKey] = obj[currentKey] ? `${obj[currentKey]}\n${trimmed}` : trimmed;
        }
      }
      const norm = normalizeCharacterEntry(obj);
      if (norm) results.push(norm);
    }
    return results;
  }

  function parseInputData(text) {
    const trimmed = String(text || "").trim();
    const empty = { chars: [], hud: null, chapters: [], monsters: [], places: [], renames: [] };
    if (!trimmed) return empty;
    try {
      const parsed = JSON.parse(trimmed);
      let chars = [];
      let hud = null;
      let chapters = [];
      let monsters = [];
      let places = [];
      let renames = [];

      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (Array.isArray(parsed.renames)) {
          renames = parsed.renames.map(normalizeRenameEntry).filter(Boolean);
        } else if (parsed.rename && typeof parsed.rename === "object") {
          const rn = normalizeRenameEntry(parsed.rename);
          if (rn) renames = [rn];
        }

        if (parsed.hud_config || Array.isArray(parsed.fields)) hud = normalizeHudConfig(parsed);

        if (Array.isArray(parsed.chapters)) {
          chapters = parsed.chapters.map(normalizeChapterEntry).filter(Boolean);
        } else if (parsed.chapter && typeof parsed.chapter === "object") {
          const ch = normalizeChapterEntry(parsed.chapter);
          if (ch) chapters = [ch];
        }

        if (Array.isArray(parsed.monsters)) {
          monsters = parsed.monsters.map(normalizeMonsterEntry).filter(Boolean);
        } else if (parsed.monster && typeof parsed.monster === "object") {
          const mon = normalizeMonsterEntry(parsed.monster);
          if (mon) monsters = [mon];
        }

        // Only treat parsed.places as place updates if NOT a chapter list wrapper
        if (Array.isArray(parsed.places) && !Array.isArray(parsed.chapters)) {
          places = parsed.places.map(normalizePlaceEntry).filter(Boolean);
        } else if (parsed.place && typeof parsed.place === "object") {
          const p = normalizePlaceEntry(parsed.place);
          if (p) places = [p];
        }

        if (Array.isArray(parsed.characters) && !Array.isArray(parsed.chapters)) {
          chars = parsed.characters.map(normalizeCharacterEntry).filter(Boolean);
        } else if (parsed.character && typeof parsed.character === "object") {
          const c = normalizeCharacterEntry(parsed.character);
          if (c) chars = [c];
        }

        if (!renames.length && !hud && !chapters.length && !monsters.length && !places.length && !chars.length) {
          if (looksLikeRenameObj(parsed)) {
            const rn = normalizeRenameEntry(parsed);
            if (rn) renames = [rn];
          } else if (looksLikeChapterObj(parsed)) {
            const ch = normalizeChapterEntry(parsed);
            if (ch) chapters = [ch];
          } else if (looksLikeMonsterObj(parsed)) {
            const mon = normalizeMonsterEntry(parsed);
            if (mon) monsters = [mon];
          } else if (looksLikePlaceObj(parsed)) {
            const p = normalizePlaceEntry(parsed);
            if (p) places = [p];
          } else if (parsed.uuid || parsed.name) {
            const c = normalizeCharacterEntry(parsed);
            if (c) chars = [c];
          }
        }
      } else if (Array.isArray(parsed) && parsed.length > 0) {
        const sample = parsed.find((x) => x && typeof x === "object");
        if (looksLikeRenameObj(sample)) renames = parsed.map(normalizeRenameEntry).filter(Boolean);
        else if (looksLikeChapterObj(sample)) chapters = parsed.map(normalizeChapterEntry).filter(Boolean);
        else if (looksLikeMonsterObj(sample)) monsters = parsed.map(normalizeMonsterEntry).filter(Boolean);
        else if (looksLikePlaceObj(sample)) places = parsed.map(normalizePlaceEntry).filter(Boolean);
        else chars = parsed.map(normalizeCharacterEntry).filter(Boolean);
      }

      return { chars, hud, chapters, monsters, places, renames };
    } catch (_) {
      return { chars: parseFormattedText(trimmed), hud: null, chapters: [], monsters: [], places: [], renames: [] };
    }
  }

  function savePreloadToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY_CHARS, JSON.stringify(preloadedChars));
      if (preloadedHud) localStorage.setItem(STORAGE_KEY_HUD, JSON.stringify(preloadedHud));
      else localStorage.removeItem(STORAGE_KEY_HUD);
      localStorage.setItem(STORAGE_KEY_CHAPTERS, JSON.stringify(preloadedChapters));
      localStorage.setItem(STORAGE_KEY_MONSTERS, JSON.stringify(preloadedMonsters));
      localStorage.setItem(STORAGE_KEY_PLACES, JSON.stringify(preloadedPlaces));
      localStorage.setItem(STORAGE_KEY_RENAMES, JSON.stringify(preloadedRenames));
    } catch (_) {}
  }

  function loadPreloadFromStorage() {
    try {
      const c = JSON.parse(localStorage.getItem(STORAGE_KEY_CHARS) || "[]");
      if (Array.isArray(c)) preloadedChars = c;
      const h = JSON.parse(localStorage.getItem(STORAGE_KEY_HUD) || "null");
      if (h && typeof h === "object") preloadedHud = h;
      const ch = JSON.parse(localStorage.getItem(STORAGE_KEY_CHAPTERS) || "[]");
      if (Array.isArray(ch)) preloadedChapters = ch;
      const m = JSON.parse(localStorage.getItem(STORAGE_KEY_MONSTERS) || "[]");
      if (Array.isArray(m)) preloadedMonsters = m;
      const p = JSON.parse(localStorage.getItem(STORAGE_KEY_PLACES) || "[]");
      if (Array.isArray(p)) preloadedPlaces = p;
      const rn = JSON.parse(localStorage.getItem(STORAGE_KEY_RENAMES) || "[]");
      if (Array.isArray(rn)) preloadedRenames = rn;
    } catch (_) {}
  }

  let gearFilling = false;
  let formsFilling = false;
  let hudFilling = false;

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function waitVueFrame(ms = 55) {
    return new Promise((r) => requestAnimationFrame(() => setTimeout(r, ms)));
  }

  let liveSaveSeq = 0;
  let lastLiveSave = null;
  let formsListSeq = 0;
  let lastFormsListUuid = null;

  async function waitForFormsLoaded(sinceSeq, expectedUuid, timeoutMs = 6000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (formsListSeq > sinceSeq && (!expectedUuid || !lastFormsListUuid || lastFormsListUuid === expectedUuid)) {
        return true;
      }
      await sleep(100);
    }
    return false;
  }

  async function waitForSaveConfirmation(sinceSeq, expectedKinds = null, timeoutMs = 9000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (liveSaveSeq > sinceSeq && lastLiveSave) {
        if (!expectedKinds || expectedKinds.includes(lastLiveSave.kind)) {
          return lastLiveSave;
        }
      }
      await sleep(100);
    }
    return null;
  }

  // Clicks a Save button and waits for Omnilore's live save confirmation / busy cycle.
  // Set requireClose: true ONLY for submenus/modals that must close (e.g. Gear sheet, Add Monster).
  // Main desktop sheets (Characters, Locations, Chapters, HUD) stay open after saving!
  async function clickSaveAndWait(saveBtn, opts = {}) {
    const {
      waitForGone = null,
      requireClose = false,
      expectedKinds = null,
      fallbackBackSelector = null,
      containerFn = null,
      timeoutMs = 12000,
      settleMs = 900,
    } = opts;
    if (!saveBtn) return false;

    const seqBefore = liveSaveSeq;
    await waitVueFrame(140);
    saveBtn.click();

    const start = Date.now();
    let sawBusy = false;
    let sawNetworkConfirm = false;

    while (Date.now() - start < timeoutMs) {
      if (liveSaveSeq > seqBefore && lastLiveSave && (!expectedKinds || expectedKinds.includes(lastLiveSave.kind))) {
        sawNetworkConfirm = true;
        await sleep(settleMs);
        break;
      }
      if (waitForGone && !waitForGone()) {
        await sleep(settleMs);
        return true;
      }
      const isBusy =
        Boolean(saveBtn.disabled) ||
        saveBtn.getAttribute("aria-busy") === "true" ||
        saveBtn.classList.contains("is-loading") ||
        /saving/i.test(saveBtn.textContent || "");
      if (isBusy) {
        sawBusy = true;
      } else if (sawBusy) {
        await sleep(settleMs);
        break;
      } else if (!requireClose && Date.now() - start >= 1600) {
        // Main sheet stayed open and no busy/network signal was needed (e.g. unchanged fields)
        await sleep(settleMs);
        break;
      } else if (fallbackBackSelector && Date.now() - start >= 2000) {
        await sleep(450);
        break;
      }
      await sleep(120);
    }

    if (waitForGone && !waitForGone()) {
      await sleep(settleMs);
      return true;
    }

    if (fallbackBackSelector) {
      for (let attempt = 1; attempt <= 6; attempt++) {
        if (waitForGone && !waitForGone()) {
          await sleep(settleMs);
          return true;
        }
        const container = containerFn ? containerFn() : document;
        const backBtn = container && container.querySelector(fallbackBackSelector);
        if (backBtn && !backBtn.disabled) {
          backBtn.focus();
          backBtn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
          backBtn.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window }));
          backBtn.click();
        }
        await sleep(650);
        if (waitForGone && !waitForGone()) {
          await sleep(settleMs);
          return true;
        }
        // On attempt 3+, also click the sheet's outer overlay backdrop & send Escape
        if (attempt >= 3 && container) {
          const overlay = container.closest(".base-sheet__overlay");
          if (overlay) {
            overlay.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
            overlay.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window }));
            overlay.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
          }
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
          await sleep(650);
          if (waitForGone && !waitForGone()) {
            await sleep(settleMs);
            return true;
          }
        }
      }
    }

    if (requireClose && waitForGone) {
      return !waitForGone();
    }
    return sawNetworkConfirm || sawBusy || true;
  }

  // Helper to wait until the open character/location sheet actually switches to the newly clicked item
  async function waitForSheetSwitch(getSheetFn, nameInputSel, expectedName, expectedUuid, timeoutMs = 3500) {
    const start = Date.now();
    const targetNorm = normName(expectedName);
    while (Date.now() - start < timeoutMs) {
      const sh = getSheetFn();
      if (sh) {
        const inp = sh.querySelector(nameInputSel);
        const curName = inp ? normName(inp.value) : "";
        const img = sh.querySelector('[data-test="creation-char-portrait"], [data-test="creation-place-preview-img"]');
        const imgMatch = expectedUuid && img && img.src && img.src.includes(expectedUuid);
        if (imgMatch || (targetNorm && curName === targetNorm)) {
          return sh;
        }
      }
      await sleep(120);
    }
    return getSheetFn();
  }

  // ---------- Active Sheet Detectors ----------
  function getMainCharSheet() {
    return document.querySelector('.creation-chars__sheet:not([data-test="creation-char-gear-sheet"])');
  }
  function getGearSheet() {
    return document.querySelector('[data-test="creation-char-gear-sheet"]');
  }
  function getFormsSheet() {
    return document.querySelector('[data-test="char-forms-sheet"]');
  }
  function getHudSheet() {
    return document.querySelector('[data-test="creation-hud-sheet"]');
  }
  function getChaptersPage() {
    return document.querySelector(".creation-chapters");
  }
  function isElVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  function pickVisible(selector, root = document) {
    const list = Array.from(root.querySelectorAll(selector));
    return list.find(isElVisible) || list[0] || null;
  }
  function getMonsterForm() {
    return pickVisible('[data-test="creation-monster-form"]');
  }
  function getAddPlaceSheet() {
    const nameIn = pickVisible('[data-test="creation-place-add-name"]');
    if (nameIn) return nameIn.closest(".creation-places__sheet") || nameIn.closest(".base-sheet__overlay") || nameIn.parentElement;
    const submitBtn = pickVisible('[data-test="creation-place-add-submit"]');
    if (submitBtn) return submitBtn.closest(".creation-places__sheet") || submitBtn.closest(".base-sheet__overlay") || submitBtn.parentElement;
    const sheets = Array.from(document.querySelectorAll(".creation-places__sheet")).filter(isElVisible);
    return sheets.find((s) => s.querySelector('[data-test="creation-place-add-name"], [data-test="creation-place-add-submit"]')) || null;
  }
  function getEditPlaceSheet() {
    const nameIn = pickVisible('[data-test="creation-place-name-input"]');
    if (nameIn) return nameIn.closest(".creation-places__sheet") || nameIn.parentElement;
    const subEd = pickVisible('[data-test="subplaces-editor"]');
    if (subEd) return subEd.closest(".creation-places__sheet") || subEd.parentElement;
    return null;
  }
  function getPlaceSheet() {
    return getEditPlaceSheet() || getAddPlaceSheet() || pickVisible(".creation-places__sheet");
  }

  async function waitForFn(fn, timeoutMs = 5000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = fn();
      if (el) return el;
      await sleep(100);
    }
    return null;
  }

  async function waitForGoneFn(fn, timeoutMs = 10000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (!fn()) return true;
      await sleep(120);
    }
    return false;
  }

  function setVueInputValue(el, value) {
    if (!el) return false;
    const strVal = value === null || value === undefined ? "" : String(value);
    if (el.tagName === "SELECT") {
      el.value = strVal;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc && desc.set) desc.set.call(el, strVal);
    else el.value = strVal;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function findCharMatch(uuid, name) {
    if (uuid) {
      const byId = preloadedChars.find((c) => c.uuid && c.uuid === uuid);
      if (byId) return byId;
    }
    const targetName = normName(name);
    if (targetName) return preloadedChars.find((c) => normName(c.name) === targetName) || null;
    return null;
  }

  function findChapterMatch(index, title) {
    if (index !== undefined && index !== null) {
      const byIdx = preloadedChapters.find((c) => c.index === index);
      if (byIdx) return byIdx;
    }
    const t = normName(title);
    if (t) return preloadedChapters.find((c) => normName(c.title) === t) || null;
    return null;
  }

  function findMonsterMatch(uuid, name) {
    if (uuid) {
      const byId = preloadedMonsters.find((m) => m.uuid && m.uuid === uuid);
      if (byId) return byId;
    }
    const n = normName(name);
    if (n) return preloadedMonsters.find((m) => normName(m.name) === n) || null;
    return null;
  }

  function findPlaceMatch(uuid, name) {
    if (uuid) {
      const byId = preloadedPlaces.find((p) => p.uuid && p.uuid === uuid);
      if (byId) return byId;
    }
    const n = normName(name);
    if (n) return preloadedPlaces.find((p) => normName(p.name) === n) || null;
    return null;
  }

  function getPageCharacterRows() {
    const rows = Array.from(document.querySelectorAll('li.creation-chars__row[data-test^="creation-char-"]'));
    const uuidRe = /^creation-char-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
    const out = [];
    for (const row of rows) {
      const m = (row.getAttribute("data-test") || "").match(uuidRe);
      if (!m) continue;
      const uuid = m[1];
      const nameEl = row.querySelector(".creation-chars__name");
      let name = "";
      if (nameEl) {
        const direct = Array.from(nameEl.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent.trim()).join(" ").trim();
        name = direct || nameEl.textContent.trim();
      }
      const editBtn = row.querySelector(`[data-test="creation-char-edit-${uuid}"]`);
      out.push({ uuid, name, row, editBtn });
    }
    return out;
  }

  function getPageChapterRows() {
    const rows = Array.from(document.querySelectorAll('li.creation-chapters__item[data-test^="creation-chapter-row-"]'));
    const out = [];
    for (const row of rows) {
      const m = (row.getAttribute("data-test") || "").match(/^creation-chapter-row-(\d+)$/);
      if (!m) continue;
      const index = Number(m[1]);
      const title = row.querySelector(".creation-chapters__item-name")?.textContent?.trim() || "";
      out.push({ index, chapter: index + 1, title, isActive: row.classList.contains("is-active"), row });
    }
    return out;
  }

  function getPagePlaceRows() {
    const rows = Array.from(document.querySelectorAll('li.creation-places__row[data-test^="creation-place-"], [data-test^="creation-place-"]'));
    const uuidRe = /^creation-place-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
    const seen = new Set();
    const out = [];
    for (const row of rows) {
      const m = (row.getAttribute("data-test") || "").match(uuidRe);
      if (!m || seen.has(m[1])) continue;
      const uuid = m[1];
      seen.add(uuid);
      const nameEl = row.querySelector(".creation-places__name") || row;
      let name = "";
      const direct = Array.from(nameEl.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent.trim()).join(" ").trim();
      name = direct || (nameEl.textContent || "").trim();
      const editBtn = row.querySelector(`[data-test="creation-place-edit-${uuid}"]`) || row;
      out.push({ uuid, name, row, editBtn });
    }
    return out;
  }

  function getPageMonsterRows() {
    const candidates = Array.from(document.querySelectorAll('li.creation-monsters__row, li[data-test^="creation-monster-"], div.creation-monsters__row, [data-test^="creation-monster-"]'));
    const uuidRe = /^creation-monster-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
    const seen = new Set();
    const out = [];
    for (const row of candidates) {
      const dt = row.getAttribute("data-test") || "";
      const m = dt.match(uuidRe);
      const isRowClass = row.classList.contains("creation-monsters__row") || row.classList.contains("creation-monsters__item");
      if (!m && !isRowClass) continue;
      if (dt === "creation-monster-form") continue;
      const uuid = m ? m[1] : "";
      const dedupKey = uuid || row;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      const nameEl = row.querySelector(".creation-monsters__name, .creation-monsters__item-name") || row;
      const direct = Array.from(nameEl.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent.trim()).join(" ").trim();
      const name = direct || (nameEl.textContent || "").trim();
      const editBtn = (uuid && row.querySelector(`[data-test="creation-monster-edit-${uuid}"]`)) || row.querySelector("button.creation-monsters__btn") || row;
      out.push({ uuid, name, row, editBtn });
    }
    return out;
  }

  // ---------- 1. Fill Main Character Sheet ----------
  async function fillOpenSheet(entry, sourceLabel = "Auto-Fill") {
    const sheet = getMainCharSheet();
    if (!sheet) return { ok: false };

    const updatedFields = [];
    const warnings = [];

    function applyField(selector, value, label) {
      if (value === undefined) return;
      const el = sheet.querySelector(selector);
      if (!el) return;
      const str = value === null ? "" : String(value);
      const maxLen = el.getAttribute("maxlength");
      if (maxLen && str.length > Number(maxLen)) warnings.push(`${label} (${str.length}/${maxLen})`);
      setVueInputValue(el, str);
      updatedFields.push(label);
    }

    if (entry.name !== undefined) applyField('[data-test="creation-char-name-input"]', entry.name, "Name");
    if (entry.gender !== undefined) {
      const gBtn = sheet.querySelector(`[data-test="creation-char-gender-${entry.gender}"]`);
      if (gBtn && !gBtn.classList.contains("creation-chars__gender--active")) { gBtn.click(); updatedFields.push("Gender"); }
    }

    applyField('[data-test="creation-char-desc-input"]', entry.description, "In-game profile");
    applyField('[data-test="creation-char-bio-input"]', entry.bio, "Display bio");
    applyField('[data-test="creation-char-appearance-input"]', entry.appearance, "Appearance");

    const needsMore =
      entry.quotes !== undefined || entry.power_score !== undefined || entry.power_rank !== undefined ||
      entry.power_desc !== undefined || entry.affinity_gain_max !== undefined || entry.affinity_loss_max !== undefined;

    if (needsMore) {
      if (!sheet.querySelector('[data-test="creation-char-quotes-input"]')) {
        const moreBtn = sheet.querySelector('[data-test="creation-char-more"]');
        if (moreBtn) { moreBtn.click(); await sleep(180); }
      }
      if (entry.quotes !== undefined) {
        applyField('[data-test="creation-char-quotes-input"]', Array.isArray(entry.quotes) ? entry.quotes.join("\n") : String(entry.quotes), "Quotes");
      }
      applyField('[data-test="creation-char-power-score-input"]', entry.power_score, "Power score");
      applyField('[data-test="creation-char-power-rank-input"]', entry.power_rank, "Power rank");
      applyField('[data-test="creation-char-power-desc-input"]', entry.power_desc, "Power desc");
      applyField('[data-test="creation-char-affinity-gain-input"]', entry.affinity_gain_max, "Affinity +");
      applyField('[data-test="creation-char-affinity-loss-input"]', entry.affinity_loss_max, "Affinity -");
    }

    const saveBtn = sheet.querySelector('[data-test="creation-char-save"]');
    if (saveBtn) saveBtn.classList.add("omnilore-studio-save-ready");
    logLine(`[${sourceLabel}] Filled ${entry.name || entry.uuid}: ${updatedFields.join(", ") || "no main fields"}`);
    if (warnings.length) logLine(`  ⚠ Over maxlength: ${warnings.join(", ")}`);
    return { ok: true, updatedFields, warnings, saveBtn };
  }

  // ---------- 2. Fill Skills, Gear & Items Sub-Sheet ----------
  async function fillGearEditorSection(editorEl, entries, kind, maxCount, warnings) {
    if (!editorEl) return 0;
    let safety = 0;
    while (safety < 60) {
      const remBtn = editorEl.querySelector('[data-test="gear-row"] [data-test="gear-remove"]');
      if (!remBtn) break;
      remBtn.click();
      await waitVueFrame(45);
      safety++;
    }
    const addBtn = editorEl.querySelector('[data-test="gear-add"]');
    if (!addBtn) return 0;

    const list = entries.slice(0, maxCount);
    if (entries.length > maxCount) warnings.push(`${kind} capped at ${maxCount}`);

    for (let idx = 0; idx < list.length; idx++) {
      const item = list[idx];
      addBtn.click();
      await waitVueFrame(60);

      const getRow = () => {
        const rows = editorEl.querySelectorAll('[data-test="gear-row"]');
        return rows[idx] || rows[rows.length - 1] || null;
      };
      if (!getRow()) continue;

      const nameInput = getRow().querySelector('[data-test="gear-name"]');
      if (nameInput && item.name !== undefined) {
        setVueInputValue(nameInput, item.name);
        await waitVueFrame(55);
      }

      const powerInput = getRow()?.querySelector('[data-test="gear-power"]');
      if (powerInput && item.power !== undefined) {
        setVueInputValue(powerInput, String(item.power));
        await waitVueFrame(55);
      }

      if (kind === "skill" && item.tier) {
        const tierBtn = getRow()?.querySelector(`[data-test="gear-tier-${item.tier}"]`);
        if (tierBtn && tierBtn.getAttribute("aria-checked") !== "true") {
          tierBtn.click();
          await waitVueFrame(55);
        }
      } else if (kind === "equipment" && item.grade) {
        const rowNow = getRow();
        const gradeBtn = rowNow?.querySelector(`[data-test="gear-grade-${item.grade}"]`) || rowNow?.querySelector(`[data-test="gear-tier-${item.grade}"]`);
        if (gradeBtn && gradeBtn.getAttribute("aria-checked") !== "true") {
          gradeBtn.click();
          await waitVueFrame(55);
        }
      }

      const descInput = getRow()?.querySelector('[data-test="gear-desc"]');
      if (descInput && item.description !== undefined) {
        setVueInputValue(descInput, item.description);
        await waitVueFrame(55);
      }
    }
    return list.length;
  }

  async function fillGearSheet(entry, sourceLabel = "Auto-Fill Gear") {
    const sheet = getGearSheet();
    if (!sheet || gearFilling) return { ok: false };
    gearFilling = true;
    try {
      const updated = [];
      const warnings = [];
      if (entry.skills_detail !== undefined) updated.push(`Skills (${await fillGearEditorSection(sheet.querySelector('[data-test="creation-char-skills"]'), entry.skills_detail, "skill", 30, warnings)})`);
      if (entry.equipment !== undefined) updated.push(`Equipment (${await fillGearEditorSection(sheet.querySelector('[data-test="creation-char-equipment"]'), entry.equipment, "equipment", 20, warnings)})`);
      if (entry.items !== undefined) updated.push(`Items (${await fillGearEditorSection(sheet.querySelector('[data-test="creation-char-items"]'), entry.items, "item", 30, warnings)})`);

      const saveBtn = sheet.querySelector('[data-test="creation-char-gear-save"]');
      if (saveBtn && updated.length) saveBtn.classList.add("omnilore-studio-save-ready");
      logLine(`[${sourceLabel}] Filled ${entry.name || entry.uuid}: ${updated.join(", ") || "no gear fields"}`);
      if (warnings.length) logLine(`  ⚠ Warnings: ${warnings.slice(0, 4).join("; ")}`);
      return { ok: true, updated, warnings, saveBtn };
    } finally {
      gearFilling = false;
    }
  }


  // ---------- 2b. Fill Character Forms Sub-Sheet ----------
  function findUnlabeledFormInputs(sheet) {
    let rankInput = null;
    let rankDescInput = null;
    const labels = Array.from(sheet.querySelectorAll("label.forms-sheet__label"));
    for (const lbl of labels) {
      const txt = (lbl.textContent || "").trim().toLowerCase();
      const next = lbl.nextElementSibling;
      if (!next || next.tagName !== "INPUT" || next.getAttribute("data-test")) continue;
      if (txt === "rank" || txt === "階級" || txt === "稱號") rankInput = next;
      else if (txt.includes("rank description") || txt.includes("階級說明") || txt.includes("稱號說明")) rankDescInput = next;
    }
    if (!rankInput || !rankDescInput) {
      const bareInputs = Array.from(sheet.querySelectorAll("input.forms-sheet__input")).filter((el) => !el.getAttribute("data-test"));
      if (!rankInput) rankInput = bareInputs.find((el) => el.getAttribute("maxlength") === "40") || bareInputs[0] || null;
      if (!rankDescInput) rankDescInput = bareInputs.find((el) => el !== rankInput && el.getAttribute("maxlength") === "200") || bareInputs[1] || null;
    }
    return { rankInput, rankDescInput };
  }

  async function fillFormsSheet(entry, sourceLabel = "Auto-Fill Forms") {
    const sheet = getFormsSheet();
    if (!sheet || !hasFormsFields(entry) || formsFilling) return { ok: false };
    formsFilling = true;
    try {
      const warnings = [];
      const forms = entry.forms.slice(0, 8);
      if (entry.forms.length > 8) warnings.push("Forms capped at 8");
      let processed = 0;

      for (let i = 0; i < forms.length; i++) {
        const f = forms[i];
        const curSheet = getFormsSheet();
        if (!curSheet) break;

        // If a form with this name already exists, open it; otherwise add new evolve/switch form
        const cards = Array.from(curSheet.querySelectorAll('li[data-test^="form-card-"]'));
        const existingCard = cards.find((c) => normName(c.querySelector(".form-card__name")?.textContent) === normName(f.name));
        if (existingCard) {
          existingCard.click();
        } else {
          const addSel = f.kind === "switch" ? '[data-test="forms-add-switch"]' : '[data-test="forms-add-evolve"]';
          const addBtn = curSheet.querySelector(addSel);
          if (!addBtn) { warnings.push(`Could not find add button for ${f.name}`); break; }
          addBtn.click();
        }

        let nameInput = await waitForFn(() => getFormsSheet()?.querySelector('[data-test="form-name"]'), 2500);
        if (!nameInput) {
          // Retry once in case Vue was still settling
          await sleep(350);
          const retrySheet = getFormsSheet();
          const retryBtn = existingCard
            ? Array.from(retrySheet?.querySelectorAll('li[data-test^="form-card-"]') || []).find((c) => normName(c.querySelector(".form-card__name")?.textContent) === normName(f.name))
            : retrySheet?.querySelector(f.kind === "switch" ? '[data-test="forms-add-switch"]' : '[data-test="forms-add-evolve"]');
          if (retryBtn) retryBtn.click();
          nameInput = await waitForFn(() => getFormsSheet()?.querySelector('[data-test="form-name"]'), 3000);
        }
        if (!nameInput) { warnings.push(`Detail view did not open for ${f.name}`); break; }
        await waitVueFrame(70);

        const detailSheet = getFormsSheet();
        const kindBtn = detailSheet.querySelector(f.kind === "switch" ? '[data-test="form-kind-switch"]' : '[data-test="form-kind-evolve"]');
        if (kindBtn && kindBtn.getAttribute("aria-checked") !== "true") {
          kindBtn.click();
          await waitVueFrame(65);
        }

        if (f.name.length > 20) warnings.push(`Form name (${f.name.length}/20)`);
        setVueInputValue(detailSheet.querySelector('[data-test="form-name"]'), f.name);
        await waitVueFrame(55);

        // Select "Evolves from" by value OR by matching option text (supports chaining by form name!)
        const fromSel = detailSheet.querySelector('[data-test="form-from"]');
        if (fromSel && f.from !== undefined) {
          const target = String(f.from || "").trim();
          const targetNorm = normName(target);
          const opts = Array.from(fromSel.options);
          const matchedOpt =
            opts.find((o) => o.value === target) ||
            opts.find((o) => o.value.toLowerCase() === target.toLowerCase()) ||
            opts.find((o) => normName(o.textContent) === targetNorm);
          if (matchedOpt) {
            setVueInputValue(fromSel, matchedOpt.value);
            await waitVueFrame(55);
          }
        }

        const trigEl = detailSheet.querySelector('[data-test="form-trigger"]');
        if (trigEl && f.trigger !== undefined) {
          if (f.trigger.length > 200) warnings.push(`Trigger (${f.trigger.length}/200)`);
          setVueInputValue(trigEl, f.trigger);
          await waitVueFrame(55);
        }

        const lvlEl = detailSheet.querySelector('[data-test="form-level"]');
        if (lvlEl && f.level !== undefined) {
          setVueInputValue(lvlEl, String(f.level));
          await waitVueFrame(55);
        }

        const descEl = detailSheet.querySelector('[data-test="form-desc"]');
        if (descEl && f.description !== undefined) {
          if (f.description.length > 500) warnings.push(`Form desc (${f.description.length}/500)`);
          setVueInputValue(descEl, f.description);
          await waitVueFrame(55);
        }

        const appEl = detailSheet.querySelector('[data-test="form-appearance"]');
        if (appEl && f.appearance !== undefined) {
          if (f.appearance.length > 1000) warnings.push(`Form appearance (${f.appearance.length}/1000)`);
          setVueInputValue(appEl, f.appearance);
          await waitVueFrame(55);
        }

        const { rankInput, rankDescInput } = findUnlabeledFormInputs(detailSheet);
        if (rankInput && f.power_rank !== undefined) {
          if (f.power_rank.length > 40) warnings.push(`Rank (${f.power_rank.length}/40)`);
          setVueInputValue(rankInput, f.power_rank);
          await waitVueFrame(55);
        }
        if (rankDescInput && f.power_desc !== undefined) {
          if (f.power_desc.length > 200) warnings.push(`Rank desc (${f.power_desc.length}/200)`);
          setVueInputValue(rankDescInput, f.power_desc);
          await waitVueFrame(55);
        }

        const powerEl = detailSheet.querySelector('[data-test="form-power"]');
        if (powerEl && f.power_score !== undefined) {
          setVueInputValue(powerEl, String(f.power_score));
          await waitVueFrame(55);
        }

        const skillsEditor = detailSheet.querySelector('[data-test="form-skills"]');
        if (skillsEditor && Array.isArray(f.skills) && f.skills.length) {
          await fillGearEditorSection(skillsEditor, f.skills, "skill", 20, warnings);
          await waitVueFrame(60);
        }

        const doneBtn = detailSheet.querySelector('[data-test="form-done"]');
        if (doneBtn) {
          doneBtn.click();
          await waitForFn(() => getFormsSheet()?.querySelector('[data-test="forms-save"]'), 4000);
          await waitVueFrame(90);
        }
        processed++;
      }

      const finalSheet = getFormsSheet();
      const saveBtn = finalSheet?.querySelector('[data-test="forms-save"]') || null;
      if (saveBtn && processed > 0) saveBtn.classList.add("omnilore-studio-save-ready");
      logLine(`[${sourceLabel}] Filled ${entry.name || entry.uuid}: Forms (${processed}/${forms.length})`);
      if (warnings.length) logLine(`  ⚠ Warnings: ${warnings.slice(0, 4).join("; ")}`);
      return { ok: true, count: processed, warnings, saveBtn };
    } finally {
      formsFilling = false;
    }
  }

  // ---------- 3. Fill Status Panel / HUD Sheet ----------
  async function fillHudSheet(hudData, sourceLabel = "Auto-Fill HUD") {
    const sheet = getHudSheet();
    if (!sheet || !hudData || hudFilling) return { ok: false };
    hudFilling = true;
    try {
      const updated = [];
      const warnings = [];

      if (hudData.title !== undefined) {
        const el = sheet.querySelector('[data-test="hud-title"]');
        if (el) { setVueInputValue(el, hudData.title); await waitVueFrame(40); updated.push("Title"); }
      }
      if (hudData.rules !== undefined) {
        const el = sheet.querySelector('[data-test="hud-rules"]');
        if (el) { setVueInputValue(el, hudData.rules); await waitVueFrame(40); updated.push("General rules"); }
      }
      if (Array.isArray(hudData.fields)) {
        let safety = 0;
        while (safety < 40) {
          const remBtn = sheet.querySelector('[data-test="hud-remove-0"]');
          if (!remBtn) break;
          remBtn.click();
          await waitVueFrame(45);
          safety++;
        }
        const addBtn = sheet.querySelector('[data-test="hud-add"]');
        const fields = hudData.fields.slice(0, 30);
        for (let i = 0; i < fields.length; i++) {
          const f = fields[i];
          if (!addBtn) break;
          addBtn.click();
          await waitVueFrame(60);
          const nameEl = sheet.querySelector(`[data-test="hud-name-${i}"]`);
          if (nameEl) { setVueInputValue(nameEl, f.name); await waitVueFrame(45); }
          const typeBtn = sheet.querySelector(`[data-test="hud-type-${i}-${f.type}"]`);
          if (typeBtn && typeBtn.getAttribute("aria-checked") !== "true") { typeBtn.click(); await waitVueFrame(60); }
          if (f.source !== undefined) {
            const srcSel = sheet.querySelector(`[data-test="hud-source-${i}"]`);
            if (srcSel) { setVueInputValue(srcSel, f.source); await waitVueFrame(45); }
          }
          const initEl = sheet.querySelector(`[data-test="hud-init-${i}"]`);
          if (initEl && f.init !== undefined) { setVueInputValue(initEl, f.type === "list" && Array.isArray(f.init) ? f.init.join("\n") : String(f.init)); await waitVueFrame(45); }
          const groupEl = sheet.querySelector(`[data-test="hud-group-${i}"]`);
          if (groupEl && f.group !== undefined) { setVueInputValue(groupEl, f.group); await waitVueFrame(45); }
          const hiddenCb = sheet.querySelector(`[data-test="hud-hidden-${i}"]`);
          if (hiddenCb && Boolean(f.hidden) !== Boolean(hiddenCb.checked)) { hiddenCb.click(); await waitVueFrame(45); }
          const ruleEl = sheet.querySelector(`[data-test="hud-rule-${i}"]`);
          if (ruleEl && f.rule !== undefined) { setVueInputValue(ruleEl, f.rule); await waitVueFrame(45); }
        }
        updated.push(`Fields (${fields.length})`);
      }
      const saveBtn = sheet.querySelector('[data-test="hud-save"]');
      if (saveBtn) saveBtn.classList.add("omnilore-studio-save-ready");
      logLine(`[${sourceLabel}] Filled Status panel: ${updated.join(", ")}`);
      return { ok: true, updated, warnings, saveBtn };
    } finally {
      hudFilling = false;
    }
  }

  // ---------- 4. Fill Chapter Editor Pane ----------
  async function fillChapterPane(entry, sourceLabel = "Auto-Fill Chapter") {
    const page = getChaptersPage();
    if (!page) return { ok: false };
    const updated = [];
    const warnings = [];

    if (entry.title !== undefined) {
      const el = page.querySelector('[data-test="creation-chapter-title"]');
      if (el) { if (entry.title.length > 60) warnings.push(`Title (${entry.title.length}/60)`); setVueInputValue(el, entry.title); updated.push("Title"); }
    }
    if (entry.summary !== undefined) {
      const el = page.querySelector('[data-test="creation-chapter-summary"]');
      if (el) { if (entry.summary.length > 600) warnings.push(`Outline (${entry.summary.length}/600)`); setVueInputValue(el, entry.summary); updated.push("Outline"); }
    }
    if (entry.detail !== undefined) {
      const el = page.querySelector('[data-test="creation-chapter-detail"]');
      if (el) { if (entry.detail.length > 4000) warnings.push(`Plot (${entry.detail.length}/4000)`); setVueInputValue(el, entry.detail); updated.push("Plot"); }
    }
    if (entry.cast !== undefined) {
      const castBox = page.querySelector('[data-test="creation-chapter-cast"]');
      if (castBox) {
        const targets = new Set(entry.cast.slice(0, 8).map((x) => (isUuid(x) ? x.toLowerCase() : normName(x))));
        const chips = Array.from(castBox.querySelectorAll('button[data-test^="creation-chapter-cast-"]'));
        for (const btn of chips) {
          const id = (btn.getAttribute("data-test") || "").replace("creation-chapter-cast-", "").toLowerCase();
          const wanted = targets.has(id) || targets.has(normName(btn.textContent));
          if (!wanted && btn.getAttribute("aria-pressed") === "true") { btn.click(); await sleep(25); }
        }
        let selectedCount = 0;
        for (const btn of chips) {
          const id = (btn.getAttribute("data-test") || "").replace("creation-chapter-cast-", "").toLowerCase();
          const wanted = targets.has(id) || targets.has(normName(btn.textContent));
          if (wanted) { if (btn.getAttribute("aria-pressed") !== "true") { btn.click(); await sleep(25); } selectedCount++; }
        }
        updated.push(`Cast (${selectedCount})`);
      }
    }
    if (entry.place !== undefined) {
      const placeBox = page.querySelector('[data-test="creation-chapter-place"]');
      if (placeBox) {
        const targetRaw = String(entry.place || "").trim();
        if (!targetRaw || targetRaw.toLowerCase() === "none" || targetRaw.toLowerCase() === "unset") {
          const noneBtn = placeBox.querySelector('[data-test="creation-chapter-place-none"]');
          if (noneBtn && noneBtn.getAttribute("aria-pressed") !== "true") noneBtn.click();
          updated.push("Location (Unset)");
        } else {
          const targetKey = isUuid(targetRaw) ? targetRaw.toLowerCase() : normName(targetRaw);
          const chips = Array.from(placeBox.querySelectorAll('button[data-test^="creation-chapter-place-"]'));
          for (const btn of chips) {
            const id = (btn.getAttribute("data-test") || "").replace("creation-chapter-place-", "").toLowerCase();
            if (id === targetKey || normName(btn.textContent) === targetKey) {
              if (btn.getAttribute("aria-pressed") !== "true") btn.click();
              updated.push(`Location (${btn.textContent.trim()})`);
              break;
            }
          }
        }
      }
    }

    const saveBtn = page.querySelector('[data-test="creation-chapter-save"]');
    if (saveBtn) saveBtn.classList.add("omnilore-studio-save-ready");
    logLine(`[${sourceLabel}] Filled ${entry.chapter ? `Chapter ${entry.chapter}` : entry.title}: ${updated.join(", ") || "no changes"}`);
    if (warnings.length) logLine(`  ⚠ Over maxlength: ${warnings.join(", ")}`);
    return { ok: true, updated, warnings, saveBtn };
  }

  // ---------- 5. Fill Monster Form ----------
  async function fillMonsterForm(entry, sourceLabel = "Auto-Fill Monster") {
    const form = getMonsterForm();
    if (!form) return { ok: false };
    const updated = [];
    const warnings = [];

    if (entry.name !== undefined) {
      const el = form.querySelector('[data-test="creation-monster-name"]');
      if (el) { if (entry.name.length > 40) warnings.push(`Name (${entry.name.length}/40)`); setVueInputValue(el, entry.name); await waitVueFrame(75); updated.push("Name"); }
    }
    if (entry.description !== undefined) {
      const el = form.querySelector('[data-test="creation-monster-desc"]');
      if (el) { if (entry.description.length > 300) warnings.push(`Description (${entry.description.length}/300)`); setVueInputValue(el, entry.description); await waitVueFrame(75); updated.push("Description"); }
    }
    if (entry.power !== undefined && entry.power !== null) {
      const powerModeBtn = form.querySelector('[data-test="creation-monster-mode-power"]');
      if (powerModeBtn && !powerModeBtn.classList.contains("creation-monsters__chip--on")) { powerModeBtn.click(); await waitVueFrame(110); }
      const powerInput = form.querySelector('[data-test="creation-monster-power"], input[type="number"]');
      if (powerInput) { setVueInputValue(powerInput, String(entry.power)); await waitVueFrame(75); updated.push(`Fixed power (${entry.power})`); }
    } else if (entry.difficulty) {
      const diffModeBtn = form.querySelector('[data-test="creation-monster-mode-difficulty"]');
      if (diffModeBtn && !diffModeBtn.classList.contains("creation-monsters__chip--on")) { diffModeBtn.click(); await waitVueFrame(110); }
      const diffBtn = form.querySelector(`[data-test="creation-monster-difficulty-${entry.difficulty}"]`);
      if (diffBtn && !diffBtn.classList.contains("creation-monsters__chip--on")) { diffBtn.click(); await waitVueFrame(75); }
      updated.push(`Difficulty (${entry.difficulty})`);
    }

    const saveBtn = form.querySelector('[data-test="creation-monster-save"]');
    if (saveBtn) saveBtn.classList.add("omnilore-studio-save-ready");
    logLine(`[${sourceLabel}] Filled monster ${entry.name || entry.uuid}: ${updated.join(", ") || "no changes"}`);
    if (warnings.length) logLine(`  ⚠ Over maxlength: ${warnings.join(", ")}`);
    return { ok: true, updated, warnings, saveBtn };
  }

  // ---------- 6. Fill Location / Place Sheet ----------
  async function fillPlaceSheet(entry, sourceLabel = "Auto-Fill Place") {
    const sheet = getEditPlaceSheet() || getPlaceSheet();
    if (!sheet) return { ok: false };
    const updated = [];
    const warnings = [];

    if (entry.name !== undefined) {
      const el = sheet.querySelector('[data-test="creation-place-name-input"]');
      if (el) {
        if (entry.name.length > 40) warnings.push(`Name (${entry.name.length}/40)`);
        setVueInputValue(el, entry.name);
        updated.push("Name");
      }
    }
    if (entry.description !== undefined) {
      const el = sheet.querySelector('[data-test="creation-place-desc-input"]');
      if (el) {
        if (entry.description.length > 1000) warnings.push(`Description (${entry.description.length}/1000)`);
        setVueInputValue(el, entry.description);
        updated.push("Description");
      }
    }

    const saveBtn = sheet.querySelector('[data-test="creation-place-save"]');
    if (saveBtn) saveBtn.classList.add("omnilore-studio-save-ready");

    logLine(`[${sourceLabel}] Filled location ${entry.name || entry.uuid}: ${updated.join(", ") || "no changes"}`);
    if (warnings.length) logLine(`  ⚠ Over maxlength: ${warnings.join(", ")}`);
    return { ok: true, updated, warnings, saveBtn };
  }
  async function fillAddPlaceSheet(entry, sourceLabel = "Add Place") {
    const sheet = getAddPlaceSheet();
    if (!sheet) return { ok: false };
    const nameEl = sheet.querySelector('[data-test="creation-place-add-name"]');
    const descEl = sheet.querySelector('[data-test="creation-place-add-desc"]');
    const submitBtn = sheet.querySelector('[data-test="creation-place-add-submit"]');
    if (!nameEl || !submitBtn) return { ok: false };

    const warnings = [];
    if (entry.name !== undefined) {
      if (entry.name.length > 40) warnings.push(`Name (${entry.name.length}/40)`);
      setVueInputValue(nameEl, entry.name);
      await waitVueFrame(85);
    }
    if (descEl && entry.description !== undefined) {
      if (entry.description.length > 1000) warnings.push(`Description (${entry.description.length}/1000)`);
      setVueInputValue(descEl, entry.description);
      await waitVueFrame(85);
    }

    // HARD DIAMOND SAFETY GUARD: Ensure "Generate art right after creating (+20 diamonds)" is NEVER checked
    const genCheckbox = sheet.querySelector('[data-test="creation-place-add-generate"] input[type="checkbox"]');
    if (genCheckbox && genCheckbox.checked) {
      genCheckbox.click();
      await waitVueFrame(85);
    }

    submitBtn.classList.add("omnilore-studio-save-ready");
    logLine(`[${sourceLabel}] Prepared new location: ${entry.name || "(unnamed)"} (art generation OFF)`);
    if (warnings.length) logLine(`  ⚠ Over maxlength: ${warnings.join(", ")}`);
    return { ok: true, warnings, saveBtn: submitBtn };
  }

  async function addSubplacesInUi(subplaces, sourceLabel = "Areas") {
    if (!Array.isArray(subplaces) || !subplaces.length) return 0;
    const editor = await waitForFn(() => (getEditPlaceSheet() || getPlaceSheet())?.querySelector('[data-test="subplaces-editor"]') || pickVisible('[data-test="subplaces-editor"]'), 3500);
    if (!editor) return 0;

    const existingNames = new Set(
      Array.from(editor.querySelectorAll('li[data-test^="subplace-"] .subplaces-editor__name')).map((el) => normName(el.textContent))
    );

    let added = 0;
    for (const sub of subplaces.slice(0, 12)) {
      if (stopRequested) break;
      const subName = String(sub.name || "").trim();
      if (!subName || existingNames.has(normName(subName))) continue;

      const addBtn = (getEditPlaceSheet() || getPlaceSheet())?.querySelector('[data-test="subplace-add"]') || pickVisible('[data-test="subplace-add"]');
      if (!addBtn) break;
      addBtn.scrollIntoView({ behavior: "smooth", block: "center" });
      await sleep(160);
      addBtn.click();

      const newBox = await waitForFn(() => (getEditPlaceSheet() || getPlaceSheet())?.querySelector('[data-test="subplace-new"]') || pickVisible('[data-test="subplace-new"]'), 3500);
      if (!newBox) { logLine(`  ⚠ [${sourceLabel}] Could not open Add area form for "${subName}".`); break; }
      await waitVueFrame(110);

      const nameIn = newBox.querySelector('[data-test="subplace-name-input"]');
      const descIn = newBox.querySelector('[data-test="subplace-desc-input"]');
      const saveSubBtn = newBox.querySelector('[data-test="subplace-save"]');
      if (!nameIn || !saveSubBtn) break;

      setVueInputValue(nameIn, subName.slice(0, 40));
      await waitVueFrame(80);
      if (descIn && sub.description !== undefined) {
        setVueInputValue(descIn, String(sub.description).slice(0, 500));
        await waitVueFrame(80);
      }

      await clickSaveAndWait(saveSubBtn, {
        waitForGone: () => (getEditPlaceSheet() || getPlaceSheet())?.querySelector('[data-test="subplace-new"]'),
        requireClose: false,
        expectedKinds: ["subplace"],
        settleMs: 850,
      });

      existingNames.add(normName(subName));
      added++;
    }
    if (added > 0) logLine(`  ✓ [${sourceLabel}] Added ${added} area(s) in UI.`);
    return added;
  }


  // ---------- Auto-Fill Detection ----------
  function tryAutoFillCurrentSheet(force = false) {
    // 1. HUD
    const hudSheet = getHudSheet();
    if (hudSheet) {
      if (preloadedHud) {
        const sig = `hud|${preloadedHud.title || ""}|${(preloadedHud.fields || []).length}`;
        if (force || sig !== lastFilledHudSig) { lastFilledHudSig = sig; fillHudSheet(preloadedHud, force ? "Manual Fill HUD" : "Auto-Fill HUD"); }
      }
      return;
    } else lastFilledHudSig = "";

    // 2. Place / Location Sheet
    const placeSheet = getPlaceSheet();
    if (placeSheet) {
      if (preloadedPlaces.length) {
        const nameInput = placeSheet.querySelector('[data-test="creation-place-name-input"]');
        const currentName = (nameInput && nameInput.value) || "";
        let currentUuid = null;
        const bgImg = placeSheet.querySelector('[data-test="creation-place-preview-img"]');
        if (bgImg && bgImg.src) {
          const m = bgImg.src.match(/backgrounds\/([0-9a-f-]{36})/i);
          if (m) currentUuid = m[1];
        }
        let match = currentUuid || currentName.trim() ? findPlaceMatch(currentUuid, currentName) : null;
        if (!match && !currentName.trim() && force) {
          match = preloadedPlaces[nextNewPlaceCursor % preloadedPlaces.length];
          nextNewPlaceCursor++;
        }
        if (match) {
          const sig = `place|${currentUuid || ""}|${normName(match.name)}`;
          if (force || sig !== lastFilledPlaceSig) {
            lastFilledPlaceSig = sig;
            fillPlaceSheet(match, force ? "Manual Fill Place" : "Auto-Fill Place");
          }
        }
      }
      return;
    } else lastFilledPlaceSig = "";

    // 3. Monster Form
    const monsterForm = getMonsterForm();
    if (monsterForm) {
      if (preloadedMonsters.length) {
        const nameInput = monsterForm.querySelector('[data-test="creation-monster-name"]');
        const currentName = (nameInput && nameInput.value) || "";
        let match = currentName.trim() ? findMonsterMatch(null, currentName) : null;
        if (!match && !currentName.trim() && force) {
          match = preloadedMonsters[nextNewMonsterCursor % preloadedMonsters.length];
          nextNewMonsterCursor++;
        }
        if (match) {
          const sig = `mon|${normName(match.name)}`;
          if (force || sig !== lastFilledMonsterSig) {
            lastFilledMonsterSig = sig;
            fillMonsterForm(match, force ? "Manual Fill Monster" : "Auto-Fill Monster");
          }
        }
      }
      return;
    } else lastFilledMonsterSig = "";

    // 4. Chapters Page
    const chaptersPage = getChaptersPage();
    if (chaptersPage) {
      if (preloadedChapters.length) {
        const activeRow = getPageChapterRows().find((r) => r.isActive);
        if (activeRow) {
          const sig = `ch|${activeRow.index}`;
          if (force || sig !== lastFilledChapterSig) {
            const match = findChapterMatch(activeRow.index, activeRow.title);
            if (match) { lastFilledChapterSig = sig; fillChapterPane(match, force ? "Manual Fill Chapter" : "Auto-Fill Chapter"); }
          }
        }
      }
      return;
    } else lastFilledChapterSig = "";

    // 4b. Character Forms Sub-Sheet
    const formsSheet = getFormsSheet();
    if (formsSheet) {
      if (preloadedChars.length && activeCharContext) {
        const match = findCharMatch(activeCharContext.uuid, activeCharContext.name);
        if (match && hasFormsFields(match)) {
          const sig = `forms|${activeCharContext.uuid || ""}|${normName(activeCharContext.name)}`;
          if (force || sig !== lastFilledFormsSig) {
            lastFilledFormsSig = sig;
            fillFormsSheet(match, force ? "Manual Fill Forms" : "Auto-Fill Forms");
          }
        }
      } else if (force) {
        logLine("Open a character's main sheet first before entering Forms.");
      }
      return;
    } else lastFilledFormsSig = "";

    // 5. Skills, Gear & Items Sub-Sheet
    const gearSheet = getGearSheet();
    if (gearSheet) {
      if (preloadedChars.length && activeCharContext) {
        const match = findCharMatch(activeCharContext.uuid, activeCharContext.name);
        if (match && hasGearFields(match)) {
          const sig = `gear|${activeCharContext.uuid || ""}|${normName(activeCharContext.name)}`;
          if (force || sig !== lastFilledGearSig) { lastFilledGearSig = sig; fillGearSheet(match, force ? "Manual Fill Gear" : "Auto-Fill Gear"); }
        }
      } else if (force) {
        logLine("Open a character's main sheet first before entering Skills, Gear & Items.");
      }
      return;
    } else lastFilledGearSig = "";

    // 6. Main Character Sheet
    const mainSheet = getMainCharSheet();
    if (!mainSheet) { lastFilledMainSig = ""; return; }

    const nameInput = mainSheet.querySelector('[data-test="creation-char-name-input"]');
    const previewName = mainSheet.querySelector(".creation-chars__preview-name");
    const currentName = (nameInput && nameInput.value) || (previewName && previewName.textContent) || "";
    if (!currentName.trim()) return;

    let currentUuid = null;
    const portraitImg = mainSheet.querySelector('[data-test="creation-char-portrait"]');
    if (portraitImg && portraitImg.src) {
      const m = portraitImg.src.match(/portraits\/([0-9a-f-]{36})/i);
      if (m) currentUuid = m[1];
    }
    activeCharContext = { uuid: currentUuid, name: currentName };
    if (!preloadedChars.length) return;

    const sig = `main|${currentUuid || ""}|${normName(currentName)}`;
    if (!force && sig === lastFilledMainSig) return;

    const match = findCharMatch(currentUuid, currentName);
    if (!match) return;

    lastFilledMainSig = sig;
    if (hasMainFields(match) || force) fillOpenSheet(match, force ? "Manual Fill" : "Auto-Fill");
    else if (hasGearFields(match)) logLine(`[Auto-Fill] ${match.name || currentName} has Skills/Gear/Items updates — click "Skills, Gear & Items".`);
  }

  // ---------- Batch Modes ----------
  async function runUiBatch(dryRun) {
    if (batchRunning) return;

    // A. HUD
    if (getHudSheet() && preloadedHud) {
      batchRunning = true; updateUiState();
      const res = await fillHudSheet(preloadedHud, dryRun ? "HUD Dry Run" : "HUD Auto-Save");
      if (!dryRun && res.saveBtn) { await clickSaveAndWait(res.saveBtn, { settleMs: 700 }); logLine("✓ Saved Status panel."); }
      batchRunning = false; updateUiState();
      return;
    }

    // B. Chapters
    if (getChaptersPage() && preloadedChapters.length) {
      const queue = getPageChapterRows().map((r) => ({ row: r, entry: findChapterMatch(r.index, r.title) })).filter((x) => x.entry);
      if (!queue.length) { logLine("No matching chapters found on this page."); return; }
      batchRunning = true; stopRequested = false; updateUiState();
      logLine(`Starting Chapters UI Batch (${dryRun ? "Dry Run" : "Auto-Save"}) for ${queue.length} chapter(s)...`);
      let done = 0;
      for (const item of queue) {
        if (stopRequested) { logLine(`Stopped after ${done}/${queue.length}.`); break; }
        item.row.row.scrollIntoView({ behavior: "smooth", block: "center" });
        item.row.row.click();
        await sleep(260);
        lastFilledChapterSig = `ch|${item.row.index}`;
        const res = await fillChapterPane(item.entry, `Ch Batch ${done + 1}/${queue.length}`);
        if (dryRun) { logLine("  (Dry Run paused on first matched chapter.)"); break; }
        if (res.saveBtn) { await clickSaveAndWait(res.saveBtn, { settleMs: 750 }); }
        done++;
      }
      if (!stopRequested && !dryRun) logLine(`✓ Chapters UI Batch complete: ${done}/${queue.length} saved.`);
      batchRunning = false; stopRequested = false; updateUiState();
      return;
    }

    // C. Places / Locations (Edit existing OR Create new if missing + Add Areas in UI; never spends diamonds)
    const addPlaceBtn = pickVisible('[data-test="creation-places-add"]');
    if ((getPagePlaceRows().length || getPlaceSheet() || addPlaceBtn) && preloadedPlaces.length) {
      batchRunning = true; stopRequested = false; updateUiState();
      logLine(`Starting Locations UI Batch (${dryRun ? "Dry Run" : "Auto-Save"}) for ${preloadedPlaces.length} location(s)...`);
      let created = 0, updatedCount = 0, failed = 0;

      for (let i = 0; i < preloadedPlaces.length; i++) {
        if (stopRequested) { logLine(`Stopped after ${i}/${preloadedPlaces.length}.`); break; }
        const entry = preloadedPlaces[i];
        const freshRows = getPagePlaceRows();
        const matchedRow =
          (entry.uuid && freshRows.find((r) => r.uuid === entry.uuid)) ||
          (entry.name && freshRows.find((r) => normName(r.name) === normName(entry.name))) ||
          null;

        if (matchedRow) {
          // Existing location -> Edit & Save
          matchedRow.row.scrollIntoView({ behavior: "smooth", block: "center" });
          await sleep(240);
          matchedRow.editBtn.click();
          const sheet = await waitForSheetSwitch(getEditPlaceSheet, '[data-test="creation-place-name-input"]', matchedRow.name, matchedRow.uuid, 4500);
          if (!sheet) { failed++; logLine(`  ✗ [${i + 1}/${preloadedPlaces.length}] Timed out opening "${matchedRow.name}".`); continue; }
          await sleep(340);

          lastFilledPlaceSig = `place|${matchedRow.uuid}|${normName(entry.name || matchedRow.name)}`;
          const res = await fillPlaceSheet(entry, `Place ${i + 1}/${preloadedPlaces.length}`);
          if (dryRun) { logLine("  (Dry Run paused on first location.)"); break; }
          if (res.saveBtn) {
            await clickSaveAndWait(res.saveBtn, {
              waitForGone: getPlaceSheet,
              requireClose: false,
              expectedKinds: ["place"],
              settleMs: 1050,
            });
          }
          if (Array.isArray(entry.subplaces) && entry.subplaces.length) {
            await addSubplacesInUi(entry.subplaces, `Place ${i + 1}/${preloadedPlaces.length} Areas`);
          }
          updatedCount++;
        } else {
          // Missing location -> Create new via "+ Add place" (art generation checkbox forced OFF)
          if (!getAddPlaceSheet()) {
            const curAddBtn = pickVisible('[data-test="creation-places-add"]');
            if (!curAddBtn) { failed++; logLine(`  ✗ [${i + 1}/${preloadedPlaces.length}] "+ Add place" button not found for "${entry.name}".`); continue; }
            curAddBtn.scrollIntoView({ behavior: "smooth", block: "center" });
            await sleep(200);
            curAddBtn.click();
          }

          const addSheet = await waitForFn(() => getAddPlaceSheet(), 4500);
          if (!addSheet) { failed++; logLine(`  ✗ [${i + 1}/${preloadedPlaces.length}] Add place sheet did not open for "${entry.name}".`); continue; }
          await waitVueFrame(260);

          const res = await fillAddPlaceSheet(entry, `New Place ${i + 1}/${preloadedPlaces.length}`);
          if (dryRun) { logLine("  (Dry Run paused on Add place sheet.)"); break; }
          if (res.saveBtn && !res.saveBtn.disabled) {
            const seqBefore = liveSaveSeq;
            await clickSaveAndWait(res.saveBtn, {
              waitForGone: () => getAddPlaceSheet(),
              requireClose: false,
              expectedKinds: ["place"],
              settleMs: 1150,
            });
            created++;

            // If new location also has subplaces/areas, open its Edit sheet and add them
            if (Array.isArray(entry.subplaces) && entry.subplaces.length) {
              const newUuid = liveSaveSeq > seqBefore && lastLiveSave?.kind === "place" ? lastLiveSave.uuid : null;
              let newRow = null;
              for (let tries = 0; tries < 8 && !newRow; tries++) {
                const rowsNow = getPagePlaceRows();
                newRow =
                  (newUuid && rowsNow.find((r) => r.uuid === newUuid)) ||
                  rowsNow.find((r) => normName(r.name) === normName(entry.name)) ||
                  null;
                if (!newRow) await sleep(250);
              }
              if (newRow && newRow.editBtn) {
                newRow.row.scrollIntoView({ behavior: "smooth", block: "center" });
                await sleep(220);
                newRow.editBtn.click();
                await waitForFn(() => (getEditPlaceSheet() || getPlaceSheet())?.querySelector('[data-test="subplaces-editor"]') || pickVisible('[data-test="subplaces-editor"]'), 4500);
                await sleep(300);
                await addSubplacesInUi(entry.subplaces, `New Place ${i + 1}/${preloadedPlaces.length} Areas`);
              }
            }
          } else {
            failed++;
            logLine(`  ✗ [${i + 1}/${preloadedPlaces.length}] Create button stayed disabled for "${entry.name}".`);
          }
        }
      }

      if (!stopRequested && !dryRun) logLine(`✓ Locations UI Batch complete: ${created} created, ${updatedCount} updated, ${failed} failed.`);
      batchRunning = false; stopRequested = false; updateUiState();
      return;
    }

    // D. Monsters (Edit existing OR Create new if missing; split-pane desktop UI)
    const addMonsterBtn = pickVisible('[data-test="creation-monsters-add"], [data-test="creation-monster-add"], .creation-monsters__add');
    if ((getMonsterForm() || addMonsterBtn || getPageMonsterRows().length) && preloadedMonsters.length) {
      batchRunning = true; stopRequested = false; updateUiState();
      logLine(`Starting Monsters UI Batch (${dryRun ? "Dry Run" : "Auto-Save"}) for ${preloadedMonsters.length} monster(s)...`);
      let created = 0, updatedCount = 0, failed = 0;

      for (let i = 0; i < preloadedMonsters.length; i++) {
        if (stopRequested) { logLine(`Stopped after ${i}/${preloadedMonsters.length}.`); break; }
        const mon = preloadedMonsters[i];
        const freshRows = getPageMonsterRows();
        const matchedRow =
          (mon.uuid && freshRows.find((r) => r.uuid === mon.uuid)) ||
          (mon.name && freshRows.find((r) => normName(r.name) === normName(mon.name))) ||
          null;

        if (matchedRow) {
          matchedRow.row.scrollIntoView({ behavior: "smooth", block: "center" });
          await sleep(240);
          matchedRow.editBtn.click();
          const form = await waitForSheetSwitch(getMonsterForm, '[data-test="creation-monster-name"]', matchedRow.name, matchedRow.uuid, 4500);
          if (!form) { failed++; logLine(`  ✗ [${i + 1}/${preloadedMonsters.length}] Timed out opening "${matchedRow.name}".`); continue; }
          await sleep(320);

          const res = await fillMonsterForm(mon, `Monster ${i + 1}/${preloadedMonsters.length}`);
          if (dryRun) { logLine("  (Dry Run paused on first monster.)"); break; }
          if (res.saveBtn) {
            await clickSaveAndWait(res.saveBtn, {
              waitForGone: getMonsterForm,
              requireClose: false,
              expectedKinds: ["monster"],
              settleMs: 1100,
            });
            updatedCount++;
          }
        } else {
          const curAddBtn = pickVisible('[data-test="creation-monsters-add"], [data-test="creation-monster-add"], .creation-monsters__add');
          if (!curAddBtn) { failed++; logLine(`  ✗ [${i + 1}/${preloadedMonsters.length}] "+ Add monster" button not found for "${mon.name}".`); continue; }
          curAddBtn.scrollIntoView({ behavior: "smooth", block: "center" });
          await sleep(200);
          curAddBtn.click();

          const form = await waitForFn(() => {
            const f = getMonsterForm();
            if (!f) return null;
            const title = (f.querySelector(".creation-monsters__form-title")?.textContent || "").trim().toLowerCase();
            const nameVal = (f.querySelector('[data-test="creation-monster-name"]')?.value || "").trim();
            return title.includes("add") || nameVal === "" ? f : null;
          }, 4500);
          if (!form) { failed++; logLine(`  ✗ [${i + 1}/${preloadedMonsters.length}] Add monster form did not open for "${mon.name}".`); continue; }
          await waitVueFrame(260);

          const res = await fillMonsterForm(mon, `New Monster ${i + 1}/${preloadedMonsters.length}`);
          if (dryRun) { logLine("  (Dry Run paused on Add monster form.)"); break; }
          if (res.saveBtn) {
            await clickSaveAndWait(res.saveBtn, {
              waitForGone: getMonsterForm,
              requireClose: false,
              expectedKinds: ["monster"],
              settleMs: 1150,
            });
            created++;
          }
        }
      }

      if (!stopRequested && !dryRun) logLine(`✓ Monsters UI Batch complete: ${created} created, ${updatedCount} updated, ${failed} failed.`);
      batchRunning = false; stopRequested = false; updateUiState();
      return;
    }

    // E. Characters
    const rows = getPageCharacterRows();
    const queue = rows.map((r) => ({ row: r, entry: findCharMatch(r.uuid, r.name) })).filter((x) => x.entry && x.row.editBtn);
    if (!queue.length) {
      logLine("No matching items found on this page. Open Characters, Chapters, Locations, Monsters, or Status panel.");
      return;
    }

    batchRunning = true; stopRequested = false; updateUiState();
    logLine(`Starting Characters UI Batch (${dryRun ? "Dry Run" : "Auto-Save"}) for ${queue.length} character(s)...`);
    let done = 0;
    for (const item of queue) {
      if (stopRequested) { logLine(`Stopped after ${done}/${queue.length}.`); break; }
      const freshRow = getPageCharacterRows().find((r) => r.uuid === item.row.uuid) || item.row;
      freshRow.row.scrollIntoView({ behavior: "smooth", block: "center" });
      await sleep(220);
      freshRow.editBtn.click();
      const sheet = await waitForSheetSwitch(getMainCharSheet, '[data-test="creation-char-name-input"]', freshRow.name, freshRow.uuid, 4000);
      if (!sheet) { logLine(`  ✗ Timed out opening ${freshRow.name}`); continue; }
      await sleep(300);

      activeCharContext = { uuid: freshRow.uuid, name: freshRow.name };
      lastFilledMainSig = `main|${freshRow.uuid}|${normName(freshRow.name)}`;

      if (hasFormsFields(item.entry)) {
        const formsBtn = sheet.querySelector('[data-test="creation-char-forms"]');
        if (formsBtn) {
          const fSeqBefore = formsListSeq;
          formsBtn.click();
          const fSheet = await waitForFn(getFormsSheet, 5000);
          if (fSheet) {
            // Wait for Omnilore's GET /forms response so it doesn't overwrite our newly added form with []
            await waitForFormsLoaded(fSeqBefore, freshRow.uuid, 6000);
            await waitForFn(() => getFormsSheet()?.querySelector('[data-test="forms-save"], [data-test="forms-add-evolve"], [data-test="forms-add-switch"]'), 3000);
            await waitVueFrame(260);
            lastFilledFormsSig = `forms|${freshRow.uuid}|${normName(freshRow.name)}`;
            const fRes = await fillFormsSheet(item.entry, `Batch ${done + 1}/${queue.length} Forms`);
            if (dryRun) { logLine("  (Dry Run paused on Forms sub-sheet.)"); break; }
            if (fRes.saveBtn && !fRes.saveBtn.disabled) {
              await clickSaveAndWait(fRes.saveBtn, {
                waitForGone: getFormsSheet,
                requireClose: false,
                expectedKinds: ["forms"],
                settleMs: 850,
              });
            }
            // Close Forms overlay if still open
            if (getFormsSheet()) {
              for (let attempt = 1; attempt <= 4 && getFormsSheet(); attempt++) {
                const ov = getFormsSheet()?.closest(".base-sheet__overlay");
                if (ov) ov.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
                document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
                await sleep(550);
              }
            }
          }
        }
      }

      if (hasGearFields(item.entry)) {
        const gearBtn = sheet.querySelector('[data-test="creation-char-gear"]');
        if (gearBtn) {
          gearBtn.click();
          const gSheet = await waitForFn(getGearSheet, 5000);
          if (gSheet) {
            await sleep(250);
            lastFilledGearSig = `gear|${freshRow.uuid}|${normName(freshRow.name)}`;
            const gRes = await fillGearSheet(item.entry, `Batch ${done + 1}/${queue.length} Gear`);
            if (dryRun) { logLine("  (Dry Run paused on Skills, Gear & Items sub-sheet.)"); break; }
            if (gRes.saveBtn) {
              const closed = await clickSaveAndWait(gRes.saveBtn, {
                waitForGone: getGearSheet,
                requireClose: true,
                expectedKinds: ["gear", "character"],
                fallbackBackSelector: '[data-test="creation-char-gear-back"]',
                containerFn: getGearSheet,
                settleMs: 850,
              });
              if (!closed) { logLine(`  ⚠ Gear sheet did not close. Pausing.`); break; }
            }
          }
        }
      }

      let mainStillOpen = getMainCharSheet();
      if (!mainStillOpen && hasMainFields(item.entry) && freshRow.editBtn) {
        await sleep(450);
        freshRow.editBtn.click();
        mainStillOpen = await waitForSheetSwitch(getMainCharSheet, '[data-test="creation-char-name-input"]', freshRow.name, freshRow.uuid, 4000);
        if (mainStillOpen) await sleep(300);
      }
      if (mainStillOpen) {
        if (hasMainFields(item.entry) || (!hasGearFields(item.entry) && !hasFormsFields(item.entry))) {
          const res = await fillOpenSheet(item.entry, `Batch ${done + 1}/${queue.length}`);
          if (dryRun) { logLine("  (Dry Run paused on first match.)"); break; }
          if (res.saveBtn) {
            await clickSaveAndWait(res.saveBtn, {
              waitForGone: getMainCharSheet,
              requireClose: false,
              expectedKinds: ["character"],
              settleMs: 950,
            });
          }
        }
      }
      done++;
    }
    if (!stopRequested && !dryRun) logLine(`✓ UI Batch complete: ${done}/${queue.length} saved.`);
    batchRunning = false; stopRequested = false; updateUiState();
  }

  // ---------- Mass Renaming System ----------
  function isVisibleElement(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function findRenameConfirmButton(sheetEl) {
    // 0. Exact Omnilore Confirm Rename dialog selector
    const exactBtn = document.querySelector('.base-dialog__overlay[role="dialog"] .base-dialog__btn--confirm, .base-dialog__overlay .base-dialog__btn--confirm');
    if (exactBtn && isVisibleElement(exactBtn) && !exactBtn.disabled) return exactBtn;

    const studioRoot = document.getElementById("omnilore-studio-root");
    const sheetOverlay = sheetEl ? sheetEl.closest(".base-sheet__overlay") : null;
    const buttons = Array.from(document.querySelectorAll("button")).filter(
      (b) => isVisibleElement(b) && (!studioRoot || !studioRoot.contains(b)) && !b.disabled
    );

    const cancelRe = /cancel|close|back|dismiss|abort|keep|\bno\b/i;
    const confirmTestRe = /confirm|rename.*(?:ok|yes|confirm|submit|accept)|dialog.*(?:ok|yes|confirm)|modal.*(?:ok|yes|confirm)/i;
    const confirmTextRe = /^(?:yes|ok|confirm|rename|continue|proceed|sure|i['’]m sure|apply|yes,\s*rename|confirm rename)$/i;

    // 1. High-confidence data-test match outside the main sheet
    for (const btn of buttons) {
      const dt = (btn.getAttribute("data-test") || "").trim();
      const txt = (btn.textContent || "").trim();
      if (!dt || cancelRe.test(dt) || cancelRe.test(txt)) continue;
      if (confirmTestRe.test(dt) && (!sheetEl || !sheetEl.contains(btn))) return btn;
    }

    // 2. Button inside a modal / dialog / confirm overlay
    const dialogSelectors = [
      '[role="dialog"]',
      '[role="alertdialog"]',
      '[class*="modal"]',
      '[class*="dialog"]',
      '[class*="confirm"]',
      '[class*="popup"]',
      '.base-sheet__overlay',
    ];
    for (const btn of buttons) {
      if (sheetEl && sheetEl.contains(btn)) continue;
      const txt = (btn.textContent || "").replace(/\s+/g, " ").trim();
      if (!txt || cancelRe.test(txt)) continue;
      const inDialog = dialogSelectors.some((sel) => {
        const container = btn.closest(sel);
        if (!container) return false;
        if (sel === ".base-sheet__overlay" && container === sheetOverlay) return false;
        return true;
      });
      if (inDialog && (confirmTextRe.test(txt) || /rename|confirm/i.test(txt))) {
        return btn;
      }
    }
    return null;
  }

  async function runMassRenameBatch() {
    if (batchRunning) return;
    if (!preloadedRenames.length) {
      logLine("No rename entries loaded. Paste a JSON with { \"renames\": [{ \"uuid\", \"old_name\", \"new_name\" }] }.");
      return;
    }

    const isPlacesPage = Boolean(getPagePlaceRows().length || getPlaceSheet() || document.querySelector(".creation-places"));
    const rows = isPlacesPage ? getPagePlaceRows() : getPageCharacterRows();
    if (!rows.length) {
      logLine("Open your Characters or Locations list first before running Mass Rename.");
      return;
    }

    const getSheet = isPlacesPage ? getPlaceSheet : getMainCharSheet;
    const nameSel = isPlacesPage ? '[data-test="creation-place-name-input"]' : '[data-test="creation-char-name-input"]';
    const saveSel = isPlacesPage ? '[data-test="creation-place-save"]' : '[data-test="creation-char-save"]';

    const queue = [];
    for (const entry of preloadedRenames) {
      let row = null;
      if (entry.uuid) row = rows.find((r) => r.uuid === entry.uuid) || null;
      if (!row && entry.old_name) row = rows.find((r) => normName(r.name) === normName(entry.old_name)) || null;
      if (row && row.editBtn) queue.push({ row, entry });
    }

    if (!queue.length) {
      logLine("No rename entries matched any sheet ID or old_name on this page.");
      return;
    }

    batchRunning = true;
    stopRequested = false;
    updateUiState();
    logLine(`✎ Starting Mass Rename for ${queue.length}/${preloadedRenames.length} matched sheet(s)...`);

    let renamed = 0;
    let skipped = 0;
    let failed = 0;

    const expectedKind = isPlacesPage ? "place" : "character";
    const getFreshRows = isPlacesPage ? getPagePlaceRows : getPageCharacterRows;

    for (let i = 0; i < queue.length; i++) {
      if (stopRequested) {
        logLine(`Stopped Mass Rename after ${i}/${queue.length}.`);
        break;
      }
      const { row: initialRow, entry } = queue[i];
      const row = getFreshRows().find((r) => r.uuid === initialRow.uuid) || initialRow;
      const label = entry.old_name || row.name || row.uuid;

      // Skip if row already shows the new name
      if (normName(row.name) === normName(entry.new_name)) {
        skipped++;
        logLine(`  ↷ [${i + 1}/${queue.length}] Already named "${entry.new_name}" — skipped.`);
        continue;
      }

      row.row.scrollIntoView({ behavior: "smooth", block: "center" });
      await sleep(260);
      row.editBtn.click();

      const sheet = await waitForSheetSwitch(getSheet, nameSel, row.name, row.uuid, 4500);
      if (!sheet) {
        failed++;
        logLine(`  ✗ [${i + 1}/${queue.length}] Timed out opening "${label}".`);
        continue;
      }
      await sleep(350);

      const nameInput = sheet.querySelector(nameSel);
      const saveBtn = sheet.querySelector(saveSel);
      if (!nameInput || !saveBtn) {
        failed++;
        logLine(`  ✗ [${i + 1}/${queue.length}] Missing Name or Save control for "${label}".`);
        continue;
      }

      if (normName(nameInput.value) === normName(entry.new_name)) {
        skipped++;
        logLine(`  ↷ [${i + 1}/${queue.length}] Already named "${entry.new_name}" — skipping.`);
        await sleep(350);
        continue;
      }

      const seqBefore = liveSaveSeq;
      setVueInputValue(nameInput, entry.new_name);
      await waitVueFrame(240);
      saveBtn.click();

      // Wait for either the Confirm Rename popup OR direct live save confirmation
      let confirmedPopup = false;
      let sawSave = false;
      const waitStart = Date.now();
      while (Date.now() - waitStart < 5500) {
        if (liveSaveSeq > seqBefore && lastLiveSave && lastLiveSave.kind === expectedKind) {
          sawSave = true;
          break;
        }
        const confirmBtn = findRenameConfirmButton(sheet);
        if (confirmBtn) {
          await sleep(350);
          confirmBtn.focus();
          confirmBtn.click();
          confirmedPopup = true;
          await waitForGoneFn(() => document.querySelector(".base-dialog__overlay"), 8000);
          break;
        }
        await sleep(150);
      }

      // Wait for Omnilore's save response after confirming the dialog
      if (!sawSave) {
        const resSave = await waitForSaveConfirmation(seqBefore, [expectedKind], 8000);
        sawSave = Boolean(resSave);
      }

      // Healthy post-save cooldown before selecting the next character (main sheet stays open on desktop UI)
      await sleep(950);

      if (sawSave || confirmedPopup) {
        renamed++;
        logLine(`  ✓ [${i + 1}/${queue.length}] Renamed "${label}" -> "${entry.new_name}"`);
      } else {
        failed++;
        logLine(`  ⚠ [${i + 1}/${queue.length}] No save confirmation for "${label}". Continuing carefully.`);
      }
    }

    if (!stopRequested) {
      logLine(`✎ Mass Rename finished: ${renamed} renamed, ${skipped} skipped, ${failed} failed.`);
    }
    batchRunning = false;
    stopRequested = false;
    updateUiState();
  }

  function sendPageApiRequest(type, payload) {
    return new Promise((resolve) => {
      const reqId = `req_${reqSeq++}`;
      pendingApiResolvers.set(reqId, resolve);
      window.postMessage({ channel: CHANNEL, direction: "to_page", type, payload: { reqId, ...payload } }, window.location.origin);
      setTimeout(() => {
        if (pendingApiResolvers.has(reqId)) {
          pendingApiResolvers.delete(reqId);
          resolve({ ok: false, error: "Request timed out" });
        }
      }, 15000);
    });
  }

  function resolveActiveDomain() {
    if (getHudSheet() && preloadedHud) return "hud";
    if (getChaptersPage() && preloadedChapters.length) return "chapters";
    if ((getPlaceSheet() || getPagePlaceRows().length || document.querySelector(".creation-places")) && preloadedPlaces.length) return "places";
    if ((getMonsterForm() || document.querySelector(".creation-monsters, .creation-monsters__list")) && preloadedMonsters.length) return "monsters";
    if (getPageCharacterRows().length && preloadedChars.length) return "characters";

    // Fallback to whichever single domain is loaded
    const loaded = [];
    if (preloadedChars.length) loaded.push("characters");
    if (preloadedChapters.length) loaded.push("chapters");
    if (preloadedMonsters.length) loaded.push("monsters");
    if (preloadedPlaces.length) loaded.push("places");
    if (preloadedHud) loaded.push("hud");
    return loaded.length === 1 ? loaded[0] : "characters";
  }

  async function runDirectApiBatch() {
    if (batchRunning) return;
    const domain = resolveActiveDomain();

    // 1. HUD
    if (domain === "hud") {
      if (!hudApiReady) { logLine("HUD API not unlocked: click Save once in the Status panel first."); return; }
      batchRunning = true; updateUiState();
      logLine("⚡ Syncing Status Panel (HUD) via Direct API...");
      const res = await sendPageApiRequest("DIRECT_API_SAVE_HUD", { payload: preloadedHud });
      logLine(res.ok ? "✓ Status Panel (HUD) saved via Direct API!" : `✗ HUD API failed: ${res.error}`);
      batchRunning = false; updateUiState();
      return;
    }

    // 2. Chapters
    if (domain === "chapters") {
      if (!chapterApiReady) { logLine("Chapters API not unlocked: click Save once on 1 chapter first."); return; }
      const charNameToUuid = new Map();
      const placeNameToUuid = new Map();
      if (capturedChapters) {
        for (const c of capturedChapters.characters || []) charNameToUuid.set(normName(c.name), c.uuid);
        for (const p of capturedChapters.places || []) placeNameToUuid.set(normName(p.name), p.uuid);
      }
      if (capturedList && Array.isArray(capturedList.characters)) {
        for (const c of capturedList.characters) charNameToUuid.set(normName(c.name), c.uuid);
      }
      if (capturedPlaces && Array.isArray(capturedPlaces.places)) {
        for (const p of capturedPlaces.places) placeNameToUuid.set(normName(p.name), p.uuid);
      }

      batchRunning = true; stopRequested = false; updateUiState();
      logLine(`⚡ Starting Chapters Direct API Sync for ${preloadedChapters.length} chapter(s)...`);
      let okCount = 0, failCount = 0;
      for (let i = 0; i < preloadedChapters.length; i++) {
        if (stopRequested) { logLine(`Stopped after ${i}/${preloadedChapters.length}.`); break; }
        const entry = { ...preloadedChapters[i] };
        if (Array.isArray(entry.cast)) {
          entry.cast = entry.cast.map((x) => (isUuid(x) ? x : charNameToUuid.get(normName(x)) || null)).filter(Boolean).slice(0, 8);
        }
        if (entry.place && !isUuid(entry.place)) {
          const low = entry.place.toLowerCase();
          entry.place = low === "none" || low === "unset" ? "" : placeNameToUuid.get(normName(entry.place)) || "";
        }
        const idx = entry.index !== undefined ? entry.index : i;
        const chNo = entry.chapter !== undefined ? entry.chapter : idx + 1;
        const res = await sendPageApiRequest("DIRECT_API_SAVE_CHAPTER", { index: idx, chapterNo: chNo, payload: entry });
        if (res.ok) { okCount++; logLine(`  ✓ [${i + 1}/${preloadedChapters.length}] Saved Chapter ${chNo}`); }
        else { failCount++; logLine(`  ✗ [${i + 1}/${preloadedChapters.length}] Failed Chapter ${chNo}: ${res.error}`); }
        await sleep(450);
      }
      logLine(`⚡ Chapters Sync finished: ${okCount} saved, ${failCount} failed. Refresh to see updates.`);
      batchRunning = false; stopRequested = false; updateUiState();
      return;
    }

    // 3. Locations / Places (+ Areas)
    if (domain === "places") {
      if (!placeSaveApiReady && !placeCreateApiReady && !subplaceCreateApiReady) {
        logLine("Locations API not unlocked: save 1 location manually (edit 1 to unlock edit, add 1 to unlock create, add 1 area to unlock areas).");
        return;
      }
      const existingByName = new Map();
      for (const r of getPagePlaceRows()) existingByName.set(normName(r.name), r.uuid);
      if (capturedPlaces && Array.isArray(capturedPlaces.places)) {
        for (const p of capturedPlaces.places) existingByName.set(normName(p.name), p.uuid);
      }

      batchRunning = true; stopRequested = false; updateUiState();
      logLine(`⚡ Starting Locations Direct API Sync for ${preloadedPlaces.length} location(s)...`);
      let okCount = 0, failCount = 0;
      for (let i = 0; i < preloadedPlaces.length; i++) {
        if (stopRequested) { logLine(`Stopped after ${i}/${preloadedPlaces.length}.`); break; }
        const entry = preloadedPlaces[i];
        const matchedUuid = entry.uuid || existingByName.get(normName(entry.name)) || null;
        const res = await sendPageApiRequest("DIRECT_API_SAVE_PLACE", { placeUuid: matchedUuid, payload: entry });
        if (res.ok) {
          okCount++;
          const subTxt = res.subplacesAdded ? ` (+${res.subplacesAdded} area${res.subplacesAdded > 1 ? "s" : ""})` : "";
          logLine(`  ✓ [${i + 1}/${preloadedPlaces.length}] ${matchedUuid ? "Updated" : "Created"} ${entry.name || matchedUuid}${subTxt}${res.subplaceNote || ""}`);
        } else {
          failCount++;
          logLine(`  ✗ [${i + 1}/${preloadedPlaces.length}] Failed ${entry.name || matchedUuid}: ${res.error}`);
        }
        await sleep(450);
      }
      logLine(`⚡ Locations Sync finished: ${okCount} saved, ${failCount} failed. Refresh to see updates.`);
      batchRunning = false; stopRequested = false; updateUiState();
      return;
    }

    // 4. Monsters
    if (domain === "monsters") {
      if (!monsterSaveApiReady && !monsterCreateApiReady) {
        logLine("Monsters API not unlocked: save 1 monster manually first.");
        return;
      }
      const existingByName = new Map();
      if (capturedMonsters && Array.isArray(capturedMonsters.monsters)) {
        for (const m of capturedMonsters.monsters) existingByName.set(normName(m.name), m.uuid);
      }

      batchRunning = true; stopRequested = false; updateUiState();
      logLine(`⚡ Starting Monsters Direct API Sync for ${preloadedMonsters.length} monster(s)...`);
      let okCount = 0, failCount = 0;
      for (let i = 0; i < preloadedMonsters.length; i++) {
        if (stopRequested) { logLine(`Stopped after ${i}/${preloadedMonsters.length}.`); break; }
        const entry = preloadedMonsters[i];
        const matchedUuid = entry.uuid || existingByName.get(normName(entry.name)) || null;
        const res = await sendPageApiRequest("DIRECT_API_SAVE_MONSTER", { monsterUuid: matchedUuid, payload: entry });
        if (res.ok) { okCount++; logLine(`  ✓ [${i + 1}/${preloadedMonsters.length}] ${matchedUuid ? "Updated" : "Created"} ${entry.name || matchedUuid}`); }
        else { failCount++; logLine(`  ✗ [${i + 1}/${preloadedMonsters.length}] Failed ${entry.name || matchedUuid}: ${res.error}`); }
        await sleep(450);
      }
      logLine(`⚡ Monsters Sync finished: ${okCount} saved, ${failCount} failed. Refresh to see updates.`);
      batchRunning = false; stopRequested = false; updateUiState();
      return;
    }

    // 5. Characters
    if (!apiReady) { logLine("Characters API not unlocked: edit & save 1 character manually first."); return; }
    const nameToUuid = new Map();
    for (const r of getPageCharacterRows()) nameToUuid.set(normName(r.name), r.uuid);
    if (capturedList && Array.isArray(capturedList.characters)) {
      for (const c of capturedList.characters) if (c.uuid && c.name) nameToUuid.set(normName(c.name), c.uuid);
    }

    const queue = preloadedChars.map((entry) => ({ uuid: entry.uuid || nameToUuid.get(normName(entry.name)), entry })).filter((x) => x.uuid);
    if (!queue.length) { logLine("No characters in your loaded data could be matched to a UUID on this story."); return; }

    batchRunning = true; stopRequested = false; updateUiState();
    logLine(`⚡ Starting Characters Direct API Sync for ${queue.length} characters...`);
    let okCount = 0, failCount = 0;
    for (let i = 0; i < queue.length; i++) {
      if (stopRequested) { logLine(`Stopped after ${i}/${queue.length}.`); break; }
      const { uuid, entry } = queue[i];
      const res = await sendPageApiRequest("DIRECT_API_SAVE", { charUuid: uuid, payload: entry });
      if (res.ok) { okCount++; logLine(`  ✓ [${i + 1}/${queue.length}] Saved ${entry.name || uuid}`); }
      else { failCount++; logLine(`  ✗ [${i + 1}/${queue.length}] Failed ${entry.name || uuid}: ${res.error}`); }
      await sleep(450);
    }
    logLine(`⚡ Characters Sync finished: ${okCount} saved, ${failCount} failed. Refresh to see updates.`);
    batchRunning = false; stopRequested = false; updateUiState();
  }


  // ---------- Mass Image Downloader (Portraits, Monsters, Locations) ----------
  function sanitizeFilename(name, fallback = "image") {
    const cleaned = String(name || "")
      .replace(/[<>:"/\\|?*\x00-\x1F]+/g, "_")
      .replace(/\s+/g, " ")
      .replace(/[. ]+$/g, "")
      .trim()
      .slice(0, 80);
    return cleaned || fallback;
  }

  function getExtFromUrl(url) {
    try {
      const p = new URL(url).pathname;
      const m = p.match(/\.(webp|png|jpe?g|gif|avif)$/i);
      if (m) return "." + m[1].toLowerCase();
    } catch (_) {}
    return ".webp";
  }

  function collectDownloadableImages() {
    const portraits = [];
    const monsters = [];
    const locations = [];
    const seen = new Set();

    const addEntry = (arr, url, name, uuid, subfolder) => {
      const cleanUrl = typeof url === "string" ? url.trim() : "";
      if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return;
      const key = `${subfolder}|${cleanUrl}`;
      if (seen.has(key)) return;
      seen.add(key);
      arr.push({ url: cleanUrl, name: name || uuid || "image", uuid: uuid || "", subfolder });
    };

    const charSources = [
      ...(capturedList && Array.isArray(capturedList.characters) ? capturedList.characters : []),
      ...preloadedChars,
    ];
    for (const c of charSources) {
      if (c && c.portrait_url && c.image_status !== "none") {
        addEntry(portraits, c.portrait_url, c.name, c.uuid, "Portraits");
      }
    }

    const monsterSources = [
      ...(capturedMonsters && Array.isArray(capturedMonsters.monsters) ? capturedMonsters.monsters : []),
      ...preloadedMonsters,
    ];
    for (const m of monsterSources) {
      if (m && m.portrait_url && m.image_status !== "none") {
        addEntry(monsters, m.portrait_url, m.name, m.uuid, "Monsters");
      }
    }

    const placeSources = [
      ...(capturedPlaces && Array.isArray(capturedPlaces.places) ? capturedPlaces.places : []),
      ...preloadedPlaces,
    ];
    for (const p of placeSources) {
      if (p && p.background_url && p.image_status !== "none") {
        addEntry(locations, p.background_url, p.name, p.uuid, "Locations");
      }
    }

    return { portraits, monsters, locations };
  }

  function downloadSingleImageViaBg(url, filename) {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage) {
        resolve({ ok: false, error: "Chrome downloads bridge unavailable. Reload the extension." });
        return;
      }
      try {
        chrome.runtime.sendMessage({ type: "DOWNLOAD_SINGLE_IMAGE", url, filename }, (resp) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(resp || { ok: false, error: "No response from background worker" });
          }
        });
      } catch (err) {
        resolve({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    });
  }

  async function runMassImageDownload() {
    if (batchRunning) return;
    const avail = collectDownloadableImages();
    const queue = [];
    if (elDlPortraits.checked) queue.push(...avail.portraits);
    if (elDlMonsters.checked) queue.push(...avail.monsters);
    if (elDlLocations.checked) queue.push(...avail.locations);

    if (!queue.length) {
      logLine("No downloadable images found in selected categories. Visit Characters, Monsters, or Locations tabs (or load their JSON) first.");
      return;
    }

    batchRunning = true;
    stopRequested = false;
    updateUiState();
    logLine(`⬇ Starting image download (${queue.length} file${queue.length === 1 ? "" : "s"}) -> Downloads/Omnilore_Images/`);

    const usedPaths = new Map();
    let okCount = 0;
    let failCount = 0;

    for (let i = 0; i < queue.length; i++) {
      if (stopRequested) {
        logLine(`Stopped image download after ${i}/${queue.length}.`);
        break;
      }
      const item = queue[i];
      const baseName = sanitizeFilename(item.name, item.uuid || `item_${i + 1}`);
      const ext = getExtFromUrl(item.url);
      const dedupKey = `${item.subfolder}/${baseName.toLowerCase()}`;
      const count = (usedPaths.get(dedupKey) || 0) + 1;
      usedPaths.set(dedupKey, count);
      const finalName = count > 1 ? `${baseName} (${count})${ext}` : `${baseName}${ext}`;
      const relPath = `Omnilore_Images/${item.subfolder}/${finalName}`;

      const res = await downloadSingleImageViaBg(item.url, relPath);
      if (res.ok) {
        okCount++;
        if (okCount <= 5 || okCount % 10 === 0 || i === queue.length - 1) {
          logLine(`  ✓ [${i + 1}/${queue.length}] ${item.subfolder}/${finalName}`);
        }
      } else {
        failCount++;
        logLine(`  ✗ [${i + 1}/${queue.length}] Failed ${finalName}: ${res.error}`);
      }
      await sleep(160);
    }

    logLine(`✓ Image download finished: ${okCount} saved, ${failCount} failed (Downloads/Omnilore_Images/).`);
    batchRunning = false;
    stopRequested = false;
    updateUiState();
  }


  // ---------- UI Translations (English default + Traditional Chinese) ----------
  const I18N = {
    en: {
      toggleBtn: "✦ Omnilore Studio",
      title: "✦ Omnilore Studio v1.7.1",
      langBtn: "繁中",
      langTitle: "Switch UI to Traditional Chinese (繁體中文)",
      sec1: "1. Load Data (Chars, Forms, Gear, HUD, Chapters, Monsters, Places)",
      placeholder: "Paste JSON for Characters (w/ forms/skills/gear/items), Renames, HUD, Chapters, Monsters, or Locations...",
      loadPaste: "Load Pasted Data",
      loadFile: "Load .json/.txt File",
      exportJson: "Export Captured JSON",
      clearLoaded: "Clear Loaded",
      sec2: "2. Insert & Save Controls",
      autofillLabel: "Auto-fill automatically when opening any supported sheet",
      fillNow: "Fill Open Sheet Now",
      dryRun: "Test Fill (1st Match)",
      uiBatch: "▶ UI Batch Auto-Save",
      apiBatch: "⚡ Direct API Sync",
      massRename: "✎ Run Mass Rename",
      massRenameN: (n) => `✎ Run Mass Rename (${n})`,
      stopBatch: "■ Stop Batch",
      hint2: "Partial-update safe: only fields in your JSON are modified. Covers Characters, Forms, Skills/Gear/Items, HUD, Chapters, Monsters, and Locations.",
      sec3: "3. Mass Download Images",
      dlPortraits: (n) => `Portraits (${n})`,
      dlMonsters: (n) => `Monsters (${n})`,
      dlLocations: (n) => `Locations (${n})`,
      dlBtnEmpty: "⬇ Download Selected Images",
      dlBtnN: (n) => `⬇ Download ${n} Image${n === 1 ? "" : "s"}`,
      hint3: "Saves to Downloads/Omnilore_Images/{Portraits,Monsters,Locations}/. Visit each tab once (or load its JSON) to capture URLs.",
      pillZero: "0 loaded",
      pillApiWait: "API: save 1 manually",
      pillCharApi: (m) => `⚡ Char API Ready (${m})`,
      pillHudApi: "⚡ HUD API Ready",
      pillHudWait: "HUD API: save 1 manually",
      pillChApi: "⚡ Chapter API Ready",
      pillChWait: "Chapter API: save 1 manually",
      pillPlaceApi: (m) => `⚡ Place API (${m})`,
      pillPlaceWait: "Place API: save 1 manually",
      pillMonApi: (m) => `⚡ Monster API (${m})`,
      pillMonWait: "Monster API: save 1 manually",
      readyLog: "Ready (v1.7.1). Auto-fill is OFF by default. Supports Characters, Forms, Gear, HUD, Chapters, Monsters, Locations, Mass Rename & Image Download.",
    },
    "zh-TW": {
      toggleBtn: "✦ Omnilore 工作室",
      title: "✦ Omnilore 工作室 v1.7.1",
      langBtn: "EN",
      langTitle: "切換介面為英文 (English)",
      sec1: "1. 載入資料（角色、形態、裝備、狀態欄、章節、怪物、地點）",
      placeholder: "貼上 JSON：角色（含形態／技能／裝備／道具）、批次改名、狀態欄、章節、怪物或地點...",
      loadPaste: "載入貼上的資料",
      loadFile: "載入 .json/.txt 檔案",
      exportJson: "匯出已擷取的 JSON",
      clearLoaded: "清除已載入資料",
      sec2: "2. 填入與儲存控制",
      autofillLabel: "開啟支援的編輯頁時自動填入",
      fillNow: "立即填入目前頁面",
      dryRun: "測試填入（第 1 筆）",
      uiBatch: "▶ 介面批次自動儲存",
      apiBatch: "⚡ 直接 API 同步",
      massRename: "✎ 執行批次改名",
      massRenameN: (n) => `✎ 執行批次改名 (${n})`,
      stopBatch: "■ 停止批次作業",
      hint2: "部分更新安全：只會修改 JSON 中有提供的欄位。支援角色、形態、技能／裝備／道具、狀態欄、章節、怪物與地點。",
      sec3: "3. 批次下載圖片",
      dlPortraits: (n) => `角色立繪 (${n})`,
      dlMonsters: (n) => `怪物 (${n})`,
      dlLocations: (n) => `地點背景 (${n})`,
      dlBtnEmpty: "⬇ 下載已選圖片",
      dlBtnN: (n) => `⬇ 下載 ${n} 張圖片`,
      hint3: "儲存至 Downloads/Omnilore_Images/{Portraits,Monsters,Locations}/。先瀏覽各分頁一次（或載入 JSON）即可擷取圖片網址。",
      pillZero: "已載入 0 筆",
      pillApiWait: "API：請先手動儲存 1 筆",
      pillCharApi: (m) => `⚡ 角色 API 就緒 (${m})`,
      pillHudApi: "⚡ 狀態欄 API 就緒",
      pillHudWait: "狀態欄 API：請先手動儲存 1 次",
      pillChApi: "⚡ 章節 API 就緒",
      pillChWait: "章節 API：請先手動儲存 1 筆",
      pillPlaceApi: (m) => `⚡ 地點 API (${m})`,
      pillPlaceWait: "地點 API：請先手動儲存 1 筆",
      pillMonApi: (m) => `⚡ 怪物 API (${m})`,
      pillMonWait: "怪物 API：請先手動儲存 1 筆",
      readyLog: "已就緒 (v1.7.1)。自動填入預設為關閉。支援角色、形態、技能裝備、狀態欄、章節、怪物、地點、批次改名與圖片下載。",
    },
  };

  function tr(key, ...args) {
    const dict = I18N[uiLang] || I18N.en;
    const val = dict[key] !== undefined ? dict[key] : I18N.en[key];
    return typeof val === "function" ? val(...args) : val;
  }

  // ---------- UI Construction ----------
  const root = document.createElement("div");
  root.id = "omnilore-studio-root";
  root.innerHTML = `
    <button id="omnilore-studio-toggle" type="button">✦ Omnilore Studio</button>
    <div id="omnilore-studio-panel" class="is-hidden">
      <div class="os-header">
        <div class="os-title" id="os-title-text">✦ Omnilore Studio v1.7.1</div>
        <div class="os-header-actions">
          <button class="os-lang-btn" id="os-lang-btn" type="button" title="Switch language">繁中</button>
          <button class="os-close" id="os-close-btn" type="button" title="Minimize">×</button>
        </div>
      </div>
      <div class="os-body">
        <div class="os-status-bar">
          <span class="os-pill" id="os-pill-loaded">0 loaded</span>
          <span class="os-pill" id="os-pill-matched">Ready</span>
          <span class="os-pill is-warn" id="os-pill-api">API: save 1 manually</span>
        </div>

        <div class="os-section">
          <div class="os-section-title" id="os-sec1-title">1. Load Data (Chars, Forms, Gear, HUD, Chapters, Monsters, Places)</div>
          <textarea class="os-textarea" id="os-input" placeholder='Paste JSON for Characters (w/ forms/skills/gear/items), Renames, HUD, Chapters, Monsters, or Locations...'></textarea>
          <div class="os-row">
            <button class="os-btn os-btn-primary" id="os-load-paste" type="button">Load Pasted Data</button>
            <button class="os-btn" id="os-load-file" type="button">Load .json/.txt File</button>
            <input type="file" id="os-file-picker" accept=".json,.txt,.md" style="display:none" />
          </div>
          <div class="os-row">
            <button class="os-btn" id="os-export-btn" type="button">Export Captured JSON</button>
            <button class="os-btn" id="os-clear-btn" type="button">Clear Loaded</button>
          </div>
        </div>

        <div class="os-section">
          <div class="os-section-title" id="os-sec2-title">2. Insert &amp; Save Controls</div>
          <label class="os-check">
            <input type="checkbox" id="os-autofill-chk" />
            <span id="os-autofill-lbl">Auto-fill automatically when opening any supported sheet</span>
          </label>
          <div class="os-row">
            <button class="os-btn" id="os-fill-now-btn" type="button">Fill Open Sheet Now</button>
            <button class="os-btn" id="os-dryrun-btn" type="button">Test Fill (1st Match)</button>
          </div>
          <div class="os-row">
            <button class="os-btn os-btn-primary" id="os-ui-batch-btn" type="button">▶ UI Batch Auto-Save</button>
            <button class="os-btn os-btn-turbo" id="os-api-batch-btn" type="button" disabled>⚡ Direct API Sync</button>
          </div>
          <div class="os-row">
            <button class="os-btn" id="os-mass-rename-btn" type="button" disabled>✎ Run Mass Rename</button>
          </div>
          <button class="os-btn os-btn-danger" id="os-stop-btn" type="button" style="display:none">■ Stop Batch</button>
          <p class="os-hint" id="os-hint2">Partial-update safe: only fields in your JSON are modified. Covers Characters, Forms, Skills/Gear/Items, HUD, Chapters, Monsters, and Locations.</p>
        </div>

        <div class="os-section">
          <div class="os-section-title" id="os-sec3-title">3. Mass Download Images</div>
          <div class="os-check-row">
            <label class="os-check"><input type="checkbox" id="os-dl-portraits" checked /> <span id="os-dl-portraits-lbl">Portraits (0)</span></label>
            <label class="os-check"><input type="checkbox" id="os-dl-monsters" checked /> <span id="os-dl-monsters-lbl">Monsters (0)</span></label>
            <label class="os-check"><input type="checkbox" id="os-dl-locations" checked /> <span id="os-dl-locations-lbl">Locations (0)</span></label>
          </div>
          <div class="os-row">
            <button class="os-btn os-btn-primary" id="os-dl-images-btn" type="button" disabled>⬇ Download Selected Images</button>
          </div>
          <p class="os-hint" id="os-hint3">Saves to Downloads/Omnilore_Images/{Portraits,Monsters,Locations}/. Visit each tab once (or load its JSON) to capture URLs.</p>
        </div>

        <div class="os-log" id="os-log"></div>
      </div>
    </div>
  `;
  document.documentElement.appendChild(root);

  const elToggle = document.getElementById("omnilore-studio-toggle");
  const elPanel = document.getElementById("omnilore-studio-panel");
  const elClose = document.getElementById("os-close-btn");
  const elLangBtn = document.getElementById("os-lang-btn");
  const elTitleText = document.getElementById("os-title-text");
  const elSec1Title = document.getElementById("os-sec1-title");
  const elSec2Title = document.getElementById("os-sec2-title");
  const elSec3Title = document.getElementById("os-sec3-title");
  const elAutofillLbl = document.getElementById("os-autofill-lbl");
  const elHint2 = document.getElementById("os-hint2");
  const elHint3 = document.getElementById("os-hint3");
  const elInput = document.getElementById("os-input");
  const elLoadPaste = document.getElementById("os-load-paste");
  const elLoadFile = document.getElementById("os-load-file");
  const elFilePicker = document.getElementById("os-file-picker");
  const elExport = document.getElementById("os-export-btn");
  const elClear = document.getElementById("os-clear-btn");
  const elAutofillChk = document.getElementById("os-autofill-chk");
  const elFillNow = document.getElementById("os-fill-now-btn");
  const elDryRun = document.getElementById("os-dryrun-btn");
  const elUiBatch = document.getElementById("os-ui-batch-btn");
  const elApiBatch = document.getElementById("os-api-batch-btn");
  const elMassRename = document.getElementById("os-mass-rename-btn");
  const elStop = document.getElementById("os-stop-btn");
  const elLog = document.getElementById("os-log");
  const elPillLoaded = document.getElementById("os-pill-loaded");
  const elPillMatched = document.getElementById("os-pill-matched");
  const elPillApi = document.getElementById("os-pill-api");
  const elDlPortraits = document.getElementById("os-dl-portraits");
  const elDlMonsters = document.getElementById("os-dl-monsters");
  const elDlLocations = document.getElementById("os-dl-locations");
  const elDlPortraitsLbl = document.getElementById("os-dl-portraits-lbl");
  const elDlMonstersLbl = document.getElementById("os-dl-monsters-lbl");
  const elDlLocationsLbl = document.getElementById("os-dl-locations-lbl");
  const elDlImagesBtn = document.getElementById("os-dl-images-btn");

  function logLine(text) {
    const time = new Date().toLocaleTimeString([], { hour12: false });
    elLog.textContent += `\n[${time}] ${text}`;
    elLog.scrollTop = elLog.scrollHeight;
  }

  function applyUiLanguage() {
    elToggle.textContent = tr("toggleBtn");
    elTitleText.textContent = tr("title");
    elLangBtn.textContent = tr("langBtn");
    elLangBtn.title = tr("langTitle");
    elSec1Title.textContent = tr("sec1");
    elInput.placeholder = tr("placeholder");
    elLoadPaste.textContent = tr("loadPaste");
    elLoadFile.textContent = tr("loadFile");
    elExport.textContent = tr("exportJson");
    elClear.textContent = tr("clearLoaded");
    elSec2Title.textContent = tr("sec2");
    elAutofillLbl.textContent = tr("autofillLabel");
    elFillNow.textContent = tr("fillNow");
    elDryRun.textContent = tr("dryRun");
    elUiBatch.textContent = tr("uiBatch");
    elApiBatch.textContent = tr("apiBatch");
    elStop.textContent = tr("stopBatch");
    elHint2.textContent = tr("hint2");
    elSec3Title.textContent = tr("sec3");
    elHint3.textContent = tr("hint3");
    updateUiState();
  }

  function updateUiState() {
    const parts = [];
    if (preloadedChars.length) parts.push(`${preloadedChars.length} chars`);
    if (preloadedChapters.length) parts.push(`${preloadedChapters.length} ch`);
    if (preloadedMonsters.length) parts.push(`${preloadedMonsters.length} mon`);
    if (preloadedPlaces.length) parts.push(`${preloadedPlaces.length} loc`);
    if (preloadedHud) parts.push(`HUD`);
    if (preloadedRenames.length) parts.push(`${preloadedRenames.length} rename`);
    elPillLoaded.textContent = parts.length ? parts.join(" · ") : tr("pillZero");
    elPillLoaded.className = `os-pill ${parts.length ? "is-ok" : ""}`;

    const domain = resolveActiveDomain();
    if (domain === "hud") {
      elPillMatched.textContent = getHudSheet() ? "HUD sheet open" : "HUD loaded";
      elPillMatched.className = `os-pill ${getHudSheet() ? "is-ok" : ""}`;
    } else if (domain === "chapters") {
      const rows = getPageChapterRows();
      const matched = rows.filter((r) => Boolean(findChapterMatch(r.index, r.title))).length;
      elPillMatched.textContent = `${matched}/${rows.length} ch matched`;
      elPillMatched.className = `os-pill ${matched ? "is-ok" : ""}`;
    } else if (domain === "places") {
      elPillMatched.textContent = `${preloadedPlaces.length} loc queued`;
      elPillMatched.className = `os-pill ${preloadedPlaces.length ? "is-ok" : ""}`;
    } else if (domain === "monsters") {
      elPillMatched.textContent = `${preloadedMonsters.length} mon queued`;
      elPillMatched.className = `os-pill ${preloadedMonsters.length ? "is-ok" : ""}`;
    } else {
      const rows = getPageCharacterRows();
      const matched = rows.filter((r) => Boolean(findCharMatch(r.uuid, r.name))).length;
      elPillMatched.textContent = `${matched}/${rows.length} chars matched`;
      elPillMatched.className = `os-pill ${matched ? "is-ok" : ""}`;
    }

    let currentApiReady = false;
    let apiLabel = "API: save 1 manually";
    if (domain === "hud") {
      currentApiReady = hudApiReady;
      apiLabel = hudApiReady ? tr("pillHudApi") : tr("pillHudWait");
    } else if (domain === "chapters") {
      currentApiReady = chapterApiReady;
      apiLabel = chapterApiReady ? tr("pillChApi") : tr("pillChWait");
    } else if (domain === "places") {
      currentApiReady = placeSaveApiReady || placeCreateApiReady || subplaceCreateApiReady;
      const modes = [];
      if (placeCreateApiReady) modes.push("Add");
      if (placeSaveApiReady) modes.push("Edit");
      if (subplaceCreateApiReady) modes.push("Area");
      apiLabel = currentApiReady ? tr("pillPlaceApi", modes.join("/")) : tr("pillPlaceWait");
    } else if (domain === "monsters") {
      currentApiReady = monsterSaveApiReady || monsterCreateApiReady;
      const modes = [];
      if (monsterCreateApiReady) modes.push("Add");
      if (monsterSaveApiReady) modes.push("Edit");
      apiLabel = currentApiReady ? tr("pillMonApi", modes.join("/")) : tr("pillMonWait");
    } else {
      currentApiReady = apiReady || formsApiReady;
      apiLabel = (apiReady || formsApiReady) ? tr("pillCharApi", apiEndpointInfo?.method || "POST") : tr("pillApiWait");
    }

    elPillApi.textContent = apiLabel;
    elPillApi.className = `os-pill ${currentApiReady ? "is-ok" : "is-warn"}`;

    const hasAnything =
      preloadedChars.length > 0 || preloadedChapters.length > 0 || preloadedMonsters.length > 0 || preloadedPlaces.length > 0 || Boolean(preloadedHud);

    elUiBatch.disabled = batchRunning || !hasAnything;
    elDryRun.disabled = batchRunning || !hasAnything;
    elApiBatch.disabled = batchRunning || !currentApiReady || !hasAnything;
    elMassRename.disabled = batchRunning || preloadedRenames.length === 0;
    elMassRename.textContent = preloadedRenames.length ? tr("massRenameN", preloadedRenames.length) : tr("massRename");
    elStop.style.display = batchRunning ? "block" : "none";

    const availImgs = collectDownloadableImages();
    elDlPortraitsLbl.textContent = tr("dlPortraits", availImgs.portraits.length);
    elDlMonstersLbl.textContent = tr("dlMonsters", availImgs.monsters.length);
    elDlLocationsLbl.textContent = tr("dlLocations", availImgs.locations.length);
    const selectedCount =
      (elDlPortraits.checked ? availImgs.portraits.length : 0) +
      (elDlMonsters.checked ? availImgs.monsters.length : 0) +
      (elDlLocations.checked ? availImgs.locations.length : 0);
    elDlImagesBtn.disabled = batchRunning || selectedCount === 0;
    elDlImagesBtn.textContent = selectedCount > 0 ? tr("dlBtnN", selectedCount) : tr("dlBtnEmpty");
  }

  function applyLoadedResult(parsed, sourceName) {
    const total = parsed.chars.length + parsed.chapters.length + parsed.monsters.length + parsed.places.length + (parsed.renames ? parsed.renames.length : 0) + (parsed.hud ? 1 : 0);
    if (!total) { logLine(`Could not parse supported Omnilore data from ${sourceName}.`); return; }

    if (parsed.chars.length) preloadedChars = parsed.chars;
    if (parsed.hud) preloadedHud = parsed.hud;
    if (parsed.chapters.length) preloadedChapters = parsed.chapters;
    if (parsed.monsters.length) { preloadedMonsters = parsed.monsters; nextNewMonsterCursor = 0; }
    if (parsed.places.length) { preloadedPlaces = parsed.places; nextNewPlaceCursor = 0; }
    if (parsed.renames && parsed.renames.length) preloadedRenames = parsed.renames;
    savePreloadToStorage();

    lastFilledMainSig = lastFilledGearSig = lastFilledFormsSig = lastFilledHudSig = lastFilledChapterSig = lastFilledMonsterSig = lastFilledPlaceSig = "";

    const summary = [];
    if (parsed.chars.length) {
      const g = parsed.chars.filter(hasGearFields).length;
      summary.push(`${parsed.chars.length} char(s)${g ? ` (${g} w/ gear)` : ""}`);
    }
    if (parsed.chapters.length) summary.push(`${parsed.chapters.length} chapter(s)`);
    if (parsed.monsters.length) summary.push(`${parsed.monsters.length} monster(s)`);
    if (parsed.places.length) summary.push(`${parsed.places.length} location(s)`);
    if (parsed.hud) summary.push(`HUD (${(parsed.hud.fields || []).length} fields)`);
    if (parsed.renames && parsed.renames.length) summary.push(`${parsed.renames.length} rename(s)`);

    logLine(`Loaded from ${sourceName}: ${summary.join(" + ")}.`);
    updateUiState();
    if (autoFillEnabled) tryAutoFillCurrentSheet(false);
  }

  // ---------- Events ----------
  elToggle.addEventListener("click", () => { elPanel.classList.remove("is-hidden"); elToggle.style.display = "none"; updateUiState(); });
  elClose.addEventListener("click", () => { elPanel.classList.add("is-hidden"); elToggle.style.display = "inline-flex"; });
  elLangBtn.addEventListener("click", () => {
    uiLang = uiLang === "en" ? "zh-TW" : "en";
    try { localStorage.setItem(STORAGE_KEY_LANG, uiLang); } catch (_) {}
    applyUiLanguage();
  });
  elAutofillChk.addEventListener("change", () => { autoFillEnabled = elAutofillChk.checked; logLine(`Auto-fill on open: ${autoFillEnabled ? "ON" : "OFF"}`); });
  elLoadPaste.addEventListener("click", () => applyLoadedResult(parseInputData(elInput.value), "pasted text"));
  elLoadFile.addEventListener("click", () => elFilePicker.click());
  elFilePicker.addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    applyLoadedResult(parseInputData(await file.text()), file.name);
    elFilePicker.value = "";
  });

  elClear.addEventListener("click", () => {
    preloadedChars = []; preloadedHud = null; preloadedChapters = []; preloadedMonsters = []; preloadedPlaces = []; preloadedRenames = [];
    nextNewMonsterCursor = nextNewPlaceCursor = 0;
    [STORAGE_KEY_CHARS, STORAGE_KEY_HUD, STORAGE_KEY_CHAPTERS, STORAGE_KEY_MONSTERS, STORAGE_KEY_PLACES, STORAGE_KEY_RENAMES].forEach((k) => localStorage.removeItem(k));
    elInput.value = "";
    lastFilledMainSig = lastFilledGearSig = lastFilledFormsSig = lastFilledHudSig = lastFilledChapterSig = lastFilledMonsterSig = lastFilledPlaceSig = "";
    logLine("Cleared all loaded batches.");
    updateUiState();
  });

  elExport.addEventListener("click", () => {
    let payload = null, filename = "", desc = "";
    if (getHudSheet() && capturedHud) {
      payload = capturedHud; filename = `omnilore_hud_${Date.now()}.json`; desc = "Status panel HUD";
    } else if (getChaptersPage() && capturedChapters) {
      payload = capturedChapters; filename = `omnilore_chapters_${Date.now()}.json`; desc = `${capturedChapters.chapters.length} chapter(s)`;
    } else if ((getPlaceSheet() || getPagePlaceRows().length || document.querySelector(".creation-places")) && capturedPlaces) {
      payload = capturedPlaces; filename = `omnilore_locations_${Date.now()}.json`; desc = `${capturedPlaces.places.length} location(s)`;
    } else if ((getMonsterForm() || document.querySelector(".creation-monsters, .creation-monsters__list")) && capturedMonsters) {
      payload = capturedMonsters; filename = `omnilore_monsters_${Date.now()}.json`; desc = `${capturedMonsters.monsters.length} monster(s)`;
    } else if (capturedList && Array.isArray(capturedList.characters)) {
      payload = capturedList; filename = `omnilore_characters_${Date.now()}.json`; desc = `${capturedList.characters.length} character(s)`;
    } else if (capturedPlaces) {
      payload = capturedPlaces; filename = `omnilore_locations_${Date.now()}.json`; desc = `${capturedPlaces.places.length} location(s)`;
    } else if (capturedChapters) {
      payload = capturedChapters; filename = `omnilore_chapters_${Date.now()}.json`; desc = `${capturedChapters.chapters.length} chapter(s)`;
    } else if (capturedMonsters) {
      payload = capturedMonsters; filename = `omnilore_monsters_${Date.now()}.json`; desc = `${capturedMonsters.monsters.length} monster(s)`;
    } else if (capturedHud) {
      payload = capturedHud; filename = `omnilore_hud_${Date.now()}.json`; desc = "Status panel HUD";
    } else {
      const rows = getPageCharacterRows();
      payload = { exported_from_dom: true, characters: rows.map((r) => ({ uuid: r.uuid, name: r.name })) };
      filename = `omnilore_characters_${Date.now()}.json`; desc = `${payload.characters.length} character(s) from DOM`;
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
    logLine(`Exported ${desc} to ${filename}.`);
  });

  elFillNow.addEventListener("click", () => {
    lastFilledMainSig = lastFilledGearSig = lastFilledFormsSig = lastFilledHudSig = lastFilledChapterSig = lastFilledMonsterSig = lastFilledPlaceSig = "";
    tryAutoFillCurrentSheet(true);
  });
  elDryRun.addEventListener("click", () => runUiBatch(true));
  elUiBatch.addEventListener("click", () => runUiBatch(false));
  elApiBatch.addEventListener("click", () => runDirectApiBatch());
  elMassRename.addEventListener("click", () => runMassRenameBatch());
  elStop.addEventListener("click", () => { stopRequested = true; logLine("Stopping after current item..."); });
  elDlPortraits.addEventListener("change", updateUiState);
  elDlMonsters.addEventListener("change", updateUiState);
  elDlLocations.addEventListener("change", updateUiState);
  elDlImagesBtn.addEventListener("click", () => runMassImageDownload());

  // ---------- Bridge with MAIN world page_hook.js ----------
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.direction !== "from_page") return;

    if (msg.type === "LIVE_SAVE_CONFIRMED") { liveSaveSeq++; lastLiveSave = msg.payload; }
    else if (msg.type === "CHAR_LIST_CAPTURED") { capturedList = msg.payload; logLine(`Captured character list (${msg.payload.total}).`); updateUiState(); }
    else if (msg.type === "CHAPTER_LIST_CAPTURED") { capturedChapters = msg.payload; logLine(`Captured chapter list (${msg.payload.total}).`); updateUiState(); }
    else if (msg.type === "MONSTER_LIST_CAPTURED") { capturedMonsters = msg.payload; logLine(`Captured monster list (${msg.payload.total}).`); updateUiState(); }
    else if (msg.type === "PLACE_LIST_CAPTURED") { capturedPlaces = msg.payload; logLine(`Captured location list (${msg.payload.total}).`); updateUiState(); }
    else if (msg.type === "HUD_CONFIG_CAPTURED") { capturedHud = msg.payload; logLine(`Captured Status panel HUD (${(msg.payload.hud_config?.fields || []).length} fields).`); updateUiState(); }
    else if (msg.type === "FORMS_LIST_CAPTURED") { formsListSeq++; lastFormsListUuid = msg.payload?.character_uuid || null; }
    else if (msg.type === "FORMS_ENDPOINT_CAPTURED") { formsApiReady = true; logLine("⚡ Forms API unlocked."); updateUiState(); }
    else if (msg.type === "SAVE_ENDPOINT_CAPTURED") { apiReady = true; apiEndpointInfo = msg.payload; logLine(`⚡ Character API unlocked (${msg.payload.kind || "character"}).`); updateUiState(); }
    else if (msg.type === "HUD_ENDPOINT_CAPTURED") { hudApiReady = true; hudEndpointInfo = msg.payload; logLine(`⚡ Status Panel HUD API unlocked.`); updateUiState(); }
    else if (msg.type === "CHAPTER_ENDPOINT_CAPTURED") { chapterApiReady = true; chapterEndpointInfo = msg.payload; logLine(`⚡ Chapters API unlocked.`); updateUiState(); }
    else if (msg.type === "MONSTER_ENDPOINT_CAPTURED") {
      if (msg.payload.mode === "edit") monsterSaveApiReady = true; else monsterCreateApiReady = true;
      logLine(`⚡ Monsters API unlocked (${msg.payload.mode}).`); updateUiState();
    } else if (msg.type === "PLACE_ENDPOINT_CAPTURED") {
      if (msg.payload.mode === "edit") placeSaveApiReady = true;
      else if (msg.payload.mode === "create") placeCreateApiReady = true;
      else if (msg.payload.mode === "subplace") subplaceCreateApiReady = true;
      logLine(`⚡ Locations API unlocked (${msg.payload.mode}).`); updateUiState();
    } else if (msg.type === "STATE_REPLY") {
      if (msg.payload.hasSaveTemplate) { apiReady = true; apiEndpointInfo = msg.payload.saveEndpoint; }
      if (msg.payload.hasFormsSaveTemplate) { formsApiReady = true; }
      if (msg.payload.hasHudSaveTemplate) { hudApiReady = true; hudEndpointInfo = msg.payload.hudSaveEndpoint; }
      if (msg.payload.hasChapterSaveTemplate) { chapterApiReady = true; chapterEndpointInfo = msg.payload.chapterSaveEndpoint; }
      if (msg.payload.hasMonsterSaveTemplate) monsterSaveApiReady = true;
      if (msg.payload.hasMonsterCreateTemplate) monsterCreateApiReady = true;
      if (msg.payload.hasPlaceSaveTemplate) placeSaveApiReady = true;
      if (msg.payload.hasPlaceCreateTemplate) placeCreateApiReady = true;
      if (msg.payload.hasSubplaceCreateTemplate) subplaceCreateApiReady = true;
      updateUiState();
    } else if (
      msg.type === "DIRECT_API_SAVE_RESULT" ||
      msg.type === "DIRECT_API_SAVE_HUD_RESULT" ||
      msg.type === "DIRECT_API_SAVE_CHAPTER_RESULT" ||
      msg.type === "DIRECT_API_SAVE_MONSTER_RESULT" ||
      msg.type === "DIRECT_API_SAVE_PLACE_RESULT"
    ) {
      const { reqId } = msg.payload || {};
      const resolver = pendingApiResolvers.get(reqId);
      if (resolver) { pendingApiResolvers.delete(reqId); resolver(msg.payload); }
    }
  });

  const observer = new MutationObserver(() => {
    if (autoFillEnabled && !batchRunning) tryAutoFillCurrentSheet(false);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener("hashchange", () => setTimeout(updateUiState, 500));

  loadPreloadFromStorage();
  elLog.textContent = tr("readyLog");
  applyUiLanguage();
  window.postMessage({ channel: CHANNEL, direction: "to_page", type: "GET_STATE" }, window.location.origin);
  setTimeout(updateUiState, 1200);
})();
