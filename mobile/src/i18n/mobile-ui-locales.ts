import { UI_LANGUAGE_NATIVE_NAMES } from '../../../src/shared/i18n/ui-language'
import {
  matchUiLocaleParts,
  SUPPORTED_UI_LOCALES,
  type UiLocaleParts
} from '../../../src/shared/i18n/ui-locale'

// Languages only the phone ships, kept out of the shared list so upstream syncs stay clean.
export const MOBILE_UI_LOCALES = [...SUPPORTED_UI_LOCALES, 'vi'] as const

export type MobileUiLocale = (typeof MOBILE_UI_LOCALES)[number]

export const MOBILE_UI_LANGUAGE_NATIVE_NAMES: Record<MobileUiLocale, string> = {
  ...UI_LANGUAGE_NATIVE_NAMES,
  vi: 'Tiếng Việt'
}

export function matchMobileUiLocaleParts(parts: UiLocaleParts): MobileUiLocale | null {
  return parts.language.toLowerCase() === 'vi' ? 'vi' : matchUiLocaleParts(parts)
}
