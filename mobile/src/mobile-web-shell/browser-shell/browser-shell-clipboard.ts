/** Plain http hides `navigator.clipboard`; the older copy command still works there inside a tap. */
export async function copyInBrowser(value: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(value)
      return true
    } catch {
      // Fall through: Safari refuses once the tap has expired.
    }
  }
  const active = document.activeElement
  const field = document.createElement('textarea')
  field.value = value
  field.readOnly = true
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px'
  document.body.append(field)
  field.select()
  field.setSelectionRange(0, value.length)
  const copied = document.execCommand('copy')
  field.remove()
  if (active instanceof HTMLElement) {
    active.focus({ preventScroll: true })
  }
  return copied
}
