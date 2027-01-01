import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { chromium, type Browser, type Locator, type Page, type Request } from "playwright-core";
import { localEnvironment } from "../dev-local.mjs";

// Screenshots for the user manual, with the thing to press or read circled in red.
// Local stack only and made-up data. Needs an empty local database, the app at port 3100 (`npm run dev:local`, or a build of it as in manual.yml) and Google Chrome installed.
const app = "http://127.0.0.1:3100";
const shotFolder = join(import.meta.dirname, "../../manual/src/shots");
const username = process.env.MANUAL_USER ?? "admin"; // signing in ends the other sessions of the same account: pages taken at the same time need one each
const password = "LocalOnly-manual-1234";

const status: Record<string, string> = JSON.parse(execFileSync("supabase", ["status", "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
const local = localEnvironment(status);
const api = local.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(new URL(api).port, "54321", "Local Docker only");
const key = local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const sql = (query: string) => execFileSync("docker", ["exec", "supabase_db_Taraville_pj", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-c", query],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** A database with someone's own rows would put them in the pictures, and the demo rows would land among theirs. */
export function assertEmpty(...tables: string[]) {
  for (const table of tables) assert.equal(sql(`select count(*) from ${table}`), "0", `${table} is not empty: capture from a fresh local database`);
}

const admin = createClient(api, status.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

/** A sample person on the staff list who never signs in. */
export async function addStaff(name: string) {
  const saved = await admin.auth.admin.createUser({ email: "sample-staff@example.test", user_metadata: { full_name: name } });
  assert.equal(saved.error, null);
  sql(`update public.staff set is_active=true where id='${saved.data.user!.id}'`);
}

/** A picture to attach where a screen asks for one: a slip, a signed contract, a house. */
export const samplePhoto = (text = "ตัวอย่าง") => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#dfe6ee"/><text x="600" y="420" font-size="72" font-family="sans-serif" text-anchor="middle" fill="#1f3a5f">${text}</text></svg>`)).png().toBuffer();

/** The demo executive who takes the pictures, or a second one where two people must act. Returns a caller for the RPCs the screens use. */
export async function signInExecutive(name = username, fullName = "ผู้บริหาร (ตัวอย่าง)") {
  const email = `${name}@staff.taraville.invalid`;
  const listed = await admin.auth.admin.listUsers({ perPage: 1000 });
  assert.equal(listed.error, null);
  const existing = listed.data.users.find(user => user.email === email);
  const saved = existing ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
    : await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(saved.error, null);
  sql(`update public.staff set role='executive',full_name='${fullName}',is_active=true where id='${saved.data.user!.id}'`);
  const session = await createClient(api, key, { auth: { persistSession: false } }).auth.signInWithPassword({ email, password });
  assert.equal(session.error, null);
  const headers = { apikey: key, Authorization: `Bearer ${session.data.session!.access_token}`, "Content-Type": "application/json" };
  return async (name: string, input: Record<string, unknown>) => {
    const response = await fetch(`${api}/rest/v1/rpc/${name}`, { method: "POST", headers, body: JSON.stringify(input), signal: AbortSignal.timeout(15000) });
    const body = await response.json();
    assert.equal(response.status, 200, `${name}: ${JSON.stringify(body)}`);
    return body;
  };
}

/** One circle: an element, or several drawn as one. */
type Mark = Locator | Locator[];
type Box = { x: number; y: number; width: number; height: number };

const union = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map(box => box.x)), y = Math.min(...boxes.map(box => box.y));
  return { x, y, width: Math.max(...boxes.map(box => box.x + box.width)) - x, height: Math.max(...boxes.map(box => box.y + box.height)) - y };
};

/** Drawn in a popover, so the circles also sit above an open dialog. Several circles are numbered in the order given. */
function drawCircles(boxes: Box[]) {
  const layer = document.createElement("div");
  layer.id = "manual-circles";
  layer.popover = "manual";
  layer.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;overflow:visible;pointer-events:none";
  boxes.forEach((box, index) => {
    const circle = document.createElement("div");
    circle.style.cssText = `position:absolute;left:${box.x - 6}px;top:${box.y - 6}px;width:${box.width + 12}px;height:${box.height + 12}px;box-sizing:border-box;border:3px solid #e53935;border-radius:10px`;
    if (boxes.length > 1) {
      const badge = document.createElement("div");
      badge.textContent = String(index + 1);
      // Outside the corner, or it hides the first letter of a field's label. A menu item touches the picture's left edge: its number goes right.
      badge.style.cssText = `position:absolute;${box.x < 32 ? "right" : "left"}:-26px;top:-18px;width:24px;height:24px;border-radius:50%;background:#e53935;color:#fff;font:700 14px/24px sans-serif;text-align:center;box-shadow:0 0 0 2px #fff`;
      circle.append(badge);
    }
    layer.append(circle);
  });
  document.body.append(layer);
  layer.showPopover();
}

/** Runs in the page: how far down its own content reaches, footer and menu left out. */
function contentEnd() {
  return Math.max(0, ...[...document.querySelectorAll("main *, dialog[open] *, [role=dialog] *")]
    .filter(part => (!part.childElementCount || [...part.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) && !part.closest("footer"))
    .map(part => part.getBoundingClientRect().bottom));
}

export class Camera {
  readonly taken: string[] = [];
  private readonly browser: Browser;
  readonly page: Page;
  private readonly loading = new Set<Request>();
  private lastLoaded = 0;
  private constructor(browser: Browser, page: Page) {
    this.browser = browser;
    this.page = page;
    const loaded = (request: Request) => { this.loading.delete(request); this.lastLoaded = Date.now(); };
    page.on("request", request => this.loading.add(request));
    page.on("requestfinished", loaded);
    page.on("requestfailed", loaded);
  }

  /** Waits until nothing has loaded for a moment, counted from now: a press just before still has to send its request. With a method, only for requests under way. */
  private async settled(method?: "POST") {
    const start = Date.now();
    while ([...this.loading].some(request => !method || request.method() === method) || (!method && Date.now() - Math.max(start, this.lastLoaded) < 100)) {
      if (Date.now() - start > 10000) {
        console.log(`still loading after 10 seconds: ${[...this.loading].map(request => request.url()).join(" ")}`);
        this.loading.clear();
        return;
      }
      await this.page.waitForTimeout(20);
    }
  }

  static async open(name = username) {
    mkdirSync(shotFolder, { recursive: true });
    const browser = await chromium.launch({ channel: "chrome" });
    const context = await browser.newContext({ baseURL: app, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5, locale: "th-TH", timezoneId: "Asia/Bangkok", reducedMotion: "reduce" });
    const camera = new Camera(browser, await context.newPage());
    camera.page.setDefaultTimeout(15000);
    camera.page.setDefaultNavigationTimeout(90000); // the first visit compiles the page
    await camera.page.goto("/login");
    await camera.page.getByLabel("ชื่อผู้ใช้").fill(name);
    await camera.page.locator("#password").fill(password);
    await camera.page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
    await camera.page.waitForURL(url => !url.pathname.startsWith("/login"));
    return camera;
  }

  /** An item of the menu on the left, by the name staff read. */
  menu(name: string) {
    return this.page.locator("[data-slot=app-shell] > aside").getByRole("link", { name, exact: true });
  }

  /** Picks from a list by part of the text: a site's label also holds a code with the year in it. */
  async choose(select: Locator, text: string) {
    await select.selectOption(await select.locator("option", { hasText: text }).first().getAttribute("value"));
  }

  /** Opens a page and waits until every part has streamed in and React runs it: a click or text before that is lost. */
  async go(path: string) {
    await this.settled("POST"); // a save still on its way would be cut off
    await this.page.goto(path);
    await this.page.waitForFunction(() => !document.querySelector("template[id^='B:'], [hidden][id^='S:']")
      && [...document.querySelectorAll("main button")].every(button => Object.keys(button).some(name => name.startsWith("__reactProps"))));
    await this.settled();
  }

  /** `height` makes the window taller for a form that does not fit in 800px; empty space below the form is cut off. */
  async shot(name: string, marks: Mark[], height = 800) {
    assert.ok(!this.taken.includes(name), `${name} is taken twice`);
    await this.settled(); // a save redraws the page, and a circle needs a part that stays
    await this.page.setViewportSize({ width: 1280, height });
    const groups = marks.map(mark => Array.isArray(mark) ? mark : [mark]);
    await groups[0][0].scrollIntoViewIfNeeded();
    // The menu streams in after the page: until then its place holds grey bars.
    await this.page.waitForFunction(() => [...document.querySelectorAll("[data-slot=app-shell] > aside")].every(aside => aside.querySelector("nav")));
    await this.page.addStyleTag({ content: "nextjs-portal,[data-sonner-toaster]{display:none!important}*{caret-color:transparent!important}" });
    await this.page.evaluate(() => document.fonts.ready.then(() => undefined));
    const view = this.page.viewportSize()!;
    const boxes: Box[] = [];
    for (const group of groups) {
      const parts: Box[] = [];
      for (const part of group) {
        await part.waitFor(); // a renamed or missing button stops the run here
        const box = await part.boundingBox();
        assert.ok(box && box.width > 0 && box.height > 0, `${name}: nothing to circle at ${part}`);
        parts.push(box);
      }
      const box = union(parts);
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height, `${name}: a circle falls outside the picture`);
      boxes.push(box);
    }
    const end = Math.max(await this.page.evaluate(contentEnd), ...boxes.map(box => box.y + box.height));
    await this.page.evaluate(drawCircles, boxes);
    await this.page.screenshot({ path: join(shotFolder, `${name}.png`), clip: { x: 0, y: 0, width: view.width, height: Math.min(view.height, Math.max(800, Math.ceil(end) + 32)) } });
    await this.page.evaluate(() => document.getElementById("manual-circles")?.remove());
    this.taken.push(name);
    console.log(`shot ${name}`);
  }

  /** Runs the steps; a failure names the last picture taken and leaves the screen it stopped on. */
  async run(steps: (camera: Camera) => Promise<void>) {
    try {
      await steps(this);
      console.log(`PASS: ${this.taken.length} pictures`);
    } catch (error) {
      const stopped = join(shotFolder, "../../failed.png");
      await this.page.screenshot({ path: stopped }).catch(() => {});
      console.error(`FAIL after ${this.taken.at(-1) ?? "sign-in"}, at ${new URL(this.page.url()).pathname}, screen saved to ${stopped}`);
      throw error;
    } finally {
      await this.browser.close();
    }
  }
}
