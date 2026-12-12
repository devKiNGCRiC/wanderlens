/**
 * Route: /onboarding, the one-time profile setup, in four short steps.
 *
 * Purpose: after signup, a user has a `profiles` row (created by the
 * `handle_new_user` trigger) but `onboarded` is false. app/_layout.tsx shows
 * only this screen in that state (the `session && !isOnboarded`
 * `<Stack.Protected>` guard). The answers collected here (user type, genres,
 * places, travel style, home city, optional next trip) power discovery and
 * matching elsewhere, e.g. the Connect tab.
 *
 * The four steps:
 *  1. You: traveler / photographer / both, and travel style.
 *  2. What you shoot: genres (required) and places you love (optional).
 *  3. Home & next trip: home city (required), country and trip (optional).
 *  4. Your people: the payoff. A few people who share your genres, each with
 *     a reason and a Connect button, so the first thing the app does is
 *     introduce you to someone (the thesis: community is the product).
 *
 * How it works:
 * - Answers live in local state. Each step checks only its own required
 *   answers before moving on, and flags what's missing in place.
 * - Leaving step 3 saves everything in a single `profiles` update with
 *   `onboarded: true`, then loads matches for step 4 from `discover_people`.
 * - The profile in AuthProvider is only refreshed when the user taps "Start
 *   exploring" on step 4. That refresh flips the guard in _layout and moves
 *   the user into the tabs; until then this screen stays up, so step 4 can
 *   be shown. (If the app is closed on step 4, the save already happened and
 *   the next launch opens the tabs.)
 * - Steps slide in from the right (Reanimated layout animation).
 */
import { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import Animated, { FadeInRight, FadeOutLeft, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { KeyboardAwareScrollView } from '@codler/react-native-keyboard-aware-scroll-view';
import { supabase } from '@/lib/supabase';
import { toDateOnly } from '@/lib/dateOnly';
import { theme } from '@/constants/theme';
import { useAuth } from '@/context/AuthProvider';
import { useToast } from '@/context/ToastProvider';
import { ScreenBackground } from '@/components/ScreenBackground';
import { CountryPicker } from '@/components/CountryPicker';
import { DateField } from '@/components/DateField';
import { PlaceAutocomplete } from '@/components/PlaceAutocomplete';
import { FieldLabel } from '@/components/FieldLabel';
import { Chip } from '@/components/Chip';
import { Button } from '@/components/Button';
import { Avatar } from '@/components/Avatar';
import { stillNeeded } from '@/lib/validation';
import { friendlyError } from '@/lib/friendlyError';
import { excludeDeletedProfiles } from '@/lib/profiles';
import { formatUserType } from '@/lib/formatUserType';
import { matchReasons, type MatchProfile } from '@/lib/matchReasons';

// Chip option lists. "CORE" lists show by default; "MORE" lists are revealed
// by the "More +" chip so the first view isn't overwhelming. Users can also
// type their own genre / place type.
const CORE_GENRES = ['Street', 'Landscape', 'Portrait', 'Astro', 'Wildlife', 'Architecture', 'Travel'];
const MORE_GENRES = ['Macro', 'Aerial', 'Long Exposure', 'Black & White', 'Night', 'Urban', 'Nature', 'Minimalist', 'Documentary', 'Abstract'];
const TRAVEL_STYLES = ['Backpacker', 'Luxury', 'Solo', 'Family', 'Weekend Trips'];
const CORE_PLACES = ['Mountains', 'Beaches', 'City', 'Hills'];
const MORE_PLACES = ['Desert', 'Forest', 'Islands', 'Countryside', 'Historical Sites', 'Wildlife Safari'];
// `value` is what gets stored in profiles.user_type; `label` is what the user sees.
const USER_TYPES = [
  { value: 'traveler', label: 'Traveler' },
  { value: 'photographer', label: 'Photographer' },
  { value: 'both', label: 'Both' },
];

const STEPS = [
  { eyebrow: 'STEP 1 OF 4', title: 'First, who are you?', subtitle: 'So the right people can find you.' },
  { eyebrow: 'STEP 2 OF 4', title: 'What do you shoot?', subtitle: "Pick a few. We'll match you with people who share them." },
  { eyebrow: 'STEP 3 OF 4', title: 'Home, and where next', subtitle: 'Add a trip to meet people heading the same way. You can skip it.' },
  { eyebrow: 'STEP 4 OF 4', title: 'Your people', subtitle: 'A few travelers and photographers you might want to meet.' },
];

/** A suggested person on the payoff step (a discover_people row). */
type Suggestion = MatchProfile & {
  id: string; username: string | null; full_name: string | null; avatar_url: string | null; user_type: string | null;
};

export default function Onboarding() {
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { session, refreshProfile } = useAuth();
  const [step, setStep] = useState(0);
  // Form state, one piece per question. Multi-select answers (genres, places,
  // trip destinations) are arrays; single-select ones are string | null.
  const [userType, setUserType] = useState<string | null>(null);
  const [genres, setGenres] = useState<string[]>([]);
  // Set when Continue finds something missing on the current step; flags those fields.
  const [showMissing, setShowMissing] = useState(false);
  const [showMoreGenres, setShowMoreGenres] = useState(false);
  const [customGenre, setCustomGenre] = useState('');
  const [placeInterests, setPlaceInterests] = useState<string[]>([]);
  const [showMorePlaces, setShowMorePlaces] = useState(false);
  const [customPlace, setCustomPlace] = useState('');
  const [travelStyle, setTravelStyle] = useState<string | null>(null);
  const [homeCity, setHomeCity] = useState('');
  const [country, setCountry] = useState('');
  const [countryPickerVisible, setCountryPickerVisible] = useState(false);
  const [tripDestinations, setTripDestinations] = useState<string[]>([]);
  const [tripStartDate, setTripStartDate] = useState<Date | null>(null);
  const [tripEndDate, setTripEndDate] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  // Step 4: suggested people, which ones the user has sent a request to, and
  // the "Start exploring" spinner.
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [requested, setRequested] = useState<Set<string>>(new Set());
  const [finishing, setFinishing] = useState(false);

  function toggleGenre(g: string) { setGenres((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g])); }
  function togglePlace(p: string) { setPlaceInterests((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p])); }
  function addCustomGenre() {
    const v = customGenre.trim();
    if (v && !genres.includes(v)) { setGenres((prev) => [...prev, v]); setCustomGenre(''); }
  }
  function addCustomPlace() {
    const v = customPlace.trim();
    if (v && !placeInterests.includes(v)) { setPlaceInterests((prev) => [...prev, v]); setCustomPlace(''); }
  }

  // Required answers per step (steps 1–3); step 4 has none.
  const requirementsByStep = [
    [
      { ok: !!userType, name: 'whether you’re a traveler, photographer or both' },
      { ok: !!travelStyle, name: 'a travel style' },
    ],
    [{ ok: genres.length > 0, name: 'at least one photography interest' }],
    [{ ok: !!homeCity.trim(), name: 'your home city' }],
  ];

  // The answers so far, shaped like a profile, for the "why you match" reasons on step 4.
  const meSoFar: MatchProfile = {
    photography_genres: genres,
    place_interests: placeInterests,
    home_city: homeCity,
    trip_destinations: tripDestinations.map((d) => d.trim().toLowerCase()),
    trip_start_date: tripStartDate ? toDateOnly(tripStartDate) : null,
    trip_end_date: tripEndDate ? toDateOnly(tripEndDate) : null,
  };

  async function next() {
    const message = stillNeeded(requirementsByStep[step] ?? []);
    if (message) {
      setShowMissing(true);
      toast.error(message);
      return;
    }
    setShowMissing(false);
    if (step < 2) { setStep(step + 1); return; }
    if (step === 2) await saveAndShowPeople();
  }

  /**
   * Validates the trip dates, writes every answer to the user's `profiles`
   * row with `onboarded: true`, then loads up to three people who share the
   * user's first genre for the payoff step. The AuthProvider profile is not
   * refreshed yet (see the header).
   */
  async function saveAndShowPeople() {
    if (tripStartDate && tripEndDate && tripEndDate < tripStartDate) {
      toast.error('Your return date is before the start date.');
      return;
    }
    setSaving(true);
    // Empty optional answers are stored as null rather than '' or []. Trip
    // dates are 'YYYY-MM-DD' from the local calendar day (lib/dateOnly.ts).
    const { error } = await supabase
      .from('profiles')
      .update({
        user_type: userType, photography_genres: genres, place_interests: placeInterests,
        travel_style: travelStyle, home_city: homeCity.trim(), country: country || null, onboarded: true,
        trip_destinations: tripDestinations.length > 0 ? tripDestinations : null,
        trip_start_date: tripStartDate ? toDateOnly(tripStartDate) : null,
        trip_end_date: tripEndDate ? toDateOnly(tripEndDate) : null,
      })
      .eq('id', session!.user.id);
    if (error) {
      setSaving(false);
      toast.error(friendlyError(error, "Couldn't save your profile. Try again."));
      return;
    }
    // Matches for the payoff step: people who share the first genre, then
    // everyone if that's empty. A failure just shows the "you're early" state.
    let people: Suggestion[] = [];
    const first = await supabase.rpc('discover_people', { search_genre: genres[0] ?? null });
    if (!first.error && first.data?.length) people = first.data as Suggestion[];
    else {
      const any = await supabase.rpc('discover_people', { search_genre: null });
      if (!any.error && any.data) people = any.data as Suggestion[];
    }
    people = (await excludeDeletedProfiles(people.filter((p) => p.id !== session!.user.id)))
      .map((p) => ({ p, n: matchReasons(meSoFar, p, 3).length }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 3)
      .map(({ p }) => p);
    setSuggestions(people);
    setSaving(false);
    setStep(3);
  }

  async function connect(person: Suggestion) {
    if (!session || requested.has(person.id)) return;
    setRequested((prev) => new Set(prev).add(person.id));
    const { error } = await supabase.from('connections').insert({ requester_id: session.user.id, recipient_id: person.id });
    if (error) {
      setRequested((prev) => { const n = new Set(prev); n.delete(person.id); return n; });
      toast.error(friendlyError(error, "Couldn't send the request. Try again."));
    }
  }

  /** Refreshes the profile; `onboarded` is now true, so the guard moves into the tabs. */
  async function finish() {
    setFinishing(true);
    await refreshProfile();
    setFinishing(false);
  }

  const meta = STEPS[step];
  // The bar fills from the left: a full-width fill scaled horizontally.
  const fraction = (step + 1) / STEPS.length;
  const progress = useAnimatedStyle(() => ({ transform: [{ scaleX: withTiming(fraction, { duration: 320 }) }] }), [fraction]);

  return (
    <ScreenBackground>
      <View style={[styles.header, { paddingTop: insets.top + theme.space[4] }]}>
        <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: STEPS.length, now: step + 1 }}>
          <Animated.View style={[styles.progressFill, progress]} />
        </View>
        <Text style={styles.eyebrow}>{meta.eyebrow}</Text>
        <Text style={styles.title} accessibilityRole="header">{meta.title}</Text>
        <Text style={styles.subtitle}>{meta.subtitle}</Text>
      </View>

      <KeyboardAwareScrollView contentContainerStyle={styles.body} enableOnAndroid extraScrollHeight={28} keyboardShouldPersistTaps="handled">
        <Animated.View key={step} entering={FadeInRight.duration(260)} exiting={FadeOutLeft.duration(160)}>
          {step === 0 && (
            <>
              <FieldLabel text="I am a..." missing={showMissing && !userType} style={styles.label} />
              <View style={styles.row}>
                {USER_TYPES.map((t) => <Chip key={t.value} label={t.label} selected={userType === t.value} onPress={() => setUserType(t.value)} />)}
              </View>
              <FieldLabel text="How do you travel?" missing={showMissing && !travelStyle} style={styles.label} />
              <View style={styles.row}>
                {TRAVEL_STYLES.map((s) => <Chip key={s} label={s} selected={travelStyle === s} onPress={() => setTravelStyle(s)} />)}
              </View>
            </>
          )}

          {step === 1 && (
            <>
              <FieldLabel text="Photography interests" missing={showMissing && genres.length === 0} style={styles.label} />
              <View style={styles.row}>
                {[...CORE_GENRES, ...(showMoreGenres ? MORE_GENRES : [])].map((g) => <Chip key={g} label={g} selected={genres.includes(g)} onPress={() => toggleGenre(g)} />)}
                {!showMoreGenres && <Chip label="More" icon="add" selected={false} onPress={() => setShowMoreGenres(true)} accessibilityLabel="Show more genres" />}
                {/* Custom genres the user typed in, always shown as selected; tapping one removes it. */}
                {genres.filter((g) => ![...CORE_GENRES, ...MORE_GENRES].includes(g)).map((g) => <Chip key={g} label={g} selected onPress={() => toggleGenre(g)} />)}
              </View>
              <View style={styles.customRow}>
                <TextInput style={[styles.input, styles.flex]} placeholder="Add your own genre" placeholderTextColor={theme.color.muted} value={customGenre} onChangeText={setCustomGenre} maxLength={40} onSubmitEditing={addCustomGenre} returnKeyType="done" />
                <Button label="Add" variant="ghost" size="sm" onPress={addCustomGenre} disabled={!customGenre.trim()} />
              </View>

              <Text style={styles.label}>Places you love <Text style={styles.optional}>(optional)</Text></Text>
              <View style={styles.row}>
                {[...CORE_PLACES, ...(showMorePlaces ? MORE_PLACES : [])].map((p) => <Chip key={p} label={p} selected={placeInterests.includes(p)} onPress={() => togglePlace(p)} />)}
                {!showMorePlaces && <Chip label="More" icon="add" selected={false} onPress={() => setShowMorePlaces(true)} accessibilityLabel="Show more places" />}
                {placeInterests.filter((p) => ![...CORE_PLACES, ...MORE_PLACES].includes(p)).map((p) => <Chip key={p} label={p} selected onPress={() => togglePlace(p)} />)}
              </View>
              <View style={styles.customRow}>
                <TextInput style={[styles.input, styles.flex]} placeholder="Add your own place type" placeholderTextColor={theme.color.muted} value={customPlace} onChangeText={setCustomPlace} maxLength={40} onSubmitEditing={addCustomPlace} returnKeyType="done" />
                <Button label="Add" variant="ghost" size="sm" onPress={addCustomPlace} disabled={!customPlace.trim()} />
              </View>
            </>
          )}

          {step === 2 && (
            <>
              <FieldLabel text="Home city" missing={showMissing && !homeCity.trim()} style={styles.label} />
              <TextInput style={styles.input} placeholder="e.g. Guwahati" placeholderTextColor={theme.color.muted} value={homeCity} onChangeText={setHomeCity} maxLength={120} autoCapitalize="words" />

              <Text style={styles.label}>Country <Text style={styles.optional}>(optional)</Text></Text>
              <Pressable style={styles.input} onPress={() => setCountryPickerVisible(true)} accessibilityRole="button" accessibilityLabel={country ? `Country, ${country}. Change` : 'Choose your country'}>
                <Text style={country ? styles.inputText : styles.placeholder}>{country || 'Select your country'}</Text>
              </Pressable>

              <Text style={styles.label}>Your next trip <Text style={styles.optional}>(optional)</Text></Text>
              <PlaceAutocomplete value={tripDestinations} onChange={setTripDestinations} />
              <View style={[styles.row, styles.dates]}>
                <View style={styles.flex}><DateField label="Start date" value={tripStartDate} onChange={setTripStartDate} minimumDate={new Date()} /></View>
                <View style={styles.flex}><DateField label="Return date" value={tripEndDate} onChange={setTripEndDate} minimumDate={tripStartDate ?? new Date()} /></View>
              </View>
            </>
          )}

          {step === 3 && (
            suggestions && suggestions.length > 0 ? (
              <View style={styles.people}>
                {suggestions.map((p) => {
                  const name = p.username || p.full_name || 'traveler';
                  const reason = matchReasons(meSoFar, p, 1)[0];
                  const sent = requested.has(p.id);
                  return (
                    <View key={p.id} style={styles.personCard}>
                      <Avatar uri={p.avatar_url} label={name} size={44} ring />
                      <View style={styles.flex}>
                        <Text style={styles.personName} numberOfLines={1}>{name}</Text>
                        <Text style={styles.personMeta} numberOfLines={1}>
                          {reason?.text ?? [formatUserType(p.user_type), p.photography_genres?.[0]].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                      <Button
                        label={sent ? 'Sent' : 'Connect'}
                        icon={sent ? 'checkmark' : undefined}
                        variant={sent ? 'ghost' : 'primary'}
                        size="sm"
                        haptic={sent ? false : 'success'}
                        disabled={sent}
                        onPress={() => connect(p)}
                        accessibilityLabel={sent ? `Request sent to ${name}` : `Connect with ${name}`}
                      />
                    </View>
                  );
                })}
                <Text style={styles.peopleNote}>Connections are mutual: they&apos;ll see your request and can accept it.</Text>
              </View>
            ) : (
              <View style={styles.early}>
                <Ionicons name="sparkles-outline" size={28} color={theme.color.gold} />
                <Text style={styles.earlyText}>
                  You&apos;re one of the first here. Pin a spot you love and photographers who share your genres will find you.
                </Text>
              </View>
            )
          )}
        </Animated.View>
      </KeyboardAwareScrollView>

      {/* Footer: Back + Continue on steps 1–3, a single Start button on step 4. */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + theme.space[4] }]}>
        {step === 3 ? (
          <Button label="Start exploring" icon="arrow-forward" style={styles.flex} loading={finishing} haptic="success" onPress={finish} />
        ) : (
          <>
            {step > 0 && <Button label="Back" variant="ghost" style={styles.back} haptic={false} onPress={() => { setShowMissing(false); setStep(step - 1); }} />}
            <Button label={step === 2 ? 'Save and continue' : 'Continue'} style={styles.flex} loading={saving} onPress={next} />
          </>
        )}
      </View>

      <CountryPicker visible={countryPickerVisible} onClose={() => setCountryPickerVisible(false)} onSelect={setCountry} />
    </ScreenBackground>
  );
}

