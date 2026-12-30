import { useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useRouteShown } from '../../navigation/route-shown'

/** react-native-web's own keeps a covered screen's sheet over the screen that covers it, such as another
 *  computer's opened from a notification. This one goes and comes back with its screen, typed text and all. */
export default function ModalPortal({ children }: { children: ReactNode }) {
  const shown = useRouteShown()
  const [box] = useState(() => document.createElement('div'))
  useLayoutEffect(() => {
    document.body.append(box)
    return () => box.remove()
  }, [box])
  useLayoutEffect(() => {
    box.style.display = shown ? '' : 'none'
  }, [box, shown])
  return createPortal(children, box)
}
