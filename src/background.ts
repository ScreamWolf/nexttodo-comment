import { registerActions } from "./actions.ts";
import { recoverPending } from "./comments.ts";

registerActions(nt);
void recoverPending(nt).catch(console.error);
