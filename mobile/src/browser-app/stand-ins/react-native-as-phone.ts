import { Platform as WebPlatform } from 'react-native'

export * from 'react-native'
export const Platform = { ...WebPlatform, OS: 'ios' }
