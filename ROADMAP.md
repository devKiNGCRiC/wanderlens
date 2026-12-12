# Roadmap

Status as of the MCA capstone build. Source of truth for "has this already been
considered" before proposing or building a feature — check here first.

## Recently built

- **Multi-photo spots** — 1–10 photos per spot with a chosen cover; the map shows the cover, the Feed and Spot Detail show a swipeable carousel, Captures grids show a photo-count badge (`20260939000000_spot_photos.sql`).
- **Liked by** — tap a like count to see who liked a spot (`get_spot_likers`).
- **Feed sorting** — For you / Recent / Nearby / Most liked / Most discussed with a time window (`explore_spots`, `20260940000000_explore_and_likers.sql`).
- **Deleted accounts in chat** — shown as "Deleted account", read-only.
- **Security hardening** — spot photo URLs validated server-side, `is_blocked` limited to the caller (`20260941000000_security_hardening.sql`).
- **RLS baseline** — the pre-migration policies are now tracked, and recipients can no longer forge connections (`20260943000000_rls_baseline.sql`).
- **Place names and addresses** — the poster names a spot's place; Add Spot and Spot Detail show locality, state, country, PIN and exact coordinates (`20260944000000_spot_place_details.sql`).
- **Feed performance** — quiet background refresh, memoized post cards, nearby strips refreshed at most every 2 minutes.
- **Camera settings** — per-photo ISO, shutter, aperture, focal length, camera, lens and white balance, prefilled from EXIF (`lib/photoSettings.ts`), plus a per-spot "Gear & tips" note (`20260949000000_photo_settings.sql`).
- **Edit Post** — Add Spot doubles as the editor (`?editId=`); see the Deferred table below for what it covers.
- **Unit tests** — `jest-expo` with 41 tests over the pure logic in `lib/` (`npm test`); no component tests yet.
- **Signed-in-only reads** — profiles, spots, likes and comments are no longer readable without an account; signup uses `is_username_available` (`20260945000000_signed_in_only_reads.sql`).

## Next up

Chat and the notification bell (both listed as "Next up" previously) are now
fully built: 1:1 and group messaging with every media type (photo/collage/
grid, video, voice notes, documents, location, spot-share), replies,
reactions, search, block/report, group management, and an in-app notification
bell covering both connection events and social events (likes, comments,
replies, comment likes, spot-shared-in-chat, message requests). A full RLS
audit has also been done across the chat/notification tables and the legacy
tables predating migration tracking (see `supabase/migrations/` from
`20260903000000` through `20260926000000` for the phase history and the fixes
that audit produced). Nothing is currently queued here — see "Deferred for
later" below for what's deliberately not built, or propose something new.

## Planned after project submission

- **Trip history (travel journal).** Today a profile holds one trip, shown on profiles as Going to / Currently in / Was in (`lib/tripStatus.ts`). Next: a `trips` table so every trip is kept, listed as Upcoming / Now / Past, each past trip showing the spots the user posted during it (matched by dates and places). Connect keeps matching on upcoming and current trips. Stays a *log* of where you went and what you shot — no day-by-day itinerary planning, which would drift toward Mindtrip's positioning (see CLAUDE.md, "The Photo-Trail Generator is the itinerary generator").
- **Sign in with Google**, with a "choose your username" step in onboarding (Google gives no username). Free on Supabase and covers practically every Play Store user. Email OTP after that if wanted; phone/SMS OTP last — every SMS costs money, Indian SMS needs DLT registration, and SMS-pumping fraud needs guarding.
- **AI on/off switch and the free rule-based trail/caption versions**, then premium AI via Play Billing (RevenueCat) with server-side entitlement checks.

## Deferred for later / post-submission

Consciously scoped out, not overlooked. Each has a real reason — read it before
re-proposing the feature as new:

