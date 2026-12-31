import {
  CORPORATE_ACTIONS,
  workOutPortfolio,
  type CorporateActionType,
  type EntryContent,
  type PickedSecurity,
} from "./portfolio";

export interface CorporateAction extends PickedSecurity {
  exDate: string;
  type: CorporateActionType;
  /** NSE's words for it. */
  description: string;
  /** Null for a rights issue or demerger, which leaves the number of shares held as it was. */
  shareRatio: { after: number; before: number } | null;
}

/** A Corporate Action of a Security held on its ex-date that nothing has been recorded about. */
export interface PendingAction extends PickedSecurity {
  exDate: string;
  type: CorporateActionType;
  description: string;
  /** Before the ex-date. */
  held: number;
  /** Null when the number of shares doesn't change. `hasFraction` says a fraction of a share was left out. */
  suggestion: { quantityAfter: number; hasFraction: boolean } | null;
  /** An earlier one that has to be dealt with first, as it changes `held`. */
  waitsFor: { type: CorporateActionType; exDate: string } | null;
}

/** Oldest first. Nothing is recorded until the owner confirms it. */
export function pendingActions(contents: EntryContent[], actions: CorporateAction[]): PendingAction[] {
  const dealtWith = new Set(contents.flatMap(dealtWithKeys));
  const pending: PendingAction[] = [];
  const firstShareChange = new Map<string, PendingAction>();

  for (const action of combineAlike(actions).sort(byDateThenType)) {
    if (dealtWith.has(actionKey(action.securityId, action.exDate, action.type))) continue;
    const held = heldBeforeAction(contents, action);
    if (held <= 0) continue;
    const { shareRatio, ...found } = action;
    const earlier = shareRatio && firstShareChange.get(action.securityId);
    const entry: PendingAction = {
      ...found,
      held,
      suggestion: shareRatio && {
        quantityAfter: Math.floor((held * shareRatio.after) / shareRatio.before),
        hasFraction: (held * shareRatio.after) % shareRatio.before !== 0,
      },
      waitsFor: earlier ? { type: earlier.type, exDate: earlier.exDate } : null,
    };
    if (shareRatio && !earlier) firstShareChange.set(action.securityId, entry);
    pending.push(entry);
  }
  return pending;
}

/** The shares that an action changes: those held at the start of its ex-date, after any that takes effect before it that day. */
export function heldBeforeAction(
  contents: EntryContent[],
  { securityId, exDate, type }: Pick<CorporateAction, "securityId" | "exDate" | "type">,
): number {
  const earlier = contents.filter(
    (c) => c.date < exDate || (c.date === exDate && c.kind === "shareChange" && typeOrder(c.changeType) < typeOrder(type)),
  );
  return workOutPortfolio(earlier).held.find((h) => h.securityId === securityId)?.quantity ?? 0;
}

const typeOrder = (type: CorporateActionType) => CORPORATE_ACTIONS.findIndex((a) => a.type === type);

function byDateThenType(a: CorporateAction, b: CorporateAction): number {
  return a.exDate.localeCompare(b.exDate) || typeOrder(a.type) - typeOrder(b.type) || a.symbol.localeCompare(b.symbol);
}

const actionKey = (securityId: string, exDate: string, type: CorporateActionType) => [securityId, exDate, type].join();

function dealtWithKeys(content: EntryContent): string[] {
  switch (content.kind) {
    case "shareChange":
      return [actionKey(content.security.securityId, content.date, content.changeType)];
    case "demerger":
      return [actionKey(content.security.securityId, content.date, "demerger")];
    case "dismissedAction":
      return [actionKey(content.security.securityId, content.date, content.actionType)];
    default:
      return [];
  }
}

/** An entry records a type once per ex-date, so two of one type that day are confirmed together. */
function combineAlike(actions: CorporateAction[]): CorporateAction[] {
  const combined = new Map<string, CorporateAction>();
  for (const action of actions) {
    const key = actionKey(action.securityId, action.exDate, action.type);
    const other = combined.get(key);
    combined.set(
      key,
      other
        ? {
            ...other,
            description: `${other.description}, ${action.description}`,
            shareRatio: other.shareRatio &&
              action.shareRatio && {
                after: other.shareRatio.after * action.shareRatio.after,
                before: other.shareRatio.before * action.shareRatio.before,
              },
          }
        : action,
    );
  }
  return [...combined.values()];
}
