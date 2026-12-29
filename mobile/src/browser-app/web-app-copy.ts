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
    'You are told when an agent or bot finishes or needs you.',
    'Bạn được báo khi trợ lý hoặc bot làm xong, hoặc cần bạn.'
  ],
  alertsNote: [
    'For this device only. A chat you have open here sends it no notification.',
    'Chỉ áp dụng cho thiết bị này. Đoạn chat đang mở ở đây sẽ không gửi thông báo.'
  ],
  alertsNotSaved: [
    'Couldn’t save. Check that the computer is on, then try again.',
    'Chưa lưu được. Hãy xem máy tính có đang bật không rồi thử lại.'
  ],
  pushTest: ['Send a test', 'Gửi thử'],
  pushTestSending: ['Sending…', 'Đang gửi…'],
  pushTestNote: [
    'Goes the same way as a real notification.',
    'Thông báo thử đi cùng đường với thông báo thật.'
  ],
  pushTestSent: [
    'Sent. It should arrive within a few seconds. If it doesn’t, check Focus and this app’s notification settings on the device.',
    'Đã gửi. Thông báo sẽ đến sau vài giây. Nếu không thấy, hãy kiểm tra chế độ Tập trung và cài đặt thông báo của ứng dụng này trên thiết bị.'
  ],
  pushTestOff: ['Turn on notifications first.', 'Hãy bật thông báo trước.'],
  pushTestGone: [
    'The notification service no longer knows this device. Turn notifications off, then on again.',
    'Dịch vụ thông báo không còn nhận ra thiết bị này. Hãy tắt thông báo rồi bật lại.'
  ],
  pushTestWait: [
    'A test was just sent. Try again in a few seconds.',
    'Vừa gửi thử xong. Hãy thử lại sau vài giây.'
  ],
  pushTestFailed: [
    'Not sent. The computer or the notification service couldn’t be reached. Try again in a moment.',
    'Chưa gửi được. Không kết nối được máy tính hoặc dịch vụ thông báo. Hãy thử lại sau ít phút.'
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
  checkAgain: ['Check again', 'Kiểm tra lại'],
  disconnected: ['Connection lost. Reconnecting…', 'Mất kết nối. Đang thử kết nối lại…'],
  updatingHost: [
    'Updating this computer. Reconnecting automatically…',
    'Máy tính đang cập nhật. Ứng dụng sẽ tự kết nối lại…'
  ],
  newBuild: ['A new version is ready', 'Có bản mới'],
  update: ['Update', 'Cập nhật'],
  later: ['Later', 'Để sau'],
  updateAnyway: ['Update anyway', 'Vẫn cập nhật'],
  newBuildSaving: ['Saving what you typed…', 'Đang lưu chữ bạn gõ…'],
  newBuildBusy: [
    'A file or recording is still being sent. Try again when it is done.',
    'Đang gửi tệp hoặc ghi âm. Xong rồi hãy bấm lại.'
  ],
  newBuildUnsaved: [
    'Something you typed or picked here isn’t saved and would be lost.',
    'Có chữ hoặc ảnh ở đây chưa được lưu, cập nhật bây giờ sẽ mất.'
  ],
  draftUnsaved: [
    'What you typed isn’t saved on this device yet. Keep the app open and type again to retry.',
    'Chữ bạn vừa gõ chưa lưu được trên thiết bị này. Hãy giữ ứng dụng mở và gõ tiếp để thử lại.'
  ],
  newBuildUnreachable: [
    'Can’t reach the computer. Try again in a moment.',
    'Chưa kết nối được máy tính. Hãy thử lại sau ít phút.'
  ],
  updatesTitle: ['OrcaVIP on your computers', 'OrcaVIP trên máy tính'],
  updatesNote: [
    'Nothing updates by itself. An update starts only when you press Update.',
    'Máy tính không tự cập nhật. Chỉ cập nhật khi bạn bấm nút.'
  ],
  versionOut: ['{now} · {next} is out', '{now} · có bản {next}'],
  versionNewest: ['{now} · newest', '{now} · mới nhất'],
  versionHeld: [
    '{now} · a newer version is held back by this computer’s settings',
    '{now} · bản mới đang bị cài đặt của máy này giữ lại'
  ],
  versionChecking: ['{now} · checking…', '{now} · đang kiểm tra…'],
  versionUnknown: ['{now} · couldn’t check for updates', '{now} · chưa kiểm tra được bản mới'],
  updateByHand: ['update on the computer', 'cập nhật trên máy tính'],
  computerAway: ['Off or not connected', 'Đang tắt hoặc chưa kết nối'],
  stageQueued: ['Waiting for the other computer', 'Đang chờ máy kia cập nhật xong'],
  stageChecking: ['Checking for the newest version…', 'Đang tìm bản mới nhất…'],
  stageDownloading: ['Downloading {next}… {percent}%', 'Đang tải {next}… {percent}%'],
  stageInstalling: ['Installing {next} and restarting…', 'Đang cài {next} và khởi động lại…'],
  stageAway: ['Waiting for the computer to come back…', 'Đang chờ máy tính kết nối lại…'],
  stageReconnected: [
    'Reconnected on {now}, checking for more…',
    'Đã kết nối lại, đang chạy {now}, tìm bản mới hơn…'
  ],
  stageDone: ['Updated to {now}', 'Đã cập nhật lên {now}'],
  stageCurrent: ['Already on the newest version', 'Đang dùng bản mới nhất'],
  stageFailed: ['Not updated', 'Chưa cập nhật được'],
  stageAskAgain: ['Needs your OK', 'Cần bạn đồng ý lại'],
  confirmTitle: ['Update this computer', 'Cập nhật máy tính này'],
  confirmWhat: [
    'It installs the newest OrcaVIP and restarts it. Each step takes a few minutes, and some updates need two. This computer is out of reach meanwhile.',
    'Máy sẽ cài OrcaVIP mới nhất rồi khởi động lại. Mỗi bước mất vài phút, có lần cần hai bước. Trong lúc đó bạn không dùng được máy này từ xa.'
  ],
  confirmLooking: ['Seeing what is running there…', 'Đang xem máy đang chạy gì…'],
  confirmStops: ['These are running and will stop', 'Những việc này đang chạy và sẽ dừng'],
  confirmNothing: [
    'No chat is running there now.',
    'Hiện không có cuộc trò chuyện nào đang chạy trên máy.'
  ],
  confirmUnknown: [
    'Couldn’t check what is running there. Chats and terminals OrcaVIP runs itself will stop.',
    'Chưa xem được máy đang chạy gì. Các cuộc trò chuyện và terminal do OrcaVIP chạy sẽ dừng.'
  ],
  confirmMore: [
    'More started since you agreed. It will stop too.',
    'Từ lúc bạn đồng ý đã có thêm việc chạy. Việc đó cũng sẽ dừng.'
  ],
  confirmUpdate: ['Update now', 'Cập nhật ngay'],
  chat: ['Chat', 'Cuộc trò chuyện'],
  sshTerminal: ['SSH terminal', 'Terminal SSH'],
  terminals: ['{count} terminals', '{count} terminal'],
  andMore: ['{count} more', 'Và {count} việc nữa'],
  keepOpen: [
    'Keep this app open until it is done. You can close this sheet.',
    'Hãy để ứng dụng mở đến khi xong. Bạn có thể đóng bảng này.'
  ],
  close: ['Close', 'Đóng'],
  tryAgain: ['Try again', 'Thử lại'],
  failByHand: [
    'This computer can’t be updated from here. Update it on the computer itself.',
    'Không cập nhật được máy này từ đây. Hãy cập nhật ngay trên máy tính.'
  ],
  failPolicy: [
    'This computer’s update policy doesn’t allow it.',
    'Quy định cập nhật của máy này không cho phép.'
  ],
  failRefused: [
    'This device is no longer signed in on that computer.',
    'Thiết bị này không còn đăng nhập trên máy đó.'
  ],
  failCheck: [
    'The computer couldn’t look for a new version. Check its internet connection.',
    'Máy tính không tìm được bản mới. Hãy kiểm tra mạng của máy.'
  ],
  failDownload: [
    'The download failed or didn’t pass the safety check. Nothing was changed.',
    'Tải về bị lỗi hoặc không qua được bước kiểm tra an toàn. Máy vẫn giữ nguyên bản cũ.'
  ],
  failInstall: [
    'The computer couldn’t install the new version.',
    'Máy tính không cài được bản mới.'
  ],
  failNotInstalled: [
    'The computer is still on the old version. Look at its screen: it may be asking something.',
    'Máy vẫn đang ở bản cũ. Hãy xem màn hình máy, có thể máy đang hỏi gì đó.'
  ],
  failNotBack: [
    'The computer hasn’t come back. Check that it is on; it may still be installing.',
    'Máy chưa kết nối lại. Hãy xem máy có đang bật không, có thể máy vẫn đang cài.'
  ],
  failStopped: ['The update stopped before it finished.', 'Việc cập nhật dừng lại giữa chừng.']
} as const

export type WebAppCopyKey = keyof typeof COPY
export type WebAppCopy = (key: WebAppCopyKey, values?: Record<string, string | number>) => string

export function useWebAppCopy(): WebAppCopy {
  const vietnamese = useMobileUiLocale().startsWith('vi')
  return (key, values = {}) =>
    COPY[key][vietnamese ? 1 : 0].replace(/\{(\w+)\}/g, (_, name: string) =>
      String(values[name] ?? '')
    )
}
