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
const NOT_ENABLED =
  'Device GPS isn’t enabled in this version of the app yet. Please search for your locality and type your street address manually.';
const BLOCKED = `Location access was blocked or unavailable. ${BY_HAND}`;
const TOO_VAGUE = `Your device could only give a very rough location. ${BY_HAND}`;
const OUTSIDE = `Your current location isn’t near any locality we cover in Sikkim yet. ${BY_HAND}`;
const NOT_MATCHED = `We couldn’t match your location to a listed locality. ${BY_HAND}`;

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
  /** Throws when the session that this form belongs to is over. */
  getBearer: () => string;
  onLocality: (choice: LocalityChoice) => void;
  onAddress: (address: string) => void;
}) {
  const [detecting, setDetecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  const locate = async (position: DevicePosition, signal: AbortSignal) => {
    const { latitude, longitude, accuracyMetres } = position;
    if (accuracyMetres > MAX_LOCALITY_DISTANCE_KM * 1000) return TOO_VAGUE;
    // Far from every locality, the position is of no use to the server either.
    const inReach = localitiesInReach(latitude, longitude, locations);
    if (inReach.length === 0) return OUTSIDE;

    let found: GeoSuggestion | null = null;
    let problem: string | null = null;
    try {
      found = await reverseGeocode(latitude, longitude, getBearer(), signal);
    } catch (failure) {
      problem = lookupProblem(failure);
    }
    if (signal.aborted) return null;

    const match =
      nearestLocality(latitude, longitude, locations) ??
      // Places abroad share names with ours.
      (found?.country_code?.toLowerCase() === 'in'
        ? localityNamed([found.suburb, found.city], inReach)
        : null);
    if (!match) return problem ? `${problem} ${BY_HAND}` : NOT_MATCHED;

    const precise = accuracyMetres <= MAX_ADDRESS_ACCURACY_METRES;
    const nextAddress = found && precise ? shorten(found.formatted) : null;
    const previous = {
      locality: localityFilled ? fill.previous.locality : locality,
      address: addressFilled ? fill.previous.address : address,
    };
    setFill({
      id: match.id,
      name: match.name,
      address: nextAddress,
      note: nextAddress
        ? null
        : (problem ??
          (found
            ? 'Your location is too approximate for a street address.'
            : 'No street address was found here.')),
      accuracyMetres,
      previous,
    });
    onLocality({ id: match.id, text: null });
    // An address from an earlier detection does not belong to this position.
    onAddress(nextAddress ?? previous.address);
    return null;
  };

  const detect = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setDetecting(true);
    let message: string | null;
    try {
      const result = await readDevicePosition();
      if (controller.signal.aborted) return;
      message =
        result.status === 'found'
          ? await locate(result.position, controller.signal)
          : result.status === 'not_enabled'
            ? NOT_ENABLED
            : BLOCKED;
    } catch {
      message = BLOCKED;
    }
    if (controller.signal.aborted) return;
    setDetecting(false);
    setError(message);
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
