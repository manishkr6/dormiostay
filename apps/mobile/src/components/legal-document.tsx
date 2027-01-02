import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  BadgeCheck,
  ChevronRight,
  FileText,
  HelpCircle,
  Info,
  Mail,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from 'lucide-react-native';
import type { Href } from 'expo-router';
import {
  LEGAL_DOCUMENTS,
  PENDING_REVIEW_NOTICE,
  SUPPORT_EMAIL,
  type LegalDocumentId,
} from '../../../legal-content';
import { tokens as t } from '../theme';
import { StyledPressable } from './styled-pressable';

export const LEGAL_DOCUMENT_IDS = Object.keys(LEGAL_DOCUMENTS) as LegalDocumentId[];

export interface DocVisual {
  Icon: LucideIcon;
  iconColor: string;
  iconBg: string;
  category: string;
}

const DOC_VISUALS: Record<LegalDocumentId, DocVisual> = {
  terms: {
    Icon: FileText,
    iconColor: t.colors.navy,
    iconBg: '#f1f5f9',
    category: 'Legal & Terms',
  },
  privacy: {
    Icon: ShieldCheck,
    iconColor: t.colors.violetPressed,
    iconBg: t.colors.lavender,
    category: 'Privacy & Data',
  },
  guidelines: {
    Icon: ShieldCheck,
    iconColor: t.colors.successText,
    iconBg: t.colors.verifiedBg,
    category: 'Safety Guide',
  },
  verification: {
    Icon: BadgeCheck,
    iconColor: t.colors.successText,
    iconBg: '#d1fae5',
    category: 'Verification',
  },
  faq: {
    Icon: HelpCircle,
    iconColor: t.colors.violetPressed,
    iconBg: t.colors.pastelPurple,
    category: 'Help Center',
  },
  contact: {
    Icon: Mail,
    iconColor: t.colors.infoText,
    iconBg: t.colors.infoBg,
    category: 'Support',
  },
  about: {
    Icon: Sparkles,
    iconColor: t.colors.violetPressed,
    iconBg: t.colors.lavender,
    category: 'About DormioStay',
  },
};

