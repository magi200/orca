import { askForPush, pushPermission } from '../web-push-settings'

export const getNotificationPermissionState = () => Promise.resolve(pushPermission())
export const ensureNotificationPermissions = async () => (await askForPush()).granted
