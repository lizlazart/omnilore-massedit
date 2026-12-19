(() => {
  if (window.__OMNILORE_STUDIO_HOOK_INSTALLED__) return;
  window.__OMNILORE_STUDIO_HOOK_INSTALLED__ = true;

  const CHANNEL = "OMNILORE_STUDIO_V1";

  const state = {
    saveTemplate: null,           // Character main save endpoint
    gearSaveTemplate: null,       // Separate gear/skills/items endpoint if URL differs
    formsSaveTemplate: null,      // Character forms save endpoint
    lastFormsByChar: {},          // Captured forms keyed by character_uuid
    hudSaveTemplate: null,        // Status panel / HUD save endpoint
    chapterSaveTemplate: null,    // Chapter edit save endpoint
    chapterCreateTemplate: null,  // Chapter create endpoint
    monsterSaveTemplate: null,    // Monster edit save endpoint
    monsterCreateTemplate: null,  // Monster create endpoint
    placeSaveTemplate: null,      // Place edit save endpoint
    placeCreateTemplate: null,    // Place create endpoint
    subplaceCreateTemplate: null, // Subplace (Area) add endpoint
    lastCharList: null,           // Full character list JSON
    lastHudConfig: null,          // Full HUD config JSON
    lastChapterList: null,        // Full chapter list JSON
    lastMonsterList: null,        // Full monster list JSON
    lastPlaceList: null,          // Full place list JSON
  };

  function post(type, payload) {
    window.postMessage({ channel: CHANNEL, direction: "from_page", type, payload }, window.location.origin);
  }

  function headersToObject(headers) {
    const out = {};
    if (!headers) return out;
    if (headers instanceof Headers) {
      headers.forEach((v, k) => { out[k] = v; });
    } else if (Array.isArray(headers)) {
      for (const [k, v] of headers) out[k] = v;
    } else if (typeof headers === "object") {
      for (const [k, v] of Object.entries(headers)) out[k] = v;
    }
    return out;
  }

  function sanitizeHeaders(reqHeaders) {
    const cleanHeaders = {};
    for (const [k, v] of Object.entries(reqHeaders)) {
      if (k.toLowerCase() !== "content-length") cleanHeaders[k] = v;
    }
    if (!cleanHeaders["Content-Type"] && !cleanHeaders["content-type"]) {
      cleanHeaders["Content-Type"] = "application/json";
    }
    return cleanHeaders;
  }

  const origFetch = window.fetch.bind(window);
  window.fetch = async function patchedFetch(input, init) {
    const reqUrl = typeof input === "string" ? input : (input && input.url) || "";
    const method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();

    let reqHeaders = {};
    if (input instanceof Request) reqHeaders = { ...reqHeaders, ...headersToObject(input.headers) };
    if (init && init.headers) reqHeaders = { ...reqHeaders, ...headersToObject(init.headers) };

    let reqBodyText = null;
    if (init && typeof init.body === "string") reqBodyText = init.body;

    const response = await origFetch(input, init);

    try {
      const urlObj = new URL(reqUrl, window.location.origin);
      const isSameOrigin = urlObj.origin === window.location.origin || urlObj.hostname.endsWith("omnilore.xyz");
      if (isSameOrigin) {
        const cloned = response.clone();
        const ct = (cloned.headers.get("content-type") || "").toLowerCase();
        if (ct.includes("application/json")) {
          cloned.json().then((json) => {
            if (!json || typeof json !== "object") return;

            // 1. Character List (exclude chapter list which has mini characters array)
            if (Array.isArray(json.characters) && json.novel_uuid && !Array.isArray(json.chapters)) {
              state.lastCharList = json;
              post("CHAR_LIST_CAPTURED", {
                novel_uuid: json.novel_uuid,
                total: json.characters.length,
                characters: json.characters,
              });
            }

            // 2. Chapter List
            if (Array.isArray(json.chapters) && json.novel_uuid) {
              state.lastChapterList = json;
              post("CHAPTER_LIST_CAPTURED", {
                novel_uuid: json.novel_uuid,
                total: json.chapters.length,
                chapters: json.chapters,
                characters: json.characters || [],
                places: json.places || [],
              });
            }

            // 3. Monster List
            if (Array.isArray(json.monsters)) {
              state.lastMonsterList = json;
              post("MONSTER_LIST_CAPTURED", {
                total: json.monsters.length,
                monsters: json.monsters,
              });
            }

            // 4. Location / Place List (exclude chapter list which has mini places array)
            if (Array.isArray(json.places) && !Array.isArray(json.chapters)) {
              state.lastPlaceList = json;
              post("PLACE_LIST_CAPTURED", {
                novel_uuid: json.novel_uuid || null,
                total: json.places.length,
                places: json.places,
              });
            }

            // 5. HUD / Status Panel config
            if (json.hud_config && typeof json.hud_config === "object") {
              state.lastHudConfig = {
                novel_uuid: json.novel_uuid || null,
                hud_config: json.hud_config,
                hud_limits: json.hud_limits || null,
              };
              post("HUD_CONFIG_CAPTURED", state.lastHudConfig);
            }

            // 6. HUD Save
            if (method !== "GET" && json.success === true && json.hud_config) {
              let parsedReqBody = null;
              try { parsedReqBody = reqBodyText ? JSON.parse(reqBodyText) : null; } catch (_) {}
              const cleanHeaders = sanitizeHeaders(reqHeaders);
              state.hudSaveTemplate = { url: urlObj.href, method, headers: cleanHeaders, sampleBody: parsedReqBody };
              post("HUD_ENDPOINT_CAPTURED", { url: urlObj.href, method });
              post("LIVE_SAVE_CONFIRMED", { kind: "hud", ts: Date.now() });
            }

            // 7. Chapter Save
            if (method !== "GET" && json.success === true && json.chapter && typeof json.chapter === "object") {
              let parsedReqBody = null;
              try { parsedReqBody = reqBodyText ? JSON.parse(reqBodyText) : null; } catch (_) {}
              const cleanHeaders = sanitizeHeaders(reqHeaders);
              const ch = json.chapter;
              let urlPattern = urlObj.href;
              let indexMode = "none";

              const pathParts = urlObj.pathname.split("/");
              const lastSeg = pathParts[pathParts.length - 1];
              const prevSeg = pathParts[pathParts.length - 2];
              if (ch.index !== undefined && lastSeg === String(ch.index)) {
                pathParts[pathParts.length - 1] = "{CHAPTER_INDEX}";
                urlPattern = urlObj.origin + pathParts.join("/") + urlObj.search;
                indexMode = "index";
              } else if (ch.chapter !== undefined && lastSeg === String(ch.chapter)) {
                pathParts[pathParts.length - 1] = "{CHAPTER_NO}";
                urlPattern = urlObj.origin + pathParts.join("/") + urlObj.search;
                indexMode = "chapter";
              } else if (ch.index !== undefined && prevSeg === String(ch.index)) {
                pathParts[pathParts.length - 2] = "{CHAPTER_INDEX}";
                urlPattern = urlObj.origin + pathParts.join("/") + urlObj.search;
                indexMode = "index";
              }

              const tplObj = { urlPattern, method, headers: cleanHeaders, sampleBody: parsedReqBody, indexMode };
              if (indexMode !== "none" || method === "PUT" || method === "PATCH" || (parsedReqBody && ("index" in parsedReqBody || "chapter" in parsedReqBody))) {
                state.chapterSaveTemplate = tplObj;
              } else {
                state.chapterCreateTemplate = tplObj;
                if (!state.chapterSaveTemplate) state.chapterSaveTemplate = tplObj;
              }

              if (state.lastChapterList && Array.isArray(state.lastChapterList.chapters) && ch.index !== undefined) {
                const idx = state.lastChapterList.chapters.findIndex((x) => x.index === ch.index);
                if (idx >= 0) state.lastChapterList.chapters[idx] = ch;
              }
              post("CHAPTER_ENDPOINT_CAPTURED", { urlPattern, method, indexMode });
              post("LIVE_SAVE_CONFIRMED", { kind: "chapter", index: ch.index, ts: Date.now() });
            }

            // 8. Monster Create / Save
            if (method !== "GET" && json.success === true && json.monster && json.monster.uuid) {
              let parsedReqBody = null;
              try { parsedReqBody = reqBodyText ? JSON.parse(reqBodyText) : null; } catch (_) {}
              const cleanHeaders = sanitizeHeaders(reqHeaders);
              const mUuid = json.monster.uuid;
              let urlPattern = urlObj.href;
              const isEdit = urlPattern.includes(mUuid) || method === "PUT" || method === "PATCH";
              if (urlPattern.includes(mUuid)) urlPattern = urlPattern.replace(mUuid, "{MONSTER_UUID}");

              const tplObj = { urlPattern, method, headers: cleanHeaders, sampleBody: parsedReqBody };
              if (isEdit) state.monsterSaveTemplate = tplObj;
              else state.monsterCreateTemplate = tplObj;

              if (state.lastMonsterList && Array.isArray(state.lastMonsterList.monsters)) {
                const idx = state.lastMonsterList.monsters.findIndex((x) => x.uuid === mUuid);
                if (idx >= 0) state.lastMonsterList.monsters[idx] = json.monster;
                else state.lastMonsterList.monsters.push(json.monster);
              }
              post("MONSTER_ENDPOINT_CAPTURED", { urlPattern, method, mode: isEdit ? "edit" : "create" });
              post("LIVE_SAVE_CONFIRMED", { kind: "monster", uuid: mUuid, name: json.monster.name || "", ts: Date.now() });
            }

            // 9. Place Create / Save (matches place save file.txt & place creation new.txt)
            if (method !== "GET" && json.success === true && json.place && json.place.uuid) {
              let parsedReqBody = null;
              try { parsedReqBody = reqBodyText ? JSON.parse(reqBodyText) : null; } catch (_) {}
              const cleanHeaders = sanitizeHeaders(reqHeaders);
              const pUuid = json.place.uuid;
              let urlPattern = urlObj.href;
              const isEdit = urlPattern.includes(pUuid) || method === "PUT" || method === "PATCH";
              if (urlPattern.includes(pUuid)) urlPattern = urlPattern.replace(pUuid, "{PLACE_UUID}");

              const tplObj = { urlPattern, method, headers: cleanHeaders, sampleBody: parsedReqBody };
              if (isEdit) state.placeSaveTemplate = tplObj;
              else state.placeCreateTemplate = tplObj;

              if (state.lastPlaceList && Array.isArray(state.lastPlaceList.places)) {
                const idx = state.lastPlaceList.places.findIndex((x) => x.uuid === pUuid);
                if (idx >= 0) state.lastPlaceList.places[idx] = json.place;
                else state.lastPlaceList.places.push(json.place);
              }
              post("PLACE_ENDPOINT_CAPTURED", { urlPattern, method, mode: isEdit ? "edit" : "create" });
              post("LIVE_SAVE_CONFIRMED", { kind: "place", uuid: pUuid, name: json.place.name || "", ts: Date.now() });
            }

            // 10. Subplace / Area Add (matches add subplace.txt)
            if (method !== "GET" && json.success === true && json.subplace && json.place_uuid) {
              let parsedReqBody = null;
              try { parsedReqBody = reqBodyText ? JSON.parse(reqBodyText) : null; } catch (_) {}
              const cleanHeaders = sanitizeHeaders(reqHeaders);
              const pUuid = json.place_uuid;
              let urlPattern = urlObj.href;
              if (urlPattern.includes(pUuid)) urlPattern = urlPattern.replace(pUuid, "{PLACE_UUID}");

              state.subplaceCreateTemplate = { urlPattern, method, headers: cleanHeaders, sampleBody: parsedReqBody };

              if (state.lastPlaceList && Array.isArray(state.lastPlaceList.places)) {
                const p = state.lastPlaceList.places.find((x) => x.uuid === pUuid);
                if (p) {
                  if (!Array.isArray(p.subplaces)) p.subplaces = [];
                  if (!p.subplaces.some((s) => s.uuid === json.subplace.uuid)) p.subplaces.push(json.subplace);
                }
              }
              post("PLACE_ENDPOINT_CAPTURED", { urlPattern, method, mode: "subplace" });
              post("LIVE_SAVE_CONFIRMED", { kind: "subplace", place_uuid: pUuid, uuid: json.subplace.uuid, name: json.subplace.name || "", ts: Date.now() });
            }

            // 10b. Character Forms GET & Save
            if (Array.isArray(json.forms) && json.character_uuid) {
              const cUuid = json.character_uuid;
              state.lastFormsByChar[cUuid] = json.forms;
              if (method === "GET") {
                post("FORMS_LIST_CAPTURED", { character_uuid: cUuid, total: json.forms.length, forms: json.forms });
              } else if (json.success === true) {
                let parsedReqBody = null;
                try { parsedReqBody = reqBodyText ? JSON.parse(reqBodyText) : null; } catch (_) {}
                const cleanHeaders = sanitizeHeaders(reqHeaders);
                let urlPattern = urlObj.href;
                if (urlPattern.includes(cUuid)) urlPattern = urlPattern.replace(cUuid, "{CHAR_UUID}");
                state.formsSaveTemplate = { urlPattern, method, headers: cleanHeaders, sampleBody: parsedReqBody };
                post("FORMS_ENDPOINT_CAPTURED", { urlPattern, method });
                post("LIVE_SAVE_CONFIRMED", { kind: "forms", uuid: cUuid, total: json.forms.length, ts: Date.now() });
              }
            }

            // 11. Character Save
            if (method !== "GET" && json.success === true && json.character && json.character.uuid) {
              const charUuid = json.character.uuid;
              let urlPattern = urlObj.href;
              if (urlPattern.includes(charUuid)) urlPattern = urlPattern.replace(charUuid, "{CHAR_UUID}");
              let parsedReqBody = null;
              try { parsedReqBody = reqBodyText ? JSON.parse(reqBodyText) : null; } catch (_) {}

              const cleanHeaders = sanitizeHeaders(reqHeaders);
              const tplObj = { urlPattern, method, headers: cleanHeaders, sampleBody: parsedReqBody, sampleCharUuid: charUuid };

              const reqKeys = parsedReqBody ? Object.keys(parsedReqBody) : [];
              const looksLikeGearOnly =
                /gear|skill|item|equip/i.test(urlObj.pathname) ||
                (reqKeys.length > 0 &&
                  reqKeys.some((k) => ["skills", "skills_detail", "equipment", "items"].includes(k)) &&
                  !reqKeys.some((k) => ["bio", "description", "appearance"].includes(k)));

              if (looksLikeGearOnly) {
                state.gearSaveTemplate = tplObj;
                if (!state.saveTemplate) state.saveTemplate = tplObj;
              } else {
                state.saveTemplate = tplObj;
              }

              if (state.lastCharList && Array.isArray(state.lastCharList.characters)) {
                const idx = state.lastCharList.characters.findIndex((c) => c.uuid === charUuid);
                if (idx >= 0) state.lastCharList.characters[idx] = json.character;
              }
              post("SAVE_ENDPOINT_CAPTURED", {
                urlPattern,
                method,
                kind: looksLikeGearOnly ? "gear" : "character",
                hasAuth: Boolean(cleanHeaders.Authorization || cleanHeaders.authorization),
                sampleKeys: reqKeys,
              });
              post("LIVE_SAVE_CONFIRMED", {
                kind: looksLikeGearOnly ? "gear" : "character",
                uuid: charUuid,
                name: json.character.name || "",
                renamed: Boolean(json.renamed),
                ts: Date.now(),
              });
            }
          }).catch(() => {});
        }
      }
    } catch (_) {}

    return response;
  };

  async function executeCharRequest(tpl, charUuid, payload, editableKeys) {
    let targetUrl = tpl.urlPattern;
    if (targetUrl.includes("{CHAR_UUID}")) targetUrl = targetUrl.replace("{CHAR_UUID}", encodeURIComponent(charUuid));

    const baseChar = state.lastCharList ? state.lastCharList.characters.find((c) => c.uuid === charUuid) : null;
    const bodyObj = {};
    const allowedKeys = tpl.sampleBody && Object.keys(tpl.sampleBody).length > 0 ? Object.keys(tpl.sampleBody) : editableKeys;

    for (const key of allowedKeys) {
      if (payload[key] !== undefined) bodyObj[key] = payload[key];
      else if (baseChar && baseChar[key] !== undefined) bodyObj[key] = baseChar[key];
      else if (tpl.sampleBody && tpl.sampleBody[key] !== undefined) {
        if (key === "uuid" || key === "character_uuid") bodyObj[key] = charUuid;
        else if (key === "lang_id") bodyObj[key] = tpl.sampleBody[key];
      }
    }
    for (const k of editableKeys) {
      if (payload[k] !== undefined) bodyObj[k] = payload[k];
    }

    const res = await origFetch(targetUrl, {
      method: tpl.method,
      headers: tpl.headers,
      body: JSON.stringify(bodyObj),
      credentials: "include",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      return { ok: false, status: res.status, error: data.message || data.detail || data.error || `HTTP ${res.status}` };
    }
    if (state.lastCharList && data.character && data.character.uuid) {
      const idx = state.lastCharList.characters.findIndex((c) => c.uuid === data.character.uuid);
      if (idx >= 0) state.lastCharList.characters[idx] = data.character;
    }
    return { ok: true, status: res.status, character: data.character || null };
  }

  window.addEventListener("message", async (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.direction !== "to_page") return;

    if (msg.type === "GET_STATE") {
      post("STATE_REPLY", {
        hasSaveTemplate: Boolean(state.saveTemplate),
        hasGearSaveTemplate: Boolean(state.gearSaveTemplate),
        hasFormsSaveTemplate: Boolean(state.formsSaveTemplate),
        saveEndpoint: state.saveTemplate ? { urlPattern: state.saveTemplate.urlPattern, method: state.saveTemplate.method } : null,
        hasHudSaveTemplate: Boolean(state.hudSaveTemplate),
        hudSaveEndpoint: state.hudSaveTemplate ? { url: state.hudSaveTemplate.url, method: state.hudSaveTemplate.method } : null,
        hasChapterSaveTemplate: Boolean(state.chapterSaveTemplate),
        chapterSaveEndpoint: state.chapterSaveTemplate ? { urlPattern: state.chapterSaveTemplate.urlPattern, method: state.chapterSaveTemplate.method } : null,
        hasMonsterSaveTemplate: Boolean(state.monsterSaveTemplate),
        hasMonsterCreateTemplate: Boolean(state.monsterCreateTemplate),
        hasPlaceSaveTemplate: Boolean(state.placeSaveTemplate),
        hasPlaceCreateTemplate: Boolean(state.placeCreateTemplate),
        hasSubplaceCreateTemplate: Boolean(state.subplaceCreateTemplate),
      });
      return;
    }

    // Direct API Save: Character
    if (msg.type === "DIRECT_API_SAVE") {
      const { reqId, charUuid, payload } = msg.payload || {};
      if (!state.saveTemplate && !state.gearSaveTemplate) {
        post("DIRECT_API_SAVE_RESULT", { reqId, ok: false, error: "Save 1 character manually first." });
        return;
      }
      const mainKeys = [
        "name", "gender", "description", "bio", "appearance", "quotes",
        "power_score", "power_rank", "power_desc", "affinity_gain_max", "affinity_loss_max",
      ];
      const gearKeys = ["skills", "skills_detail", "equipment", "items"];
      const hasMain = mainKeys.some((k) => payload[k] !== undefined);
      const hasGear = gearKeys.some((k) => payload[k] !== undefined);
      const hasForms = Array.isArray(payload.forms);

      try {
        const distinctGearEndpoint =
          state.gearSaveTemplate && state.saveTemplate && state.gearSaveTemplate.urlPattern !== state.saveTemplate.urlPattern;
        let lastResult = { ok: true, status: 200, character: null };
        if (hasMain || hasGear) {
          if (distinctGearEndpoint) {
            if (hasMain) {
              lastResult = await executeCharRequest(state.saveTemplate, charUuid, payload, mainKeys);
              if (!lastResult.ok) { post("DIRECT_API_SAVE_RESULT", { reqId, ...lastResult }); return; }
            }
            if (hasGear) {
              lastResult = await executeCharRequest(state.gearSaveTemplate, charUuid, payload, gearKeys);
              if (!lastResult.ok) { post("DIRECT_API_SAVE_RESULT", { reqId, ...lastResult }); return; }
            }
          } else {
            lastResult = await executeCharRequest(state.saveTemplate || state.gearSaveTemplate, charUuid, payload, [...mainKeys, ...gearKeys]);
            if (!lastResult.ok) { post("DIRECT_API_SAVE_RESULT", { reqId, ...lastResult }); return; }
          }
        }
        if (hasForms) {
          if (!state.formsSaveTemplate) {
            if (!hasMain && !hasGear) {
              post("DIRECT_API_SAVE_RESULT", { reqId, ok: false, error: "Save forms once manually to unlock Forms API." });
              return;
            }
          } else {
            const fTpl = state.formsSaveTemplate;
            let fUrl = fTpl.urlPattern;
            if (fUrl.includes("{CHAR_UUID}")) fUrl = fUrl.replace("{CHAR_UUID}", encodeURIComponent(charUuid));
            const fBody = fTpl.sampleBody && typeof fTpl.sampleBody === "object"
              ? { ...fTpl.sampleBody, forms: payload.forms }
              : { forms: payload.forms };
            const fRes = await origFetch(fUrl, { method: fTpl.method, headers: fTpl.headers, body: JSON.stringify(fBody), credentials: "include" });
            const fData = await fRes.json().catch(() => ({}));
            if (!fRes.ok || fData.success === false) {
              post("DIRECT_API_SAVE_RESULT", { reqId, ok: false, status: fRes.status, error: fData.message || fData.detail || fData.error || `Forms HTTP ${fRes.status}` });
              return;
            }
            if (Array.isArray(fData.forms)) state.lastFormsByChar[charUuid] = fData.forms;
            lastResult.formsSaved = payload.forms.length;
          }
        }
        post("DIRECT_API_SAVE_RESULT", { reqId, ...lastResult });
      } catch (err) {
        post("DIRECT_API_SAVE_RESULT", { reqId, ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    // Direct API Save: HUD
    if (msg.type === "DIRECT_API_SAVE_HUD") {
      const { reqId, payload } = msg.payload || {};
      if (!state.hudSaveTemplate) {
        post("DIRECT_API_SAVE_HUD_RESULT", { reqId, ok: false, error: "Click Save once in the Status panel first." });
        return;
      }
      try {
        const tpl = state.hudSaveTemplate;
        let bodyObj;
        if (tpl.sampleBody && typeof tpl.sampleBody === "object" && "hud_config" in tpl.sampleBody) {
          bodyObj = { ...tpl.sampleBody, hud_config: payload };
        } else if (tpl.sampleBody && typeof tpl.sampleBody === "object") {
          bodyObj = { ...tpl.sampleBody, ...payload };
        } else {
          bodyObj = payload;
        }
        const res = await origFetch(tpl.url, { method: tpl.method, headers: tpl.headers, body: JSON.stringify(bodyObj), credentials: "include" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) {
          post("DIRECT_API_SAVE_HUD_RESULT", { reqId, ok: false, status: res.status, error: data.message || data.detail || data.error || `HTTP ${res.status}` });
        } else {
          if (data.hud_config) state.lastHudConfig = { novel_uuid: data.novel_uuid || null, hud_config: data.hud_config, hud_limits: data.hud_limits || null };
          post("DIRECT_API_SAVE_HUD_RESULT", { reqId, ok: true, status: res.status, hud_config: data.hud_config || null });
        }
      } catch (err) {
        post("DIRECT_API_SAVE_HUD_RESULT", { reqId, ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    // Direct API Save: Chapter
    if (msg.type === "DIRECT_API_SAVE_CHAPTER") {
      const { reqId, index, chapterNo, payload } = msg.payload || {};
      const tpl = state.chapterSaveTemplate;
      if (!tpl) {
        post("DIRECT_API_SAVE_CHAPTER_RESULT", { reqId, ok: false, error: "Save 1 chapter manually first." });
        return;
      }
      try {
        let targetUrl = tpl.urlPattern;
        if (targetUrl.includes("{CHAPTER_INDEX}")) targetUrl = targetUrl.replace("{CHAPTER_INDEX}", encodeURIComponent(String(index)));
        if (targetUrl.includes("{CHAPTER_NO}")) targetUrl = targetUrl.replace("{CHAPTER_NO}", encodeURIComponent(String(chapterNo)));

        const baseCh = state.lastChapterList ? state.lastChapterList.chapters.find((c) => c.index === index || c.chapter === chapterNo) : null;
        const editableKeys = ["title", "summary", "detail", "cast", "place"];
        const bodyObj = {};
        const allowedKeys = tpl.sampleBody && Object.keys(tpl.sampleBody).length > 0 ? Object.keys(tpl.sampleBody) : editableKeys;

        for (const key of allowedKeys) {
          if (payload[key] !== undefined) bodyObj[key] = payload[key];
          else if (key === "index") bodyObj[key] = index;
          else if (key === "chapter") bodyObj[key] = chapterNo;
          else if (baseCh && baseCh[key] !== undefined) bodyObj[key] = baseCh[key];
          else if (tpl.sampleBody && tpl.sampleBody[key] !== undefined && key === "lang_id") bodyObj[key] = tpl.sampleBody[key];
        }
        for (const k of editableKeys) {
          if (payload[k] !== undefined) bodyObj[k] = payload[k];
        }

        const res = await origFetch(targetUrl, { method: tpl.method, headers: tpl.headers, body: JSON.stringify(bodyObj), credentials: "include" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) {
          post("DIRECT_API_SAVE_CHAPTER_RESULT", { reqId, ok: false, status: res.status, error: data.message || data.detail || data.error || `HTTP ${res.status}` });
        } else {
          if (state.lastChapterList && data.chapter && data.chapter.index !== undefined) {
            const idx = state.lastChapterList.chapters.findIndex((c) => c.index === data.chapter.index);
            if (idx >= 0) state.lastChapterList.chapters[idx] = data.chapter;
          }
          post("DIRECT_API_SAVE_CHAPTER_RESULT", { reqId, ok: true, status: res.status, chapter: data.chapter || null });
        }
      } catch (err) {
        post("DIRECT_API_SAVE_CHAPTER_RESULT", { reqId, ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    // Direct API Save / Create: Monster
    if (msg.type === "DIRECT_API_SAVE_MONSTER") {
      const { reqId, monsterUuid, payload } = msg.payload || {};
      const isEdit = Boolean(monsterUuid);
      const tpl = isEdit ? state.monsterSaveTemplate : state.monsterCreateTemplate;
      if (!tpl) {
        post("DIRECT_API_SAVE_MONSTER_RESULT", {
          reqId,
          ok: false,
          error: isEdit ? "Edit & save 1 existing monster manually first." : "Add & save 1 new monster manually first.",
        });
        return;
      }
      try {
        let targetUrl = tpl.urlPattern;
        if (isEdit && targetUrl.includes("{MONSTER_UUID}")) targetUrl = targetUrl.replace("{MONSTER_UUID}", encodeURIComponent(monsterUuid));

        const baseMon = isEdit && state.lastMonsterList ? state.lastMonsterList.monsters.find((m) => m.uuid === monsterUuid) : null;
        const editableKeys = ["name", "description", "difficulty", "power"];
        const bodyObj = {};
        const allowedKeys = tpl.sampleBody && Object.keys(tpl.sampleBody).length > 0 ? Object.keys(tpl.sampleBody) : editableKeys;

        for (const key of allowedKeys) {
          if (payload[key] !== undefined) bodyObj[key] = payload[key];
          else if (baseMon && baseMon[key] !== undefined) bodyObj[key] = baseMon[key];
          else if (tpl.sampleBody && tpl.sampleBody[key] !== undefined && (key === "lang_id" || key === "style")) bodyObj[key] = tpl.sampleBody[key];
        }
        for (const k of editableKeys) {
          if (payload[k] !== undefined) bodyObj[k] = payload[k];
        }
        if (payload.power !== undefined && payload.power !== null && payload.difficulty === undefined) bodyObj.difficulty = null;
        else if (payload.difficulty !== undefined && payload.difficulty !== null && payload.power === undefined) bodyObj.power = null;

        const res = await origFetch(targetUrl, { method: tpl.method, headers: tpl.headers, body: JSON.stringify(bodyObj), credentials: "include" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) {
          post("DIRECT_API_SAVE_MONSTER_RESULT", { reqId, ok: false, status: res.status, error: data.message || data.detail || data.error || `HTTP ${res.status}` });
        } else {
          if (state.lastMonsterList && data.monster && data.monster.uuid) {
            const idx = state.lastMonsterList.monsters.findIndex((m) => m.uuid === data.monster.uuid);
            if (idx >= 0) state.lastMonsterList.monsters[idx] = data.monster;
            else state.lastMonsterList.monsters.push(data.monster);
          }
          post("DIRECT_API_SAVE_MONSTER_RESULT", { reqId, ok: true, status: res.status, monster: data.monster || null });
        }
      } catch (err) {
        post("DIRECT_API_SAVE_MONSTER_RESULT", { reqId, ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    // Direct API Save / Create: Place + Subplaces (Areas)
    if (msg.type === "DIRECT_API_SAVE_PLACE") {
      const { reqId, placeUuid, payload } = msg.payload || {};
      const isEdit = Boolean(placeUuid);
      const tpl = isEdit ? state.placeSaveTemplate : state.placeCreateTemplate;
      const hasMain = payload.name !== undefined || payload.description !== undefined;
      const hasSubplaces = Array.isArray(payload.subplaces) && payload.subplaces.length > 0;

      if ((hasMain || !isEdit) && !tpl) {
        post("DIRECT_API_SAVE_PLACE_RESULT", {
          reqId,
          ok: false,
          error: isEdit ? "Edit & save 1 existing location manually first." : "Add & save 1 new location manually first.",
        });
        return;
      }

      try {
        let activePlaceUuid = placeUuid || null;
        let savedPlace = isEdit && state.lastPlaceList ? state.lastPlaceList.places.find((p) => p.uuid === placeUuid) : null;

        if (tpl && (hasMain || !isEdit)) {
          let targetUrl = tpl.urlPattern;
          if (isEdit && targetUrl.includes("{PLACE_UUID}")) targetUrl = targetUrl.replace("{PLACE_UUID}", encodeURIComponent(placeUuid));

          const editableKeys = ["name", "description"];
          const bodyObj = {};
          const allowedKeys = tpl.sampleBody && Object.keys(tpl.sampleBody).length > 0 ? Object.keys(tpl.sampleBody) : editableKeys;

          for (const key of allowedKeys) {
            if (payload[key] !== undefined) bodyObj[key] = payload[key];
            else if (savedPlace && savedPlace[key] !== undefined) bodyObj[key] = savedPlace[key];
            else if (tpl.sampleBody && tpl.sampleBody[key] !== undefined && key === "lang_id") bodyObj[key] = tpl.sampleBody[key];
          }
          for (const k of editableKeys) {
            if (payload[k] !== undefined) bodyObj[k] = payload[k];
          }

          const res = await origFetch(targetUrl, { method: tpl.method, headers: tpl.headers, body: JSON.stringify(bodyObj), credentials: "include" });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.success === false) {
            post("DIRECT_API_SAVE_PLACE_RESULT", { reqId, ok: false, status: res.status, error: data.message || data.detail || data.error || `HTTP ${res.status}` });
            return;
          }
          if (data.place && data.place.uuid) {
            activePlaceUuid = data.place.uuid;
            savedPlace = data.place;
            if (state.lastPlaceList && Array.isArray(state.lastPlaceList.places)) {
              const idx = state.lastPlaceList.places.findIndex((p) => p.uuid === activePlaceUuid);
              if (idx >= 0) state.lastPlaceList.places[idx] = data.place;
              else state.lastPlaceList.places.push(data.place);
            }
          }
        }

        // Add any new subplaces (areas) if provided and subplaceCreateTemplate is captured
        let subplacesAdded = 0;
        let subplaceNote = "";
        if (hasSubplaces && activePlaceUuid) {
          if (!state.subplaceCreateTemplate) {
            subplaceNote = " (areas skipped: add 1 area manually once to unlock)";
          } else {
            const subTpl = state.subplaceCreateTemplate;
            const existingNames = new Set(
              ((savedPlace && savedPlace.subplaces) || []).map((s) => String(s.name || "").trim().toLowerCase())
            );
            for (const sub of payload.subplaces.slice(0, 12)) {
              const normSub = String(sub.name || "").trim().toLowerCase();
              if (!normSub || existingNames.has(normSub)) continue;
              let subUrl = subTpl.urlPattern;
              if (subUrl.includes("{PLACE_UUID}")) subUrl = subUrl.replace("{PLACE_UUID}", encodeURIComponent(activePlaceUuid));
              const subBody = {};
              if (subTpl.sampleBody && subTpl.sampleBody.lang_id !== undefined) subBody.lang_id = subTpl.sampleBody.lang_id;
              subBody.name = sub.name;
              subBody.description = sub.description || "";
              const sRes = await origFetch(subUrl, { method: subTpl.method, headers: subTpl.headers, body: JSON.stringify(subBody), credentials: "include" });
              const sData = await sRes.json().catch(() => ({}));
              if (sRes.ok && sData.success !== false) {
                subplacesAdded++;
                existingNames.add(normSub);
              }
            }
          }
        }

        post("DIRECT_API_SAVE_PLACE_RESULT", {
          reqId,
          ok: true,
          place: savedPlace,
          subplacesAdded,
          subplaceNote,
        });
      } catch (err) {
        post("DIRECT_API_SAVE_PLACE_RESULT", { reqId, ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }
  });
})();
