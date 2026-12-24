export {
  APP_CONTEXT_TAG,
  USER_MESSAGE_TAG,
  buildToolResultSystemContext,
  composeUserMessageWithAppContext,
  extractAuthorMessageText,
  prependSystemContextToToolOutput,
  stripLeadingSystemContext,
  wrapSystemContext,
} from '../../src/shared/system-context'

export {
  buildAppContextEnvelope,
  buildL1AgentContext,
} from '../../src/services/agent/l1-context'
