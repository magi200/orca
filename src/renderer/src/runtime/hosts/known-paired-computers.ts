import type { PublicKnownRuntimeEnvironment } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'

// Why an accessor, not an import of the store: what reads it loads from inside store slices.
let readKnown: () => readonly PublicKnownRuntimeEnvironment[] = () => []

export function registerKnownPairedComputers(
  read: () => readonly PublicKnownRuntimeEnvironment[]
): void {
  readKnown = read
}

export function knownPairedComputer(id: string): PublicKnownRuntimeEnvironment | undefined {
  return readKnown().find((entry) => entry.id === id)
}
