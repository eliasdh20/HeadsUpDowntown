/*  config.js: the settings you are most likely to change.
    ------------------------------------------------------------------
    HOW TO USE
    1. Open index.html, click "Adjust" (bottom right) and move the sliders
       until it looks right.
    2. Click "Copy settings" in that panel.
    3. Paste over the  design: { ... }  block below and save this file.
       Your settings are now the default for everyone.
    ------------------------------------------------------------------ */

window.HUD_CONFIG = {

  // MAP SOURCE
  // Leave empty to use the free 3D map (OpenFreeMap, no account needed).
  // Paste a Mapbox "public token" (starts with pk.) to use the Mapbox
  // "Standard" 3D map, the same one the DTLA Art Trail page uses.
  // Get one free at account.mapbox.com. See docs/LICENSING.md.
  mapboxToken: "",

  // Link used in the Angels Flight step-free note
  angelsFlightUrl: "https://www.angelsflight.org/",

  // DESIGN KNOBS (the sliders in the "Adjust" panel)
  design: {
    units: "us",          // "us" = feet and miles, "metric" = metres and kilometres
    mapsApp: "auto",      // "Open in Maps": "auto" = Apple Maps on iPhone/iPad, Google Maps otherwise
    paseoStart: "broadway", // Paseo direction people see first: "broadway" or "bunkerhill" (they can switch)
    phone: false,        // preview the site inside a phone-sized frame
    pitch: 55,            // map tilt in degrees (0 = flat, 75 = very tilted)
    bearing: -28,         // map rotation in degrees (downtown's grid is about -38)
    zoom: 14.6,           // home map zoom (13 = far, 18 = very close)
    stopZoom: 15.8,       // stop-page map zoom
    buildingHeight: 1,    // 3D building height (1 = real height)
    buildingOpacity: 0.85,
    buildingShade: 88,    // building lightness % (lower = darker)
    lineWidth: 6,         // trail line thickness in pixels
    markerSize: 30,       // numbered stop pin size in pixels
    placeDot: 6,          // size of the other places' dots (colour-coded by role)
    paseoColor: "#583795", // brand purple
    filmColor: "#C1912F",  // brand gold
    redColor: "#DE3237",   // brand red (site name)
    textScale: 100,       // % text size
    radius: 0,            // corner roundness in pixels (0 = square, Art Deco; DTLA photos are square)
    fontHead: "archivo",  // heading font: system, montserrat, jost, inter, archivo, worksans, figtree
    fontBody: "inter",    // body font: same choices
    stillRatio: 56,       // film still height as % of its width (56 = widescreen)
    split: 58,            // desktop: % of width given to the map
    showPlaces: true,     // show all 110 inventory places on the home map
    wireframe: false,     // grey "sketch" look instead of colours
    notes: true,          // show the yellow explanation notes
    passport: false       // DIGITAL PASSPORT mock-up on the Paseo stops (true = on). For a demo you can also
                          // add ?passport (on) or ?passport=0 (off) to the address; see START HERE.md
  },

  // DIGITAL PASSPORT OFFERS (mock-up)
  // Scanning the QR code at one of these Paseo stops stamps the passport AND unlocks a nearby offer.
  // These are made-up EXAMPLES to show the idea: no business has agreed to them. The DTLA Alliance
  // would replace them with real partners. Key = the stop's slug (its address, e.g. #/paseo/springarcade).
  passportOffers: {
    grandcentralmarket: { partner: { en: "A coffee counter inside the market", es: "Un puesto de café dentro del mercado" },
                          offer:   { en: "$1 off any coffee", es: "$1 de descuento en cualquier café" } },
    springarcade:       { partner: { en: "A bakery in the arcade", es: "Una panadería en la galería" },
                          offer:   { en: "Free pastry with a drink", es: "Pan dulce gratis con una bebida" } },
    easterncolumbia:    { partner: { en: "A taco shop on Broadway", es: "Una taquería en Broadway" },
                          offer:   { en: "Free agua fresca with any order", es: "Agua fresca gratis con cualquier pedido" } },
    biltmore:           { partner: { en: "A florist on Pershing Square", es: "Una florería en Pershing Square" },
                          offer:   { en: "10% off a bouquet", es: "10% de descuento en un ramo" } },
    thebroad:           { partner: { en: "A café on Grand Avenue", es: "Un café en Grand Avenue" },
                          offer:   { en: "10% off your order", es: "10% de descuento en tu pedido" } }
  },

  // Sticker reward for stamping every Paseo stop. Where people pick it up is still to be decided.
  passportRewardPickup: { en: "a DTLA Alliance pickup point", es: "un punto de entrega de DTLA Alliance" }
};
