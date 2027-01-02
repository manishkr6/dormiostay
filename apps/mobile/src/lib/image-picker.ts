import * as ImagePicker from 'expo-image-picker';
import type { PickedPhotoAsset } from './property-images-api';

export type PickPhotosResult =
  | { status: 'picked'; assets: PickedPhotoAsset[] }
  | { status: 'cancelled' }
  | { status: 'denied'; message: string };

/**
 * Launches the system photo picker (Android Photo Picker / iOS PHPicker)
 * without requesting broad media-library storage permissions.
 */
export async function pickPropertyPhotos(selectionLimit: number): Promise<PickPhotosResult> {
  try {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: Math.max(1, selectionLimit),
      quality: 0.8,
      exif: false,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return { status: 'cancelled' };
    }

    return {
      status: 'picked',
      assets: result.assets.map((asset, index) => ({
        uri: asset.uri,
        fileName: asset.fileName ?? `property-photo-${index + 1}`,
        mimeType: asset.mimeType ?? null,
        fileSize: typeof asset.fileSize === 'number' ? asset.fileSize : null,
        width: typeof asset.width === 'number' ? asset.width : null,
        height: typeof asset.height === 'number' ? asset.height : null,
      })),
    };
  } catch (err) {
    const message =
      err instanceof Error && err.message
        ? err.message
        : 'Photo picker could not be opened. Check system photo access and try again.';
    return { status: 'denied', message };
  }
}
