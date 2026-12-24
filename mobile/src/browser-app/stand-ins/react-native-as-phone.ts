import { Platform as WebPlatform } from 'react-native'

export { AppState } from 'react-native'
export const Platform = { ...WebPlatform, OS: 'ios' }
