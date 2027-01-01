import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AccessibilityInfo,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRevealFocusedField } from '../hooks/use-reveal-focused-field';
import { tokens as t } from '../theme';
import { StyledPressable } from './styled-pressable';

/** Where the editor opens: at its start, or at the Housing preferences card. */
export type ProfileEditorTarget = 'top' | 'housing';

const HousingLayout = createContext<(event: LayoutChangeEvent) => void>(() => undefined);

/** Holds the Housing preferences card. Place it directly in the editor: its `y` is the offset. */
export function HousingAnchor({
  style,
  children,
}: {
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  return (
    <View testID="housing-preferences-card" style={style} onLayout={useContext(HousingLayout)}>
      {children}
    </View>
  );
}

/** The full-screen frame of the Tenant profile form. It asks before unsaved changes are lost. */
export function ProfileEditorModal({
  target,
  dirty,
  saving,
  error,
  onClose,
  children,
}: {
  /** Null while the editor is closed. */
  target: ProfileEditorTarget | null;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  /** Closes the editor and drops whatever was not saved. */
  onClose: () => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight, fontScale } = useWindowDimensions();
  // The iOS sheet starts below the top of the screen, but KeyboardAvoidingView measures inside the
  // sheet (as in SheetFrame).
  const [sheetHeight, setSheetHeight] = useState<number | null>(null);
  const isIos = Platform.OS === 'ios';
  const sheetTop = isIos && sheetHeight !== null ? Math.max(0, windowHeight - sheetHeight) : 0;
  const scroll = useRef<ScrollView>(null);
  const { scrollProps, contentProps } = useRevealFocusedField(scroll);

  // The card can be laid out more than once while the window opens. Follow it until the first touch.
  const followHousing = useRef(false);
  useEffect(() => {
    followHousing.current = target === 'housing';
  }, [target]);
  const handleHousingLayout = useCallback((event: LayoutChangeEvent) => {
    if (!followHousing.current) return;
    scroll.current?.scrollTo({
      y: Math.max(0, event.nativeEvent.layout.y - t.spacing.md),
      animated: false,
    });
  }, []);

  useEffect(() => {
    if (!error) return;
    followHousing.current = false;
    scroll.current?.scrollTo({ y: 0, animated: true });
    // Android reads the live region itself; iOS has none.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  const requestClose = () => {
    if (saving) return;
    if (!dirty) {
      onClose();
      return;
    }
    Alert.alert('Discard unsaved changes?', 'Your changes have not been saved yet.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: onClose },
    ]);
  };

  const largeText = fontScale > 1.3;
  const unsaved = dirty ? (
    <View style={styles.unsavedPill}>
      <View style={styles.unsavedDot} />
      <Text style={styles.unsavedText}>Unsaved</Text>
    </View>
  ) : null;

  return (
    <Modal
      visible={target !== null}
      animationType="slide"
      presentationStyle="pageSheet"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={requestClose}
      accessibilityViewIsModal
    >
      <View
        testID="profile-editor-modal"
        // The iOS sheet is already below the status bar.
        style={[styles.root, { paddingTop: isIos ? 0 : insets.top, paddingBottom: insets.bottom }]}
        onLayout={(event) => setSheetHeight(event.nativeEvent.layout.height)}
      >
        <KeyboardAvoidingView
          style={styles.flex}
          // Android too: an edge-to-edge window does not shrink for the keyboard.
          behavior="padding"
          keyboardVerticalOffset={sheetTop}
        >
          <View key={fontScale} style={styles.header}>
            <View style={[styles.side, largeText && styles.sideNarrow]}>
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="Close profile editor"
                accessibilityState={{ disabled: saving }}
                disabled={saving}
                onPress={requestClose}
                style={[styles.closeTarget, saving && styles.dimmed]}
                pressedStyle={styles.dimmed}
              >
                <View style={styles.closeCircle}>
                  <X size={20} color={t.colors.navy} accessible={false} />
                </View>
              </StyledPressable>
            </View>
            <View style={styles.titleColumn}>
              <Text accessibilityRole="header" style={styles.title}>
                Student Profile & Preferences
              </Text>
              {largeText ? unsaved : null}
            </View>
            <View style={[styles.side, styles.sideEnd, largeText && styles.sideNarrow]}>
              {largeText ? null : unsaved}
            </View>
          </View>

          <ScrollView
            {...scrollProps}
            ref={scroll}
            testID="profile-editor-scroll"
            style={styles.canvas}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <View
              {...contentProps}
              style={styles.content}
              onTouchStart={() => {
                followHousing.current = false;
              }}
            >
              <HousingLayout value={handleHousingLayout}>{children}</HousingLayout>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const CANVAS_BG = '#f5f4fa';

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: t.colors.surface },
  flex: { flex: 1 },
  header: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: t.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.cardOutline,
  },
  // Equal sides keep the title centred, and leave room for the pill so the title never reflows.
  side: { width: 82, alignItems: 'flex-start', justifyContent: 'center' },
  sideEnd: { alignItems: 'flex-end' },
  sideNarrow: { width: t.target },
  closeTarget: {
    minWidth: t.target,
    minHeight: t.target,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  closeCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dimmed: { opacity: 0.5 },
  titleColumn: { flex: 1, minWidth: 0, alignItems: 'center', gap: 4 },
  title: {
    fontFamily: t.fonts.bold,
    fontSize: 15.5,
    lineHeight: 20,
    color: t.colors.navy,
    textAlign: 'center',
  },
  unsavedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.warningBg,
  },
  unsavedDot: {
    width: 6,
    height: 6,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.amber,
  },
  unsavedText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    lineHeight: 15,
    color: t.colors.warningText,
  },
  canvas: { flex: 1, backgroundColor: CANVAS_BG },
  content: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 14,
  },
});
