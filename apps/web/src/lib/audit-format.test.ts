import { expect, it } from 'vitest';
import { AUDIT_ACTIONS, AUDIT_TARGET_TYPES } from './admin-overview-api';
import {
  auditCategory,
  auditExactTime,
  auditPreciseTime,
  auditUtcTime,
  auditRelativeTime,
  auditSubject,
  initials,
  maskPhone,
  type AuditCategory,
  auditChanges,
  auditTitle,
  confirmedBeds,
  createdSummary,
  entryTitle,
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
    'host_application.approve',
    'property.approve',
    'property.verification_award',
  ]);
  expect(inCategory('reinstated')).toEqual([
    'owner.reactivated',
    'review.restore',
    'tenant.reactivated',
  ]);
  // An upload and a catalogue switch approve nothing.
  expect(inCategory('update')).toEqual(
    expect.arrayContaining([
      'amenity.reactivate',
      'institution.reactivate',
      'location.reactivate',
      'property_category.reactivate',
      'verification_document.confirmed',
    ]),
  );
  expect(inCategory('pending')).toEqual([
    'host_application.needs_info',
    'host_application.submitted',
    'property.request_changes',
    'property.restore',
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
    'review.hide',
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
    admin_mfa_verified: 'Admin signed in with MFA',
    'admin.verification_document.link_issued': 'Temporary document link issued to admin',
    'verification_document.confirmed': 'Verification document uploaded',
    'property.restore': 'Property suspension lifted, changes requested',
    'room.availability_updated': 'Room availability updated',
    'owner.suspended': 'Owner suspended',
    'something.new_here': 'Something new here',
  };
  expect(Object.keys(titles).map(auditTitle)).toEqual(Object.values(titles));
  expect(auditTitle('review.hide')).toBe('Review hidden');
  expect(auditTitle('review.restore')).toBe('Review restored');
  for (const action of AUDIT_ACTIONS.filter((a) => a !== 'review.hide' && a !== 'review.restore'))
    expect(auditTitle(action)).toMatch(/^[A-Z][A-Za-z, ]+(d|investigation|to admin|with MFA)$/);
});

const base = {
  ...{ id: 'e', created_at: '', actor, target_type: 'room_configuration', target_id: null },
  reason: null,
};

it('tells a confirmed bed count from a changed one', () => {
  const room = (from: unknown, to: unknown, action = 'room.availability_updated') => ({
    ...base,
    action,
    before: { property_id: 'p', available_beds: from, total_beds: 4 },
    after: { property_id: 'p', available_beds: to },
  });
  for (const beds of [0, 2]) {
    expect(confirmedBeds(room(beds, beds))).toBe(beds);
    expect(entryTitle(room(beds, beds))).toBe('Room availability confirmed');
    expect(rowChanges(room(beds, beds))).toEqual([]);
  }
  for (const entry of [
    room(2, 0),
    room(undefined, undefined),
    { ...room(2, 2), before: null },
    { ...room(2, 2), after: null },
  ]) {
    expect(confirmedBeds(entry)).toBeNull();
    expect(entryTitle(entry)).toBe('Room availability updated');
  }
  expect(confirmedBeds(room(2, 2, 'property.approve'))).toBeNull();
});

it('names the sanction of a report decision, and no decision that the title already says', () => {
  const shown = (decision: string) =>
    rowChanges({
      ...{ ...base, action: 'report.resolved', target_type: 'report' },
      before: { status: 'pending', review_version: 1 },
      after: { status: 'resolved', review_version: 2, decision },
    }).map(({ field, to }) => `${field}: ${to}`);
  const plain = ['status: Resolved', 'review_version: v2'];
  expect(shown('hide_review')).toEqual([...plain, 'decision: Hide review']);
  expect(shown('hide_listing')).toEqual([...plain, 'decision: Hide listing']);
  expect(shown('suspend_user')).toEqual([...plain, 'decision: Suspend user']);
  expect(shown('resolve')).toEqual(plain);
});

it('gives the time of one entry to the second, in IST and UTC', () => {
  const iso = '2026-12-29T18:30:05.9Z';
  expect(auditPreciseTime(iso)).toBe('30 Dec 2026, 12:00:05 am IST');
  expect(auditUtcTime(iso)).toBe('29 Dec 2026, 6:30:05 pm UTC');
  expect(auditExactTime(iso)).toBe('30 Dec 2026, 12:00 am IST'); // tables stay short
  expect([auditPreciseTime('x'), auditUtcTime('x')]).toEqual(['—', '—']);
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
    ['review', 'report'],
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
