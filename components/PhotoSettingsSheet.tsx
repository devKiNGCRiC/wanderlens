/**
 * PhotoSettingsSheet, the bottom sheet for one photo's camera settings.
 *
 * Purpose: check or fill in how a photo was shot. Add Spot opens it from the
 * settings button on a thumbnail, already filled from the photo's EXIF where
 * the file had it (lib/photoSettings.ts). Everything is optional; "Clear"
 * removes them all. White balance has quick chips because EXIF only records
 * auto or manual, not the actual setting.
 */
import { useEffect, useState } from 'react';
import { Modal, View, Text, TextInput, Pressable, ScrollView, StyleSheet } from 'react-native';
import { theme } from '@/constants/theme';
import { parseShutter, EMPTY_SETTINGS, type PhotoSettings } from '@/lib/photoSettings';

type Props = {
  visible: boolean;
  // The photo's current settings (null = none yet).
  initial: PhotoSettings | null;
  onClose: () => void;
  onSave: (settings: PhotoSettings) => void;
};

const WB_PRESETS = ['Auto', 'Daylight', 'Cloudy', 'Shade', 'Tungsten', 'Fluorescent'];

type Draft = { iso: string; shutter: string; aperture: string; focal: string; camera: string; lens: string; wb: string };

function toDraft(s: PhotoSettings | null): Draft {
  const v = s ?? EMPTY_SETTINGS;
  return {
    iso: v.iso != null ? String(v.iso) : '',
    shutter: v.shutter ?? '',
    aperture: v.aperture != null ? String(v.aperture) : '',
    focal: v.focalMm != null ? String(v.focalMm) : '',
    camera: v.camera ?? '',
    lens: v.lens ?? '',
    wb: v.whiteBalance ?? '',
  };
}

