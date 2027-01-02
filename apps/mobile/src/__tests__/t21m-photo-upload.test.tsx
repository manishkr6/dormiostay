import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { onlineManager } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { Step6Photos } from '../components/owner/wizard/Step6Photos';
import { ApiError } from '../lib/api-client';
import { pickPropertyPhotos } from '../lib/image-picker';
import type { OwnerPropertyDetail } from '../lib/owner-properties-api';
import { clearWizardSessionStore } from '../lib/owner-wizard-session';
import {
  assertTrustedCloudinaryUploadUrl,
  confirmPropertyImage,
  deletePropertyImage,
  MAX_PROPERTY_IMAGE_BYTES,
  reorderPropertyImages,
  signPropertyImage,
  updatePropertyImage,
  uploadToCloudinary,
  validateSelectedPhoto,
} from '../lib/property-images-api';

jest.mock('expo-image', () => {
  const { View } = jest.requireActual('react-native');
  const React = jest.requireActual('react');
  return {
    Image: (props: Record<string, unknown>) => React.createElement(View, props),
  };
});

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
  requestMediaLibraryPermissionsAsync: jest.fn(),
}));

jest.mock('../lib/property-images-api', () => {
  const actual = jest.requireActual('../lib/property-images-api');
  return {
    ...actual,
    signPropertyImage: jest.fn(),
    uploadToCloudinary: jest.fn(),
    confirmPropertyImage: jest.fn(),
    reorderPropertyImages: jest.fn(),
    updatePropertyImage: jest.fn(),
    deletePropertyImage: jest.fn(),
  };
});

function makeProperty(imageCount = 0): OwnerPropertyDetail {
  return {
    id: 'prop-1',
    owner_id: 'owner-1',
    name: 'Sunrise Student Residency',
    slug: 'sunrise-student-residency',
    category_id: '11111111-1111-4111-8111-111111111111',
    description: null,
    gender_policy: 'coed',
    food_policy: 'included',
    visitor_policy: 'allowed_daytime',
    curfew_time: null,
    smoking_policy: 'not_allowed',
    status: 'draft',
    verification_status: 'unverified',
    review_version: 1,
    submitted_at: null,
    reviewed_at: null,
    review_notes: null,
    rejection_reason: null,
    suspension_reason: null,
    published_at: null,
    last_availability_update_at: null,
    view_count: 0,
    created_at: '2026-04-01T00:00:00Z',
    updated_at: '2026-04-01T00:00:00Z',
    location: null,
    rooms: [],
    images: Array.from({ length: imageCount }, (_, i) => ({
      id: `img-${i + 1}`,
      property_id: 'prop-1',
      cloudinary_public_id: `pub-${i + 1}`,
      url: `https://res.cloudinary.com/demo/image/upload/v1/pub-${i + 1}.jpg`,
      alt_text: `Photo ${i + 1}`,
      sort_order: i,
      is_cover: i === 0,
      is_active: true,
    })),
    amenity_ids: [],
  };
}

const VALID_SIGN = {
  cloud_name: 'demo',
  api_key: 'pub-key',
  timestamp: 1700000000,
  signature: 'sig',
  signature_algorithm: 'sha256' as const,
  upload_url: 'https://api.cloudinary.com/v1_1/demo/image/upload',
  folder: 'dormiostay/prop-1',
  public_id: 'abc',
  allowed_formats: ['jpg', 'png', 'webp'],
  max_file_size: MAX_PROPERTY_IMAGE_BYTES,
  overwrite: false,
  upload_token: 'tok-1',
  expires_in: 300,
};

beforeEach(() => {
  jest.clearAllMocks();
  clearWizardSessionStore();
  onlineManager.setOnline(true);
});

