import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../lib/api-client';
import { readDevicePosition, type DevicePosition } from '../lib/device-location';
import { reverseGeocode, type GeoSuggestion } from '../lib/geo-api';
import type { PublicLocation } from '../lib/master-data-api';
import {
  localitiesInReach,
  localityNamed,
  MAX_LOCALITY_DISTANCE_KM,
  nearestLocality,
} from '../lib/nearest-locality';

export const ADDRESS_MAX_LENGTH = 500;
/** A street address found for a vaguer position would be somebody else's. */
const MAX_ADDRESS_ACCURACY_METRES = 1000;

const BY_HAND = 'Please pick your locality from the list and enter your street address manually.';

/** Why nothing was filled in. The kind tells the form which way out to offer. */
export interface DetectionProblem {
  kind: 'denied' | 'off' | 'unavailable' | 'vague' | 'outside' | 'unmatched' | 'lookup' | 'list';
  message: string;
}
const problem = (kind: DetectionProblem['kind'], message: string): DetectionProblem => ({
  kind,
  message,
});
const DENIED = problem(
  'denied',
  'Location permission was denied. Allow it in Settings, or search for your locality by name.',
);
const OFF = problem(
  'off',
  'Location Services are switched off on this device. Turn them on in your device settings, or search for your locality by name.',
);
const UNAVAILABLE = problem('unavailable', `Location access was unavailable. ${BY_HAND}`);
const TOO_VAGUE = problem(
  'vague',
  `Your device could only give an approximate location. Allow precise location in Settings, or pick your locality from the list.`,
);
const OUTSIDE = problem(
  'outside',
  `Your current location isn’t near any locality we cover in Sikkim yet. ${BY_HAND}`,
);
const NOT_MATCHED = problem(
  'unmatched',
  `We couldn’t match your location to a listed locality. ${BY_HAND}`,
);
/** Without the list, every position would look as if it were outside our area. */
const NO_LIST = problem('list', 'The list of localities hasn’t loaded yet. Try again in a moment.');

/** Why no address was filled in, as the start of a sentence for the host. */
function lookupProblem(error: unknown): string {
  if (error instanceof ApiError && error.status === 503)
    return 'Address lookup is unavailable right now.';
  if (error instanceof ApiError && error.status === 429)
    return 'Too many address lookups. Wait a minute before you try again.';
  return 'Address lookup didn’t answer.';
}

/** Cuts at a comma or space, so that the address does not end in half a word. */
function shorten(address: string): string {
  if (address.length <= ADDRESS_MAX_LENGTH) return address;
  const cut = address.slice(0, ADDRESS_MAX_LENGTH + 1);
  const end = Math.max(cut.lastIndexOf(','), cut.lastIndexOf(' '));
  return cut.slice(0, end > 0 ? end : ADDRESS_MAX_LENGTH).replace(/[,\s]+$/, '');
}

/** The chosen locality, and what the host typed (null shows the name of the chosen one). */
export interface LocalityChoice {
  id: string;
  text: string | null;
}

interface Place {
  locality: LocalityChoice;
  address: string;
}

interface Fill {
  id: string;
  name: string;
  /** The address that was filled in, or null with the reason in `note`. */
  address: string | null;
  note: string | null;
  /** The host had already typed an address, which was left alone. */
  addressKept: boolean;
  accuracyMetres: number;
  /** What the form held before the first detection, which Undo restores. */
  previous: Place;
}

/**
 * Fills the locality and the street address from the position of this device. A failure never
 * changes what the form holds.
 */
