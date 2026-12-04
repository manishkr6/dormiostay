import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { secureAuthStore, SecureStorageError } from '../lib/secure-auth-store';

let mockBase = 'https://api.example.test/api/v1';
jest.mock('../lib/config', () => ({ configuredApiBase: () => mockBase }));
const mockFileNames: string[] = [];
let mockMarker = true;
let mockIgnoreMarkerWrite = false;
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  File: class {
    constructor(_directory: unknown, name: string) {
      mockFileNames.push(name);
    }
    get exists() {
      return mockMarker;
    }
    delete() {
      if (!mockIgnoreMarkerWrite) mockMarker = false;
    }
    create() {
      if (!mockIgnoreMarkerWrite) mockMarker = true;
    }
  },
}));

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  isAvailableAsync: jest.fn(),
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const mockedStore = jest.mocked(SecureStore);

describe('secureAuthStore (T-14M)', () => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    mockBase = 'https://api.example.test/api/v1';
    mockFileNames.length = 0;
    mockIgnoreMarkerWrite = false;
    mockMarker = true;
    mockedStore.getItemAsync.mockResolvedValue(null);
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    mockedStore.isAvailableAsync.mockResolvedValue(true);
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  });

  it('stores opaque token with WHEN_UNLOCKED_THIS_DEVICE_ONLY', async () => {
    mockedStore.getItemAsync.mockResolvedValueOnce('x'.repeat(43));
    await secureAuthStore.setSessionToken('x'.repeat(43));
    expect(mockedStore.setItemAsync).toHaveBeenCalledWith(
      'dormiostay.session.' + Buffer.from('https://api.example.test/api/v1').toString('hex'),
      'x'.repeat(43),
      expect.objectContaining({
        keychainAccessible: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
      }),
    );
  });

  it('throws SecureStorageError when SecureStore write fails or is unavailable', async () => {
    mockedStore.setItemAsync.mockRejectedValueOnce(new Error('Keychain locked'));
    await expect(secureAuthStore.setSessionToken('x'.repeat(43))).rejects.toThrow(
      SecureStorageError,
    );

    mockedStore.isAvailableAsync.mockResolvedValueOnce(false);
    await expect(secureAuthStore.setSessionToken('x'.repeat(43))).rejects.toThrow(
      SecureStorageError,
    );
  });

  it('fails closed on invalid tokens or SecureStore read errors', async () => {
    mockedStore.getItemAsync.mockResolvedValueOnce('bad token with spaces');
    expect(await secureAuthStore.getSessionToken()).toBeNull();

    mockedStore.getItemAsync.mockRejectedValueOnce(new Error('Read error'));
    await expect(secureAuthStore.getSessionToken()).rejects.toThrow(SecureStorageError);
  });

  it('returns false when SecureStore deletion fails', async () => {
    mockedStore.deleteItemAsync.mockRejectedValueOnce(new Error('Delete error'));
    mockedStore.setItemAsync.mockRejectedValueOnce(new Error('Write error'));
    expect(await secureAuthStore.clearSessionToken()).toBe(false);

    mockedStore.deleteItemAsync.mockResolvedValueOnce();
    expect(await secureAuthStore.clearSessionToken()).toBe(true);
  });
  it('blocks restart restoration after a silent Keychain delete failure and failed overwrite', async () => {
    const existing = 'a'.repeat(43);
    mockedStore.getItemAsync.mockResolvedValue(existing);
    expect(await secureAuthStore.getSessionToken()).toBe(existing);
    mockedStore.setItemAsync.mockRejectedValueOnce(new Error('locked'));
    expect(await secureAuthStore.clearSessionToken()).toBe(false);
    expect(mockMarker).toBe(false);
    expect(await secureAuthStore.getSessionToken()).toBeNull();
  });

  it('fails closed when marker creation silently fails after writing the credential', async () => {
    mockMarker = false;
    mockIgnoreMarkerWrite = true;
    mockedStore.getItemAsync.mockResolvedValue('a'.repeat(43));
    await expect(secureAuthStore.setSessionToken('a'.repeat(43))).rejects.toThrow(
      SecureStorageError,
    );
    expect(await secureAuthStore.getSessionToken()).toBeNull();
  });

  it('reports incomplete removal if both marker and credential survive every operation', async () => {
    mockIgnoreMarkerWrite = true;
    mockedStore.getItemAsync.mockResolvedValue('a'.repeat(43));
    expect(await secureAuthStore.clearSessionToken()).toBe(false);
    expect(mockedStore.setItemAsync).toHaveBeenCalledWith(
      expect.any(String),
      'signed-out',
      expect.any(Object),
    );
  });

  it('requires a new login after cache eviction even with a readable Keychain entry', async () => {
    mockedStore.getItemAsync.mockResolvedValue('a'.repeat(43));
    await secureAuthStore.setSessionToken('a'.repeat(43));
    mockMarker = false;
    expect(await secureAuthStore.getSessionToken()).toBeNull();
  });
  it('uses different Keychain entries and restoration markers across API origins', async () => {
    const entries = new Map<string, string>();
    mockedStore.getItemAsync.mockImplementation(async (key) => entries.get(key) ?? null);
    mockedStore.setItemAsync.mockImplementation(async (key, value) => {
      entries.set(key, value);
    });
    await secureAuthStore.setSessionToken('a'.repeat(43));
    const firstMarker = mockFileNames[mockFileNames.length - 1];
    mockBase = 'https://api.example.test:8443/api/v1';
    expect(await secureAuthStore.getSessionToken()).toBeNull();
    expect(mockFileNames[mockFileNames.length - 1]).not.toBe(firstMarker);
    mockBase = 'https://api.example.test/api/v1';
    expect(await secureAuthStore.getSessionToken()).toBe('a'.repeat(43));
  });
});
