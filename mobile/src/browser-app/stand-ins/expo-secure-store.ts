import asyncStorage from './async-storage'

// A browser has no keychain. Only small records reach this: host tokens already take the phone app's own
// web path, and both sit in this origin's storage, as the web client's do.
const PREFIX = 'secure:'

export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 0
export type SecureStoreOptions = { keychainAccessible?: number; keychainService?: string }

const named = (key: string, options?: SecureStoreOptions) =>
  `${PREFIX}${options?.keychainService ?? ''}:${key}`

export const getItemAsync = (key: string, options?: SecureStoreOptions) =>
  asyncStorage.getItem(named(key, options))
export const setItemAsync = (key: string, value: string, options?: SecureStoreOptions) =>
  asyncStorage.setItem(named(key, options), value)
export const deleteItemAsync = (key: string, options?: SecureStoreOptions) =>
  asyncStorage.removeItem(named(key, options))
