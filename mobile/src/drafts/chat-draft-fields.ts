// The editor's document preserves line breaks and tokens that DOM textContent loses.
export const chatDraftFields = new WeakMap<Element, () => { scope: string; text: string } | null>()