// Styles use colour, font, radius and spacing tokens from constants/theme.ts.
const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Header: progress, step label, title
  header: { paddingHorizontal: theme.space[6] },
  progressTrack: { height: 4, borderRadius: theme.radius.pill, backgroundColor: theme.color.surface2, overflow: 'hidden', marginBottom: theme.space[5] },
  progressFill: { width: '100%', height: '100%', borderRadius: theme.radius.pill, backgroundColor: theme.color.gold, transformOrigin: 'left center' },
  eyebrow: { fontFamily: theme.font.mono, fontSize: theme.type.micro, letterSpacing: 1.5, color: theme.color.gold },
  title: { fontFamily: theme.font.display, fontSize: theme.type.h1, color: theme.color.cream, marginTop: theme.space[2] },
  subtitle: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, lineHeight: 19, color: theme.color.muted, marginTop: theme.space[2] },
  body: { paddingHorizontal: theme.space[6], paddingBottom: theme.space[8] },
  label: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.muted, marginTop: theme.space[6], marginBottom: theme.space[3] },
  optional: { fontFamily: theme.font.bodyRegular, color: theme.color.muted },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space[2] },
  customRow: { flexDirection: 'row', alignItems: 'center', gap: theme.space[2], marginTop: theme.space[3] },
  dates: { marginTop: theme.space[3] },
  input: { backgroundColor: theme.color.surface, borderRadius: theme.radius.sm, padding: 14, color: theme.color.cream, fontFamily: theme.font.bodyRegular, fontSize: theme.type.body, borderWidth: 1, borderColor: theme.color.surface2 },
  inputText: { color: theme.color.cream, fontFamily: theme.font.bodyRegular, fontSize: theme.type.body },
  placeholder: { color: theme.color.muted, fontFamily: theme.font.bodyRegular, fontSize: theme.type.body },
  // Step 4
  people: { marginTop: theme.space[6], gap: theme.space[3] },
  personCard: {
    flexDirection: 'row', alignItems: 'center', gap: theme.space[3], padding: theme.space[3],
    borderRadius: theme.radius.md, backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.surface2,
  },
  personName: { fontFamily: theme.font.body, fontSize: theme.type.body, color: theme.color.cream },
  personMeta: { fontFamily: theme.font.body, fontSize: theme.type.caption, color: theme.color.gold, marginTop: 2 },
  peopleNote: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.muted, textAlign: 'center', marginTop: theme.space[2] },
  early: { alignItems: 'center', marginTop: theme.space[10], paddingHorizontal: theme.space[4], gap: theme.space[4] },
  earlyText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.body, lineHeight: 22, color: theme.color.cream, textAlign: 'center' },
  // Footer
  footer: { flexDirection: 'row', gap: theme.space[3], paddingHorizontal: theme.space[6], paddingTop: theme.space[3], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.color.surface2, backgroundColor: theme.color.dusk },
  back: { minWidth: 96 },
});
