'use client'

import { ActionButton } from '../../_ui/shell'
import { auditNow } from '../../actions'

export function RunAudit() {
  return (
    <ActionButton className="btn primary" working="Auditing… about a minute" run={auditNow}>
      Run an audit now
    </ActionButton>
  )
}
