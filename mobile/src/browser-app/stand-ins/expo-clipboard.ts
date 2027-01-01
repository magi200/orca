import { copyInBrowser } from '../../mobile-web-shell/browser-shell/browser-shell-clipboard'

export const setStringAsync = (text: string) => copyInBrowser(text)
export const getStringAsync = () => navigator.clipboard.readText()
// A browser tells what the clipboard holds only when it is pasted.
export const hasStringAsync = () => Promise.resolve(true)
