// English and Vietnamese live here, not in the shared catalogs: only this private build shows them.
const COPY = {
  pairTitle: ['Connect to your computer', 'Kết nối với máy tính'],
  pairBody: [
    'On the computer, open OrcaVIP → Settings → Mobile, copy the web link, then paste it here.',
    'Trên máy tính, mở OrcaVIP → Settings → Mobile, sao chép liên kết web rồi dán vào đây.'
  ],
  pairField: ['Pairing link', 'Liên kết ghép nối'],
  pairAction: ['Connect', 'Kết nối'],
  pairing: ['Connecting…', 'Đang kết nối…'],
  linkInvalid: [
    'This link is damaged, expired, or not for a phone. Copy a new one from the computer.',
    'Liên kết bị hỏng, hết hạn hoặc không dành cho điện thoại. Hãy sao chép liên kết mới từ máy tính.'
  ],
  linkFailed: [
    'Couldn’t connect. Check that the computer is on, or copy a new link from it.',
    'Không kết nối được. Hãy kiểm tra máy tính đang bật, hoặc sao chép liên kết mới.'
  ],
  revoked: [
    'This device was removed on the computer. Pair it again to continue.',
    'Thiết bị này đã bị gỡ trên máy tính. Hãy ghép nối lại để tiếp tục.'
  ],
  installTitle: ['Add OrcaVIP to your Home Screen', 'Thêm OrcaVIP vào Màn hình chính'],
  installCopy: ['1. Copy the pairing link', '1. Sao chép liên kết ghép nối'],
  copied: ['Copied', 'Đã sao chép'],
  installShare: [
    '2. In Safari, tap Share, then Add to Home Screen.',
    '2. Trong Safari, chạm Chia sẻ rồi chọn Thêm vào MH chính.'
  ],
  installOpen: [
    '3. Open OrcaVIP from the Home Screen and paste the link there.',
    '3. Mở OrcaVIP từ Màn hình chính rồi dán liên kết vào đó.'
  ],
  useHere: ['Use in this browser instead', 'Dùng ngay trong trình duyệt này'],
  settingsTitle: ['OrcaVIP in this browser', 'OrcaVIP trên trình duyệt này'],
  settingsBody: [
    'Paired with this computer. Other settings are in the phone app or on the computer.',
    'Đã ghép nối với máy tính này. Các cài đặt khác nằm ở ứng dụng điện thoại hoặc trên máy tính.'
  ],
  unpair: ['Forget this computer', 'Quên máy tính này'],
  unpairBody: [
    'To cut off a lost device, remove it on the computer in Settings → Mobile.',
    'Nếu mất thiết bị, hãy gỡ nó trên máy tính trong Settings → Mobile.'
  ],
  reload: ['Reload', 'Tải lại'],
  close: ['Close', 'Đóng'],
  startFailed: ['OrcaVIP couldn’t open this screen.', 'OrcaVIP không mở được màn hình này.']
} as const

export function inBrowserLanguage([en, vi]: readonly [string, string]): string {
  return /^vi\b/i.test(navigator.language) ? vi : en
}

export function browserShellCopy(key: keyof typeof COPY): string {
  return inBrowserLanguage(COPY[key])
}