/** A number in [min, max] from typed text ("f/2.8" and "24mm" are fine), or null. */
function readNumber(text: string, min: number, max: number): number | null {
  const n = Number(text.trim().replace(/^f\s*\//i, '').replace(/\s*mm$/i, ''));
  return text.trim() !== '' && Number.isFinite(n) && n >= min && n <= max ? n : null;
}

export function PhotoSettingsSheet({ visible, initial, onClose, onSave }: Props) {
  const [d, setD] = useState<Draft>(toDraft(initial));
  const [showErrors, setShowErrors] = useState(false);

  // Each time the sheet opens, start from the photo's current settings.
  useEffect(() => {
    if (visible) { setD(toDraft(initial)); setShowErrors(false); }
  }, [visible, initial]);

  const set = (key: keyof Draft) => (value: string) => setD((prev) => ({ ...prev, [key]: value }));

  // A field is invalid only if something was typed that can't be read.
  const isoBad = d.iso.trim() !== '' && readNumber(d.iso, 1, 409600) == null;
  const shutterBad = d.shutter.trim() !== '' && parseShutter(d.shutter) == null;
  const apertureBad = d.aperture.trim() !== '' && readNumber(d.aperture, 0.5, 64) == null;
  const focalBad = d.focal.trim() !== '' && readNumber(d.focal, 1, 2000) == null;

  function save() {
    if (isoBad || shutterBad || apertureBad || focalBad) { setShowErrors(true); return; }
    const iso = readNumber(d.iso, 1, 409600);
    onSave({
      iso: iso != null ? Math.round(iso) : null,
      shutter: parseShutter(d.shutter),
      aperture: readNumber(d.aperture, 0.5, 64),
      focalMm: readNumber(d.focal, 1, 2000),
      camera: d.camera.trim().slice(0, 60) || null,
      lens: d.lens.trim().slice(0, 80) || null,
      whiteBalance: d.wb.trim().slice(0, 30) || null,
    });
  }

  const field = (label: string, key: keyof Draft, placeholder: string, bad: boolean, hint: string, numeric = false) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}{showErrors && bad ? <Text style={styles.error}>{`  ${hint}`}</Text> : null}</Text>
      <TextInput
        style={[styles.input, showErrors && bad && styles.inputBad]}
        value={d[key]}
        onChangeText={set(key)}
        placeholder={placeholder}
        placeholderTextColor={theme.color.muted}
        keyboardType={numeric ? 'decimal-pad' : 'default'}
        autoCapitalize={numeric ? 'none' : 'words'}
        accessibilityLabel={label}
      />
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close">
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.handle} />
          <Text style={styles.heading}>Camera settings</Text>
          <Text style={styles.sub}>Filled from the photo where it had them. All optional.</Text>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            <View style={styles.pair}>
              {field('ISO', 'iso', '100', isoBad, '1–409600', true)}
              {field('Shutter', 'shutter', '1/250', shutterBad, 'e.g. 1/250 or 2')}
            </View>
            <View style={styles.pair}>
              {field('Aperture (f/)', 'aperture', '8', apertureBad, '0.5–64', true)}
              {field('Focal length (mm)', 'focal', '24', focalBad, '1–2000', true)}
            </View>
            {field('Camera', 'camera', 'e.g. Sony A7 III', false, '')}
            {field('Lens', 'lens', 'e.g. FE 24-70mm f/2.8', false, '')}
            <Text style={styles.label}>White balance</Text>
            <View style={styles.chips}>
              {WB_PRESETS.map((wb) => {
                const selected = d.wb.toLowerCase() === wb.toLowerCase();
                return (
                  <Pressable key={wb} onPress={() => set('wb')(selected ? '' : wb)} style={[styles.chip, selected && styles.chipSelected]} accessibilityRole="button" accessibilityState={{ selected }}>
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{wb}</Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              style={[styles.input, styles.wbInput]}
              value={d.wb}
              onChangeText={set('wb')}
              placeholder="Or type it, e.g. 5200K"
              placeholderTextColor={theme.color.muted}
              accessibilityLabel="White balance"
            />
          </ScrollView>
          <View style={styles.actions}>
            <Pressable onPress={() => setD(toDraft(null))} style={styles.secondaryBtn} accessibilityRole="button">
              <Text style={styles.secondaryText}>Clear</Text>
            </Pressable>
            <Pressable onPress={save} style={styles.primaryBtn} accessibilityRole="button">
              <Text style={styles.primaryText}>Done</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: theme.color.photoScrim, justifyContent: 'flex-end' },
  sheet: { maxHeight: '88%', backgroundColor: theme.color.surface, borderTopLeftRadius: theme.radius.lg, borderTopRightRadius: theme.radius.lg, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: theme.color.surface2, marginBottom: 12 },
  heading: { fontFamily: theme.font.display, fontSize: 18, color: theme.color.cream },
  sub: { fontFamily: theme.font.bodyRegular, fontSize: 12, color: theme.color.muted, marginTop: 4 },
  body: { paddingTop: 8, paddingBottom: 12 },
  pair: { flexDirection: 'row', gap: 12 },
  field: { flex: 1, marginTop: 12 },
  label: { fontFamily: theme.font.body, fontSize: 12, color: theme.color.muted, marginBottom: 8, marginTop: 4 },
  error: { color: theme.color.ember, fontFamily: theme.font.bodyRegular },
  input: { minHeight: 44, backgroundColor: theme.color.dusk, borderRadius: theme.radius.sm, borderWidth: 1, borderColor: theme.color.surface2, paddingHorizontal: 12, color: theme.color.cream, fontFamily: theme.font.mono, fontSize: 14 },
  inputBad: { borderColor: theme.color.ember },
  wbInput: { marginTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.color.surface2 },
  chipSelected: { backgroundColor: theme.color.gold, borderColor: theme.color.gold },
  chipText: { fontFamily: theme.font.bodyRegular, fontSize: 12, color: theme.color.cream },
  chipTextSelected: { fontFamily: theme.font.body, color: theme.color.dusk },
  actions: { flexDirection: 'row', gap: 12, marginTop: 8 },
  secondaryBtn: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.surface2 },
  secondaryText: { fontFamily: theme.font.body, fontSize: 14, color: theme.color.cream },
  primaryBtn: { flex: 2, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.md, backgroundColor: theme.color.gold },
  primaryText: { fontFamily: theme.font.body, fontSize: 14, color: theme.color.dusk },
});
