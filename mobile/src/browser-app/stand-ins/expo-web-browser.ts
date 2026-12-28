// The phone app's sign-in to OrcaVIP comes back through the app's own link, which a browser can't open, so none starts here.
export const openAuthSessionAsync = async (): Promise<{ type: 'cancel' }> => ({ type: 'cancel' })
