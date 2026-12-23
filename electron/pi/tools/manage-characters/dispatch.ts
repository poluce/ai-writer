import type { ManageCharactersAction } from './actions'
import type {
  ManageCharactersContext,
  ManageCharactersHandler,
  ManageCharactersResult,
} from './context'
import { handleBatchCreate, handleCreate } from './handlers/create'
import { handleDelete } from './handlers/delete'
import { handleRead } from './handlers/read'
import { handleRename } from './handlers/rename'
import { handleUpdateRelationship } from './handlers/relationship'
import { handleTrackAppearances } from './handlers/track-appearances'
import { handleReadKnowledge, handleUpdateKnowledge } from './handlers/knowledge'
import { handleRepair } from './handlers/repair'
import { handleUpdate } from './handlers/update'
import type { ManageCharactersParams } from './schema'

const ACTION_HANDLERS: Record<ManageCharactersAction, ManageCharactersHandler> = {
  read: handleRead,
  track_appearances: handleTrackAppearances,
  read_knowledge: handleReadKnowledge,
  update_knowledge: handleUpdateKnowledge,
  create: handleCreate,
  batch_create: handleBatchCreate,
  update: handleUpdate,
  rename: handleRename,
  update_relationship: handleUpdateRelationship,
  delete: handleDelete,
  repair: handleRepair,
}

export function dispatchManageCharactersAction(
  action: ManageCharactersAction,
  params: ManageCharactersParams,
  context: ManageCharactersContext,
): Promise<ManageCharactersResult> | ManageCharactersResult {
  return ACTION_HANDLERS[action](params, context)
}
