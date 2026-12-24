import { useState } from 'react'
import { Copy, QrCode } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '../../../ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { encodePairingQrDataUrl } from '@/lib/remote-pairing/pairing-qr-data-url'
import { createMobileWebUrl } from '../../../../../../shared/mobile-web-bundle/mobile-web-browser-path'

/** The same pairing code as a web address, for a phone, iPad or computer without the app. */
export function MobilePairingWebAppLink({
  pairingUrl,
  endpoint
}: {
  pairingUrl: string
  endpoint: string
}): React.JSX.Element {
  const t = useTranslate()
  const [qr, setQr] = useState<{ dataUrl: string; size: number | null } | null>(null)
  const link = createMobileWebUrl(endpoint, pairingUrl)

  async function copyLink(): Promise<void> {
    try {
      await window.api.ui.writeClipboardText(link)
      toast.success(t('components.settings.mobile.webApp.copied', 'Web link copied'))
    } catch {
      toast.error(t('components.settings.mobile.webApp.failed', 'Couldn’t prepare the web link'))
    }
  }

  async function showQr(): Promise<void> {
    const encoded = await encodePairingQrDataUrl(link)
    if (encoded.qrDataUrl === null) {
      toast.error(t('components.settings.mobile.webApp.failed', 'Couldn’t prepare the web link'))
      return
    }
    setQr({ dataUrl: encoded.qrDataUrl, size: encoded.qrSize })
  }

  return (
    <div className="flex w-full max-w-lg flex-col items-center gap-2 px-4">
      <p className="text-center text-xs text-muted-foreground">
        {t(
          'components.settings.mobile.webApp.description',
          'Or use OrcaVIP without the app: open this web link in Safari or another browser that can reach this computer.'
        )}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => void copyLink()}>
          <Copy />
          {t('components.settings.mobile.webApp.copy', 'Copy web link')}
        </Button>
        {qr ? null : (
          <Button type="button" variant="outline" size="sm" onClick={() => void showQr()}>
            <QrCode />
            {t('components.settings.mobile.webApp.showQr', 'Show web QR code')}
          </Button>
        )}
      </div>
      {qr ? (
        <img
          src={qr.dataUrl}
          alt={t('components.settings.mobile.webApp.qrAlt', 'QR code for the web link')}
          className="rounded-lg border border-border/60 bg-white p-3"
          style={{ width: qr.size ?? 288, height: qr.size ?? 288, imageRendering: 'pixelated' }}
        />
      ) : null}
    </div>
  )
}