export function getDocVisual(id: LegalDocumentId): DocVisual {
  return DOC_VISUALS[id];
}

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
    <View style={styles.supportBlock}>
      <View style={styles.supportAddressRow}>
        <View style={styles.supportIconWell}>
          <Mail size={16} color={t.colors.violetPressed} accessible={false} />
        </View>
        <Text selectable style={styles.supportEmailText}>
          {SUPPORT_EMAIL}
        </Text>
      </View>
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel="Email DormioStay"
        onPress={() => void openMail()}
        style={styles.emailButton}
        pressedStyle={styles.emailButtonPressed}
      >
        <Mail size={16} color={t.colors.surface} accessible={false} />
        <Text style={styles.emailButtonText}>Email DormioStay</Text>
      </StyledPressable>
      {failed ? (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
            We couldn’t open a mail app. Write to {SUPPORT_EMAIL} from any email account.
          </Text>
        </View>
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
      <View style={styles.leadCard}>
        <View style={styles.leadAccent} />
        <View style={styles.leadContent}>
          <Text style={styles.leadSummary}>{doc.summary}</Text>
          {doc.version ? (
            <View style={styles.versionPill}>
              <Text style={styles.version}>Version {doc.version}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {doc.pendingReview ? (
        <View style={styles.noticeBox}>
          <View style={styles.noticeIcon}>
            <Info size={16} color={t.colors.warningText} accessible={false} />
          </View>
          <Text style={styles.notice}>{PENDING_REVIEW_NOTICE}</Text>
        </View>
      ) : null}

      {id === 'contact' ? (
        <View style={styles.sectionCard}>
          <SupportEmail />
        </View>
      ) : null}

      {doc.sections.map((section, index) => (
        <View key={section.heading} style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionNumBadge}>
              <Text style={styles.sectionNumText}>{String(index + 1).padStart(2, '0')}</Text>
            </View>
            <Text accessibilityRole="header" style={styles.heading}>
              {section.heading}
            </Text>
          </View>
          {section.paragraphs?.map((paragraph) => (
            <Text key={paragraph} selectable style={styles.paragraph}>
              {paragraph}
            </Text>
          ))}
          {section.bullets?.map((bullet) => (
            <View key={bullet} style={styles.bulletRow}>
              <View style={styles.bulletDotWrap}>
                <View style={styles.bulletDot} />
              </View>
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
  const items = LEGAL_DOCUMENT_IDS.filter((id) => id !== exclude);
  return (
    <View style={styles.linkGroup}>
      {items.map((id, idx) => {
        const { Icon, iconColor, iconBg, category } = DOC_VISUALS[id];
        return (
          <View key={id}>
            {idx > 0 ? <View style={styles.linkDivider} /> : null}
            <StyledPressable
              accessibilityRole="link"
              accessibilityLabel={LEGAL_DOCUMENTS[id].title}
              onPress={() => onOpen(id)}
              style={styles.linkRow}
              pressedStyle={styles.pressed}
            >
              <View style={[styles.linkIconWell, { backgroundColor: iconBg }]}>
                <Icon size={17} color={iconColor} accessible={false} />
              </View>
              <View style={styles.linkTextCol}>
                <Text style={styles.linkText}>{LEGAL_DOCUMENTS[id].title}</Text>
                <Text style={styles.linkCategory}>{category}</Text>
              </View>
              <ChevronRight size={18} color={t.colors.slate} accessible={false} />
            </StyledPressable>
          </View>
        );
      })}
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
  document: { gap: 12 },
  leadCard: {
    flexDirection: 'row',
    backgroundColor: '#f5f3ff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#ddd6fe',
    overflow: 'hidden',
  },
  leadAccent: {
    width: 4,
    backgroundColor: t.colors.violet,
  },
  leadContent: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 10,
  },
  leadSummary: {
    fontFamily: t.fonts.medium,
    fontSize: 15,
    lineHeight: 22,
    color: t.colors.navy,
  },
  versionPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: '#ddd6fe',
  },
  version: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.violetPressed,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: t.colors.warningBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#fde68a',
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  noticeIcon: { paddingTop: 2 },
  notice: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13.5,
    lineHeight: 20,
    color: t.colors.warningText,
  },
  sectionCard: {
    backgroundColor: t.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    padding: 15,
    gap: 10,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  sectionNumBadge: {
    minWidth: 26,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  sectionNumText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 16,
    color: t.colors.violetPressed,
    fontVariant: ['tabular-nums'],
  },
  heading: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 16.5,
    lineHeight: 22,
    color: t.colors.navy,
  },
  paragraph: {
    fontFamily: t.fonts.body,
    fontSize: 14.5,
    lineHeight: 22,
    color: t.colors.charcoal,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingLeft: 2,
  },
  bulletDotWrap: {
    paddingTop: 9,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: t.colors.violet,
  },
  bulletText: { flex: 1 },
  supportBlock: { gap: 12 },
  supportAddressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f6f6fb',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  supportIconWell: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  supportEmailText: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 20,
    color: t.colors.navy,
  },
  emailButton: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.violet,
  },
  emailButtonPressed: {
    backgroundColor: t.colors.violetPressed,
  },
  emailButtonText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.surface,
  },
  errorBox: {
    backgroundColor: t.colors.errorBg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fecaca',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  error: {
    fontFamily: t.fonts.medium,
    fontSize: 13.5,
    lineHeight: 20,
    color: t.colors.errorText,
  },
  linkGroup: {
    backgroundColor: t.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    overflow: 'hidden',
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  linkDivider: {
    height: 1,
    marginLeft: 62,
    backgroundColor: '#f1f0f7',
  },
  linkRow: {
    minHeight: t.target,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pressed: { backgroundColor: t.colors.pastelPurple },
  linkIconWell: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkTextCol: { flex: 1, gap: 1 },
  linkText: {
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 20,
    color: t.colors.navy,
  },
  linkCategory: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.slate,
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
