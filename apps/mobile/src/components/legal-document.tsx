import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import type { Href } from 'expo-router';
import {
  LEGAL_DOCUMENTS,
  PENDING_REVIEW_NOTICE,
  SUPPORT_EMAIL,
  type LegalDocumentId,
} from '../../../legal-content';
import { tokens as t } from '../theme';
import { StyledPressable } from './styled-pressable';
import { Button } from './ui';

export const LEGAL_DOCUMENT_IDS = Object.keys(LEGAL_DOCUMENTS) as LegalDocumentId[];

/** The document named by a route parameter, or null when it is missing, repeated or unknown. */
export function legalDocumentId(value: string | string[] | undefined): LegalDocumentId | null {
  return LEGAL_DOCUMENT_IDS.find((id) => id === value) ?? null;
}

export const legalRoute = (id: LegalDocumentId) => `/legal/${id}` as Href;

/** The support address as selectable text, with a button that opens the mail app. */
export function SupportEmail() {
  const [failed, setFailed] = useState(false);
  const openMail = async () => {
    setFailed(false);
    try {
      await Linking.openURL(`mailto:${SUPPORT_EMAIL}`);
    } catch {
      setFailed(true);
    }
  };
  return (
    <View style={styles.block}>
      <Text selectable style={[styles.paragraph, styles.email]}>
        {SUPPORT_EMAIL}
      </Text>
      <Button label="Email DormioStay" variant="secondary" onPress={() => void openMail()} />
      {failed ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          We couldn’t open a mail app. Write to {SUPPORT_EMAIL} from any email account.
        </Text>
      ) : null}
    </View>
  );
}

/**
 * One policy or help document, in full. The text comes only from the content shared with Web. The
 * screen or modal around it shows the title.
 */
export function LegalDocumentContent({ id }: { id: LegalDocumentId }) {
  const doc = LEGAL_DOCUMENTS[id];
  return (
    <View style={styles.document}>
      <Text style={styles.paragraph}>{doc.summary}</Text>
      {doc.version ? <Text style={styles.version}>Version {doc.version}</Text> : null}
      {doc.pendingReview ? <Text style={styles.notice}>{PENDING_REVIEW_NOTICE}</Text> : null}
      {id === 'contact' ? <SupportEmail /> : null}
      {doc.sections.map((section) => (
        <View key={section.heading} style={styles.block}>
          <Text accessibilityRole="header" style={styles.heading}>
            {section.heading}
          </Text>
          {section.paragraphs?.map((paragraph) => (
            <Text key={paragraph} selectable style={styles.paragraph}>
              {paragraph}
            </Text>
          ))}
          {section.bullets?.map((bullet) => (
            <View key={bullet} style={styles.bulletRow}>
              <Text
                accessibilityElementsHidden
                importantForAccessibility="no"
                style={styles.paragraph}
              >
                •
              </Text>
              <Text selectable style={[styles.paragraph, styles.bulletText]}>
                {bullet}
              </Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** Links to the documents. The caller decides whether one opens as a screen or in a modal. */
export function LegalDocumentLinks({
  onOpen,
  exclude,
}: {
  onOpen: (id: LegalDocumentId) => void;
  exclude?: LegalDocumentId | undefined;
}) {
  return (
    <View>
      {LEGAL_DOCUMENT_IDS.filter((id) => id !== exclude).map((id) => (
        <StyledPressable
          key={id}
          accessibilityRole="link"
          accessibilityLabel={LEGAL_DOCUMENTS[id].title}
          onPress={() => onOpen(id)}
          style={styles.linkRow}
          pressedStyle={styles.pressed}
        >
          <Text style={styles.linkText}>{LEGAL_DOCUMENTS[id].title}</Text>
          <ChevronRight size={18} color={t.colors.slate} accessible={false} />
        </StyledPressable>
      ))}
    </View>
  );
}

/** A short row of the links people look for before they have an account. */
export function LegalFooterLinks({ onOpen }: { onOpen: (id: LegalDocumentId) => void }) {
  return (
    <View style={styles.footer}>
      {(['terms', 'privacy', 'verification', 'contact'] as const).map((id) => (
        <Pressable
          key={id}
          accessibilityRole="link"
          accessibilityLabel={LEGAL_DOCUMENTS[id].title}
          onPress={() => onOpen(id)}
          style={styles.footerLink}
        >
          <Text style={styles.footerText}>{LEGAL_DOCUMENTS[id].title}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// No fixed heights and no line limits: the text must grow with the system font size.
const styles = StyleSheet.create({
  document: { gap: 16 },
  block: { gap: 8 },
  heading: {
    fontFamily: t.fonts.bold,
    fontSize: 17,
    lineHeight: 24,
    color: t.colors.indigo,
  },
  paragraph: {
    fontFamily: t.fonts.body,
    fontSize: 15,
    lineHeight: 23,
    color: t.colors.charcoal,
  },
  version: { fontFamily: t.fonts.body, fontSize: 13, lineHeight: 19, color: t.colors.slate },
  notice: {
    fontFamily: t.fonts.medium,
    fontSize: 14,
    lineHeight: 21,
    color: t.colors.charcoal,
    backgroundColor: t.colors.lavender,
    borderRadius: 12,
    overflow: 'hidden',
    padding: 12,
  },
  bulletRow: { flexDirection: 'row', gap: 10 },
  bulletText: { flex: 1 },
  email: { fontFamily: t.fonts.bold },
  error: { fontFamily: t.fonts.medium, fontSize: 14, lineHeight: 20, color: t.colors.errorText },
  linkRow: {
    minHeight: t.target,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pressed: { backgroundColor: t.colors.lavender },
  linkText: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 21,
    color: t.colors.violet,
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: 16,
  },
  footerLink: { minHeight: t.target, justifyContent: 'center' },
  footerText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 19,
    color: t.colors.violet,
    textDecorationLine: 'underline',
  },
});
