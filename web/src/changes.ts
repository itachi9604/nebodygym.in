// One event for "the saved data changed", so that syncing can notice it without every module knowing about sync.

export const CHANGED = 'nebodygym:changed'
export const SYNCED = 'nebodygym:synced'

export const notifyChange = () => dispatchEvent(new Event(CHANGED))
