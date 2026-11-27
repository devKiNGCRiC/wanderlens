/**
 * CaptureButton, the one way to add a spot, identical on Feed and Map.
 *
 * Purpose: adding a spot used to start from a camera button on Feed (camera
 * only) and a "+" on Map (form only). Now both tabs show this same ember
 * button in the same corner, and it asks how you want to start:
 * - "Take a geo-tagged photo" → the spot camera (location, altitude and
 *   weather captured with the shot).
 * - "Choose from your photos" → Add Spot with the library already open.
 *
 * Forwarding the ref lets the first-run tour spotlight it.
 */
import { forwardRef, useState } from 'react';
import { type StyleProp, type View, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { IconButton } from '@/components/IconButton';
import { ActionSheet } from '@/components/ActionSheet';

type Props = { style?: StyleProp<ViewStyle> };

export const CaptureButton = forwardRef<View, Props>(function CaptureButton({ style }, ref) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        ref={ref}
        collapsable={false}
        icon="camera"
        variant="fab"
        iconSize={23}
        haptic="tap"
        onPress={() => setOpen(true)}
        accessibilityLabel="Add a spot"
        accessibilityHint="Take a geo-tagged photo or choose one from your library"
        style={style}
      />
      <ActionSheet
        visible={open}
        onClose={() => setOpen(false)}
        title="Add a spot"
        options={[
          { key: 'camera', label: 'Take a geo-tagged photo', icon: 'camera-outline', onPress: () => router.push({ pathname: '/spot-camera', params: { standalone: '1' } }) },
          { key: 'library', label: 'Choose from your photos', icon: 'images-outline', onPress: () => router.push({ pathname: '/add-spot', params: { pick: '1' } }) },
        ]}
      />
    </>
  );
});
