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
  reload: ['Reload', 'Tải lại'],
  close: ['Close', 'Đóng'],
  startFailed: ['OrcaVIP couldn’t open this screen.', 'OrcaVIP không mở được màn hình này.']
} as const

let chosenLanguage: string | null = null

/** The language picked in the app; null follows the phone's. */
export function setBrowserShellLanguage(language: string | null): void {
  chosenLanguage = language
}

export function browserShellLanguage(): string {
  return chosenLanguage ?? navigator.language
}

export function inBrowserLanguage([en, vi]: readonly [string, string]): string {
  return /^vi\b/i.test(browserShellLanguage()) ? vi : en
}

export function browserShellCopy(key: keyof typeof COPY): string {
  return inBrowserLanguage(COPY[key])
}