| Feature | Why it's deferred |
|---|---|
| Voice/video calling | Needs WebRTC infra (LiveKit, Stream Video, Agora) — a different order of engineering problem from the rest of the app |
| Real push notifications | Needs `expo-notifications` + a server-side trigger (Supabase Edge Function) |
| PDF export of saved trails | Needs `expo-print`; waiting on the save feature itself being solid first |
| ~~Edit Post~~ | Done — owners edit text, place name, photos and cover, photo style, and can nudge the pin up to 2 km; saved in one transaction (`save_spot_edit`, `20260947000000_edit_spot.sql`); Spot Detail shows "· edited" |
| Public/private account toggle | Not a flag — every read policy on `spots`/`profiles`/eventually `messages` would need connection-status-aware RLS |
| Stories + highlights | Comparable in scope to everything built so far combined |
| OTP-based signup | Real hardening, needs custom email templates + deep-link handling |
| ~~Forgot-password flow~~ | Done — see "The actual checklist" §5 below |
| ~~Live golden-hour countdown~~ | Done — `hooks/useGoldenHour.ts` + `lib/sunTimes.ts` (sunrise-sunset.org) drive a live countdown in the Feed hero |
| Map pin rendering rewrite | Current `ViewAnnotation` approach has a known async-image snapshot-timing quirk. Mitigated today by pre-fetching images before render — works, not fully robust. A `ShapeSource` + `SymbolLayer` rewrite is the complete fix |
| Activity tracker feed | Considered, dropped — low value for a capstone demo |

## Resolved simplifications

`lib/ai.ts` used to call Groq and Gemini directly from the client with
`EXPO_PUBLIC_*` keys — extractable from a compiled build. This is now fixed:
both calls go through Supabase Edge Functions (`generate-trail`,
`generate-caption`) that hold the real keys server-side, verify the caller's
JWT, and rate-limit per user. See `.claude/rules/security.md` and
`supabase/migrations/20260927000000_ai_usage_quota.sql`. Still required
before a public release regardless: **rotate both keys** — they shipped in
every build made before this fix, and moving them server-side doesn't
un-leak keys already in artifacts that exist.

## Tooling: graphify (decided, revisit later)

Considered and declined for now. Graphify builds a knowledge graph of the
codebase so Claude queries structure instead of re-reading files each
session — a token-efficiency tool, not a feature-building one. It doesn't make
hard features (chat/Realtime, WebRTC calling, push notifications) easier; those
are hard because of the underlying engineering, not because Claude forgets the
file layout. At ~2,800 lines the CLAUDE.md + `.claude/rules/` structure already
covers that job. Revisit only if the codebase grows substantially (several
times its current size) and Claude visibly struggles to hold the structure in
a session — not simply because a feature is large.

## The actual checklist for "real-world deployable," not graphify

This is the plan's real intent — going from capstone to a public app on the
Play Store / App Store. In rough priority order:

1. ~~Move the Groq/Gemini keys server-side~~ — done, see "Resolved
   simplifications" above. Still owed: rotating both keys, since prior builds
   already shipped them.
2. ~~Full RLS audit~~ — done across chat/notifications and the legacy
   pre-migration-tracking tables. Re-run informally whenever a new table or
   RPC is added, rather than as a standing checklist item.
3. **Real push notifications** — `expo-notifications` + a server-side trigger.
   Deliberately deferred (see CLAUDE.md) — do not re-propose without the user
   asking; the "real-world deployable" framing here doesn't override that.
4. ~~Error monitoring in production~~ — done. `@sentry/react-native` is wired
   in (`app/_layout.tsx`, `metro.config.js`, the `@sentry/react-native/expo`
   plugin in `app.config.js`), disabled in `__DEV__` so local development
   doesn't spam the project. Requires `EXPO_PUBLIC_SENTRY_DSN` in `.env` and
   `SENTRY_AUTH_TOKEN` as an EAS secret (source-map upload only, never
   client-side) — both are the user's own Sentry account credentials.
5. **Store compliance** — privacy policy and data-safety declarations still
   needed (both require the user's own factual input, not something to draft
   speculatively). ~~Account deletion~~ — done:
   `supabase/functions/delete-account`, wired up from the profile tab's
   hamburger menu (`app/(tabs)/profile.tsx`). Anonymizes `profiles` in place
   (spots/messages stay attributed to "Deleted user," per the product
   decision that crowdsourced spots have value beyond their contributor) and
   soft-deletes the `auth.users` row via `auth.admin.deleteUser(id, true)` —
   the first service-role-key usage in this project, security-reviewed
   before shipping. ~~Forgot-password flow~~ — done too (see "Deferred for
   later" below, which now reflects this): `app/(auth)/forgot-password.tsx`
   + `app/reset-password.tsx`, using a recovery-mode flag in
   `context/AuthProvider.tsx` kept independent of normal session state so a
   recovery sign-in can't get silently routed straight into the app before
   the user sets a new password. Resets use an emailed code, not a link.
6. Everything else in "Deferred for later" above, roughly in the order that
   matches user value once the above is solid.

## A lesson worth not re-learning

Changing an RPC function's return columns requires `drop function` before
`create or replace` — Postgres refuses an in-place return-type change. Came up
three times during this project.
