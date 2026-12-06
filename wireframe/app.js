/*  app.js: draws the pages, the maps and the Adjust panel.
    -------------------------------------------------------------
    You rarely need to edit this file:
      words        → text.js
      settings     → config.js
      stop content → data/trail_stops.csv, then re-run scripts/build_data.py
    -------------------------------------------------------------
    Pages (the part after # in the address bar):
      #/                         landing page (photos, the 2028 story, the two trails)
      #/map                      map + list of both trails
      #/paseo/<slug>             the map page with that Paseo stop folded open   e.g. #/paseo/angelsflight
      #/filmtrail/<slug>         the map page with that Film Trail stop folded open
                                 (QR codes point here, so each stop keeps its own address)
      #/about   #/privacy
      #/passport                 digital passport page (only when the passport is switched on)
    Add ?src=qr to a stop address to pretend you scanned its QR code.
    DIGITAL PASSPORT (mock-up, Paseo only): on/off in config.js (passport) or the Adjust panel,
    or for a demo:  index.html?passport#/paseo/springarcade?src=qr   (?passport=0 = off,
    &stamps=14 = start with 14 stamps, &stamps=0 = empty passport).
    The real site will use the same paths without the "#".            */

(function () {
  "use strict";

  const C = window.HUD_CONFIG;
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";   // we decide where each page opens
  const TEXT = window.HUD_TEXT;
  const DATA = window.HUD_DATA;
  const STORE = "hud-wireframe-design-v1";
  const LANG_STORE = "hud-lang";
  const TRAILS = ["paseo", "filmtrail"];

  // ---------- small helpers ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window: ignore */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  // ---------- state ----------
  let design = Object.assign({}, C.design, store.get(STORE) || {});
  // PRESENT MODE: open index.html?present  (crit / demo). Hides the Adjust
  // button, the yellow notes and leftover placeholders. Nothing is saved.
  const PRESENT = new URLSearchParams(location.search).has("present");
  if (PRESENT) { design.notes = false; design.phone = false; document.body.classList.add("present"); }
  let lang = store.get(LANG_STORE) || ((navigator.language || "en").toLowerCase().startsWith("es") ? "es" : "en");
  let maps = [];            // maps on the current page (so we can update or remove them)
  let homeFilter = "both";  // both | paseo | filmtrail
  const useMapbox = typeof C.mapboxToken === "string" && C.mapboxToken.trim().startsWith("pk.");
  let GL = null;            // the map library (MapLibre, or Mapbox if a token is set)

  const t = (key, vars) => {
    let s = (TEXT[lang] && TEXT[lang][key]) || TEXT.en[key] || key;
    if (vars) for (const k in vars) s = s.replace("{" + k + "}", vars[k]);
    return s;
  };

  // ---------- data ----------
  const byTrail = { paseo: [], filmtrail: [] };
  DATA.stops.forEach((s) => byTrail[s.trail] && byTrail[s.trail].push(s));
  TRAILS.forEach((k) => byTrail[k].sort((a, b) => a.order - b.order));

  // ---------- walking direction ----------
  // The Paseo can be walked from either end: from Broadway (Grand Central Market) up to
  // Bunker Hill, or from Bunker Hill (Grand Av Arts station) down to Broadway.
  // Angels Flight is the hinge in the middle. Stop numbers and "next stop" follow the
  // direction; page addresses (slugs) never change, so one QR code works both ways.
  const reversed = (k) => k === "paseo" && design.paseoStart === "bunkerhill";
  const ordered = (k) => (reversed(k) ? byTrail[k].slice().reverse() : byTrail[k]);
  const num = (s) => ordered(s.trail).indexOf(s) + 1;

  // ---------- digital passport (mock-up, Paseo stops only) ----------
  // Scanning a Paseo stop's QR code (?src=qr) stamps it. Browsing doesn't. Some stops also unlock a
  // nearby offer (config.js → passportOffers). All stamps = a free Paseo sticker. Stamps stay on this phone.
  const PASSPORT_STORE = "hud-passport-v1";
  const URLQ = new URLSearchParams(location.search);
  const PP_URL = URLQ.has("passport") ? !/^(0|off|false|no)$/i.test(URLQ.get("passport")) : null;
  if (PP_URL !== null) design.passport = PP_URL;
  let stamps = new Set(store.get(PASSPORT_STORE) || []);
  let justStamped = null;
  const saveStamps = () => store.set(PASSPORT_STORE, [...stamps]);
  if (URLQ.has("stamps")) {   // demo: start with the first N stops (in walking order) already stamped
    const n = Math.max(0, Math.min(byTrail.paseo.length, parseInt(URLQ.get("stamps"), 10) || 0));
    stamps = new Set(ordered("paseo").slice(0, n).map((x) => x.slug)); saveStamps();
  }
  const passportOn = (trail) => !!design.passport && trail === "paseo";
  const stampCount = () => byTrail.paseo.filter((x) => stamps.has(x.slug)).length;
  function legFrom(s) {
    // walking leg from s to the next stop in the current direction (or null at the end)
    if (!reversed(s.trail)) {
      if (!s.next) return null;
      return Object.assign({}, s.next, { via: s.next.via ? "up" : "" });
    }
    const list = byTrail[s.trail], p = list[list.indexOf(s) - 1];
    if (!p || !p.next) return null;
    // same path, walked the other way. Leaving Angels Flight you ride it down.
    return { minutes: p.next.minutes, metres: p.next.metres, via: s.slug === "angelsflight" ? "down" : "" };
  }
  function dirToggle() {
    const b = (v, label) => `<button class="chip" data-dir="${v}" aria-pressed="${(design.paseoStart || "broadway") === v}">${esc(label)}</button>`;
    return `<div class="filters dir" role="group" aria-label="${esc(t("startFrom"))}"><span class="dir-lbl">${esc(t("startFrom"))}</span>${b("broadway", t("fromBroadway"))}${b("bunkerhill", t("fromBunkerHill"))}</div>`;
  }
  function wireDirToggle() {
    main.querySelectorAll("[data-dir]").forEach((btn) => btn.addEventListener("click", () => {
      if (design.paseoStart === btn.dataset.dir) return;
      const y = window.scrollY, fy = $("#frame") ? $("#frame").scrollTop : 0;
      setDesign("paseoStart", btn.dataset.dir, true);  // re-draws the page
      window.scrollTo(0, y); if ($("#frame")) $("#frame").scrollTop = fy;
      track("paseo_direction", { start: btn.dataset.dir });
    }));
  }
  const trailName = (k) => (k === "paseo" ? t("paseo") : t("film"));
  const trailShort = (k) => (k === "paseo" ? t("paseoShort") : t("filmShort"));
  const trailSub = (k) => (k === "paseo" ? t("paseoSub") : t("filmSub"));
  const trailColor = (k) => design.wireframe ? (k === "paseo" ? "#6d6d6d" : "#b4b4b4") : (k === "paseo" ? design.paseoColor : design.filmColor);
  function trailTotals(k) {
    let min = 0, m = 0;
    byTrail[k].forEach((s) => { if (s.next) { min += s.next.minutes || 0; m += s.next.metres || 0; } });
    return { min: Math.round(min), m };
  }
  // Inventory place dots are colour-coded by role (the Places sheet's "role" column).
  // Colours stay clear of the trail purple and gold.
  const PLACE_ROLES = [
    { role: "Must-See · Imperdible", color: "#DE3237" },
    { role: "Discovery · Hallazgo", color: "#0E9384" },
    { role: "Pause · Pausa", color: "#4E9A2C" },
    { role: "Threshold · Entrada", color: "#2E6FD8" }
  ];
  const placeColorExpr = () => ["match", ["get", "role"], ...PLACE_ROLES.flatMap((r) => [r.role, r.color]), "#3d3a48"];
  const roleLabel = (r) => r.split(" · ")[lang === "es" ? 1 : 0] || r;
  const placeLegend = () => `<ul class="place-legend" aria-label="${esc(t("allPlaces"))}">${PLACE_ROLES.map((r) =>
    `<li><span class="dot" style="background:${r.color}"></span>${esc(roleLabel(r.role))} <span class="ct">${DATA.places.filter((p) => p.role === r.role).length}</span></li>`).join("")}</ul>`;
  const placesGeo = {
    type: "FeatureCollection",
    features: DATA.places.map((p) => ({ type: "Feature", properties: p, geometry: { type: "Point", coordinates: [p.lng, p.lat] } }))
  };
  const center = (() => {
    const xs = DATA.stops.map((s) => s.lng), ys = DATA.stops.map((s) => s.lat);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  })();

  // ---------- formatting ----------
  function fmtDist(m) {
    if (m == null) return "";
    if (design.units === "metric") return m < 1000 ? Math.round(m / 10) * 10 + " m" : (m / 1000).toFixed(1) + " km";
    const ft = m / 0.3048;
    return ft < 528 ? Math.max(10, Math.round(ft / 10) * 10) + " ft" : (ft / 5280).toFixed(1) + " mi";
  }
  const fmtMin = (x) => (x == null ? "" : Math.max(1, Math.round(x)) + " " + t("min"));

  // ---------- analytics (stub: the real site sends these to the analytics tool) ----------
  const visitorId = (() => {
    let id = store.get("hud-visitor");
    if (!id) { id = Math.random().toString(36).slice(2, 12); store.set("hud-visitor", id); }
    return id;
  })();
  function track(event, props) { console.log("[analytics]", event, Object.assign({ visitor: visitorId }, props || {})); }

  // ---------- "Open in Maps" ----------
  function isApple() {
    return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }
  function mapsUrl(lat, lng, name) {
    const app = design.mapsApp === "auto" ? (isApple() ? "apple" : "google") : design.mapsApp;
    if (app === "apple") return `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=w&q=${encodeURIComponent(name)}`;
    return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=walking`;
  }

  // =====================================================================
  //  MAPS
  // =====================================================================
  function loadMapLibrary() {
    if (!useMapbox) { GL = window.maplibregl; return Promise.resolve(); }
    // Mapbox GL JS: same library and version the DTLA Art Trail page uses
    return new Promise((resolve) => {
      const css = document.createElement("link");
      css.rel = "stylesheet"; css.href = "https://api.mapbox.com/mapbox-gl-js/v3.30.0/mapbox-gl.css";
      document.head.appendChild(css);
      const js = document.createElement("script");
      js.src = "https://api.mapbox.com/mapbox-gl-js/v3.30.0/mapbox-gl.js";
      js.onload = () => { GL = window.mapboxgl; GL.accessToken = C.mapboxToken.trim(); resolve(); };
      js.onerror = () => { console.warn("Mapbox failed to load; using the free map."); GL = window.maplibregl; resolve(); };
      document.head.appendChild(js);
    });
  }
  const isMapbox = () => GL && GL === window.mapboxgl;

  function shade() { const l = design.buildingShade; return `hsl(250, 8%, ${l}%)`; }

  function makeMap(el, opts) {
    const options = {
      container: el,
      style: isMapbox() ? "mapbox://styles/mapbox/standard" : "https://tiles.openfreemap.org/styles/positron",
      center: opts.center, zoom: opts.zoom, pitch: design.pitch, bearing: design.bearing,
      maxPitch: 80, attributionControl: isMapbox() ? true : { compact: true },
      cooperativeGestures: !!opts.cooperative
    };
    if (isMapbox()) options.config = { basemap: { lightPreset: "day", theme: "faded", showPointOfInterestLabels: false, showTransitLabels: false } };
    const map = new GL.Map(options);
    map.addControl(new GL.NavigationControl({ visualizePitch: true }), "top-right");
    map.hud = { trails: opts.trails, markers: [], kind: opts.kind };
    maps.push(map);

    map.on("style.load", () => {
      const firstSymbol = (map.getStyle().layers || []).find((l) => l.type === "symbol");
      const before = isMapbox() ? undefined : firstSymbol && firstSymbol.id;
      const slot = isMapbox() ? { slot: "middle" } : {};

      // 3D buildings (free map only; Mapbox Standard has its own)
      if (!isMapbox()) {
        map.addLayer({
          id: "hud-buildings", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building", minzoom: 13,
          paint: buildingPaint()
        }, before);
      }
      // the inventory places (small dots)
      map.addSource("hud-places", { type: "geojson", data: placesGeo });
      map.addLayer(Object.assign({
        id: "hud-places", type: "circle", source: "hud-places",
        layout: { visibility: opts.places && design.showPlaces ? "visible" : "none" },
        paint: { "circle-radius": design.placeDot, "circle-color": placeColorExpr(), "circle-opacity": 0.95, "circle-stroke-color": "#fff", "circle-stroke-width": 2 }
      }, slot), before);
      // the trail lines
      map.addSource("hud-routes", { type: "geojson", data: DATA.routes });
      map.addLayer(Object.assign({
        id: "hud-route-casing", type: "line", source: "hud-routes", filter: routeFilter(map),
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#ffffff", "line-width": design.lineWidth + 4, "line-opacity": 0.9 }
      }, slot), before);
      map.addLayer(Object.assign({
        id: "hud-route", type: "line", source: "hud-routes", filter: routeFilter(map),
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": routeColorExpr(), "line-width": design.lineWidth }
      }, slot), before);

      // click a place dot → small popup
      map.on("click", "hud-places", (e) => {
        // a click on a trail stop pin is handled by the pin's own popup (which already includes this place's info)
        const tgt = e.originalEvent && e.originalEvent.target;
        if (tgt && tgt.closest && tgt.closest(".marker")) return;
        const p = e.features[0].properties;
        new GL.Popup({ offset: 8 }).setLngLat(e.lngLat)
          .setHTML(`<span class="pop-name">${esc(p.name)}</span><span class="pop-sub">${esc(p.type)} · ${esc(p.role)}${p.listing ? "<br>" + esc(p.listing) : ""}</span>`)
          .addTo(map);
      });
      map.on("mouseenter", "hud-places", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "hud-places", () => (map.getCanvas().style.cursor = ""));
      if (opts.onReady) opts.onReady(map);
    });
    return map;
  }
  const routeFilter = (map) => ["in", ["get", "trail"], ["literal", map.hud.trails]];
  const routeColorExpr = () => ["match", ["get", "trail"], "paseo", trailColor("paseo"), trailColor("filmtrail")];
  const buildingPaint = () => ({
    "fill-extrusion-color": shade(),
    "fill-extrusion-height": ["*", ["to-number", ["get", "render_height"], 0], design.buildingHeight],
    "fill-extrusion-base": ["*", ["to-number", ["get", "render_min_height"], 0], design.buildingHeight],
    "fill-extrusion-opacity": design.buildingOpacity
  });

  // the inventory ("all places") details for a stop, shown under the trail info in its popup
  function placeInfo(id) {
    const p = DATA.places.find((x) => x.id === id);
    if (!p) return "";
    const col = (PLACE_ROLES.find((r) => r.role === p.role) || {}).color || "#3d3a48";
    return `<span class="pop-place"><span class="dot" style="background:${col}"></span>${esc(p.type)} · ${esc(roleLabel(p.role))}` +
      (p.listing ? `<br><span class="pop-sub">${esc(p.listing)}</span>` : "") + `</span>`;
  }

  function addStopMarker(map, s, opts) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `marker ${s.trail}` + (opts.here ? " here" : "") + (opts.dim ? " dim" : "");
    el.textContent = num(s);
    el.setAttribute("aria-label", `${trailShort(s.trail)} ${num(s)}: ${s.name}`);
    el.dataset.key = s.trail + "/" + s.slug;
    const m = new GL.Marker({ element: el }).setLngLat([s.lng, s.lat]).addTo(map);
    if (opts.popup) {
      const lf = legFrom(s), leg = lf ? `${fmtMin(lf.minutes)} → ${num(s) + 1}` : "";
      m.setPopup(new GL.Popup({ offset: 18 }).setHTML(
        `<span class="pop-sub">${esc(trailShort(s.trail))} · ${num(s)}</span><span class="pop-name">${esc(s.name)}</span>` +
        (s.film && s.film.title ? `<span class="pop-sub">${esc(s.film.title)} (${esc(s.film.year)})</span>` : "") +
        `<a class="pop-link" href="#/${s.trail}/${s.slug}">${esc(t("openStop"))} →</a>` +
        (leg ? `<br><span class="pop-sub">${esc(leg)}</span>` : "") +
        placeInfo(s.id)
      ));
    } else {
      el.addEventListener("click", () => (location.hash = `#/${s.trail}/${s.slug}`));
    }
    map.hud.markers.push(m);
    return m;
  }

  function clearMaps() { maps.forEach((m) => { try { m.remove(); } catch (e) {} }); maps = []; }

  // live updates from the sliders
  function updateMaps(key) {
    maps.forEach((map) => {
      if (!map.isStyleLoaded || !map.getLayer) return;
      try {
        if (key === "pitch") map.setPitch(design.pitch);
        if (key === "bearing") map.setBearing(design.bearing);
        if (key === "zoom" && map.hud.kind === "home") map.setZoom(design.zoom);
        if (key === "stopZoom" && map.hud.kind === "stop") map.setZoom(design.stopZoom);
        if (map.getLayer("hud-buildings") && /^building/.test(key)) {
          const p = buildingPaint(); for (const k in p) map.setPaintProperty("hud-buildings", k, p[k]);
        }
        if (map.getLayer("hud-route")) {
          if (key === "lineWidth") { map.setPaintProperty("hud-route", "line-width", design.lineWidth); map.setPaintProperty("hud-route-casing", "line-width", design.lineWidth + 4); }
          if (/Color$|wireframe/.test(key)) map.setPaintProperty("hud-route", "line-color", routeColorExpr());
        }
        if (map.getLayer("hud-places")) {
          if (key === "placeDot") map.setPaintProperty("hud-places", "circle-radius", design.placeDot);
          if (key === "showPlaces" && map.hud.kind === "home") map.setLayoutProperty("hud-places", "visibility", design.showPlaces ? "visible" : "none");
        }
        if (key === "split" || key === "phone" || key === "textScale") setTimeout(() => map.resize(), 60);
      } catch (e) { /* map still loading: the next change will apply */ }
    });
  }

  // =====================================================================
  //  PAGES
  // =====================================================================
  const main = $("#main");

  // ---------- icons (one line style everywhere: 2px stroke, square ends) ----------
  const ICON = {
    up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V5M5 11l7-7 7 7"/></svg>',
    down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v15M5 13l7 7 7-7"/></svg>',
    around: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/></svg>',
    access: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="4.5" r="1.8"/><path d="M12 7v7h5l2 5M12 10h5M9 9.5a6 6 0 1 0 7.5 9"/></svg>',
    tram: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20L21 6M7 17V9h8v3M9 9V6h4v3"/></svg>',
    locate: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
    chev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    ext: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16L18 6M9 6h9v9"/></svg>',
    stamp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3h4v6l4 3H6l4-3z"/><path d="M4 15h16v3H4zM7 21h10"/></svg>'
  };
  const lookLabel = (d) => t(d === "up" ? "lookUp" : d === "down" ? "lookDown" : "lookAround");
  function lookCue(s) {
    if (!s.look || !s.look.dirs || !s.look.dirs.length) return "";
    const txt = s.look[lang] || s.look.en;
    return `<div class="look" role="note">
      <div class="look-dirs">${s.look.dirs.map((d) => `<span class="look-dir">${ICON[d] || ""}${esc(lookLabel(d))}</span>`).join("")}</div>
      <p>${esc(txt)}</p></div>`;
  }

  // =====================================================================
  //  LANDING PAGE  (#/)
  // =====================================================================
  const HERO = [["paseo", "easterncolumbia"], ["paseo", "disneyhall"], ["filmtrail", "milliondollar"], ["filmtrail", "bonaventure"], ["paseo", "angelsflight"], ["filmtrail", "palace"]];
  let heroTimer = null;
  const stopBy = (k, slug) => byTrail[k].find((s) => s.slug === slug);
  const altOf = (s) => (s.photoAlt && (s.photoAlt[lang] || s.photoAlt.en)) || s.name;
  function landing() {
    document.title = t("siteName");
    const slides = HERO.map(([k, sl]) => stopBy(k, sl)).filter(Boolean);
    const tot = (k) => trailTotals(k);
    const firstOf = (k) => ordered(k)[0].slug;
    const card = (k, photoSlug, bodyKey) => {
      const s = stopBy(k, photoSlug), T = tot(k);
      return `<a class="trail-card ${k}" href="#/${k}/${firstOf(k)}">
        <div class="tc-img"><img src="photos/${esc(s.photo)}" alt="${esc(altOf(s))}" loading="lazy"></div>
        <div class="tc-body">
          <img class="tc-logo" src="logos/${k === "paseo" ? "logo-paseo-tile.svg" : "logo-filmtrail.svg"}" alt="">
          <p class="eyebrow">${esc(trailSub(k))}</p>
          <h3>${esc(trailName(k))}</h3>
          <p>${esc(t(bodyKey))}</p>
          <p class="tc-meta">${byTrail[k].length} ${esc(t("stops"))} · ${esc(t("total", { min: T.min, dist: fmtDist(T.m) }))}</p>
          <span class="tc-go">${esc(t(k === "paseo" ? "heroPaseo" : "heroFilm"))} →</span>
        </div></a>`;
    };
    // pics: stops ({k, slug}) or own photos ({src, alt:{en,es}, where:{en,es}}); several pics crossfade
    const lookCol = (d, pics) => {
      const P = pics.map((p) => {
        if (p.slug) { const s = stopBy(p.k, p.slug); return { src: "photos/" + s.photo, alt: altOf(s), where: s.name }; }
        return { src: p.src, alt: p.alt[lang] || p.alt.en, where: p.where[lang] || p.where.en };
      });
      const many = P.length > 1;
      return `<figure class="look-col${many ? " rotating" : ""}"><div class="lc-img">${P.map((p, i) => `<img src="${esc(p.src)}" alt="${esc(p.alt)}" loading="lazy"${i ? ' class="off"' : ' class="on"'}>`).join("")}</div>
        <figcaption><span class="look-dir">${ICON[d]}${esc(lookLabel(d))}</span><p>${esc(t(d === "up" ? "lookUpBody" : d === "down" ? "lookDownBody" : "lookAroundBody"))}</p>
        <span class="lc-where">${P.map((p, i) => `<span class="${i ? "off" : "on"}">${esc(p.where)}</span>`).join("")}</span>
        ${many ? `<span class="lc-dots" aria-hidden="true">${P.map((_, i) => `<i class="${i ? "" : "on"}"></i>`).join("")}</span>` : ""}</figcaption></figure>`;
    };
    const AROUND = [
      { src: "images/look-around-gcm-counter.jpg", alt: { en: "A smiling cook behind a steel counter with a plate of tacos at Grand Central Market", es: "Un cocinero sonriente tras un mostrador de acero con un plato de tacos en el Grand Central Market" }, where: { en: "Grand Central Market", es: "Grand Central Market" } },
      { src: "images/look-around-walk.jpg", alt: { en: "A group on a downtown walk listens to a DTLA Alliance guide on a plaza", es: "Un grupo en una caminata por el centro escucha a un guía de la DTLA Alliance en una plaza" }, where: { en: "Walking downtown with the DTLA Alliance", es: "Caminando por el centro con la DTLA Alliance" } },
      { src: "images/look-around-gcm-aisle.jpg", alt: { en: "Neon signs for Ghost Sando Shop, FTW Hamburgers and others over a Grand Central Market aisle", es: "Letreros de neón de Ghost Sando Shop, FTW Hamburgers y otros sobre un pasillo del Grand Central Market" }, where: { en: "Grand Central Market", es: "Grand Central Market" } },
    ];
    main.innerHTML = `
      <div class="landing">
        <section class="hero" aria-label="${esc(t("siteName"))}">
          <div class="hero-slides">${slides.map((s, i) => `<img src="photos/${esc(s.photo)}" alt="${esc(altOf(s))}" class="${i ? "" : "on"}" ${i ? 'loading="lazy"' : ""}>`).join("")}</div>
          <div class="hero-shade"></div>
          <div class="hero-copy">
            <p class="eyebrow">${esc(t("heroKicker"))}</p>
            <h1>${esc(t("heroTitle")).replace(/Downtown/i, (w) => w.slice(0, 4) + "<wbr>" + w.slice(4))}</h1>
            <p class="hero-lede">${esc(t("heroLede"))}</p>
            <div class="hero-ctas">
              <a class="btn red" href="#/map">${esc(t("heroMap"))} →</a>
              <a class="btn light" href="#/filmtrail/${firstOf("filmtrail")}">${esc(t("heroFilm"))}</a>
              <a class="btn light" href="#/paseo/${firstOf("paseo")}">${esc(t("heroPaseo"))}</a>
            </div>
          </div>
          <p class="hero-cap" id="heroCap"></p>
        </section>

        <section class="years">
          <p class="eyebrow">${esc(t("yearsKicker"))}</p>
          <div class="years-row" aria-label="1932, 1984, 2028"><span>1932</span><span>1984</span><span class="now">2028</span></div>
          <p class="years-body">${esc(t("yearsBody"))}</p>
        </section>

        <section class="band">
          <p class="eyebrow">${esc(t("trailsKicker"))}</p>
          <h2>${esc(t("trailsTitle"))}</h2>
          <div class="trail-cards">${card("filmtrail", "bradbury", "filmCardBody")}${card("paseo", "angelsflight", "paseoCardBody")}</div>
        </section>

        <section class="band dark">
          <p class="eyebrow">${esc(t("lookKicker"))}</p>
          <h2>${esc(t("lookTitle"))}</h2>
          <div class="look-cols">${lookCol("up", [{ k: "filmtrail", slug: "easterncolumbia" }])}${lookCol("down", [{ k: "paseo", slug: "lastbookstore" }])}${lookCol("around", AROUND)}</div>
        </section>

        <section class="band street">
          <div class="street-img"><img src="images/polewrap-mockup.jpg" alt="${esc(t("streetCaption"))}" loading="lazy"><p class="cap">${esc(t("streetCaption"))}</p></div>
          <div class="street-copy">
            <p class="eyebrow">${esc(t("streetKicker"))}</p>
            <h2>${esc(t("streetTitle"))}</h2>
            <p>${esc(t("streetBody"))}</p>
          </div>
        </section>

        <section class="band">
          <p class="eyebrow">${esc(t("placesKicker"))}</p>
          <h2>${esc(t("placesTitle"))}</h2>
          <p class="band-body">${esc(t("placesBody"))}</p>
          ${placeLegend()}
          <p><a class="btn red" href="#/map">${esc(t("placesCta"))} →</a></p>
        </section>

        <section class="band partner">
          <img src="logos/logo-dtla-tile.svg" alt="DTLA Alliance">
          <p>${esc(t("partnerBody"))} <a href="#/about">${esc(t("navAbout"))} →</a></p>
        </section>
      </div>`;

    // slideshow: crossfade every 5 s; the caption names the stop and credits the photo
    const imgs = [...main.querySelectorAll(".hero-slides img")], cap = $("#heroCap");
    let i = 0;
    const show = () => {
      imgs.forEach((im, j) => im.classList.toggle("on", j === i));
      const s = slides[i]; cap.innerHTML = `<a href="#/${s.trail}/${s.slug}">${esc(s.name)}</a>${s.photoCredit ? " · " + esc(s.photoCredit) : ""}`;
    };
    show();
    clearInterval(heroTimer);
    // rotating Look columns step on the same 5 s beat
    const rot = [...main.querySelectorAll(".look-col.rotating")].map((el) => ({ el, n: 0 }));
    const stepLook = () => rot.forEach((r) => {
      const sets = [r.el.querySelectorAll(".lc-img img"), r.el.querySelectorAll(".lc-where > span"), r.el.querySelectorAll(".lc-dots i")];
      r.n = (r.n + 1) % sets[0].length;
      sets.forEach((set) => set.forEach((x, j) => { x.classList.toggle("on", j === r.n); x.classList.toggle("off", j !== r.n); }));
    });
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) heroTimer = setInterval(() => { if (!document.body.contains(cap)) return clearInterval(heroTimer); i = (i + 1) % imgs.length; show(); stepLook(); }, 5000);
    track("landing_view");
  }

  // =====================================================================
  //  MAP PAGE  (#/map, and #/<trail>/<slug> = the same page with that stop folded out)
  // =====================================================================
  let openKey = null;   // "paseo/angelsflight" when a stop is open

  function mapPage() {
    document.title = t("siteName") + " · " + t("navMap");
    const blocks = TRAILS.map((k) => {
      const tot = trailTotals(k);
      const items = ordered(k).map((s) => {
        const sub = s.film && s.film.title ? `<span class="sub">${esc(s.film.title)} (${esc(s.film.year)})</span>` : "";
        const lf = legFrom(s), leg = lf ? `${fmtMin(lf.minutes)}` : "";
        const key = `${k}/${s.slug}`;
        return `<li class="stop-item" data-key="${key}">
          <a class="stop-row" href="#/${key}" data-key="${key}" aria-expanded="false" aria-controls="p-${k}-${s.slug}">
            <span class="num ${k}">${num(s)}</span><span class="name">${esc(s.name)}${passportOn(k) ? ppTick(s) : ""}${sub}</span>
            <span class="leg">${leg ? "↓ " + leg : ""}</span><span class="chev">${ICON.chev}</span></a>
          <div class="stop-panel" id="p-${k}-${s.slug}" hidden></div></li>`;
      }).join("");
      return `<section class="trail-block" data-trail="${k}">
        <div class="trail-head"><span class="bar" style="background:var(--${k === "paseo" ? "paseo" : "film"})"></span>
          <h2><img class="trail-logo" src="logos/${k === "paseo" ? "logo-paseo-tile.svg" : "logo-filmtrail.svg"}" alt="">${esc(trailName(k))}</h2>
          <p>${esc(trailSub(k))} · ${byTrail[k].length} ${t("stops")} · ${t("total", { min: tot.min, dist: fmtDist(tot.m) })}</p></div>
        ${k === "paseo" ? `${dirToggle()}<p class="note"><b>Two directions.</b> Angels Flight is the hinge between Broadway and Bunker Hill, so it's stop 11 from Broadway and stop 5 from Bunker Hill. The switch flips the numbers and "next stop". QR codes use the stop's name, not its number, so one code works both ways.</p>` : ""}
        <ol class="stop-list">${items}</ol></section>`;
    }).join("");

    main.innerHTML = `
      <div class="home" id="home">
        <div class="home-map${mapMode === "2d" ? " is-2d" : ""}"><div class="map" id="homeMap" role="region" aria-label="Map of both trails"></div>
          <div class="map2d" id="map2d" ${mapMode === "2d" ? "" : "hidden"}>
            <div class="map2d-scroll" id="map2dScroll"><img id="map2dImg" alt="" draggable="false"></div>
            <a class="map2d-full" id="map2dFull" target="_blank" rel="noopener">${esc(t("map2dFull"))} ↗</a>
          </div>
          <div class="map-tools">
            <div class="mode-toggle" role="group" aria-label="${esc(t("mapModeLabel"))}">
              <button type="button" data-mode="3d" aria-pressed="${mapMode === "3d"}">3D</button>
              <button type="button" data-mode="2d" aria-pressed="${mapMode === "2d"}">2D</button>
            </div>
            <button class="btn light showme" type="button" id="showMe">${ICON.locate}${esc(t("showMe"))}</button>
          </div></div>
        <div class="home-side" id="side">
          <h1>${esc(t("siteName"))}</h1>
          <p class="tagline">${esc(t("tagline"))}</p>
          <p class="note"><b>Map + stops.</b> Every stop folds out of this list, so nobody goes back and forth. Each stop still has its own address (<code>#/paseo/angelsflight</code>), so a QR code opens this page with that stop already open and the map on it.</p>
          <div class="filters" role="group" aria-label="Show">
            <button class="chip" data-f="both" aria-pressed="true">${esc(t("both"))}</button>
            <button class="chip" data-f="paseo" aria-pressed="false"><span class="sw" style="background:var(--paseo)"></span>${esc(t("paseoShort"))}</button>
            <button class="chip" data-f="filmtrail" aria-pressed="false"><span class="sw" style="background:var(--film)"></span>${esc(t("filmShort"))}</button>
            <button class="chip" data-places aria-pressed="${design.showPlaces}">${esc(t("allPlaces"))} (${DATA.places.length})</button>
          </div>
          ${placeLegend()}
          <div class="view-toggle" role="group" aria-label="View">
            <button class="chip" data-v="map" aria-pressed="true">${esc(t("mapView"))} + ${esc(t("listView"))}</button>
            <button class="chip" data-v="list" aria-pressed="false">${esc(t("listView"))}</button>
          </div>
          <p class="hint" id="showMeHint"></p>
          ${blocks}
        </div>
      </div>`;

    makeMap($("#homeMap"), {
      kind: "home", center, zoom: design.zoom, trails: TRAILS.slice(), places: true,
      onReady: (map) => {
        TRAILS.forEach((k) => byTrail[k].forEach((s) => addStopMarker(map, s, { popup: true })));
        applyHomeFilter();
        if (openKey) {   // a stop was opened before the map finished loading (QR code): jump straight to it
          highlightPin(openKey, true);
          const [k0, sl0] = openKey.split("/"), s0 = stopBy(k0, sl0);
          map.jumpTo({ center: [s0.lng, s0.lat], zoom: design.stopZoom - 0.4 });
        }
      }
    });

    main.querySelectorAll("[data-f]").forEach((b) => b.addEventListener("click", () => { homeFilter = b.dataset.f; applyHomeFilter(); }));
    main.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => setMapMode(b.dataset.mode)));
    // 2D map: tap to zoom in where you tapped, tap again to fit
    $("#map2dImg").addEventListener("click", (e) => {
      const box = $("#map2dScroll"), img = e.currentTarget;
      const fx = e.offsetX / img.clientWidth, fy = e.offsetY / img.clientHeight;
      const zoomed = box.classList.toggle("zoomed");
      img.src = map2dSrc(zoomed);
      if (zoomed) requestAnimationFrame(() => { box.scrollLeft = fx * img.clientWidth - box.clientWidth / 2; box.scrollTop = fy * img.clientHeight - box.clientHeight / 2; });
    });
    update2d();
    wireDirToggle();
    main.querySelector("[data-places]").addEventListener("click", () => setDesign("showPlaces", !design.showPlaces, true));
    main.querySelectorAll("[data-v]").forEach((b) => b.addEventListener("click", () => {
      $("#home").classList.toggle("list-only", b.dataset.v === "list");
      main.querySelectorAll("[data-v]").forEach((x) => x.setAttribute("aria-pressed", x === b));
      maps.forEach((m) => m.resize());
    }));
    $("#showMe").addEventListener("click", () => showMe());
    // clicking a row: toggles its fold-out (the address changes, so Back works and the link can be shared)
    main.querySelectorAll(".stop-row").forEach((a) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        location.hash = openKey === a.dataset.key ? "#/map" : "#/" + a.dataset.key;
      });
      a.addEventListener("mouseenter", () => highlightPin(a.dataset.key, true));
      a.addEventListener("mouseleave", () => { if (a.dataset.key !== openKey) highlightPin(a.dataset.key, false); });
    });
    track("home_view");
  }

  function highlightPin(key, on) {
    const pin = document.querySelector(`.marker[data-key="${key}"]`); if (pin) pin.classList.toggle("here", on);
  }

  // Fold a stop open (or close all when key is null). Called by the router, so links, QR codes and Back all work.
  function openStop(key, params, opts) {
    const prev = openKey;
    // passport: a QR scan stamps the stop (before the panel is drawn, so it shows the new stamp)
    if (key && params && params.get("src") === "qr") {
      const [tr, sl] = key.split("/");
      if (passportOn(tr) && !stamps.has(sl)) { stamps.add(sl); saveStamps(); justStamped = sl; track("passport_stamp", { stop: sl, stamps: stampCount() }); }
    }
    main.querySelectorAll(".stop-item").forEach((li) => {
      const on = li.dataset.key === key, row = li.querySelector(".stop-row"), panel = li.querySelector(".stop-panel");
      row.setAttribute("aria-expanded", on);
      li.classList.toggle("open", on);
      if (on) { panel.innerHTML = stopDetail(key, params); panel.hidden = false; wirePanel(panel, key); }
      else if (!panel.hidden) { panel.hidden = true; panel.innerHTML = ""; }
    });
    if (prev && prev !== key) highlightPin(prev, false);
    openKey = key; syncTicks();
    if (!key) { track("stop_close"); return; }
    const [trail, slug] = key.split("/");

    const s = stopBy(trail, slug);
    document.title = `${s.name} · ${trailName(trail)}`;
    // make sure the trail is visible, then point the map at the stop
    if (homeFilter !== "both" && homeFilter !== trail) { homeFilter = trail; applyHomeFilter(); }
    highlightPin(key, true);
    const map = maps.find((m) => m.hud.kind === "home");
    if (map && map.loaded()) map.flyTo({ center: [s.lng, s.lat], zoom: Math.max(map.getZoom(), design.stopZoom - 0.4), duration: opts && opts.instant ? 0 : 900 });
    // scroll the opened stop to the top of the list (side panel on desktop, the page on phones)
    const li = main.querySelector(`.stop-item[data-key="${key}"]`);
    requestAnimationFrame(() => {
      const side = $("#side");
      if (side && side.scrollHeight > side.clientHeight + 4 && getComputedStyle(side).overflowY !== "visible") { window.scrollTo(0, 0); $("#frame").scrollTop = 0; }
      if (side && side.scrollHeight > side.clientHeight + 4 && getComputedStyle(side).overflowY !== "visible") side.scrollTo({ top: side.scrollTop + li.getBoundingClientRect().top - side.getBoundingClientRect().top, behavior: opts && opts.instant ? "auto" : "smooth" });
      else {
        li.scrollIntoView({ block: "start", behavior: opts && opts.instant ? "auto" : "smooth" });
        // phones: photos above can still be loading, so settle the scroll once more
        if (opts && opts.instant) setTimeout(() => li.scrollIntoView({ block: "start" }), 350);
      }
    });
    track("stop_view", { trail, stop: slug, src: params && params.get("src") === "qr" ? "qr" : "browse" });
  }

  function stopDetail(key, params) {
    const [trail, slug] = key.split("/");
    const list = ordered(trail), i = list.findIndex((s) => s.slug === slug);
    const s = list[i], nxt = list[i + 1];
    const fromQr = params && params.get("src") === "qr";
    const photoPh = `<div class="placeholder" style="height:100%">${esc(t("photoComing"))}<small>photos/${esc(s.photo)}</small></div>`;

    let film = "";
    if (s.film) {
      const f = s.film;
      const scene = (lang === "es" && f.sceneEs) || f.scene;
      const kind = f.kind && f.kind !== "Film" ? `<span class="kind">${esc(f.kind === "TV" ? t("tv") : f.kind === "Music video" ? t("musicVideo") : f.kind)}</span>` : "";
      const stillPh = `<div class="placeholder">${esc(t("stillComing"))}<small>stills/${esc(f.still)}</small></div>`;
      film = `
        <section class="film-block" aria-label="Film">
          <div class="still">${imgWithFallback([f.still && "stills/" + f.still], stillPh, t("stillAlt", { film: `${f.title} (${f.year})` }) + (scene ? ": " + scene : ""))}</div>
          <div class="credit">${f.stillCredit ? esc(f.stillCredit) : `<span class="coming">${esc(t("creditComing"))}</span>`}</div>
          <h3 class="film-title">${esc(f.title) || `<span class="coming">—</span>`} <span class="film-year">${esc(f.year)}</span>${kind}</h3>
          <p class="scene">${scene ? esc(scene) : `<span class="coming">${esc(t("blurbComing"))}</span>`}</p>
          ${f.also.length ? `<div class="also"><h4>${esc(t("alsoFilmed"))}</h4><ul>${f.also.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
        </section>`;
    }
    const blurb = s.blurb[lang] || (lang === "es" && s.blurb.en ? s.blurb.en : "");
    let nextHtml;
    if (nxt) {
      const leg = legFrom(s) || {};
      nextHtml = `
        <section class="next-card" aria-label="${esc(t("nextStop"))}">
          <div class="lbl">${esc(t("nextStop"))}</div>
          <div class="nm"><span class="num ${trail}">${i + 2}</span>${esc(nxt.name)}</div>
          <p class="meta">${fmtMin(leg.minutes)} ${esc(t("walk"))} · ${fmtDist(leg.metres)}</p>
          ${leg.via ? `<p class="via">${ICON.tram}<span>${esc(t(leg.via === "up" ? "rideUp" : "rideDown"))}</span></p>` : ""}
          <div class="next-actions">
            <a class="btn red openMaps" href="${mapsUrl(nxt.lat, nxt.lng, nxt.name)}" target="_blank" rel="noopener">${esc(t("openInMaps"))}${ICON.ext}</a>
            <a class="btn outline" href="#/${trail}/${nxt.slug}">${esc(t("nextStopBtn"))} ↓</a>
          </div>
        </section>`;
    } else {
      const other = trail === "paseo" ? "filmtrail" : "paseo";
      nextHtml = `<section class="end-card"><strong>${esc(t("endOfTrail"))}</strong><p><a class="btn red" href="#/${other}/${ordered(other)[0].slug}">${esc(t("tryOther"))}: ${esc(trailName(other))} →</a></p></section>`;
    }
    const stepFree = s.stepFree ? `
      <section class="stepfree" aria-label="${esc(t("stepFree"))}"><span class="ico">${ICON.access}</span>
        <div><strong>${esc(t("stepFree"))}</strong><br>${esc(s.stepFree).replace("angelsflight.org", `<a href="${esc(C.angelsFlightUrl)}" target="_blank" rel="noopener">angelsflight.org</a>`)}</div>
      </section>` : "";

    return `<article class="stop" style="--accent: var(--${trail === "paseo" ? "paseo" : "film"}); --accent-ink: var(--${trail === "paseo" ? "paseo" : "film"}-ink)">
      ${fromQr ? `<div class="qr-banner">Opened from a QR code (<code>?src=qr</code>): counted as a scan, not as browsing.</div>` : ""}
      <div class="stop-head">
        <p class="here-label">${esc(t("youAreHere"))} · ${esc(t("stopOf", { n: i + 1, total: list.length }))}</p>
        <h2 class="stop-name">${esc(s.name)}</h2>
        ${trail === "paseo" && s.slug === "angelsflight" ? `<p class="hinge">${esc(t("hinge"))}</p>` : ""}
      </div>
      <div class="photo">${imgWithFallback(["photos/" + s.photo], photoPh, altOf(s))}</div>
      ${s.photoCredit ? `<p class="photo-credit">${esc(s.photoCredit)}</p>` : ""}
      ${lookCue(s)}
      ${film}
      <p class="blurb">${blurb ? esc(blurb) : `<span class="coming">${esc(t("blurbComing"))}</span>`}</p>
      ${passportBlock(s)}
      ${stepFree}
      ${nextHtml}
      <p class="close-row"><a href="#/map" class="link">${esc(t("closeStop"))} ✕</a></p>
      ${nxt ? (() => { const lg = legFrom(s) || {}; return `
      <div class="next-bar" aria-label="${esc(t("nextStop"))}">
        <span class="num ${trail}">${i + 2}</span>
        <span class="nb-txt"><span class="nb-lbl">${esc(t("nextStop"))} · ${fmtMin(lg.minutes)}</span><b>${esc(nxt.name)}</b></span>
        <a class="btn red nb-btn openMaps" href="${mapsUrl(nxt.lat, nxt.lng, nxt.name)}" target="_blank" rel="noopener" aria-label="${esc(t("openInMaps"))}: ${esc(nxt.name)}">${ICON.ext}</a>
        <a class="btn outline nb-btn" href="#/${trail}/${nxt.slug}" aria-label="${esc(t("nextStopBtn"))}: ${esc(nxt.name)}">${ICON.down}</a>
      </div>`; })() : ""}
    </article>`;
  }

  // ---------- passport parts ----------
  function ppTick(s) {
    return `<span class="pp-tick" data-slug="${s.slug}"${stamps.has(s.slug) ? "" : " hidden"} title="${esc(t("ppStampedHere"))}">${ICON.stamp}<span class="sr">${esc(t("ppStamped"))}</span></span>`;
  }
  function syncTicks() { main.querySelectorAll(".pp-tick").forEach((el) => { el.hidden = !stamps.has(el.dataset.slug); }); }
  const L = (o) => (o ? o[lang] || o.en : "");
  function passportBlock(s) {
    if (!passportOn(s.trail)) return "";
    const list = ordered("paseo"), total = list.length, have = stampCount(), here = stamps.has(s.slug), done = have === total;
    const fresh = justStamped === s.slug; justStamped = null;
    const offer = (C.passportOffers || {})[s.slug];
    const dots = list.map((x, i) => `<li class="${stamps.has(x.slug) ? "got" : ""}${x === s ? " this" : ""}" title="${esc(x.name)}"><span aria-hidden="true">${i + 1}</span><span class="sr">${esc(x.name)}: ${esc(t(stamps.has(x.slug) ? "ppStamped" : "ppNotYet"))}</span></li>`).join("");
    const reward = done
      ? `<div class="pp-reward"><img src="logos/logo-paseo-tile.svg" alt=""><div><b>${esc(t("ppDone"))}</b><p>${esc(t("ppClaim", { where: L(C.passportRewardPickup) }))}</p><code>PASEO-${esc(visitorId.slice(0, 6).toUpperCase())}</code></div></div>
         <p class="note"><b>Pickup place to be decided.</b> Set it in config.js → passportRewardPickup. The code is made from this phone's random visitor id so staff can tell claims apart.</p>`
      : `<p class="pp-goal">${esc(t("ppGoal", { n: total }))}</p>`;
    const offerHtml = !offer ? "" : here
      ? `<div class="pp-offer"><span class="pp-tag">${esc(t("ppOffer"))}</span><b>${esc(L(offer.offer))}</b><span>${esc(L(offer.partner))}</span><small>${esc(t("ppShow"))}</small></div>
         <p class="note"><b>Example offer.</b> Made up for the mock-up: no business has agreed to it. Real partners go in config.js → passportOffers.</p>`
      : `<p class="pp-hint">${ICON.stamp}${esc(t("ppOfferLocked"))}</p>`;
    return `<details class="passport${fresh ? " fresh" : ""}"${fresh || done ? " open" : ""}>
      <summary><span class="pp-ico">${ICON.stamp}</span><span class="pp-lbl">${esc(t("passport"))}</span>
        <span class="pp-count">${esc(t("ppCount", { n: have, total }))}</span>
        <span class="pp-here${here ? " got" : ""}" role="status">${here ? "✓ " + esc(t(fresh ? "ppJustStamped" : "ppStampedHere")) : esc(t("ppScanHere"))}</span>${ICON.chev}</summary>
      <div class="pp-body">
        <ol class="pp-dots" aria-label="${esc(t("ppStampsLabel"))}">${dots}</ol>
        ${reward}
        <p class="pp-more"><a class="link" href="#/passport">${esc(t("ppSeeAll"))} →</a></p>
        <p class="note"><b>Passport demo.</b> A QR scan (<code>?src=qr</code>) stamps a stop; browsing doesn't. Stamps stay on this phone.
          <button type="button" data-pp="fill">Stamp all</button> <button type="button" data-pp="clear">Clear</button></p>
      </div></details>${offerHtml}`;
  }

  function wirePanel(panel, key) {
    const [trail, slug] = key.split("/");
    panel.querySelectorAll("[data-pp]").forEach((b) => b.addEventListener("click", () => {
      stamps = b.dataset.pp === "fill" ? new Set(byTrail.paseo.map((x) => x.slug)) : new Set(); saveStamps(); syncTicks();
      panel.innerHTML = stopDetail(key); wirePanel(panel, key); const d = panel.querySelector(".passport"); if (d) d.open = true;
    }));
    panel.querySelectorAll(".openMaps").forEach((om) => om.addEventListener("click", () => track("open_in_maps", { trail, from: slug })));
  }

  // ---------- 3D / 2D map toggle ----------
  // 2D shows the illustrated tourist map (from the Illustrator files) that matches the trail filter
  let mapMode = "3d";
  const MAP2D = { both: "both", paseo: "paseo", filmtrail: "filmtrail" };
  function map2dSrc(full) {
    const k = MAP2D[homeFilter] || "both";
    return `images/maps2d/map2d-${k}${full ? "" : "-sm"}.webp`;
  }
  function update2d() {
    const img = $("#map2dImg"); if (!img) return;
    const box = $("#map2dScroll"), zoomed = box.classList.contains("zoomed");
    const src = map2dSrc(zoomed);
    if (!img.src.endsWith(src)) img.src = src;
    $("#map2dFull").href = map2dSrc(true);
    img.alt = t("map2dAlt", { trail: homeFilter === "both" ? t("both") : trailName(homeFilter) });
  }
  function setMapMode(mode) {
    mapMode = mode;
    const wrap = main.querySelector(".home-map"); if (!wrap) return;
    wrap.classList.toggle("is-2d", mode === "2d");
    $("#map2d").hidden = mode !== "2d";
    main.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === mode));
    update2d();
    if (mode === "3d") maps.forEach((m) => m.resize());
    track("map_mode", { mode });
  }

  function applyHomeFilter() {
    update2d();
    const show = homeFilter === "both" ? TRAILS.slice() : [homeFilter];
    main.querySelectorAll("[data-f]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.f === homeFilter));
    main.querySelectorAll(".trail-block").forEach((s) => (s.hidden = !show.includes(s.dataset.trail)));
    maps.forEach((map) => {
      map.hud.trails = show;
      if (map.getLayer && map.getLayer("hud-route")) { map.setFilter("hud-route", routeFilter(map)); map.setFilter("hud-route-casing", routeFilter(map)); }
      map.hud.markers.forEach((m) => { const k = m.getElement().dataset.key.split("/")[0]; m.getElement().style.display = show.includes(k) ? "" : "none"; });
    });
  }

  function imgWithFallback(srcs, placeholderHtml, alt) {
    // tries each file in turn; shows the placeholder if none exist
    const list = srcs.filter(Boolean);
    if (!list.length) return placeholderHtml;
    const id = "img" + Math.random().toString(36).slice(2, 8);
    setTimeout(() => {
      const img = document.getElementById(id); if (!img) return;
      let i = 0;
      img.onerror = () => { i++; if (i < list.length) img.src = list[i]; else img.outerHTML = placeholderHtml; };
      img.src = list[0];
    });
    return `<img id="${id}" alt="${esc(alt || "")}">`;
  }

  let youMarker = null;
  function showMe() {
    const hint = $("#showMeHint");
    if (!navigator.geolocation) { hint.textContent = "Location isn't available on this device."; return; }
    hint.textContent = "…";
    navigator.geolocation.getCurrentPosition((pos) => {
      const ll = [pos.coords.longitude, pos.coords.latitude];
      const map = maps.find((m) => m.hud.kind === "home"); if (!map) return;
      const el = document.createElement("div"); el.className = "you"; el.setAttribute("aria-label", "You");
      if (youMarker) youMarker.remove();
      youMarker = new GL.Marker({ element: el }).setLngLat(ll).addTo(map);
      map.easeTo({ center: ll });
      hint.textContent = t("showMeHint");
    }, () => { hint.textContent = "Couldn't get your location. The map works without it."; }, { enableHighAccuracy: true, timeout: 10000 });
  }

  function simplePage(titleKey, bodyKey, extra) {
    document.title = t(titleKey);
    main.innerHTML = `<div class="page"><h1>${esc(t(titleKey))}</h1>${extra || ""}<p class="coming">${esc(t(bodyKey))}</p></div>`;
  }
  // About page. Text lives in text.js (aboutWhat, aboutFilm, ...); it may hold <i> for titles.
  function aboutPage() {
    document.title = t("aboutTitle");
    const p = (k, cls) => `<p${cls ? ` class="${cls}"` : ""}>${t(k)}</p>`;
    const mail = "elias_henderson@gsd.harvard.edu";
    main.innerHTML = `<div class="page about">
      <h1>${esc(t("aboutTitle"))}</h1>
      <p class="about-lead">${t("aboutWhat")}</p>
      ${p("aboutInventory")}
      <div class="about-trails">
        <div class="about-trail film"><img src="logos/logo-filmtrail.svg" alt="">${p("aboutFilm")}<a href="#/filmtrail/${ordered("filmtrail")[0].slug}">${esc(t("startTrail"))} →</a></div>
        <div class="about-trail paseo"><img src="logos/logo-paseo-tile.svg" alt="">${p("aboutPaseo")}<a href="#/paseo/${ordered("paseo")[0].slug}">${esc(t("startTrail"))} →</a></div>
      </div>
      ${p("aboutTogether")}
      <h2>${esc(t("aboutWhoTitle"))}</h2>
      ${p("aboutWho")}
      <div class="about-partner"><img class="about-logo" src="logos/logo-dtla-tile.svg" alt="DTLA Alliance">${p("aboutDtla")}</div>
      <h2>${esc(t("aboutContactTitle"))}</h2>
      <p><a href="mailto:${mail}">${mail}</a></p>
      ${p("aboutStills", "fine")}
      <p class="note"><b>About.</b> Text from the content form. The DTLA Alliance gave permission to use its logo.</p>
    </div>`;
  }
  function notFound() {
    main.innerHTML = `<div class="page"><h1>Not found</h1><p><a href="#/">← ${esc(t("backToMap"))}</a></p></div>`;
  }

  // ---------- router ----------
  let page = null;   // "landing" | "map" | other
  // ---------- passport page ----------
  function passportPage() {
    document.title = t("ppPageTitle");
    const list = ordered("paseo"), total = list.length, have = stampCount(), done = have === total;
    const pct = Math.round((have / total) * 100);
    const offers = list.map((s, i) => ({ s, i, o: (C.passportOffers || {})[s.slug] })).filter((x) => x.o);
    const rows = list.map((s, i) => { const got = stamps.has(s.slug); return `
      <li class="${got ? "got" : ""}"><a href="#/paseo/${s.slug}">
        <span class="pp-stamp" aria-hidden="true">${got ? ICON.stamp : i + 1}</span>
        <span class="nm">${esc(s.name)}</span>
        <span class="st">${esc(t(got ? "ppStamped" : "ppNotYet"))}</span></a></li>`; }).join("");
    const offerCards = offers.map(({ s, i, o }) => { const got = stamps.has(s.slug); return `
      <li class="pp-offer-card${got ? " open" : ""}">
        <span class="pp-tag">${esc(got ? t("ppUnlocked") : t("ppOffer"))}</span>
        <b>${esc(L(o.offer))}</b><span>${esc(L(o.partner))}</span>
        <small>${got ? esc(t("ppShow")) : `<a href="#/paseo/${s.slug}">${esc(t("ppLockedAt", { stop: s.name }))}</a>`}</small>
        <span class="pp-near">${esc(t("ppAt", { n: i + 1, stop: s.name }))}</span></li>`; }).join("");
    main.innerHTML = `<div class="page pp-page">
      <img class="pp-logo" src="logos/logo-paseo-tile.svg" alt="${esc(t("paseo"))}" width="88" height="88">
      <p class="here-label">${esc(t("paseo"))}</p>
      <h1>${esc(t("ppPageTitle"))}</h1>
      <p class="pp-lead">${esc(t("ppPageLead"))}</p>
      <ol class="pp-how"><li>${esc(t("ppHow1"))}</li><li>${esc(t("ppHow2"))}</li><li>${esc(t("ppHow3", { n: total }))}</li></ol>

      <section class="pp-sec" aria-labelledby="ppProg">
        <h2 id="ppProg">${esc(t("ppProgress"))}</h2>
        <div class="pp-meter"><b>${esc(t("ppCount", { n: have, total }))}</b><span>${done ? esc(t("ppDone")) : esc(t("ppToGo", { n: total - have }))}</span></div>
        <div class="pp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${have}" aria-label="${esc(t("ppProgress"))}"><span style="width:${pct}%"></span></div>
        <ol class="pp-list">${rows}</ol>
      </section>

      <section class="pp-sec" aria-labelledby="ppRew">
        <h2 id="ppRew">${esc(t("ppSticker"))}</h2>
        <div class="pp-reward${done ? "" : " locked"}"><img src="logos/logo-paseo-tile.svg" alt="">
          <div>${done
            ? `<b>${esc(t("ppDone"))}</b><p>${esc(t("ppClaim", { where: L(C.passportRewardPickup) }))}</p><code>PASEO-${esc(visitorId.slice(0, 6).toUpperCase())}</code>`
            : `<b>${esc(t("ppToGo", { n: total - have }))}</b><p>${esc(t("ppStickerLocked", { n: total }))}</p>`}</div></div>
        <p class="note"><b>Pickup place to be decided.</b> Set it in config.js → passportRewardPickup.</p>
      </section>

      <section class="pp-sec" aria-labelledby="ppOff">
        <h2 id="ppOff">${esc(t("ppOffersTitle"))}</h2>
        <ul class="pp-offers">${offerCards}</ul>
        <p class="note"><b>Example offers.</b> Made up for the mock-up: no business has agreed to them. Real partners go in config.js → passportOffers.</p>
      </section>

      <p class="pp-actions"><a class="btn red" href="#/paseo/${list[0].slug}">${esc(t("ppStart"))} →</a></p>
      <p class="fine">${esc(t("ppPrivacy"))}</p>
      <p class="note"><b>Passport demo.</b> <button type="button" data-pp="fill">Stamp all</button> <button type="button" data-pp="clear">Clear</button></p>
    </div>`;
    main.querySelectorAll("[data-pp]").forEach((b) => b.addEventListener("click", () => {
      stamps = b.dataset.pp === "fill" ? new Set(byTrail.paseo.map((x) => x.slug)) : new Set(); saveStamps(); passportPage();
    }));
  }

  function markNav() {
    const pp = $(".nav-passport"); if (pp) pp.hidden = !design.passport;
    document.querySelectorAll(".site-nav > a").forEach((a) => {
      const on = (a.getAttribute("href") === "#/map" && page === "map") || (a.getAttribute("href") === "#/about" && page === "about") || (a.getAttribute("href") === "#/passport" && page === "passport");
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  }
  window.addEventListener("hashchange", () => setTimeout(markNav));
  function route(force) {
    const h = location.hash.replace(/^#\/?/, "");
    const [path, qs] = h.split("?");
    const parts = path.split("/").filter(Boolean);
    const params = new URLSearchParams(qs || "");
    const isStop = TRAILS.includes(parts[0]) && parts[1];
    const stopKey = isStop ? `${parts[0]}/${parts[1].toLowerCase()}` : null;
    if (isStop && !stopBy(parts[0], parts[1].toLowerCase())) { page = "x"; clearMaps(); notFound(); return; }
    // already on the map page: just fold the right stop open (no reload, map keeps its place)
    if (!force && page === "map" && (isStop || parts[0] === "map")) { openStop(stopKey, params); return; }
    clearMaps(); youMarker = null; clearInterval(heroTimer);
    if (isStop || parts[0] === "map") {
      document.body.classList.remove("on-landing"); page = "map"; const keep = openKey; openKey = null; mapPage();
      const k = stopKey || (force ? keep : null);
      if (k) openStop(k, params, { instant: true });
      if (!k) { $("#frame").scrollTop = 0; window.scrollTo(0, 0); }
      markNav(); return;
    }
    page = parts[0] || "landing"; openKey = null;
    if (!parts.length) landing();
    else if (parts[0] === "about") aboutPage();
    else if (parts[0] === "privacy") simplePage("privacyTitle", "privacyBody");
    else if (parts[0] === "passport" && design.passport) passportPage();
    else notFound();
    document.body.classList.toggle("on-landing", page === "landing"); markNav();
    $("#frame").scrollTop = 0; window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }

  // =====================================================================
  //  LANGUAGE
  // =====================================================================
  function applyLang() {
    document.documentElement.lang = lang;
    document.querySelectorAll("[data-t]").forEach((el) => (el.textContent = t(el.dataset.t)));
    document.querySelectorAll("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.lang === lang));
  }
  document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => {
    lang = b.dataset.lang; store.set(LANG_STORE, lang); applyLang(); route(true);
  }));

  // =====================================================================
  //  ADJUST PANEL (the sliders)
  //  To add a slider: add a line here AND a default value in config.js
  // =====================================================================
  // Font choices for the Adjust panel. Free Google Fonts that stand in for the fonts used in
  // Element Design.ai (Gotham, Futura, Akzidenz-Grotesk Next). "system" = the phone's own font.
  const FONTS = {
    system: { label: "Phone's own font", css: 'ui-sans-serif, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' },
    montserrat: { label: "Montserrat (like Gotham)", g: "Montserrat:wght@400;600;800;900", css: '"Montserrat", sans-serif' },
    jost: { label: "Jost (like Futura)", g: "Jost:wght@400;600;800", css: '"Jost", sans-serif' },
    inter: { label: "Inter (like Akzidenz)", g: "Inter:wght@400;600;800", css: '"Inter", sans-serif' },
    archivo: { label: "Archivo (grotesk, heavy)", g: "Archivo:wght@400;600;800;900", css: '"Archivo", sans-serif' },
    worksans: { label: "Work Sans (grotesk, friendly)", g: "Work+Sans:wght@400;600;800", css: '"Work Sans", sans-serif' },
    figtree: { label: "Figtree (geometric, soft)", g: "Figtree:wght@400;600;800", css: '"Figtree", sans-serif' }
  };
  const FONT_OPTIONS = Object.entries(FONTS).map(([v, f]) => [v, f.label]);
  function loadFont(key) {
    const f = FONTS[key]; if (!f || !f.g || document.getElementById("gf-" + key)) return;
    const l = document.createElement("link"); l.id = "gf-" + key; l.rel = "stylesheet";
    l.href = `https://fonts.googleapis.com/css2?family=${f.g}&display=swap`; document.head.appendChild(l);
  }

  const KNOBS = [
    { group: "Map" },
    { k: "pitch", label: "Map tilt", min: 0, max: 75, step: 1, unit: "°", why: "How far the map leans back. Higher shows more of the 3D buildings." },
    { k: "bearing", label: "Map rotation", min: -180, max: 180, step: 1, unit: "°", why: "Turns the map. About −38° lines up with downtown's street grid." },
    { k: "zoom", label: "Home map zoom", min: 13, max: 18, step: 0.1, why: "How close the home map starts." },
    { k: "stopZoom", label: "Stop page map zoom", min: 14, max: 19, step: 0.1 },
    { k: "buildingHeight", label: "Building height", min: 0, max: 3, step: 0.1, unit: "×", why: "1 = real height, 0 = flat. (Free 3D map only.)" },
    { k: "buildingOpacity", label: "Building see-through", min: 0, max: 1, step: 0.05, why: "Lower lets the trail show through the towers." },
    { k: "buildingShade", label: "Building lightness", min: 30, max: 98, step: 1, unit: "%" },
    { k: "lineWidth", label: "Trail line thickness", min: 1, max: 14, step: 1, unit: "px" },
    { k: "markerSize", label: "Stop pin size", min: 18, max: 48, step: 1, unit: "px", why: "Pins are buttons: 44 px is the comfortable tap size." },
    { k: "placeDot", label: "Other places dot size", min: 0, max: 10, step: 0.5, unit: "px" },
    { k: "showPlaces", type: "check", label: "Show all inventory places" },
    { group: "Look" },
    { k: "paseoColor", type: "color", label: "Paseo colour", why: "From the stencils/posters. To confirm." },
    { k: "filmColor", type: "color", label: "Film Trail colour", why: "Text on gold stays dark: white on this gold fails contrast." },
    { k: "redColor", type: "color", label: "Brand red", why: "Used for the site name." },
    { k: "textScale", label: "Text size", min: 85, max: 140, step: 1, unit: "%", why: "Check 120%+ still works: people zoom text up." },
    { k: "radius", label: "Corner roundness", min: 0, max: 28, step: 1, unit: "px" },
    { k: "fontHead", type: "select", label: "Heading font", why: "Free web stand-ins for the fonts in Element Design.ai.", options: FONT_OPTIONS },
    { k: "fontBody", type: "select", label: "Body font", options: FONT_OPTIONS },
    { k: "stillRatio", label: "Missing-still box height", min: 30, max: 80, step: 1, unit: "%", why: "% of width, for the grey box shown until a still is added. Real stills show at their own shape." },
    { k: "split", label: "Map width (desktop)", min: 35, max: 75, step: 1, unit: "%", why: "Home page on a wide screen: map vs list." },
    { group: "Preview" },
    { k: "phone", type: "check", label: "Preview as phone (390 px)" },
    { k: "wireframe", type: "check", label: "Wireframe look (greys)" },
    { k: "notes", type: "check", label: "Show yellow notes" },
    { k: "passport", type: "check", label: "Digital passport (Paseo stops)", why: "Mock-up: stamps for scanning stops, nearby offers, a sticker for all 15." },
    { k: "paseoStart", type: "select", label: "Paseo starts from", options: [["broadway", "Broadway"], ["bunkerhill", "Bunker Hill"]] },
    { k: "units", type: "select", label: "Distances", options: [["us", "Feet / miles"], ["metric", "Metres / km"]] },
    { k: "mapsApp", type: "select", label: "Open in Maps", options: [["auto", "Auto (iPhone → Apple)"], ["apple", "Apple Maps"], ["google", "Google Maps"]] }
  ];

  function buildKnobs() {
    $("#knobs").innerHTML = KNOBS.map((n) => {
      if (n.group) return `<div class="knob-group">${n.group}</div>`;
      const v = design[n.k], id = "k_" + n.k;
      if (n.type === "check") return `<div class="knob check"><label><input type="checkbox" id="${id}" data-k="${n.k}" ${v ? "checked" : ""}>${n.label}</label></div>`;
      if (n.type === "color") return `<div class="knob"><label for="${id}">${n.label} <input type="color" id="${id}" data-k="${n.k}" value="${v}"></label>${n.why ? `<p class="why">${n.why}</p>` : ""}</div>`;
      if (n.type === "select") return `<div class="knob"><label for="${id}">${n.label} <select id="${id}" data-k="${n.k}">${n.options.map(([val, lab]) => `<option value="${val}" ${val === v ? "selected" : ""}>${lab}</option>`).join("")}</select></label></div>`;
      return `<div class="knob"><label for="${id}">${n.label} <output id="${id}_o">${v}${n.unit || ""}</output></label>
        <input type="range" id="${id}" data-k="${n.k}" min="${n.min}" max="${n.max}" step="${n.step}" value="${v}">${n.why ? `<p class="why">${n.why}</p>` : ""}</div>`;
    }).join("");
    $("#knobs").querySelectorAll("[data-k]").forEach((inp) => {
      const k = inp.dataset.k, n = KNOBS.find((x) => x.k === k);
      inp.addEventListener("input", () => {
        let v = inp.type === "checkbox" ? inp.checked : inp.type === "range" ? Number(inp.value) : inp.value;
        if (inp.type === "range") $("#" + inp.id + "_o").textContent = v + (n.unit || "");
        setDesign(k, v);
      });
    });
  }

  function setDesign(k, v, syncInput) {
    design[k] = v;
    // remember only what differs from config.js, so later edits to config.js still show up
    const changed = {};
    for (const key in design) if (design[key] !== C.design[key] && !(key === "passport" && PP_URL !== null)) changed[key] = design[key];
    if (!PRESENT) store.set(STORE, changed);
    applyDesign(k);
    if (syncInput) {
      const inp = document.querySelector(`#knobs [data-k="${k}"]`);
      if (inp) { if (inp.type === "checkbox") inp.checked = v; else inp.value = v; }
      const chip = main.querySelector("[data-places]"); if (chip && k === "showPlaces") chip.setAttribute("aria-pressed", v);
    }
  }

  function applyDesign(key) {
    const r = document.documentElement.style;
    r.setProperty("--paseo", design.paseoColor);
    r.setProperty("--film", design.filmColor);
    r.setProperty("--red", design.redColor || "#DE3237");
    r.setProperty("--text-scale", design.textScale / 100);
    r.setProperty("--radius", design.radius + "px");
    r.setProperty("--split", design.split + "%");
    r.setProperty("--marker", design.markerSize + "px");
    r.setProperty("--still-ratio", design.stillRatio + "%");
    for (const k of ["fontHead", "fontBody"]) loadFont(design[k]);
    r.setProperty("--font", (FONTS[design.fontBody] || FONTS.system).css);
    r.setProperty("--font-head", (FONTS[design.fontHead] || FONTS[design.fontBody] || FONTS.system).css);
    document.body.classList.toggle("phone", !!design.phone);
    document.body.classList.toggle("wf", !!design.wireframe);
    document.body.classList.toggle("notes", !!design.notes);
    document.body.classList.toggle("places-off", !design.showPlaces);
    if (design.wireframe) { r.removeProperty("--paseo"); r.removeProperty("--film"); }
    if (key) updateMaps(key);
    if (key === "units" || key === "mapsApp" || key === "paseoStart" || key === "passport") route(true);
    if (key === "showPlaces") { const chip = main.querySelector("[data-places]"); if (chip) chip.setAttribute("aria-pressed", design.showPlaces); }
  }

  // PHONE VIEW button (bottom left): switches the phone frame on and off.
  const phoneBtn = $("#phoneBtn");
  const syncPhoneBtn = () => { phoneBtn.textContent = design.phone ? t("desktopView") : t("phoneView"); phoneBtn.setAttribute("aria-pressed", !!design.phone); };
  phoneBtn.addEventListener("click", () => { setDesign("phone", !design.phone, true); syncPhoneBtn(); window.dispatchEvent(new Event("resize")); });
  window.addEventListener("hashchange", syncPhoneBtn);
  document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => setTimeout(syncPhoneBtn)));
  syncPhoneBtn();

  $("#adjustBtn").addEventListener("click", () => {
    const p = $("#adjust"); p.hidden = !p.hidden; $("#adjustBtn").setAttribute("aria-expanded", !p.hidden);
  });
  $("#adjustClose").addEventListener("click", () => { $("#adjust").hidden = true; $("#adjustBtn").setAttribute("aria-expanded", "false"); });
  $("#copySettings").addEventListener("click", async () => {
    const lines = Object.keys(C.design).map((k) => `    ${k}: ${JSON.stringify(design[k])},`);
    const txt = "  design: {\n" + lines.join("\n").replace(/,$/, "") + "\n  }";
    const out = $("#settingsOut"); out.hidden = false; out.value = txt; out.select();
    try { await navigator.clipboard.writeText(txt); $("#copySettings").textContent = "Copied ✓"; }
    catch (e) { $("#copySettings").textContent = "Select + copy below"; }
    setTimeout(() => ($("#copySettings").textContent = "Copy settings"), 2500);
  });
  $("#resetSettings").addEventListener("click", () => {
    store.del(STORE); design = Object.assign({}, C.design); buildKnobs(); applyDesign(); route(true);
  });

  // =====================================================================
  //  START
  // =====================================================================
  $("#mapCredit").textContent = useMapbox ? "Map: © Mapbox © OpenStreetMap" : "Map: OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors";
  buildKnobs();
  applyDesign();
  applyLang();
  loadMapLibrary().then(() => {
    window.addEventListener("hashchange", () => route());
    route();
  });
})();
