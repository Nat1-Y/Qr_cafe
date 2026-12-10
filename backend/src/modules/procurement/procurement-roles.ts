import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { normalizeRole } from "../../common/permissions/roles";

// Who does which step of Buying. These are fixed rules (not the owner's
// permission grid, which only opens or closes the whole Buying area), because
// approving and paying are money decisions.
//
//   ask      ask for items (a purchase request)       anyone with Buying
//   approve  approve, send back or reject             owner, manager, food & drinks manager
//   buy      suppliers, buy orders, supplier bills    owner, managers, buyer
//   receive  count goods that came in, start returns  owner, managers, buyer, storekeeper
//   pay      pay suppliers                            owner, manager, finance, accountant

export type Abilities = {
  ask: boolean;
  approve: boolean;
  buy: boolean;
  receive: boolean;
  pay: boolean;
  /** Sees every request, not only their own. */
  seeAll: boolean;
};

const APPROVE = new Set(["admin", "fb_manager"]);
const BUY = new Set(["admin", "fb_manager", "buyer"]);
const RECEIVE = new Set(["admin", "fb_manager", "buyer", "storekeeper"]);
const PAY = new Set(["admin", "finance", "accountant"]);

export function abilitiesFor(rawRole: unknown, ownerScope = false): Abilities {
  const role = normalizeRole(rawRole);
  if (ownerScope || isAllAccessRole(role)) {
    return { ask: true, approve: true, buy: true, receive: true, pay: true, seeAll: true };
  }
  // The till (no signed-in person) can't use Buying.
  if (!role) return { ask: false, approve: false, buy: false, receive: false, pay: false, seeAll: false };
  const a = {
    ask: true,
    approve: APPROVE.has(role),
    buy: BUY.has(role),
    receive: RECEIVE.has(role),
    pay: PAY.has(role),
  };
  return { ...a, seeAll: a.approve || a.buy || a.receive || a.pay };
}

export type Step = keyof Omit<Abilities, "seeAll">;

/** What to say when someone tries a step that isn't theirs. */
export const STEP_REFUSED: Record<Step, string> = {
  ask: "You can't ask for items. Ask your manager.",
  approve: "Only the owner or a manager can approve. Ask your manager.",
  buy: "Only the owner, a manager or the buyer can do this. Ask your manager.",
  receive: "Only the storekeeper, the buyer or a manager can receive goods. Ask your manager.",
  pay: "Only the owner or finance can pay suppliers. Ask your manager.",
};
