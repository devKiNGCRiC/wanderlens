/**
 * PhotoSettingsSheet, the bottom sheet for one photo's camera settings.
 *
 * Purpose: check or fill in how a photo was shot. Add Spot opens it from the
 * "Settings" button under a thumbnail, already filled from the photo's EXIF
 * where the file had it (lib/photoSettings.ts). Everything is optional;
 * "Clear all" empties the form. White balance has quick chips because EXIF
 * only records auto or manual, not the actual setting.
 *
 * Closing with unsaved changes (backdrop tap, Android back) asks first.
 */
import { useEffect, useMemo, useState } from 'react';
import { Modal, View, Text, TextInput, Pressable, ScrollView, StyleSheet, KeyboardAvoidingView, Platform, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '@/constants/theme';
import { parseShutter, parseSettingNumber, EMPTY_SETTINGS, type PhotoSettings } from '@/lib/photoSettings';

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

const sameDraft = (a: Draft, b: Draft) => (Object.keys(a) as (keyof Draft)[]).every((k) => a[k].trim() === b[k].trim());

export function PhotoSettingsSheet({ visible, initial, onClose, onSave }: Props) {
  const insets = useSafeAreaInsets();
  const [d, setD] = useState<Draft>(toDraft(initial));
  const [showErrors, setShowErrors] = useState(false);
  const start = useMemo(() => toDraft(initial), [initial]);

  // Each time the sheet opens, start from the photo's current settings.
  useEffect(() => {
    if (visible) { setD(toDraft(initial)); setShowErrors(false); }
  }, [visible, initial]);

  const set = (key: keyof Draft) => (value: string) => setD((prev) => ({ ...prev, [key]: value }));

  // A field is invalid only if something was typed that can't be read.
  const isoBad = d.iso.trim() !== '' && parseSettingNumber(d.iso, 1, 409600) == null;
  const shutterBad = d.shutter.trim() !== '' && parseShutter(d.shutter) == null;
  const apertureBad = d.aperture.trim() !== '' && parseSettingNumber(d.aperture, 0.5, 64) == null;
  const focalBad = d.focal.trim() !== '' && parseSettingNumber(d.focal, 1, 2000) == null;
  const isEmpty = sameDraft(d, toDraft(null));

  function save() {
    if (isoBad || shutterBad || apertureBad || focalBad) { setShowErrors(true); return; }
    const iso = parseSettingNumber(d.iso, 1, 409600);
    onSave({
      iso: iso != null ? Math.round(iso) : null,
      shutter: parseShutter(d.shutter),
      aperture: parseSettingNumber(d.aperture, 0.5, 64),
      focalMm: parseSettingNumber(d.focal, 1, 2000),
      camera: d.camera.trim() || null,
      lens: d.lens.trim() || null,
      whiteBalance: d.wb.trim() || null,
    });
  }

  // Backdrop tap and Android back: don't silently lose typed changes.
  function requestClose() {
    if (sameDraft(d, start)) { onClose(); return; }
    Alert.alert('Discard these settings?', 'Your changes to this photo\'s settings will be lost.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onClose },
    ]);
  }

  const field = (opts: {
    label: string; key: keyof Draft; placeholder: string; bad?: boolean; error?: string;
    keyboard?: 'number-pad' | 'decimal-pad' | 'default'; maxLength: number; mono?: boolean;
  }) => {
    const invalid = showErrors && !!opts.bad;
    return (
      <View style={styles.field}>
        <Text style={styles.label}>{opts.label}</Text>
        <TextInput
          style={[styles.input, opts.mono === false && styles.inputText, invalid && styles.inputBad]}
          value={d[opts.key]}
          onChangeText={set(opts.key)}
          placeholder={opts.placeholder}
          placeholderTextColor={theme.color.muted}
          keyboardType={opts.keyboard ?? 'default'}
          autoCapitalize={opts.keyboard && opts.keyboard !== 'default' ? 'none' : 'words'}
          maxLength={opts.maxLength}
          returnKeyType="done"
          accessibilityLabel={invalid ? `${opts.label}, ${opts.error}` : opts.label}
        />
        {invalid ? <Text style={styles.error} accessibilityLiveRegion="polite">{opts.error}</Text> : null}
      </View>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={requestClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.backdrop} onPress={requestClose} accessibilityRole="button" accessibilityLabel="Close camera settings">
          <Pressable
            style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom + 16) }]}
            onPress={(e) => e.stopPropagation()}
            accessibilityViewIsModal
          >
            <View style={styles.handle} />
            <Text style={styles.heading}>Camera settings</Text>
            <Text style={styles.sub}>Filled from the photo where it had them. All optional.</Text>
            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.body}>
              <View style={styles.pair}>
                {field({ label: 'ISO', key: 'iso', placeholder: '100', bad: isoBad, error: 'ISO 1–409600', keyboard: 'number-pad', maxLength: 6 })}
                {field({ label: 'Shutter', key: 'shutter', placeholder: '1/250', bad: shutterBad, error: 'e.g. 1/250 or 2', maxLength: 12 })}
              </View>
              <View style={styles.pair}>
                {field({ label: 'Aperture (f/)', key: 'aperture', placeholder: '8', bad: apertureBad, error: 'f/0.5–64', keyboard: 'decimal-pad', maxLength: 5 })}
                {field({ label: 'Focal length (mm)', key: 'focal', placeholder: '24', bad: focalBad, error: '1–2000 mm', keyboard: 'decimal-pad', maxLength: 6 })}
              </View>
              {field({ label: 'Camera', key: 'camera', placeholder: 'e.g. Sony A7 III', maxLength: 60, mono: false })}
              {field({ label: 'Lens', key: 'lens', placeholder: 'e.g. FE 24-70mm f/2.8', maxLength: 80, mono: false })}
              <Text style={[styles.label, styles.wbLabel]}>White balance</Text>
              <View style={styles.chips}>
                {WB_PRESETS.map((wb) => {
                  const selected = d.wb.trim().toLowerCase() === wb.toLowerCase();
                  return (
                    <Pressable
                      key={wb}
                      onPress={() => set('wb')(selected ? '' : wb)}
                      style={[styles.chip, selected && styles.chipSelected]}
                      hitSlop={{ top: 4, bottom: 4 }}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`White balance ${wb}`}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{wb}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <TextInput
                style={[styles.input, styles.inputText, styles.wbInput]}
                value={d.wb}
                onChangeText={set('wb')}
                placeholder="Or type it, e.g. 5200K"
                placeholderTextColor={theme.color.muted}
                maxLength={30}
                returnKeyType="done"
                accessibilityLabel="White balance, custom value"
              />
            </ScrollView>
            <View style={styles.actions}>
              <Pressable
                onPress={() => setD(toDraft(null))}
                disabled={isEmpty}
                style={[styles.secondaryBtn, isEmpty && styles.btnDisabled]}
                accessibilityRole="button"
                accessibilityLabel="Clear all settings"
                accessibilityState={{ disabled: isEmpty }}
              >
                <Text style={styles.secondaryText}>Clear all</Text>
              </Pressable>
              <Pressable onPress={save} style={styles.primaryBtn} accessibilityRole="button">
                <Text style={styles.primaryText}>Done</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: theme.color.photoScrim, justifyContent: 'flex-end' },
  sheet: { maxHeight: '88%', backgroundColor: theme.color.surface, borderTopLeftRadius: theme.radius.lg, borderTopRightRadius: theme.radius.lg, paddingHorizontal: 20, paddingTop: 12 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: theme.radius.sm, backgroundColor: theme.color.surface2, marginBottom: 12 },
  heading: { fontFamily: theme.font.display, fontSize: theme.type.title, color: theme.color.cream },
  sub: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.small, color: theme.color.muted, marginTop: 4 },
  body: { paddingTop: 8, paddingBottom: 12 },
  pair: { flexDirection: 'row', gap: 12 },
  field: { flex: 1, marginTop: 12 },
  label: { fontFamily: theme.font.body, fontSize: theme.type.small, color: theme.color.cream, marginBottom: 8 },
  wbLabel: { marginTop: 16 },
  // Settings are data (IBM Plex Mono); camera/lens/white-balance names are text.
  input: { minHeight: 44, backgroundColor: theme.color.dusk, borderRadius: theme.radius.sm, borderWidth: 1, borderColor: theme.color.surface2, paddingHorizontal: 12, color: theme.color.cream, fontFamily: theme.font.mono, fontSize: theme.type.body },
  inputText: { fontFamily: theme.font.bodyRegular },
  inputBad: { borderColor: theme.color.ember },
  error: { fontFamily: theme.font.body, fontSize: theme.type.caption, color: theme.color.ember, marginTop: 4 },
  wbInput: { marginTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.color.surface2 },
  chipSelected: { backgroundColor: theme.color.gold, borderColor: theme.color.gold },
  chipText: { fontFamily: theme.font.bodyRegular, fontSize: theme.type.caption, color: theme.color.cream },
  chipTextSelected: { fontFamily: theme.font.body, color: theme.color.dusk },
  actions: { flexDirection: 'row', gap: 12, marginTop: 8 },
  secondaryBtn: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.color.surface2 },
  btnDisabled: { opacity: 0.5 },
  secondaryText: { fontFamily: theme.font.body, fontSize: theme.type.body, color: theme.color.cream },
  primaryBtn: { flex: 2, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.md, backgroundColor: theme.color.gold },
  primaryText: { fontFamily: theme.font.body, fontSize: theme.type.body, color: theme.color.dusk },
});
