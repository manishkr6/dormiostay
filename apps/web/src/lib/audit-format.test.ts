import { expect, it } from 'vitest';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from './admin-overview-api';
import {
  auditCategory,
  auditRelativeTime,
  auditSubject,
  initials,
  maskPhone,
  type AuditCategory,
  auditChanges,
  auditTitle,
  createdSummary,
  rowChanges,
} from './audit-format';

const actor = { id: 'a', role: 'admin', display_name: 'A' };

it('gives every known action the intended category', () => {
  const inCategory = (category: AuditCategory) =>
    AUDIT_ACTIONS.filter((action) => auditCategory({ actor, action }) === category);
  expect(inCategory('system')).toEqual(AUDIT_ACTIONS.filter((action) => action.endsWith('.seed')));
  expect(inCategory('security')).toEqual(AUDIT_ACTIONS.filter((action) => /^admin/.test(action)));
  expect(inCategory('report')).toEqual(AUDIT_ACTIONS.filter((action) => /^report/.test(action)));
  expect(inCategory('approval')).toEqual([
    'amenity.reactivate',
    'host_application.approve',
    'institution.reactivate',
    'location.reactivate',
    'owner.reactivated',
    'property.approve',
    'property.restore',
    'property.verification_award',
    'property_category.reactivate',
    'tenant.reactivated',
    'verification_document.confirmed',
  ]);
  expect(inCategory('pending')).toEqual([
    'host_application.needs_info',
    'host_application.submitted',
    'property.request_changes',
    'property.submitted',
  ]);
  expect(inCategory('restriction')).toEqual([
    'amenity.deactivate',
    'host_application.reject',
    'institution.deactivate',
    'location.deactivate',
    'owner.suspended',
    'property.reject',
    'property.suspend',
    'property.verification_remove',
    'property_category.deactivate',
    'tenant.suspended',
  ]);
  expect(auditCategory({ actor: null, action: 'property.approve' })).toBe('system');
});

it('formats ages, initials and masked numbers', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  const ages = [-1, 0, 59, 60, 1439, 1440, 10_079, 10_080].map((minutes) =>
    auditRelativeTime(new Date(now - minutes * 60_000).toISOString(), now),
  );
  expect(ages).toEqual([
    'Just now',
    'Just now',
    '59m ago',
    '1h ago',
    '23h ago',
    '1d ago',
    '6d ago',
    null,
  ]);
  expect(auditRelativeTime('nonsense', now)).toBeNull();
  expect(['Pema Lhamo', ' A. K. Sharma ', 'Priya', 'pema@example.com'].map(initials)).toEqual([
    'PL',
    'AS',
    'P',
    'P',
  ]);
  expect(maskPhone('+91 (98000) 03-210')).toBe('••••3210');
});

it('writes action titles as sentences', () => {
  const titles = {
    'property.approve': 'Property approved',
    'location.seed': 'Location seeded',
    'host_application.approve': 'Host application approved',
    'host_application.needs_info': 'Host application info requested',
    'property_category.deactivate': 'Property category deactivated',
    'property.request_changes': 'Property changes requested',
    admin_mfa_enabled: 'Admin MFA enabled',
    'owner.suspended': 'Owner suspended',
    'something.new_here': 'Something new here',
  };
  expect(Object.keys(titles).map(auditTitle)).toEqual(Object.values(titles));
  for (const action of AUDIT_ACTIONS)
    expect(auditTitle(action)).toMatch(/^[A-Z][A-Za-z ]+(d|issued)$|investigation$/);
});

it('writes changes without codes or raw booleans', () => {
  const entry = {
    id: 'e',
    created_at: '',
    actor,
    action: 'property.approve',
    target_type: 'property',
    target_id: null,
    reason: null,
    before: { status: 'pending_review', review_version: 1, verified_by: null, id: 'x' },
    after: { status: 'approved', review_version: 2, verified_by: 'some_id', id: 'x' },
  };
  expect(auditChanges(entry).map(({ label, from, to, tone }) => [label, from, to, tone])).toEqual([
    ['Status', 'Pending review', 'Approved', 'success'],
    ['Review version', 'v1', 'v2', 'neutral'],
    ['Verified by ID', '—', 'some_id', 'neutral'],
  ]);
  expect(rowChanges(entry).map(({ field }) => field)).toEqual(['status', 'review_version']);
  const location = {
    before: null,
    after: { name: 'snake_case name', type: 'city', is_active: false },
  };
  expect(createdSummary({ ...location, target_type: 'location' })).toBe(
    'snake_case name · City · Inactive',
  );
  expect(createdSummary({ ...location, target_type: 'user' })).toBeNull();
  const values = auditChanges({
    before: null,
    after: { is_active: true, size_bytes: 1_250_000, aliases: ['A', 'B'], doc_type: 'id_proof' },
  });
  expect(values.map(({ to }) => to)).toEqual(['Active', '1.3 MB', 'A, B', 'ID proof']);
});

it('gives every known target its subject, and marks refusals', () => {
  const subject = (action: string, target_type: string) =>
    auditSubject({ actor, action, target_type });
  expect(
    [...AUDIT_TARGET_TYPES, 'constructor'].map((type) => [type, subject(`${type}.update`, type)]),
  ).toEqual([
    ['amenity', 'other'],
    ['host_application', 'host'],
    ['institution', 'other'],
    ['location', 'location'],
    ['property', 'listing'],
    ['property_category', 'category'],
    ['report', 'report'],
    ['room_configuration', 'listing'],
    ['user', 'account'],
    ['verification_document', 'host'],
    ['constructor', 'other'],
  ]);
  expect(subject('admin_recovery_code_used', 'user')).toBe('recovery');
  expect(subject('admin_recovery_codes_regenerated', 'user')).toBe('recovery');
  expect(subject('owner.suspended', 'user')).toBe('report');
  expect(subject('host_application.reject', 'host_application')).toBe('report');
  // Retiring a catalogue entry is routine, not a refusal.
  expect(subject('location.deactivate', 'location')).toBe('location');
});
