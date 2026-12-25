import { useState, type ReactNode, type Ref } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewProps } from 'react-native';
import { ChevronDown, ChevronUp, Lock, ShieldCheck, Upload } from 'lucide-react-native';
import type {
  AllowedDocumentContentType,
  DocumentType,
  VerificationDocument,
} from '../../../lib/host-application-api';
import { tokens as t } from '../../../theme';
import { HostPressable, Pill, StepCard, styles as shared } from './parts';
import { host, tabular, tones } from './theme';

const DOCUMENT_TYPES: Record<DocumentType, string> = {
  property_proof: 'Property ownership / lease proof',
  government_id: 'Government ID (masked)',
  business_license: 'Trade / hostel license',
  other: 'Other supporting document',
};
const EXTENSIONS: Record<AllowedDocumentContentType, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
};
const DOCUMENT_STATUS = {
  uploaded: { label: 'Uploaded', tone: 'success' },
  verified: { label: 'Verified', tone: 'success' },
  rejected: { label: 'Not accepted', tone: 'error' },
} as const;

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

function PrivacyTip() {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <View style={styles.tip}>
      <Text style={styles.tipText}>
        Privacy tip: mask full 12-digit Aadhaar numbers before uploading any ID proof.
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="How to mask"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={styles.tipToggle}
      >
        <Text style={styles.tipToggleText}>How to mask</Text>
        <Chevron size={16} color={tones.warning.text} accessible={false} />
      </Pressable>
      {open ? (
        <View style={styles.tipBody}>
          <Text style={styles.tipText}>
            Cover the first eight digits on the image or photocopy. Leave only the last group
            readable.
          </Text>
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel="An ID number with its first two groups covered and only the last group visible"
            style={styles.mask}
          >
            <Text style={[styles.maskBox, styles.maskCovered]}>XXXX</Text>
            <Text style={[styles.maskBox, styles.maskCovered]}>XXXX</Text>
            <Text style={[styles.maskBox, styles.maskVisible]}>[visible]</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function DocumentsCard({
  documents,
  docType,
  onDocTypeChange,
  onUpload,
  uploadLabel,
  disabled,
  locked,
  headingRef,
  children,
  ...rest
}: ViewProps & {
  documents: readonly VerificationDocument[];
  docType: DocumentType;
  onDocTypeChange: (type: DocumentType) => void;
  onUpload: () => void;
  /** What a running upload is doing, or null when there is none. */
  uploadLabel: string | null;
  disabled: boolean;
  locked: boolean;
  headingRef?: Ref<Text>;
  /** The outcome of the last upload. */
  children?: ReactNode;
}) {
  return (
    <StepCard
      {...rest}
      number="02"
      title="Verification documents"
      description="Add at least one document that links you to the property."
      complete={documents.some((document) => document.status !== 'rejected')}
      progress={`${documents.length} uploaded`}
      {...(headingRef ? { headingRef } : {})}
    >
      <View style={styles.line}>
        <View style={styles.lineIcon}>
          <ShieldCheck size={16} color={host.violet} accessible={false} />
        </View>
        <Text style={[shared.muted, styles.grow]}>
          Stored privately — only the DormioStay review team can view your documents.
        </Text>
      </View>

      {locked ? (
        <View style={[styles.line, styles.lockedNote]}>
          <View style={styles.lineIcon}>
            <Lock size={16} color={host.muted} accessible={false} />
          </View>
          <Text style={[shared.muted, styles.grow]}>Documents can’t be changed right now.</Text>
        </View>
      ) : (
        <>
          <PrivacyTip />
          <View style={styles.types}>
            <Text style={shared.label}>Document type</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel="Document type">
              {(Object.keys(DOCUMENT_TYPES) as DocumentType[]).map((type) => {
                const checked = type === docType;
                return (
                  <Pressable
                    key={type}
                    accessibilityRole="radio"
                    accessibilityLabel={`Document type ${DOCUMENT_TYPES[type]}`}
                    accessibilityState={{ checked, disabled }}
                    disabled={disabled}
                    onPress={() => onDocTypeChange(type)}
                    style={[styles.type, checked ? styles.typeChecked : null]}
                  >
                    <View style={[styles.radio, checked ? styles.radioChecked : null]}>
                      {checked ? <View style={styles.radioDot} /> : null}
                    </View>
                    <Text style={[styles.typeText, checked ? styles.typeTextChecked : null]}>
                      {DOCUMENT_TYPES[type]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
          <HostPressable
            accessibilityRole="button"
            accessibilityLabel={uploadLabel ?? 'Choose & upload file'}
            accessibilityHint="PDF, JPG, or PNG, up to 5 MB"
            accessibilityState={{ disabled, busy: uploadLabel !== null }}
            disabled={disabled}
            onPress={onUpload}
            style={[styles.upload, disabled && !uploadLabel ? styles.uploadDisabled : null]}
            pressedStyle={styles.uploadPressed}
          >
            <View style={styles.uploadIcon}>
              {uploadLabel ? (
                <ActivityIndicator size="small" color={host.violet} />
              ) : (
                <Upload size={20} color={host.violetPressed} accessible={false} />
              )}
            </View>
            <View style={styles.grow}>
              <Text style={styles.uploadText}>{uploadLabel ?? 'Choose & upload file'}</Text>
              <Text style={shared.mutedSmall}>PDF, JPG, or PNG · up to 5 MB</Text>
            </View>
          </HostPressable>
        </>
      )}

      {children}

      <View
        style={styles.documents}
        accessibilityRole="list"
        accessibilityLabel="Uploaded verification documents"
      >
        {documents.length === 0 ? (
          <Text style={[shared.muted, styles.none]}>No verification documents uploaded yet</Text>
        ) : (
          documents.map((document) => {
            const { label, tone } = DOCUMENT_STATUS[document.status];
            const type = DOCUMENT_TYPES[document.doc_type];
            const format = EXTENSIONS[document.content_type];
            const size = formatSize(document.size_bytes);
            return (
              <View
                key={document.id}
                accessible
                accessibilityLabel={`${type}, ${format}, ${size}, ${label}`}
                style={styles.document}
              >
                <Text style={styles.format}>{format}</Text>
                <View style={styles.documentText}>
                  <Text style={styles.documentTitle}>{type}</Text>
                  <Text style={[shared.mutedSmall, tabular]}>{size}</Text>
                </View>
                <Pill tone={tone}>{label}</Pill>
              </View>
            );
          })
        )}
      </View>
    </StepCard>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  lineIcon: { paddingTop: 2 },
  grow: { flex: 1 },
  lockedNote: { borderRadius: 12, padding: 12, backgroundColor: host.readOnly },
  tip: {
    borderWidth: 1,
    borderColor: tones.warning.border,
    borderRadius: 12,
    backgroundColor: tones.warning.background,
    paddingHorizontal: 12,
    paddingTop: 10,
  },
  tipText: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 20,
    color: tones.warning.text,
  },
  tipToggle: {
    alignSelf: 'flex-start',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingRight: 12,
  },
  tipToggleText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 18,
    color: tones.warning.text,
    textDecorationLine: 'underline',
  },
  tipBody: { gap: 10, paddingBottom: 12 },
  mask: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  maskBox: {
    fontFamily: t.fonts.medium,
    fontSize: 12,
    lineHeight: 18,
    borderWidth: 1,
    borderRadius: 6,
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  maskCovered: { color: '#FFFFFF', backgroundColor: host.indigo, borderColor: host.indigo },
  maskVisible: { color: tones.warning.text, borderColor: tones.warning.text },
  types: { gap: 6 },
  type: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  typeChecked: { backgroundColor: host.lavender },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: host.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioChecked: { borderColor: host.violet },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: host.violet },
  typeText: { flex: 1, fontFamily: t.fonts.body, fontSize: 14, lineHeight: 20, color: host.text },
  typeTextChecked: { fontFamily: t.fonts.bold, color: host.heading },
  upload: {
    minHeight: 80,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: host.lavenderLine,
    borderRadius: 16,
    backgroundColor: host.lavender,
  },
  uploadPressed: { backgroundColor: host.lavenderStrong },
  uploadDisabled: { opacity: 0.5 },
  uploadIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: host.card,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  uploadText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 22,
    color: host.heading,
  },
  documents: { gap: 8 },
  none: {
    borderRadius: 12,
    overflow: 'hidden',
    padding: 12,
    textAlign: 'center',
    backgroundColor: host.readOnly,
  },
  document: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: host.border,
    borderRadius: 12,
    padding: 12,
  },
  format: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 18,
    color: host.indigo,
    backgroundColor: host.lavenderStrong,
    borderRadius: 6,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  documentText: { flex: 1, minWidth: 120 },
  documentTitle: { fontFamily: t.fonts.medium, fontSize: 14, lineHeight: 20, color: host.text },
});
