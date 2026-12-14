/**
 * Barrel for the CRUD building blocks shared by the settings modals (commands,
 * scripts, skills, agents, workflows).
 *
 * Every one of those modals used to import the same ten symbols from
 * `./CRUDModal`, `./FormFields`, `./useCRUDForm` and `../shared/ItemsHeader` in
 * the exact same order — which jscpd read as duplicated code. Importing them
 * from here keeps a single import block per modal.
 */

export {
  useConfirmDialog,
  ConfirmButton,
  DeleteIcon,
  DuplicateIcon,
  ErrorBanner,
  DestinationSelector,
  ModalActions,
  FormField,
  FormTextArea,
  CRUDListHeader,
} from './CRUDModal'

export { NameIdFields } from './FormFields'
export { CRUDListScaffold } from './CRUDListScaffold'
export { useCRUDForm } from './useCRUDForm'
export { ItemsHeader } from '../shared/ItemsHeader'

export type { ReactNode } from 'react'
