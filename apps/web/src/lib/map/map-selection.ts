// T-26 list/map synchronisation state: one committed selection plus one transient hover.
// Map and list components only dispatch user intents; neither echoes state back as an event,
// so selection cannot loop between the card and the marker.

export type InteractionSource = 'list' | 'map';

export interface MapSelectionState {
  /** The single authoritative committed selection (opens the preview). */
  selectedId: string | null;
  /** Transient highlight from hovering/focusing a card or marker; never opens a preview. */
  hover: { id: string; source: InteractionSource } | null;
}

export type MapSelectionAction =
  | { type: 'select'; id: string }
  | { type: 'clear-selection' }
  | { type: 'hover'; id: string; source: InteractionSource }
  | { type: 'unhover'; id: string; source: InteractionSource }
  | { type: 'reconcile'; eligibleIds: ReadonlySet<string> };

export const INITIAL_MAP_SELECTION: MapSelectionState = { selectedId: null, hover: null };

export function mapSelectionReducer(
  state: MapSelectionState,
  action: MapSelectionAction,
): MapSelectionState {
  switch (action.type) {
    case 'select':
      return state.selectedId === action.id ? state : { ...state, selectedId: action.id };
    case 'clear-selection':
      return state.selectedId === null ? state : { ...state, selectedId: null };
    case 'hover':
      return state.hover?.id === action.id && state.hover.source === action.source
        ? state
        : { ...state, hover: { id: action.id, source: action.source } };
    case 'unhover':
      // Only the source that set the hover may clear it (a late map leave cannot clear a card hover).
      return state.hover?.id === action.id && state.hover.source === action.source
        ? { ...state, hover: null }
        : state;
    case 'reconcile': {
      const selectedId =
        state.selectedId !== null && action.eligibleIds.has(state.selectedId)
          ? state.selectedId
          : null;
      const hover = state.hover && action.eligibleIds.has(state.hover.id) ? state.hover : null;
      return selectedId === state.selectedId && hover === state.hover
        ? state
        : { selectedId, hover };
    }
  }
}

/** The id to emphasise: the transient hover wins visually, the selection persists underneath. */
export function highlightedId(state: MapSelectionState): string | null {
  return state.hover?.id ?? state.selectedId;
}
