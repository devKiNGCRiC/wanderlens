/**
 * Design tokens: the single source for every color, font, and corner radius in the app.
 *
 * **Purpose**: components and screens read `theme.color.*`, `theme.font.*` and
 * `theme.radius.*` instead of writing hex values or font names inline
 * (a rule in .claude/rules/ui-ux.md), so the whole look can be tuned from here.
 *
 * **Design intent**: the "golden hour / blue hour" identity. A deep indigo dark
 * base (dusk, surface) with warm accents (gold, ember) and a dusk-purple. The app
 * is dark-mode only on purpose, so there is no light palette here.
 *
 * **Gotcha**: the font values are the names registered by `useFonts` in
 * app/_layout.tsx. A new weight must be loaded there too, or text silently falls
 * back to the system font.
 */
export const theme = {
  color: {
    // Core palette. dusk is the screen background; surface/surface2 are raised
    // layers (cards, sheets); gold and ember are the warm accents; cream is primary
    // text and muted is secondary text.
    dusk: '#14171F',
    surface: '#1D2230',
    surface2: '#262C3D',
    gold: '#E8A64C',
    ember: '#D9622E',
    duskPurple: '#4B3F72',
    cream: '#F6F1E7',
    muted: '#9AA0B4',
    // Subtle gold-tinted surface highlight — e.g. an unread row background.
    goldTint: 'rgba(232,166,76,0.06)',
    // Deliberately darker than surface2 — the near-black "hardware" casing
    // behind voice-note and document bubbles, distinct from general UI chrome.
    mediaCasing: '#20242F',
    // A warm muted tone for text on the cream polaroid card — `muted` is a
    // cool blue-gray tuned for dark backgrounds and reads wrong on cream.
    polaroidMuted: '#8a7f6e',
    // A stronger gold tint than goldTint (0.06) — for a badge that needs to
    // read clearly, e.g. an "Admin" pill, not a barely-there highlight.
    goldBadgeTint: 'rgba(232,166,76,0.15)',
    // A warm sepia wash over a photo — the "vintage" photo style's color
    // grade, distinct from goldBadgeTint's flat UI-chrome tint.
    vintageTint: 'rgba(168,110,54,0.32)',
    // Photo-style color washes — same technique as vintageTint, one per
    // additional style added to PhotoStyleFrame.
    goldenHourWash: 'rgba(232,166,76,0.30)',
    blueHourWash: 'rgba(75,63,114,0.42)',
    noirWash: 'rgba(20,23,31,0.58)',
    // A light lavender — `duskPurple` is a background/gradient tone, too
    // dark to read as foreground text on a dark screen. This is the "blue
    // hour" half of the app's dual identity where legible text is needed
    // (e.g. the feed hero's live golden/blue-hour label).
    blueHourLight: '#B7A9E0',
    // Translucent dusk behind small chrome laid over a photo (the carousel's
    // "2/7" counter, the Captures stack badge) so it reads on bright skies.
    photoScrim: 'rgba(20,23,31,0.72)',
    // Inactive carousel page dot — cream, dimmed, so the gold active dot leads.
    dotInactive: 'rgba(246,241,231,0.6)',
    // "Yes, this works" signals, e.g. an available username. A soft sage
    // rather than a bright green, so it sits with the warm palette; ember
    // stays the "no" colour.
    success: '#8FC79A',

    // Sunset gradient stops: the Feed hero and the profile/group banner
    // fallback. Ember-orange at the top fading through mauve into indigo.
    sunsetEmber: '#C9683E',
    sunsetMauve: '#7A4A5E',
    sunsetIndigo: '#2E2745',
    // ScreenBackground's sky gradient: a purple-black top and a near-black bottom.
    skyTop: '#1B1530',
    skyBottom: '#0F1119',
    // Translucent dusk behind small controls laid over a photo or banner
    // (back buttons, the bell). Lighter than photoScrim, which sits behind text.
    scrim: 'rgba(20,23,31,0.55)',
    scrimLight: 'rgba(20,23,31,0.4)',
    // The camera's info card: nearly opaque so its text reads over the live preview.
    scrimHeavy: 'rgba(20,23,31,0.94)',
    // Dim layer behind bottom sheets and centered modals.
    backdrop: 'rgba(0,0,0,0.6)',
    // Near-black layer behind the full-screen photo and video viewers.
    backdropDeep: 'rgba(0,0,0,0.94)',
    // Frosted circle behind an icon button on dark chrome or the viewers.
    glass: 'rgba(255,255,255,0.08)',
    glassStrong: 'rgba(255,255,255,0.15)',
    white: '#FFFFFF',
    whiteDim: 'rgba(255,255,255,0.5)',
    shadow: '#000000',
    // Primary text at 80%: the hero tagline over the sunset gradient.
    creamDim: 'rgba(246,241,231,0.8)',
    // Lavender tint behind "places you love" chips (the blue-hour pair of goldBadgeTint).
    blueHourTint: 'rgba(75,63,114,0.25)',
    // A thin gold outline, e.g. around the camera's info card.
    goldLine: 'rgba(232,166,76,0.35)',
    // Dusk text and rules on a gold bubble (a reply quote inside my own message).
    inkOnGold: 'rgba(20,23,31,0.7)',
    inkOnGoldFaint: 'rgba(20,23,31,0.35)',
    // Film-strip black for the video "reel" bubble's sprocket rows.
    reelBlack: '#050506',
  },
  // Gradient color arrays, kept here so screens don't repeat the stops.
  gradient: {
    sunsetHero: ['#C9683E', '#7A4A5E', '#2E2745', 'transparent'] as const,
    sunsetBanner: ['#C9683E', '#4B3F72', '#14171F'] as const,
    sunsetBannerFade: ['#C9683E', '#4B3F72', 'transparent'] as const,
    sky: ['#1B1530', '#14171F', '#0F1119'] as const,
  },
  // Type scale. Every fontSize in the app is one of these eight steps;
  // 11 is the floor, because smaller text is unreadable on a phone.
  // display/jumbo are for hero moments, h1 for screen titles, h2 for section
  // titles in sheets, title for card titles, body for primary UI text,
  // small for secondary text, caption and micro for metadata.
  type: {
    micro: 11,
    caption: 12,
    small: 13,
    body: 15,
    title: 17,
    h2: 20,
    h1: 26,
    display: 30,
    jumbo: 34,
  },
  // Spacing on a 4-point grid: space[1] = 4, space[4] = 16, space[6] = 24.
  space: [0, 4, 8, 12, 16, 20, 24, 28, 32, 40, 48] as const,
  // Minimum touch target, per the accessibility rule in .claude/rules/ui-ux.md.
  touch: 44,
  font: {
    // Fraunces: display serif for titles and hero moments only.
    display: 'Fraunces_500Medium',
    displayItalic: 'Fraunces_500Medium_Italic',
    // Manrope: all UI text, labels, and buttons.
    body: 'Manrope_500Medium',
    bodyRegular: 'Manrope_400Regular',
    // IBM Plex Mono: data-like metadata such as coordinates, timestamps, and tags.
    mono: 'IBMPlexMono_400Regular',
  },
  // Corner radii. xs for photo corners inside a polaroid frame, sm for inputs
  // and small tags, tile for thumbnails, md for cards and buttons, lg for
  // sheets and multi-line inputs, pill for chips and circles (RN clamps it to
  // half the view's size, so a square view becomes a circle).
  radius: { xs: 2, sm: 4, tile: 8, md: 14, lg: 22, pill: 999 },
};