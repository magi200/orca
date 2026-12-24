// English and Vietnamese live here, not in the shared catalogs: only this private build shows them,
// and the desktop app itself has no Vietnamese.
const COPY = {
  heading: ['Web app sign-in', 'Đăng nhập ứng dụng web'],
  intro: [
    'Use My Orca from any browser at your own https address, with a password and a code from an authenticator app.',
    'Dùng My Orca từ mọi trình duyệt qua địa chỉ https của riêng bạn, với mật khẩu và mã từ ứng dụng xác thực.'
  ],
  enable: ['Allow sign-in from the web', 'Cho phép đăng nhập từ web'],
  enableHint: [
    'Off by default. Pairing and use at home stay the same either way.',
    'Mặc định tắt. Việc ghép nối và dùng tại nhà không thay đổi.'
  ],
  running: [
    'On. Forward your address to 127.0.0.1:{value}.',
    'Đang bật. Hãy chuyển tiếp địa chỉ của bạn tới 127.0.0.1:{value}.'
  ],
  portInUse: [
    'Another program uses port {value}. Choose another port.',
    'Chương trình khác đang dùng cổng {value}. Hãy chọn cổng khác.'
  ],
  failed: [
    'Couldn’t start. Turn it off and on again.',
    'Không khởi động được. Hãy tắt rồi bật lại.'
  ],
  address: ['Web address', 'Địa chỉ web'],
  addressExample: ['https://orca.example.com', 'https://orca.example.com'],
  addressHint: [
    'The https address you open on your phone.',
    'Địa chỉ https bạn mở trên điện thoại.'
  ],
  front: ['How visitors arrive', 'Khách truy cập đến bằng cách nào'],
  frontHint: [
    'Orca reads a visitor’s address only from the one you choose, so tries are limited per visitor.',
    'Orca chỉ đọc địa chỉ khách từ nguồn bạn chọn, để giới hạn số lần thử theo từng khách.'
  ],
  frontCloudflare: ['Cloudflare Tunnel', 'Cloudflare Tunnel'],
  frontProxy: ['A proxy that sends PROXY protocol', 'Proxy gửi PROXY protocol'],
  frontNone: ['Something else (one shared limit)', 'Cách khác (chung một giới hạn)'],
  port: ['Port on this PC', 'Cổng trên máy này'],
  name: ['Name', 'Tên đăng nhập'],
  save: ['Save', 'Lưu'],
  password: ['Password', 'Mật khẩu'],
  passwordSet: ['Set. Type a new one to replace it.', 'Đã đặt. Nhập mật khẩu mới để thay.'],
  passwordHint: ['At least 12 characters.', 'Ít nhất 12 ký tự.'],
  passwordSave: ['Set password', 'Đặt mật khẩu'],
  authenticator: ['Authenticator app', 'Ứng dụng xác thực'],
  authenticatorSet: ['Set up.', 'Đã thiết lập.'],
  authenticatorHint: ['Not set up yet.', 'Chưa thiết lập.'],
  authenticatorStart: ['Set up', 'Thiết lập'],
  authenticatorReplace: ['Replace', 'Thay mới'],
  authenticatorScan: [
    'Scan this with an authenticator app, or type the key into it. Then enter the 6-digit code it shows.',
    'Quét mã này bằng ứng dụng xác thực, hoặc nhập khóa vào đó. Sau đó nhập mã 6 số hiện ra.'
  ],
  authenticatorQr: ['QR code for the authenticator app', 'Mã QR cho ứng dụng xác thực'],
  code: ['6-digit code', 'Mã 6 số'],
  confirm: ['Confirm', 'Xác nhận'],
  cancel: ['Cancel', 'Hủy'],
  computers: ['Other PCs in the web app', 'Máy tính khác trong ứng dụng web'],
  computersHint: [
    'Signed-in devices reach these through this PC. Each PC still checks every device itself.',
    'Thiết bị đã đăng nhập truy cập các máy này qua máy này. Mỗi máy vẫn tự kiểm tra từng thiết bị.'
  ],
  devices: ['Signed-in devices', 'Thiết bị đã đăng nhập'],
  noDevices: ['No device is signed in.', 'Chưa có thiết bị nào đăng nhập.'],
  connected: ['Connected now', 'Đang kết nối'],
  lastUsed: ['Last used {value}', 'Dùng lần cuối {value}'],
  signedIn: ['signed in {value}', 'đăng nhập {value}'],
  pushOn: ['notifications on', 'bật thông báo'],
  signOut: ['Sign out', 'Đăng xuất'],
  signOutDevice: ['Sign out {value}', 'Đăng xuất {value}'],
  signOutAll: ['Sign out all', 'Đăng xuất tất cả'],
  problemUrl: [
    'Enter an https address with nothing after the name.',
    'Nhập địa chỉ https, không có gì sau tên miền.'
  ],
  problemPort: ['Enter a port from 1024 to 65535.', 'Nhập cổng từ 1024 đến 65535.'],
  problemName: ['Enter a name.', 'Nhập tên đăng nhập.'],
  problemPassword: ['Use 12 to 256 characters.', 'Dùng từ 12 đến 256 ký tự.'],
  problemCode: ['That code is wrong or has expired.', 'Mã sai hoặc đã hết hạn.'],
  problemIncomplete: [
    'Save the web address and name, set a password, and set up the authenticator app first.',
    'Trước tiên hãy lưu địa chỉ web và tên, đặt mật khẩu và thiết lập ứng dụng xác thực.'
  ],
  problemStorage: [
    'Couldn’t save. Check that the disk is not full.',
    'Không lưu được. Hãy kiểm tra ổ đĩa còn trống.'
  ],
  otherLanguage: ['Tiếng Việt', 'English']
} as const

export type WebLoginText = (key: keyof typeof COPY, value?: string) => string

export const webLoginText =
  (vietnamese: boolean): WebLoginText =>
  (key, value = '') =>
    COPY[key][vietnamese ? 1 : 0].replace('{value}', () => value)
