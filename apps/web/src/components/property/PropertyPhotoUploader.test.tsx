import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PropertyPhotoUploader } from './PropertyPhotoUploader';
import * as imagesApi from '../../lib/property-images-api';

vi.mock('../../lib/property-images-api', async () => {
  const actual = await vi.importActual<typeof import('../../lib/property-images-api')>(
    '../../lib/property-images-api',
  );
  return {
    ...actual,
    signPropertyImageUpload: vi.fn(),
    uploadToCloudinary: vi.fn(),
    confirmPropertyImage: vi.fn(),
    reorderPropertyImages: vi.fn(),
    updatePropertyImage: vi.fn(),
    deletePropertyImage: vi.fn(),
  };
});

describe('PropertyPhotoUploader', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!URL.createObjectURL) {
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        value: vi.fn(() => 'blob:mock-preview'),
      });
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-preview');
    }
    if (!URL.revokeObjectURL) {
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        value: vi.fn(),
      });
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }
  });

  it('handles multi-file selection where invalid or failed files do not block valid files', async () => {
    const onImagesChange = vi.fn();
    const signMock = vi.mocked(imagesApi.signPropertyImageUpload);
    const uploadMock = vi.mocked(imagesApi.uploadToCloudinary);
    const confirmMock = vi.mocked(imagesApi.confirmPropertyImage);

    signMock.mockResolvedValue({
      cloud_name: 'dormiostay-test',
      api_key: 'k1',
      timestamp: 1735689600,
      signature: 'sig1',
      signature_algorithm: 'sha256',
      upload_url: 'https://api.cloudinary.com/v1_1/dormiostay-test/image/upload',
      folder: 'dormiostay/properties/prop-1',
      public_id: 'leaf-1',
      allowed_formats: ['jpg', 'png', 'webp'],
      max_file_size: 10485760,
      overwrite: false,
      upload_token: 'tok-1234567890',
      expires_in: 300,
    });

    uploadMock.mockImplementation(async (_sign, _file, opts) => {
      opts?.onProgress?.(50);
      opts?.onProgress?.(100);
      return {
        public_id: 'dormiostay/properties/prop-1/leaf-1',
        secure_url: 'https://res.cloudinary.com/dormiostay-test/image/upload/v1/leaf-1.jpg',
      };
    });

    confirmMock.mockResolvedValue({
      id: 'img-1',
      property_id: 'prop-1',
      cloudinary_public_id: 'dormiostay/properties/prop-1/leaf-1',
      url: 'https://res.cloudinary.com/dormiostay-test/image/upload/v1/leaf-1.jpg',
      alt_text: 'building front',
      sort_order: 0,
      is_cover: true,
      is_active: true,
    });

    render(
      <PropertyPhotoUploader
        accountKey="test-owner"
        propertyId="prop-1"
        images={[]}
        onImagesChange={onImagesChange}
      />,
    );

    const input = screen.getByLabelText('Select property photos') as HTMLInputElement;
    const validFile = new File(['jpg-bytes'], 'building_front.jpg', { type: 'image/jpeg' });
    const invalidFile = new File(['svg-bytes'], 'vector.svg', { type: 'image/svg+xml' });

    fireEvent.change(input, { target: { files: [invalidFile, validFile] } });

    expect(
      await screen.findByText('Please choose a regular photo file (not a video, PDF, or SVG).'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(onImagesChange).toHaveBeenCalledTimes(1);
    });
    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(confirmMock).toHaveBeenCalledTimes(1);
  });

  it('accepts HEIC with empty browser MIME and rejects SVG and files over 10 MB', () => {
    expect(
      imagesApi.validatePropertyImageFile({
        name: 'iphone_room.HEIC',
        type: '',
        size: 2 * 1024 * 1024,
      }),
    ).toBeNull();
    expect(
      imagesApi.resolvePropertyImageContentType({
        name: 'iphone_room.HEIC',
        type: '',
      }),
    ).toBe('image/heic');
    expect(
      imagesApi.validatePropertyImageFile({
        name: 'diagram.svg',
        type: 'image/svg+xml',
        size: 1024,
      }),
    ).toBe('Please choose a regular photo file (not a video, PDF, or SVG).');
    expect(
      imagesApi.validatePropertyImageFile({
        name: 'huge.jpg',
        type: 'image/jpeg',
        size: imagesApi.MAX_PROPERTY_IMAGE_BYTES + 1,
      }),
    ).toBe('This photo is larger than 10 MB. Please choose a smaller photo or retake it.');
  });

  it('retries only confirmation without re-uploading when confirmation fails', async () => {
    const user = userEvent.setup();
    const onImagesChange = vi.fn();
    const signMock = vi.mocked(imagesApi.signPropertyImageUpload);
    const uploadMock = vi.mocked(imagesApi.uploadToCloudinary);
    const confirmMock = vi.mocked(imagesApi.confirmPropertyImage);

    signMock.mockResolvedValue({
      cloud_name: 'dormiostay-test',
      api_key: 'k1',
      timestamp: 1735689600,
      signature: 'sig1',
      signature_algorithm: 'sha256',
      upload_url: 'https://api.cloudinary.com/v1_1/dormiostay-test/image/upload',
      folder: 'dormiostay/properties/prop-1',
      public_id: 'leaf-2',
      allowed_formats: ['jpg', 'png', 'webp'],
      max_file_size: 10485760,
      overwrite: false,
      upload_token: 'tok-retry-12345',
      expires_in: 300,
    });

    uploadMock.mockResolvedValue({
      public_id: 'dormiostay/properties/prop-1/leaf-2',
      secure_url: 'https://res.cloudinary.com/dormiostay-test/image/upload/v1/leaf-2.jpg',
    });

    confirmMock.mockRejectedValueOnce(new Error('Database save failed')).mockResolvedValueOnce({
      id: 'img-2',
      property_id: 'prop-1',
      cloudinary_public_id: 'dormiostay/properties/prop-1/leaf-2',
      url: 'https://res.cloudinary.com/dormiostay-test/image/upload/v1/leaf-2.jpg',
      alt_text: 'study desk',
      sort_order: 0,
      is_cover: true,
      is_active: true,
    });

    render(
      <PropertyPhotoUploader
        accountKey="test-owner"
        propertyId="prop-1"
        images={[]}
        onImagesChange={onImagesChange}
      />,
    );

    const input = screen.getByLabelText('Select property photos') as HTMLInputElement;
    const file = new File(['jpg-bytes'], 'study_desk.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText('Database save failed')).toBeInTheDocument();
    expect(onImagesChange).not.toHaveBeenCalled();

    const retryBtn = screen.getByRole('button', { name: /retry save/i });
    await user.click(retryBtn);

    await waitFor(() => {
      expect(onImagesChange).toHaveBeenCalledTimes(1);
    });
    expect(uploadMock).toHaveBeenCalledTimes(1);
    expect(confirmMock).toHaveBeenCalledTimes(2);
  });

  it('supports accessible reorder, cover selection, alt-text save, and delete confirmation', async () => {
    const user = userEvent.setup();
    const onImagesChange = vi.fn();
    const reorderMock = vi.mocked(imagesApi.reorderPropertyImages);
    const updateMock = vi.mocked(imagesApi.updatePropertyImage);
    const deleteMock = vi.mocked(imagesApi.deletePropertyImage);

    const existing: imagesApi.PropertyImageRecord[] = [
      {
        id: 'img-1',
        property_id: 'prop-1',
        cloudinary_public_id: 'dormiostay/properties/prop-1/1',
        url: 'https://res.cloudinary.com/dormiostay-test/image/upload/v1/1.jpg',
        alt_text: 'Front gate',
        sort_order: 0,
        is_cover: true,
        is_active: true,
      },
      {
        id: 'img-2',
        property_id: 'prop-1',
        cloudinary_public_id: 'dormiostay/properties/prop-1/2',
        url: 'https://res.cloudinary.com/dormiostay-test/image/upload/v1/2.jpg',
        alt_text: 'Double room',
        sort_order: 1,
        is_cover: false,
        is_active: true,
      },
    ];

    reorderMock.mockResolvedValue([existing[1]!, existing[0]!]);
    updateMock.mockResolvedValue({ ...existing[1]!, is_cover: true });
    deleteMock.mockResolvedValue([existing[0]!]);

    render(
      <PropertyPhotoUploader
        accountKey="test-owner"
        propertyId="prop-1"
        images={existing}
        onImagesChange={onImagesChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Move photo 2 up' }));
    expect(reorderMock).toHaveBeenCalledWith('prop-1', ['img-2', 'img-1'], expect.any(AbortSignal));

    await user.click(screen.getByRole('button', { name: /set as cover/i }));
    expect(updateMock).toHaveBeenCalledWith(
      'prop-1',
      'img-2',
      { is_cover: true },
      expect.any(AbortSignal),
    );

    await user.click(screen.getByRole('button', { name: 'Remove photo 2' }));
    await user.click(screen.getByRole('button', { name: 'Confirm remove' }));
    expect(deleteMock).toHaveBeenCalledWith('prop-1', 'img-2', expect.any(AbortSignal));
  });

  it('aborts pending uploads and ignores late results after an account change', async () => {
    const change = vi.fn();
    const props = { propertyId: 'prop-1', images: [], onImagesChange: change };
    let finish!: (value: imagesApi.PropertyImageSignResponse) => void;
    vi.mocked(imagesApi.signPropertyImageUpload).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const view = render(<PropertyPhotoUploader {...props} accountKey="owner-a" />);
    const file = new File(['fixture'], 'room.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Select property photos'), {
      target: { files: [file] },
    });
    const signal = vi.mocked(imagesApi.signPropertyImageUpload).mock.calls[0]?.[2];
    view.rerender(<PropertyPhotoUploader {...props} accountKey="owner-b" />);
    expect(signal?.aborted).toBe(true);
    await act(async () => finish({} as imagesApi.PropertyImageSignResponse));
    expect(imagesApi.uploadToCloudinary).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });

  it('sends the signed multipart fields directly without app credentials', async () => {
    const actual = await vi.importActual<typeof imagesApi>('../../lib/property-images-api');
    const open = vi.fn();
    const send = vi.fn();
    const xhr = {
      open,
      send,
      upload: {},
      withCredentials: true,
      status: 200,
      responseText:
        '{"public_id":"p","secure_url":"https://res.cloudinary.com/test/image/upload/p.jpg"}',
      onload: () => {},
    };
    vi.stubGlobal(
      'XMLHttpRequest',
      class {
        constructor() {
          return xhr;
        }
      },
    );
    try {
      const file = new File(['test'], 'room.jpg', { type: 'image/jpeg' });
      const signed = {
        cloud_name: 'test',
        upload_url: 'https://api.cloudinary.com/v1_1/test/image/upload',
        api_key: 'public',
        timestamp: 123,
        signature: 'sig',
        folder: 'folder',
        public_id: 'leaf',
        allowed_formats: ['jpg', 'png', 'webp'],
        overwrite: false,
        upload_token: 'private-confirm-token',
        signature_algorithm: 'sha256',
        max_file_size: 10485760,
        expires_in: 300,
      } as const;
      const pending = actual.uploadToCloudinary(
        { ...signed, allowed_formats: [...signed.allowed_formats] },
        file,
      );
      expect(open).toHaveBeenCalledWith('POST', signed.upload_url);
      expect(xhr.withCredentials).toBe(false);
      const form = send.mock.calls[0]?.[0] as FormData;
      expect([...form.keys()].sort()).toEqual([
        'allowed_formats',
        'api_key',
        'file',
        'folder',
        'overwrite',
        'public_id',
        'signature',
        'timestamp',
        'unique_filename',
        'use_filename',
      ]);
      expect(form.get('file')).toBe(file);
      xhr.onload();
      await pending;
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects untrusted Cloudinary upload destinations', () => {
    for (const path of ['other/image/upload', 'test/raw/upload', 'test/image/upload?token=x']) {
      expect(() =>
        imagesApi.assertTrustedCloudinaryUploadUrl(
          'https://api.cloudinary.com/v1_1/' + path,
          'test',
        ),
      ).toThrow();
    }
    expect(() =>
      imagesApi.assertTrustedCloudinaryUploadUrl('https://evil.example/upload', 'test'),
    ).toThrow('Untrusted Cloudinary upload destination.');
    expect(() =>
      imagesApi.assertTrustedCloudinaryUploadUrl(
        'http://api.cloudinary.com/v1_1/test/image/upload',
        'test',
      ),
    ).toThrow('Untrusted Cloudinary upload destination.');
  });
});
