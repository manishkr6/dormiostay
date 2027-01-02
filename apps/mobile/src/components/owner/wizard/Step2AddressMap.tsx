import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ArrowRight,
  Compass,
  Eye,
  Home,
  Landmark,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react-native';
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
import {
  WizardActionButton,
  WizardBanner,
  WizardCard,
  WizardInput,
  WizardSectionHeader,
  WizardSelect,
  WizardSwitchRow,
} from './wizard-ui';

type PinCoordinate = { latitude: number; longitude: number };

export interface Step2AddressMapProps {
  property: OwnerPropertyDetail;
  locations: PublicLocation[];
  locationsLoading?: boolean;
  locationsError?: boolean;
  onRetryLocations?: () => void;
  onMapInteractionChange?: (active: boolean) => void;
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
  locationsLoading = false,
  locationsError = false,
  onRetryLocations,
  onMapInteractionChange,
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

  const locked = disabled || saving;

  return (
    <View style={styles.container}>
      <WizardBanner
        tone="info"
        label="Private full address is shared only with confirmed visit guests. Public search shows only the public area summary."
      />

      {serverError ? <WizardBanner tone="error" label={serverError} /> : null}

      <WizardCard>
        <WizardSectionHeader
          icon={<Compass size={18} color="#2563eb" accessible={false} />}
          iconBg="#dbeafe"
          title="Property map pin"
          subtitle="Tap or drag inside the map to place your location pin."
        />

        <PinPlacementMap
          value={pin}
          onChange={(nextPin) => {
            setPin(nextPin);
            onDirtyChange(true);
          }}
          onInteractionChange={onMapInteractionChange}
        />

        {fieldErrors.latitude || fieldErrors.longitude ? (
          <WizardBanner
            tone="error"
            label={fieldErrors.latitude ?? fieldErrors.longitude ?? 'Place the pin on the map.'}
          />
        ) : null}

        {areaAssessment.message ? (
          <WizardBanner
            tone={areaAssessment.status === 'outside' ? 'warning' : 'info'}
            label={areaAssessment.message}
          />
        ) : null}
      </WizardCard>

      <WizardCard>
        <WizardSectionHeader
          icon={<Search size={18} color="#6d4aff" accessible={false} />}
          iconBg="#ede9fe"
          title="Locality & address lookup"
          subtitle="Pick your area and search to auto-fill address and map pin."
        />

        {locations.length > 0 ? (
          <WizardSelect
            label="Supported city / locality"
            value={selectedLocationName}
            options={locations.map((l) => l.name)}
            icon={<MapPin size={17} color="#6d4aff" accessible={false} />}
            onChange={(name) => {
              const match = locations.find((l) => l.name === name);
              if (match) {
                setLocationId(match.id);
                onDirtyChange(true);
              }
            }}
            disabled={locked}
            error={fieldErrors.location_id ?? serverFields.location_id}
          />
        ) : locationsLoading ? (
          <WizardBanner tone="info" label="Loading supported localities..." />
        ) : (
          <View style={styles.retryWrap}>
            <WizardBanner
              tone={locationsError ? 'error' : 'warning'}
              label={
                locationsError
                  ? 'Could not load supported localities. Tap Retry to try again.'
                  : 'Supported localities are unavailable right now.'
              }
            />
            {onRetryLocations ? (
              <WizardActionButton
                label="Retry localities"
                variant="tint"
                onPress={onRetryLocations}
                icon={(color) => <RefreshCw size={14} color={color} accessible={false} />}
              />
            ) : null}
          </View>
        )}

        <WizardInput
          label="Search address (optional)"
          value={searchText}
          onChangeText={setSearchText}
          placeholder="Search street, area, or landmark"
          icon={<Search size={17} color="#2563eb" accessible={false} />}
          editable={!locked}
        />

        <WizardActionButton
          label={searching ? 'Searching...' : 'Find address'}
          variant="tint"
          onPress={() => void handleSearchAddress()}
          loading={searching}
          disabled={locked || searching}
          icon={(color) => <Search size={15} color={color} accessible={false} />}
        />

        {geoWarning ? <WizardBanner tone="warning" label={geoWarning} /> : null}

        {suggestions.length > 0 ? (
          <View style={styles.suggestionList}>
            {suggestions.map((s, idx) => (
              <Pressable
                key={`${s.place_id ?? s.lat}-${s.lon}-${idx}`}
                accessibilityRole="button"
                accessibilityLabel={`Select address ${s.formatted}`}
                onPress={() => applySuggestion(s)}
                style={[
                  styles.suggestionItem,
                  idx === suggestions.length - 1 && styles.suggestionLast,
                ]}
              >
                <MapPin size={14} color="#6d4aff" accessible={false} />
                <Text style={styles.suggestionText}>{s.formatted}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </WizardCard>

      <WizardCard>
        <WizardSectionHeader
          icon={<ShieldCheck size={18} color="#059669" accessible={false} />}
          iconBg="#dcfce7"
          title="Address details"
          subtitle="Keep exact house numbers in the private field only."
        />

        <WizardInput
          label="Private full address"
          value={privateFullAddress}
          onChangeText={(v) => {
            setPrivateFullAddress(v);
            onDirtyChange(true);
          }}
          placeholder="House no., street, and pincode"
          icon={<Home size={17} color="#059669" accessible={false} />}
          editable={!locked}
          error={fieldErrors.private_full_address ?? serverFields.private_full_address}
        />

        <WizardInput
          label="Public area summary"
          value={publicAddressText}
          onChangeText={(v) => {
            setPublicAddressText(v);
            onDirtyChange(true);
          }}
          placeholder="e.g., Lower Tadong, Gangtok"
          icon={<MapPin size={17} color="#2563eb" accessible={false} />}
          editable={!locked}
          error={fieldErrors.public_address_text ?? serverFields.public_address_text}
        />

        <WizardInput
          label="Landmark (optional)"
          value={landmark}
          onChangeText={(v) => {
            setLandmark(v);
            onDirtyChange(true);
          }}
          placeholder="e.g., Near Tadong Taxi Stand"
          icon={<Landmark size={17} color="#d97706" accessible={false} />}
          editable={!locked}
          error={fieldErrors.landmark ?? serverFields.landmark}
        />

        <WizardSwitchRow
          label="Show exact map pin publicly"
          subtitle="Off shows an approximate area circle until visit confirmation."
          icon={<Eye size={17} color="#6d4aff" accessible={false} />}
          iconBg="#ede9fe"
          value={showExactLocation}
          disabled={locked}
          onChange={(v) => {
            setShowExactLocation(v);
            onDirtyChange(true);
          }}
        />
      </WizardCard>

      <WizardActionButton
        label="Save address & continue"
        onPress={() => void handleSubmit()}
        loading={saving}
        disabled={locked}
        fullWidth
        iconPosition="right"
        icon={(color) => <ArrowRight size={17} color={color} accessible={false} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 14 },
  retryWrap: { gap: 8 },
  suggestionList: {
    borderWidth: 1,
    borderColor: '#e8e6f2',
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    overflow: 'hidden',
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e2e8f0',
  },
  suggestionLast: {
    borderBottomWidth: 0,
  },
  suggestionText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 13.5,
    color: t.colors.navy,
  },
});
