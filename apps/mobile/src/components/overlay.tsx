import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  Keyboard,
  KeyboardAvoidingView,
  Modal as NativeModal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { tokens as t } from '../theme';
import { Button, styles } from './ui';
type Props = {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  returnFocus?: RefObject<View | null>;
  /** Actions pinned below the scrollable content, above the Close button. */
  footer?: ReactNode;
  /** Label of the always-present close button; defaults to `Close <title>`. */
  closeLabel?: string;
};
export function Modal({
  visible,
  title,
  onClose,
  children,
  returnFocus,
  footer,
  closeLabel,
  sheet = false,
}: Props & { sheet?: boolean }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const heading = useRef<Text>(null);
  const previous = useRef(false);
  useEffect(() => {
    if (previous.current && !visible && returnFocus?.current) {
      const handle = findNodeHandle(returnFocus.current);
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    }
    previous.current = visible;
  }, [visible, returnFocus]);
  function close() {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    else onClose();
  }
  return (
    <NativeModal
      visible={visible}
      transparent
      animationType={reduced ? 'none' : 'fade'}
      onRequestClose={close}
      onShow={() => {
        const handle = findNodeHandle(heading.current);
        if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{
          flex: 1,
          backgroundColor: t.colors.overlay,
          justifyContent: sheet ? 'flex-end' : 'center',
          paddingTop: insets.top,
          paddingBottom: sheet ? 0 : insets.bottom,
        }}
      >
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={{
            maxHeight: '90%',
            marginHorizontal: sheet ? 0 : 16,
            borderRadius: t.radius.modal,
            padding: t.spacing.xl,
            paddingBottom: Math.max(insets.bottom, t.spacing.xl),
            backgroundColor: t.colors.surface,
            gap: t.spacing.lg,
          }}
        >
          <Text ref={heading} accessibilityRole="header" style={styles.heading}>
            {title}
          </Text>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 16 }}>
            {children}
          </ScrollView>
          {footer}
          <Button label={closeLabel ?? `Close ${title}`} variant="secondary" onPress={onClose} />
        </View>
      </KeyboardAvoidingView>
    </NativeModal>
  );
}
export function BottomSheet(props: Props) {
  return <Modal {...props} sheet />;
}

/**
 * Full-screen dark viewer (T-27M photo lightbox) on the same native modal mechanics: Android
 * Back and the screen-reader escape gesture close it, focus moves to its heading when shown and
 * returns to the opening control when closed, and reduced motion removes the fade.
 */
export function Lightbox({
  visible,
  title,
  onClose,
  children,
  returnFocus,
  closeLabel,
}: Omit<Props, 'footer'>) {
  // Static style (not a style function): the function form rendered without its background.
  const [closePressed, setClosePressed] = useState(false);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const heading = useRef<Text>(null);
  const previous = useRef(false);
  useEffect(() => {
    if (previous.current && !visible && returnFocus?.current) {
      const handle = findNodeHandle(returnFocus.current);
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    }
    previous.current = visible;
  }, [visible, returnFocus]);
  return (
    <NativeModal
      visible={visible}
      transparent={false}
      animationType={reduced ? 'none' : 'fade'}
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'landscape']}
      onShow={() => {
        const handle = findNodeHandle(heading.current);
        if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
      }}
    >
      <View
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
        style={{
          flex: 1,
          backgroundColor: t.colors.charcoal,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: t.spacing.md,
            paddingHorizontal: t.spacing.lg,
            minHeight: t.target + t.spacing.sm,
          }}
        >
          <Text
            ref={heading}
            accessibilityRole="header"
            style={{
              flex: 1,
              fontFamily: t.fonts.bold,
              fontSize: 16,
              lineHeight: 22,
              color: t.colors.surface,
            }}
          >
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={closeLabel ?? `Close ${title}`}
            onPress={onClose}
            hitSlop={8}
            onPressIn={() => setClosePressed(true)}
            onPressOut={() => setClosePressed(false)}
            style={{
              width: t.target,
              height: t.target,
              borderRadius: t.radius.full,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: closePressed ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.16)',
            }}
          >
            <X size={22} color={t.colors.surface} accessible={false} />
          </Pressable>
        </View>
        <View style={{ flex: 1 }}>{children}</View>
      </View>
    </NativeModal>
  );
}
