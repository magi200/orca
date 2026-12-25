import { useMobileUiLocale } from '../i18n/use-mobile-translation'

// Not in the shared catalogs: only this private build shows these. Vietnamese is for builds that carry it.
const COPY = {
  signOutHere: ['Sign out on this device', 'Đăng xuất trên thiết bị này'],
  signOut: ['Sign out', 'Đăng xuất'],
  signedInAs: ['This device', 'Thiết bị này'],
  signOutNote: [
    'You will need your name, password and a 6-digit code to sign in again.',
    'Bạn sẽ cần tên, mật khẩu và mã 6 số để đăng nhập lại.'
  ],
  signOutFailed: [
    'Couldn’t reach the computer, so this device is still signed in there. You can sign it out on the computer.',
    'Không kết nối được máy tính nên thiết bị này vẫn đang đăng nhập. Bạn có thể đăng xuất nó trên máy tính.'
  ],
  pushDescription: [
    'You are told when an agent finishes or needs you while you are away from the computer.',
    'Bạn được báo khi trợ lý làm xong hoặc cần bạn trong lúc bạn không ở máy tính.'
  ],
  pushNeedsHome: [
    'On iPhone and iPad, notifications need this app opened from the Home Screen (iOS 16.4 or later).',
    'Trên iPhone và iPad, thông báo cần mở ứng dụng từ Màn hình chính (iOS 16.4 trở lên).'
  ],
  pushNeedsSignIn: [
    'Notifications need the web sign-in, which the computer’s owner turns on.',
    'Thông báo cần đăng nhập web, do chủ máy tính bật.'
  ],
  pushBlocked: [
    'Notifications are blocked. Allow them for this app in the device’s Settings.',
    'Thông báo đang bị chặn. Hãy cho phép ứng dụng này trong Cài đặt của thiết bị.'
  ],
  addTitle: ['Add a computer', 'Thêm máy tính'],
  removedHere: ['Removed from this device', 'Đã gỡ khỏi thiết bị này'],
  addOnComputer: [
    'To add another computer, open OrcaVIP on your main computer, then Settings → Mobile → Web app sign-in. It shows here the next time you open the app.',
    'Để thêm máy khác, mở OrcaVIP trên máy chính, vào Settings → Mobile → Đăng nhập ứng dụng web. Máy đó sẽ hiện ở đây khi bạn mở lại ứng dụng.'
  ],
  linkNote: [
    'On the computer, open OrcaVIP → Settings → Mobile, copy the web link, then paste it here.',
    'Trên máy tính, mở OrcaVIP → Settings → Mobile, sao chép liên kết web rồi dán vào đây.'
  ],
  paired: [
    'This app works with the computer it was opened from. To use another one, open that computer’s own web link.',
    'Ứng dụng này dùng với máy tính đã mở nó. Để dùng máy khác, hãy mở liên kết web của máy đó.'
  ],
  pasteLink: ['Paste the link', 'Dán liên kết'],
  checkAgain: ['Check again', 'Kiểm tra lại']
} as const

export function useWebAppCopy(): (key: keyof typeof COPY) => string {
  const vietnamese = useMobileUiLocale().startsWith('vi')
  return (key) => COPY[key][vietnamese ? 1 : 0]
}
