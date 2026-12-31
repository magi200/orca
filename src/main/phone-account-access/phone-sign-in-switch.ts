// Whether phones signed in to this OrcaVIP account may open its computers: OrcaVIP Cloud's per-account
// switch, read from the signed-in session. Off, signed out or before the session loads: nothing runs.
import { ORCA_CLOUD_PHONE_SIGN_IN_FLAG } from '../../shared/orca-profiles/orca-cloud-capabilities'
import { isActiveCloudFlagOn } from '../orca-profiles/cloud-auth/active-team-capabilities'

export function phoneSignInOn(): boolean {
  return isActiveCloudFlagOn(ORCA_CLOUD_PHONE_SIGN_IN_FLAG)
}
