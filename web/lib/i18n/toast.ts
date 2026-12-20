// sonner's toast, with its text in the chosen language. Import toast from
// here, not from "sonner".
import { toast as base } from "sonner";
import { trAny } from "./index";

type Base = typeof base;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function opts(o: Any) {
  if (!o || typeof o !== "object") return o;
  const out = { ...o };
  if (typeof out.description === "string") out.description = trAny(out.description);
  if (out.action && typeof out.action === "object" && typeof out.action.label === "string") out.action = { ...out.action, label: trAny(out.action.label) };
  if (out.cancel && typeof out.cancel === "object" && typeof out.cancel.label === "string") out.cancel = { ...out.cancel, label: trAny(out.cancel.label) };
  return out;
}

const wrap =
  (fn: Any) =>
  (msg: Any, o?: Any) =>
    fn(trAny(msg), opts(o));

export const toast: Base = Object.assign(wrap(base) as Base, {
  ...base,
  success: wrap(base.success),
  error: wrap(base.error),
  info: wrap(base.info),
  warning: wrap(base.warning),
  message: wrap(base.message),
  loading: wrap(base.loading),
  promise: ((p: Any, o?: Any) =>
    base.promise(p, {
      ...o,
      loading: trAny(o?.loading),
      success: typeof o?.success === "function" ? (d: Any) => trAny(o.success(d)) : trAny(o?.success),
      error: typeof o?.error === "function" ? (e: Any) => trAny(o.error(e)) : trAny(o?.error),
    })) as Base["promise"],
});
