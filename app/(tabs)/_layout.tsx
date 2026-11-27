/**
 * Layout for the (tabs) route group: the bottom tab bar of the main app.
 *
 * Purpose: defines the five tabs a signed-in, onboarded user moves between:
 * Feed (index), Map, Connect, Chat and Profile. It is only reachable inside
 * guard 2 of app/_layout.tsx (session present and profile onboarded).
 *
 * How it works:
 * - expo-router's <Tabs> maps each <Tabs.Screen name> to a file in this
 *   folder (index.tsx, map.tsx, connect.tsx, chat.tsx, profile.tsx).
 * - The bar itself is components/TabBar.tsx ("the horizon"): a gold sun
 *   glides to the active tab, icons fill and pop when active, badges scale
 *   in, and every press gives a light haptic. Each tabBarIcon below picks
 *   the outline or filled glyph from `focused`.
 * - `animation: 'shift'` gives a short sideways pan between tab screens
 *   instead of a hard cut (React Navigation 7 bottom-tabs option).
 * - The Chat tab shows an unread badge from ChatProvider's `unreadCount`.
 * - The whole tab navigator is wrapped in TourProvider, which runs the
 *   first-run spotlight tour over these tabs (context/TourProvider.tsx).
 *
 * Why: TabBar's height comes from TAB_BAR_BASE_HEIGHT in constants/layout.ts
 * and it splits the full width into equal slots, which is exactly what the
 * tour assumes, so the tour's tab-bar highlights line up with the real bar.
 */
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { TabBar } from '@/components/TabBar';
import { useChat } from '@/context/ChatProvider';
import { TourProvider } from '@/context/TourProvider';

/**
 * Tab navigator for the main app. Headers are hidden because each tab screen
 * draws its own header inside <ScreenBackground>.
 */
export default function TabLayout() {
  // Unread message count for the Chat tab badge, kept up to date by ChatProvider.
  const { unreadCount } = useChat();

  return (
    <TourProvider>
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        animation: 'shift',
      }}>
      {/* Tab order here is the left-to-right order in the tab bar. Each icon
          is outlined when idle and filled when its tab is active. */}
      <Tabs.Screen
        name="index"
        options={{
          title: 'Feed',
          tabBarIcon: ({ focused, color, size }) => <Ionicons name={focused ? 'images' : 'images-outline'} size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          title: 'Map',
          tabBarIcon: ({ focused, color, size }) => <Ionicons name={focused ? 'map' : 'map-outline'} size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="connect"
        options={{
          title: 'Connect',
          tabBarIcon: ({ focused, color, size }) => <Ionicons name={focused ? 'people' : 'people-outline'} size={size} color={color} />,
        }}
      />
      {/* Chat: the badge is hidden (undefined) when there is nothing unread. */}
      <Tabs.Screen
        name="chat"
        options={{
          title: 'Chat',
          tabBarIcon: ({ focused, color, size }) => <Ionicons name={focused ? 'chatbubbles' : 'chatbubbles-outline'} size={size} color={color} />,
          tabBarBadge: unreadCount > 0 ? unreadCount : undefined,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ focused, color, size }) => <Ionicons name={focused ? 'person-circle' : 'person-circle-outline'} size={size} color={color} />,
        }}
      />
    </Tabs>
    </TourProvider>
  );
}