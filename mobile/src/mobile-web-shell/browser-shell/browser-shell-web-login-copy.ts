import { inBrowserLanguage } from './browser-shell-copy'

const COPY = {
  installTitle: ['Add My Orca to your Home Screen', 'Thêm My Orca vào Màn hình chính'],
  installShare: [
    '1. In Safari, tap Share, then Add to Home Screen.',
    '1. Trong Safari, chạm Chia sẻ rồi chọn Thêm vào MH chính.'
  ],
  installOpen: [
    '2. Open My Orca from the Home Screen and sign in there. Notifications work only from there.',
    '2. Mở My Orca từ Màn hình chính rồi đăng nhập ở đó. Thông báo chỉ hoạt động từ đó.'
  ],
  signInHere: ['Sign in here instead', 'Đăng nhập ngay tại đây'],
  signInTitle: ['Sign in to My Orca', 'Đăng nhập My Orca'],
  name: ['Name', 'Tên đăng nhập'],
  password: ['Password', 'Mật khẩu'],
  code: ['6-digit code from your authenticator app', 'Mã 6 số từ ứng dụng xác thực'],
  signIn: ['Sign in', 'Đăng nhập'],
  signingIn: ['Signing in…', 'Đang đăng nhập…'],
  invalid: [
    'The name, password or code is wrong. Each code works once, so wait for the next one if you just used it.',
    'Sai tên, mật khẩu hoặc mã. Mỗi mã chỉ dùng được một lần, nên hãy đợi mã mới nếu bạn vừa dùng mã này.'
  ],
  wait: [
    'Too many tries. Wait a few minutes, then try again.',
    'Thử quá nhiều lần. Hãy đợi vài phút rồi thử lại.'
  ],
  unreachable: [
    'Couldn’t reach the computer. Check that it is on, then try again.',
    'Không kết nối được máy tính. Hãy kiểm tra máy đang bật rồi thử lại.'
  ],
  signedOut: [
    'This device was signed out. Sign in again to continue.',
    'Thiết bị này đã bị đăng xuất. Hãy đăng nhập lại để tiếp tục.'
  ],
  retry: ['Try again', 'Thử lại'],
  computers: ['Computers', 'Máy tính'],
  thisComputer: ['open now', 'đang mở'],
  connecting: ['Connecting to {name}…', 'Đang kết nối {name}…'],
  computerOff: [
    'Couldn’t reach {name}. Check that it is on.',
    'Không kết nối được {name}. Hãy kiểm tra máy đang bật.'
  ],
  computerRemoved: ['This device was removed on {name}.', 'Thiết bị này đã bị gỡ trên {name}.'],
  connectAgain: ['Connect again', 'Kết nối lại'],
  otherComputer: ['Choose another computer', 'Chọn máy tính khác'],
  notifications: ['Notifications', 'Thông báo'],
  pushOn: ['Turn on notifications', 'Bật thông báo'],
  pushOff: ['Turn off notifications', 'Tắt thông báo'],
  pushIsOn: [
    'On. You are told when an agent finishes or needs you while you are away from the computer.',
    'Đang bật. Bạn được báo khi trợ lý làm xong hoặc cần bạn trong lúc bạn không ở máy tính.'
  ],
  pushBlocked: [
    'Notifications are blocked. Allow them for My Orca in the device’s settings.',
    'Thông báo đang bị chặn. Hãy cho phép My Orca trong cài đặt của thiết bị.'
  ],
  pushFailed: [
    'Couldn’t change notifications. Try again.',
    'Không thay đổi được thông báo. Hãy thử lại.'
  ],
  pushNeedsHome: [
    'On iPhone and iPad, notifications need My Orca opened from the Home Screen (iOS 16.4 or later).',
    'Trên iPhone và iPad, thông báo cần mở My Orca từ Màn hình chính (iOS 16.4 trở lên).'
  ],
  thisDevice: ['This device', 'Thiết bị này'],
  signOut: ['Sign out', 'Đăng xuất'],
  signOutFailed: [
    'Couldn’t reach the computer, so this device is still signed in there. You can sign it out on the computer.',
    'Không kết nối được máy tính nên thiết bị này vẫn đang đăng nhập. Bạn có thể đăng xuất nó trên máy tính.'
  ],
  fileReady: ['{name} is ready', '{name} đã sẵn sàng'],
  fileOpen: ['Open', 'Mở'],
  fileDownload: ['Download', 'Tải xuống'],
  fileShare: ['Share or save', 'Chia sẻ hoặc lưu']
} as const

export function webLoginCopy(key: keyof typeof COPY, name = ''): string {
  // A function, so a `$&` in a file's name stays as it is.
  return inBrowserLanguage(COPY[key]).replace('{name}', () => name)
}
