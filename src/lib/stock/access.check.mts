import assert from "node:assert/strict";
// @ts-expect-error Node runs this check directly.
import { stockAccess } from "./access.ts"

const granted = { view: true, cost_view: false, receive: false, issue: false, product_maintain: true, supplier_maintain: false, project_maintain: false, is_executive: false }
// Only `rpc` is used, so a stub stands in for the Supabase client.
const client = (reply: { data: unknown; error: { code: string } | null }) => ({ rpc: async () => reply }) as never

assert.deepEqual(await stockAccess(client({ data: granted, error: null })), granted)
assert.equal(await stockAccess(client({ data: null, error: { code: "42501" } })), null)
await assert.rejects(stockAccess(client({ data: null, error: { code: "XX000" } })), /โหลดสิทธิ์งานสต็อกไม่ได้/)
await assert.rejects(stockAccess(client({ data: { ...granted, view: "yes" }, error: null })), /โหลดสิทธิ์งานสต็อกไม่ได้/)
await assert.rejects(stockAccess(client({ data: { view: true }, error: null })), /โหลดสิทธิ์งานสต็อกไม่ได้/)
console.log("access.check passed")
