import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  assessSupportedArea,
  autocompleteGeo,
  formatGeoFallbackMessage,
  type GeoSuggestion,
} from '../../../lib/geo-api';
import type { PublicLocation } from '../../../lib/master-data-api';
import {
  locationStepSchema,
  type OwnerPropertyDetail,
  type PropertyLocationPayload,
} from '../../../lib/owner-properties-api';
import { tokens as t } from '../../../theme';
import { PinPlacementMap } from '../../map/pin-placement-map';
import { Badge, Body, Button, Card, Input, Select, Switch } from '../../ui';

type PinCoordinate = { latitude: number; longitude: number };

export interface Step2AddressMapProps {
  property: OwnerPropertyDetail;
  locations: PublicLocation[];
  accountScope: string;
  getBearer: () => string | null;
  saving: boolean;
  disabled: boolean;
  serverError: string | null;
  serverFields: Record<string, string>;
  onDirtyChange: (dirty: boolean) => void;
  onSave: (payload: PropertyLocationPayload) => Promise<boolean>;
}

export function Step2AddressMap({
  property,
  locations,
  accountScope,
  getBearer,
  saving,
  disabled,
  serverError,
  serverFields,
  onDirtyChange,
  onSave,
}: Step2AddressMapProps) {
  const loc = property.location;
  const [locationId, setLocationId] = useState(loc?.location_id ?? locations[0]?.id ?? '');
  const [privateFullAddress, setPrivateFullAddress] = useState(loc?.private_full_address ?? '');
  const [publicAddressText, setPublicAddressText] = useState(loc?.public_address_text ?? '');
  const [landmark, setLandmark] = useState(loc?.landmark ?? '');
  const [showExactLocation, setShowExactLocation] = useState(loc?.show_exact_location ?? false);
  const [pin, setPin] = useState<PinCoordinate | null>(
    loc ? { latitude: loc.latitude, longitude: loc.longitude } : null,
  );
  const [searchText, setSearchText] = useState('');
  const [suggestions, setSuggestions] = useState<GeoSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [geoWarning, setGeoWarning] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const searchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const effectiveLocationId = locationId || locations[0]?.id || '';
  const selectedLocation = locations.find((l) => l.id === effectiveLocationId) ?? null;
  const selectedLocationName = selectedLocation?.name ?? '';

  const areaAssessment = assessSupportedArea({
    latitude: pin?.latitude ?? null,
    longitude: pin?.longitude ?? null,
    selectedLocation,
    activeLocations: locations,
  });

  const handleSearchAddress = async () => {
    const q = searchText.trim();
    if (q.length < 3) {
      setGeoWarning('Type at least 3 characters to search.');
      return;
    }
    const bearer = getBearer();
    if (!bearer) return;
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearching(true);
    setGeoWarning(null);
    try {
      const response = await autocompleteGeo(q, accountScope, bearer, controller.signal);
      if (controller.signal.aborted) return;
      setSuggestions(response.suggestions);
      if (response.suggestions.length === 0) {
        setGeoWarning('No matching address found. Enter details manually and place the pin.');
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setSuggestions([]);
      setGeoWarning(formatGeoFallbackMessage(err));
    } finally {
      if (!controller.signal.aborted) {
        setSearching(false);
      }
    }
  };

  const applySuggestion = (item: GeoSuggestion) => {
    setPrivateFullAddress(item.formatted);
    const publicSummary = [item.suburb, item.city].filter(Boolean).join(', ');
    if (publicSummary && publicSummary.length >= 3) {
      setPublicAddressText(publicSummary);
    }
    setPin({ latitude: item.lat, longitude: item.lon });
    const cityOrSuburb = (item.suburb ?? item.city ?? '').toLowerCase();
    if (cityOrSuburb) {
      const matched = locations.find((l) => l.name.toLowerCase() === cityOrSuburb);
      if (matched) setLocationId(matched.id);
    }
    setSuggestions([]);
    setGeoWarning(null);
    onDirtyChange(true);
  };

  const handleSubmit = async () => {
    const parsed = locationStepSchema.safeParse({
      location_id: effectiveLocationId,
      private_full_address: privateFullAddress,
      public_address_text: publicAddressText,
      landmark: landmark.trim() ? landmark.trim() : null,
      latitude: pin?.latitude ?? Number.NaN,
      longitude: pin?.longitude ?? Number.NaN,
      show_exact_location: showExactLocation,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!next[key]) next[key] = issue.message;
      }
      setFieldErrors(next);
      return;
    }
    setFieldErrors({});
    const ok = await onSave(parsed.data);
    if (ok) {
      onDirtyChange(false);
    }
  };

  return (
    <Card>
      <View style={styles.section}>
        <Badge
          label="Private full address is shared only with confirmed visit guests. Public search shows only the public area summary."
          tone="info"
        />

        {serverError ? <Badge label={serverError} tone="error" /> : null}

        <Select
          label="Supported city / locality"
          value={selectedLocationName}
          options={locations.map((l) => l.name)}
          onChange={(name) => {
            const match = locations.find((l) => l.name === name);
            if (match) {
              setLocationId(match.id);
              onDirtyChange(true);
            }
          }}
          disabled={disabled || saving || locations.length === 0}
          error={fieldErrors.location_id ?? serverFields.location_id}
        />

        <View style={styles.searchBlock}>
          <Input
            label="Search address (optional)"
            value={searchText}
            onChangeText={setSearchText}
            placeholder="Search street, area, or landmark"
            editable={!disabled && !saving}
          />
          <Button
            label={searching ? 'Searching...' : 'Find address'}
            variant="secondary"
            onPress={handleSearchAddress}
            loading={searching}
            disabled={disabled || saving || searching}
          />
        </View>

        {geoWarning ? <Badge label={geoWarning} tone="warning" /> : null}

        {suggestions.length > 0 ? (
          <View style={styles.suggestionList}>
            {suggestions.map((s, idx) => (
              <Pressable
                key={`${s.place_id ?? s.lat}-${s.lon}-${idx}`}
                accessibilityRole="button"
                accessibilityLabel={`Select address ${s.formatted}`}
                onPress={() => applySuggestion(s)}
                style={styles.suggestionItem}
              >
                <Text style={styles.suggestionText}>{s.formatted}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <Input
          label="Private full address"
          value={privateFullAddress}
          onChangeText={(v) => {
            setPrivateFullAddress(v);
            onDirtyChange(true);
          }}
          placeholder="House / Building number, street, and pincode"
          editable={!disabled && !saving}
          error={fieldErrors.private_full_address ?? serverFields.private_full_address}
        />

        <Input
          label="Public area summary"
          value={publicAddressText}
          onChangeText={(v) => {
            setPublicAddressText(v);
            onDirtyChange(true);
          }}
          placeholder="e.g., Kamla Nagar, North Campus"
          editable={!disabled && !saving}
          error={fieldErrors.public_address_text ?? serverFields.public_address_text}
        />

        <Input
          label="Landmark (optional)"
          value={landmark}
          onChangeText={(v) => {
            setLandmark(v);
            onDirtyChange(true);
          }}
          placeholder="e.g., Near North Campus Metro Gate 2"
          editable={!disabled && !saving}
          error={fieldErrors.landmark ?? serverFields.landmark}
        />

        <Switch
          label="Show exact map pin publicly"
          value={showExactLocation}
          onChange={(v) => {
            setShowExactLocation(v);
            onDirtyChange(true);
          }}
          disabled={disabled || saving}
        />

        <View style={styles.mapBlock}>
          <Body>Property map pin</Body>
          <PinPlacementMap
            value={pin}
            onChange={(nextPin) => {
              setPin(nextPin);
              onDirtyChange(true);
            }}
          />
          {pin ? (
            <Body muted>
              Pin coordinates: {pin.latitude.toFixed(5)}, {pin.longitude.toFixed(5)}
            </Body>
          ) : (
            <Body muted>Tap the map to place your property pin.</Body>
          )}
          {fieldErrors.latitude || fieldErrors.longitude ? (
            <Badge
              label={fieldErrors.latitude ?? fieldErrors.longitude ?? 'Place the pin on the map.'}
              tone="error"
            />
          ) : null}
          {areaAssessment.message ? (
            <Badge
              label={areaAssessment.message}
              tone={areaAssessment.status === 'outside' ? 'warning' : 'info'}
            />
          ) : null}
        </View>

        <Button
          label="Save address & continue"
          onPress={handleSubmit}
          loading={saving}
          disabled={disabled || saving}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { gap: t.spacing.md },
  searchBlock: { gap: t.spacing.sm },
  suggestionList: {
    borderWidth: 1,
    borderColor: t.colors.borderStrong,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.surface,
    overflow: 'hidden',
  },
  suggestionItem: {
    padding: t.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border,
  },
  suggestionText: {
    fontFamily: t.fonts.body,
    fontSize: 15,
    color: t.colors.charcoal,
  },
  mapBlock: { gap: t.spacing.sm },
});