describe('T-21M Photo Lifecycle, Permissions & Signed Upload Security', () => {
  it('opens system picker without requesting broad media-library permissions (B10)', async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
      canceled: true,
      assets: null,
    });

    const res = await pickPropertyPhotos(3);
    expect(res).toEqual({ status: 'cancelled' });
    expect(ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: 3,
      }),
    );
  });

  it('accepts standard photo formats (incl. HEIC, extension fallback, small/missing dims/size) and rejects SVG and >10 MB', () => {
    expect(MAX_PROPERTY_IMAGE_BYTES).toBe(10 * 1024 * 1024);

    // Extension fallback when mimeType is null
    expect(
      validateSelectedPhoto({
        uri: 'file:///room.jpg',
        fileName: 'room.jpg',
        mimeType: null,
        fileSize: 100_000,
        width: 1200,
        height: 900,
      }),
    ).toEqual({
      ok: true,
      contentType: 'image/jpeg',
      sizeBytes: 100_000,
      fileName: 'room.jpg',
    });

    // HEIC accepted with missing picker size/dimensions
    expect(
      validateSelectedPhoto({
        uri: 'file:///iphone.HEIC',
        fileName: 'iphone.HEIC',
        mimeType: 'image/heic',
        fileSize: null,
        width: null,
        height: null,
      }),
    ).toEqual({
      ok: true,
      contentType: 'image/heic',
      sizeBytes: undefined,
      fileName: 'iphone.HEIC',
    });

    // Small valid image (< 800px) accepted
    expect(
      validateSelectedPhoto({
        uri: 'file:///small.png',
        fileName: 'small.png',
        mimeType: 'image/png',
        fileSize: 50_000,
        width: 799,
        height: 600,
      }),
    ).toEqual({
      ok: true,
      contentType: 'image/png',
      sizeBytes: 50_000,
      fileName: 'small.png',
    });

    // Over 10 MB rejected
    expect(
      validateSelectedPhoto({
        uri: 'file:///big.jpg',
        fileName: 'big.jpg',
        mimeType: 'image/jpeg',
        fileSize: MAX_PROPERTY_IMAGE_BYTES + 1,
        width: 1200,
        height: 900,
      }),
    ).toEqual({
      ok: false,
      error: 'This photo is larger than 10 MB. Please choose a smaller photo or retake it.',
    });

    // SVG and non-photo rejected
    expect(
      validateSelectedPhoto({
        uri: 'file:///logo.svg',
        fileName: 'logo.svg',
        mimeType: 'image/svg+xml',
        fileSize: 1024,
        width: 1200,
        height: 900,
      }).ok,
    ).toBe(false);
    expect(
      validateSelectedPhoto({
        uri: 'file:///doc.pdf',
        fileName: 'doc.pdf',
        mimeType: null,
        fileSize: 1024,
        width: null,
        height: null,
      }).ok,
    ).toBe(false);
    expect(
      validateSelectedPhoto({
        uri: 'file:///clip.mp4',
        fileName: 'clip.mp4',
        mimeType: 'video/mp4',
        fileSize: 1024,
        width: 1200,
        height: 900,
      }).ok,
    ).toBe(false);

    // Explicit zero/negative dimensions still rejected
    expect(
      validateSelectedPhoto({
        uri: 'file:///broken.jpg',
        fileName: 'broken.jpg',
        mimeType: 'image/jpeg',
        fileSize: 50_000,
        width: 0,
        height: 600,
      }).ok,
    ).toBe(false);
  });

  it('enforces exact Cloudinary destination URL and rejects ports, queries, suffixes, credentials, and invalid cloudName (B9)', () => {
    const invalid = [
      'http://api.cloudinary.com/v1_1/demo/image/upload',
      'https://api.cloudinary.com:8443/v1_1/demo/image/upload',
      'https://api.cloudinary.com/v1_1/demo/image/upload?foo=bar',
      'https://api.cloudinary.com/v1_1/demo/image/upload/extra',
      'https://user:pass@api.cloudinary.com/v1_1/demo/image/upload',
      'https://api-eu.cloudinary.com/v1_1/demo/image/upload',
    ];
    for (const url of invalid) {
      expect(() => assertTrustedCloudinaryUploadUrl(url, 'demo')).toThrow(
        /Untrusted Cloudinary upload destination/i,
      );
    }
    expect(() =>
      assertTrustedCloudinaryUploadUrl(
        'https://api.cloudinary.com/v1_1/demo/../evil/image/upload',
        'demo/../evil',
      ),
    ).toThrow(/Untrusted Cloudinary upload destination/i);
    expect(() =>
      assertTrustedCloudinaryUploadUrl('https://api.cloudinary.com/v1_1/demo/image/upload', 'demo'),
    ).not.toThrow();
  });

  it('transmits zero DormioStay auth headers or cookies to Cloudinary XHR', async () => {
    const realUpload = jest.requireActual('../lib/property-images-api')
      .uploadToCloudinary as typeof uploadToCloudinary;

    const openSpy = jest.fn();
    const setRequestHeaderSpy = jest.fn();
    let capturedXhr: { withCredentials?: boolean } = {};

    const OriginalXHR = global.XMLHttpRequest;
    global.XMLHttpRequest = jest.fn(() => {
      const instance: {
        open: jest.Mock;
        setRequestHeader: jest.Mock;
        withCredentials: boolean;
        upload: Record<string, unknown>;
        status: number;
        responseText: string;
        onload?: () => void;
        send: jest.Mock;
        abort: jest.Mock;
      } = {
        open: openSpy,
        setRequestHeader: setRequestHeaderSpy,
        withCredentials: true,
        upload: {},
        status: 200,
        responseText: JSON.stringify({
          public_id: 'dormiostay/prop-1/abc',
          secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/abc.jpg',
        }),
        send: jest.fn(() => {
          instance.onload?.();
        }),
        abort: jest.fn(),
      };
      capturedXhr = instance;
      return instance;
    }) as unknown as typeof XMLHttpRequest;

    try {
      const res = await realUpload(VALID_SIGN, {
        uri: 'file:///room.jpg',
        name: 'room.jpg',
        type: 'image/jpeg',
      });
      expect(res.public_id).toBe('dormiostay/prop-1/abc');
      expect(capturedXhr.withCredentials).toBe(false);
      expect(setRequestHeaderSpy).not.toHaveBeenCalled();
    } finally {
      global.XMLHttpRequest = OriginalXHR;
    }
  });

  it('reserves final-slot capacity atomically, retains confirm-retry across remounts, and handles expired tokens', async () => {
    let resolvePicker: ((val: ImagePicker.ImagePickerResult) => void) | null = null;
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePicker = resolve;
        }),
    );

    const ui = await render(
      <Step6Photos
        property={makeProperty(11)}
        ownerId="owner-1"
        sessionGeneration={1}
        isLiveAuthorized={() => true}
        getBearer={() => 'bearer-owner-1'}
        disabled={false}
        onRefreshPhotos={jest.fn().mockResolvedValue(makeProperty(11))}
        onAuthRefused={jest.fn()}
        onDirtyChange={jest.fn()}
        onContinue={jest.fn()}
      />,
    );

    // Concurrent tap while picker is open reserves the final 1 slot atomically
    await fireEvent.press(ui.getByLabelText(/Select photos/i));
    // The listing is not full yet, so it must not say so (M5).
    expect(ui.getByLabelText('Choosing photos…').props.accessibilityState.disabled).toBe(true);
    expect(ui.queryByLabelText(/Maximum 12 photos reached/i)).toBeNull();

    jest.mocked(signPropertyImage).mockResolvedValue(VALID_SIGN);
    jest.mocked(uploadToCloudinary).mockResolvedValue({
      public_id: 'dormiostay/prop-1/abc',
      secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/abc.jpg',
    });
    jest
      .mocked(confirmPropertyImage)
      .mockRejectedValueOnce(new ApiError('RATE_LIMITED', 'Try again', 429))
      .mockRejectedValueOnce(new ApiError('UPLOAD_TOKEN_EXPIRED', 'Expired token', 410));

    await act(async () => {
      resolvePicker?.({
        canceled: false,
        assets: [
          {
            uri: 'file:///room.jpg',
            fileName: 'room.jpg',
            mimeType: 'image/jpeg',
            fileSize: 200_000,
            width: 1200,
            height: 900,
          },
        ],
      } as ImagePicker.ImagePickerResult);
    });

    await waitFor(() => expect(ui.getByLabelText('Retry confirm')).toBeTruthy());
    expect(uploadToCloudinary).toHaveBeenCalledTimes(1);
    // The chosen photo now takes the last place.
    expect(ui.getByLabelText(/Maximum 12 photos reached/i).props.accessibilityState.disabled).toBe(
      true,
    );

    // Remount retains confirmation-only retry context and reserved capacity
    await ui.unmount();
    const uiRemount = await render(
      <Step6Photos
        property={makeProperty(11)}
        ownerId="owner-1"
        sessionGeneration={1}
        isLiveAuthorized={() => true}
        getBearer={() => 'bearer-owner-1'}
        disabled={false}
        onRefreshPhotos={jest.fn().mockResolvedValue(makeProperty(11))}
        onAuthRefused={jest.fn()}
        onDirtyChange={jest.fn()}
        onContinue={jest.fn()}
      />,
    );
    expect(uiRemount.getByLabelText('Retry confirm')).toBeTruthy();

    // Expired token clears confirm_failed retry and asks owner to re-select
    await fireEvent.press(uiRemount.getByLabelText('Retry confirm'));
    await waitFor(() => expect(uiRemount.getByText(/Upload session expired/i)).toBeTruthy());
    expect(uiRemount.queryByLabelText('Retry confirm')).toBeNull();
    expect(uploadToCloudinary).toHaveBeenCalledTimes(1);
  });

  it('ignores stale picker completion after navigation or authorization loss and supports reorder/cover/alt/delete', async () => {
    let liveAuth = true;
    let resolvePicker: ((val: ImagePicker.ImagePickerResult) => void) | null = null;
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePicker = resolve;
        }),
    );

    const refreshMock = jest.fn().mockResolvedValue(undefined);
    const ui = await render(
      <Step6Photos
        property={makeProperty(2)}
        ownerId="owner-1"
        sessionGeneration={1}
        isLiveAuthorized={() => liveAuth}
        getBearer={() => 'bearer-owner-1'}
        disabled={false}
        onRefreshPhotos={refreshMock}
        onAuthRefused={jest.fn()}
        onDirtyChange={jest.fn()}
        onContinue={jest.fn()}
      />,
    );

    // Reorder, set cover, alt text, delete
    jest.mocked(reorderPropertyImages).mockResolvedValue([]);
    jest.mocked(updatePropertyImage).mockResolvedValue(makeProperty(2).images[1]!);
    jest.mocked(deletePropertyImage).mockResolvedValue([]);

    await fireEvent.press(ui.getAllByLabelText('Move down')[0]!);
    expect(reorderPropertyImages).toHaveBeenCalledWith('bearer-owner-1', 'prop-1', [
      'img-2',
      'img-1',
    ]);

    await fireEvent.press(ui.getByLabelText('Set cover'));
    expect(updatePropertyImage).toHaveBeenCalledWith('bearer-owner-1', 'prop-1', 'img-2', {
      is_cover: true,
    });

    await fireEvent.press(ui.getAllByLabelText('Remove')[0]!);
    expect(deletePropertyImage).toHaveBeenCalledWith('bearer-owner-1', 'prop-1', 'img-1');

    // Stale picker completion after auth loss must NOT sign or upload
    await fireEvent.press(ui.getByLabelText(/Select photos/i));
    liveAuth = false;
    await act(async () => {
      resolvePicker?.({
        canceled: false,
        assets: [
          {
            uri: 'file:///late.jpg',
            fileName: 'late.jpg',
            mimeType: 'image/jpeg',
            fileSize: 200_000,
            width: 1200,
            height: 900,
          },
        ],
      } as ImagePicker.ImagePickerResult);
    });
    expect(signPropertyImage).not.toHaveBeenCalled();
  });
});
