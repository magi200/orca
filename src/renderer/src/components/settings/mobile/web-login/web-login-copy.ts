// English and Vietnamese live here, not in the shared catalogs: only this private build shows them,
// and the desktop app itself has no Vietnamese.
const COPY = {
  heading: ['Web app sign-in', 'Đăng nhập ứng dụng web'],
  intro: [
    'Use OrcaVIP from any browser at your own https address, with a password and a code from an authenticator app.',
    'Dùng OrcaVIP từ mọi trình duyệt qua địa chỉ https của riêng bạn, với mật khẩu và mã từ ứng dụng xác thực.'
  ],
  enable: ['Allow sign-in from the web', 'Cho phép đăng nhập từ web'],
  enableHint: [
    'Off by default. Turning it off closes the web address, but signed-in devices keep their keys: they still work at home, and on the web once you turn it on again.',
    'Mặc định tắt. Khi tắt, địa chỉ web đóng lại nhưng thiết bị đã đăng nhập vẫn giữ khóa: vẫn dùng được tại nhà, và dùng lại được trên web khi bạn bật lại.'
  ],
  offAndOut: ['Turn off and sign out all', 'Tắt và đăng xuất tất cả'],
  offAndOutLabel: ['Leave nothing signed in', 'Không để lại thiết bị nào'],
  offAndOutHint: [
    'Also removes every signed-in device’s key, here and on your other PCs. Each must sign in again.',
    'Xóa luôn khóa của mọi thiết bị đã đăng nhập, ở đây và trên các máy khác. Mỗi thiết bị phải đăng nhập lại.'
  ],
  tries: ['Wrong tries', 'Số lần thử sai'],
  triesHint: [
    'If a new device is told to wait because strangers used up the tries, reset them. Nobody is signed out.',
    'Nếu thiết bị mới bị yêu cầu đợi vì người lạ đã dùng hết lượt thử, hãy đặt lại. Không ai bị đăng xuất.'
  ],
  triesDone: ['Reset. Sign in now.', 'Đã đặt lại. Hãy đăng nhập ngay.'],
  triesReset: ['Reset tries', 'Đặt lại lượt thử'],
  unprotected: [
    'This PC can’t encrypt saved keys right now. The authenticator and notification keys would be saved readable to anyone who can open your files.',
    'Máy này hiện không mã hóa được khóa đã lưu. Khóa xác thực và khóa thông báo sẽ được lưu ở dạng mà ai mở được tệp của bạn đều đọc được.'
  ],
  leftovers: [
    'No longer paired here: {value}. It may still list web devices, named “Mobile” and a date. Remove them on that PC in Settings > Mobile.',
    'Không còn ghép nối ở đây: {value}. Máy đó có thể vẫn còn thiết bị web, tên “Mobile” kèm ngày. Hãy xóa chúng trên máy đó trong Settings > Mobile.'
  ],
  leftoversDone: ['Done', 'Đã xong'],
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
    'OrcaVIP reads a visitor’s address only from the one you choose, so tries are limited per visitor.',
    'OrcaVIP chỉ đọc địa chỉ khách từ nguồn bạn chọn, để giới hạn số lần thử theo từng khách.'
  ],
  frontCloudflare: ['Cloudflare Tunnel', 'Cloudflare Tunnel'],
  frontProxy: ['A proxy that sends PROXY protocol', 'Proxy gửi PROXY protocol'],
  frontNone: ['Something else (one shared limit)', 'Cách khác (chung một giới hạn)'],
  port: ['Port on this PC', 'Cổng trên máy này'],
  name: ['Name', 'Tên đăng nhập'],
  save: ['Save', 'Lưu'],
  password: ['Password', 'Mật khẩu'],
  passwordSet: [
    'Set. Replacing it signs out every device.',
    'Đã đặt. Thay mật khẩu sẽ đăng xuất mọi thiết bị.'
  ],
  passwordHint: ['At least 12 characters.', 'Ít nhất 12 ký tự.'],
  passwordSave: ['Set password', 'Đặt mật khẩu'],
  authenticator: ['Authenticator app', 'Ứng dụng xác thực'],
  authenticatorSet: [
    'Set up. Replacing it signs out every device.',
    'Đã thiết lập. Thay mới sẽ đăng xuất mọi thiết bị.'
  ],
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
  computers: [
    'Other PCs and servers in the web app',
    'Máy tính và máy chủ khác trong ứng dụng web'
  ],
  computersHint: [
    'The web app opens only the ones you tick. A signed-in device can also use this PC’s terminal, which reaches whatever this PC can.',
    'Ứng dụng web chỉ mở những máy bạn chọn. Thiết bị đã đăng nhập cũng dùng được terminal của máy này, vốn truy cập được mọi nơi máy này truy cập được.'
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