export function useLocalityDetection({
  locations,
  locality,
  address,
  getBearer,
  onLocality,
  onAddress,
}: Place & {
  locations: readonly PublicLocation[];
  /**
   * Waits for the session check that follows a permission dialog, because the dialog takes the app
   * out of the foreground. Rejects when the session that this form belongs to is over.
   */
  getBearer: (signal: AbortSignal) => Promise<string>;
  onLocality: (choice: LocalityChoice) => void;
  onAddress: (address: string) => void;
}) {
  const [detecting, setDetecting] = useState(false);
  const [error, setError] = useState<DetectionProblem | null>(null);
  const [fill, setFill] = useState<Fill | null>(null);
  // Only the newest request may answer; unmounting or an edit by hand makes it obsolete.
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  // Whatever the host has changed since is no longer ours to describe or to undo.
  const localityFilled = fill !== null && fill.id === locality.id;
  const addressFilled = fill !== null && fill.address !== null && fill.address === address;

  const cancel = () => {
    request.current?.abort();
    setDetecting(false);
  };

  const locate = async (
    position: DevicePosition,
    signal: AbortSignal,
  ): Promise<DetectionProblem | null> => {
    const { latitude, longitude, accuracyMetres } = position;
    if (accuracyMetres > MAX_LOCALITY_DISTANCE_KM * 1000) return TOO_VAGUE;
    // Far from every locality, the position is of no use to the server either.
    const inReach = localitiesInReach(latitude, longitude, locations);
    if (inReach.length === 0) return OUTSIDE;

    let found: GeoSuggestion | null = null;
    let lookup: string | null = null;
    try {
      found = await reverseGeocode(latitude, longitude, await getBearer(signal), signal);
    } catch (failure) {
      lookup = lookupProblem(failure);
    }
    if (signal.aborted) return null;

    const match =
      nearestLocality(latitude, longitude, locations) ??
      // Places abroad share names with ours.
      (found?.country_code?.toLowerCase() === 'in'
        ? localityNamed([found.suburb, found.city], inReach)
        : null);
    if (!match) return lookup ? problem('lookup', `${lookup} ${BY_HAND}`) : NOT_MATCHED;

    const precise = accuracyMetres <= MAX_ADDRESS_ACCURACY_METRES;
    // Only an empty address, or one that an earlier detection filled in, is ours to replace.
    const addressKept = address.trim() !== '' && !addressFilled;
    const nextAddress = found && precise && !addressKept ? shorten(found.formatted) : null;
    const previous = {
      locality: localityFilled ? fill.previous.locality : locality,
      address: addressFilled ? fill.previous.address : address,
    };
    const reason =
      lookup ??
      (found
        ? 'Your location is too approximate for a street address.'
        : 'No street address was found here.');
    setFill({
      id: match.id,
      name: match.name,
      address: nextAddress,
      note: nextAddress
        ? null
        : addressKept
          ? 'Your street address was kept as you entered it.'
          : `${reason} Only your locality was filled in, so please enter your street address.`,
      addressKept,
      accuracyMetres,
      previous,
    });
    onLocality({ id: match.id, text: null });
    // An address from an earlier detection does not belong to this position.
    if (!addressKept) onAddress(nextAddress ?? previous.address);
    return null;
  };

  const detect = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    if (locations.length === 0) {
      setDetecting(false);
      setError(NO_LIST);
      return;
    }
    setError(null);
    setDetecting(true);
    let outcome: DetectionProblem | null;
    try {
      const result = await readDevicePosition();
      if (controller.signal.aborted) return;
      outcome =
        result.status === 'found'
          ? await locate(result.position, controller.signal)
          : result.status === 'denied'
            ? DENIED
            : result.status === 'off'
              ? OFF
              : UNAVAILABLE;
    } catch {
      outcome = UNAVAILABLE;
    }
    if (controller.signal.aborted) return;
    setDetecting(false);
    setError(outcome);
  };

  return {
    detecting,
    error,
    fill: localityFilled || addressFilled ? fill : null,
    localityFilled,
    addressFilled,
    detect: () => void detect(),
    cancel,
    /** A choice made by hand replaces whatever was detected. */
    choose: (choice: LocalityChoice) => {
      cancel();
      setError(null);
      onLocality(choice);
    },
    /** Takes back only what is still as it was filled in. */
    undo: () => {
      cancel();
      setError(null);
      setFill(null);
      if (localityFilled) onLocality(fill.previous.locality);
      if (addressFilled) onAddress(fill.previous.address);
    },
  };
}

export type LocalityDetection = ReturnType<typeof useLocalityDetection>;
