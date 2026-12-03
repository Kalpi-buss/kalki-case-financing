import { expect, test, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { check, type CheckResult } from "./checks";

// The whole backer route on Stellar testnet, at phone (375) and laptop (1440) width:
// connect a team-held practice wallet, add the TUSDC trustline, deposit, follow
// every step, take a deposit back on a listing whose target is missed, and claim
// what came back on a listing whose end date passes. The outside signer and the
// backup are team stand-in keys (practice); the real outside people are on hold.

const SHOTS = "e2e/screenshots";
mkdirSync(SHOTS, { recursive: true });
const results: CheckResult[] = [];
const FRESH = process.env.E2E_FRESH !== "0";

const sh = (...args: string[]) => execFileSync("e2e/listing.sh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], env: { ...process.env } });
const secret = (key: string) => execFileSync("stellar", ["keys", "secret", key], { encoding: "utf8" }).trim();
const address = (key: string) => execFileSync("stellar", ["keys", "address", key], { encoding: "utf8" }).trim();
let n = 0;

async function shot(page: Page, name: string) {
  await page.waitForTimeout(400);
  const w = page.viewportSize()!.width;
  const file = `${String(++n).padStart(2, "0")}-${name}-${w}.png`;
  await page.screenshot({ path: `${SHOTS}/${file}`, fullPage: true });
  results.push(await check(page, `${file}`));
}

async function device(browser: Browser, width: number): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width, height: width < 600 ? 812 : 900 },
    isMobile: width < 600,
    hasTouch: width < 600,
    deviceScaleFactor: width < 600 ? 2 : 1,
  });
  return ctx.newPage();
}

/**
 * Moves inside the app without a page load, as a person does by clicking:
 * the practice key lives only in the tab's memory, so a reload disconnects it.
 */
async function go(page: Page, path: string) {
  await page.evaluate((p) => {
    window.history.pushState({}, "", p);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
  await page.waitForTimeout(300);
}

async function connect(page: Page, key: string) {
  await page.goto("/");
  await page.getByTestId("wallet-practice-key").click();
  await page.locator("#kp-in").fill(secret(key));
  await page.getByRole("button", { name: "Use this practice key" }).click();
  await expect(page.getByTestId("connect-status")).toContainText("Connected");
}

async function addTrustline(page: Page, issuer: string) {
  const row = page.getByTestId(`asset-${issuer.slice(0, 6)}`);
  await row.getByTestId("add-trustline").click();
  await expect(row.getByTestId("trustline-done")).toBeVisible();
}

async function deposit(page: Page, caseId: string, amount: string, shots?: string) {
  await go(page, `/cases/${caseId}`);
  await expect(page.getByTestId("wallet-token")).not.toHaveText("not added");
  await page.getByTestId("amount").fill(amount);
  await page.getByTestId("review-deposit").click();
  await expect(page.getByTestId("confirm-sheet")).toBeVisible();
  if (shots) await shot(page, `${shots}-confirm`);
  await page.getByTestId("sign-deposit").click();
  await expect(page.getByTestId("action-done")).toBeVisible();
  if (shots) await shot(page, `${shots}-done`);
}

/** Reloads until the button shows and is enabled (a deadline or end date has passed on chain). */
async function waitEnabled(page: Page, url: string, testId: string, minutes: number) {
  const until = Date.now() + minutes * 60_000;
  for (;;) {
    await go(page, "/cases");
    await go(page, url);
    await expect(page.getByTestId("reread")).toBeVisible();
    await page.waitForTimeout(1500);
    const b = page.getByTestId(testId);
    if ((await b.isVisible()) && (await b.isEnabled())) return;
    if (Date.now() > until) throw new Error(`${testId} still disabled after ${minutes} minutes`);
    await page.waitForTimeout(20_000);
  }
}

test("backer route end to end, phone and laptop", async ({ browser }) => {
  if (FRESH) await test.step("fresh practice listings (team stand-in keys)", async () => {
    sh("setup");
  });
  const cases = JSON.parse(execFileSync("cat", ["public/cases.json"], { encoding: "utf8" })).cases;
  const A = cases.find((c: { id: string }) => c.id === "practice-app-a");
  const issuer: string = A.asset.issuer;
  const phone = await device(browser, 375);
  const laptop = await device(browser, 1440);

  await test.step("screen 1: connect and add TUSDC (phone, backer 1)", async () => {
    await phone.goto("/");
    await expect(phone.getByTestId("wallet-list")).toContainText("Practice key");
    await shot(phone, "setup-start");
    await connect(phone, "ka-b1");
    await expect(phone.getByTestId(`asset-${issuer.slice(0, 6)}`)).toContainText("not added");
    await shot(phone, "setup-connected");
    await addTrustline(phone, issuer);
    await shot(phone, "setup-ready");
  });

  await test.step("screen 1: connect and add TUSDC (laptop, backer 2)", async () => {
    await laptop.goto("/");
    await shot(laptop, "setup-start");
    await connect(laptop, "ka-b2");
    await shot(laptop, "setup-connected");
    await addTrustline(laptop, issuer);
    await shot(laptop, "setup-ready");
  });

  await test.step("the team sends practice TUSDC to both wallets", async () => {
    sh("mint", "ka-b1", "70");
    sh("mint", "ka-b2", "50");
  });

  await test.step("screen 2: browse and deposit (phone, backer 1)", async () => {
    await go(phone, "/cases");
    await expect(phone.getByTestId("case-card-practice-app-a")).toContainText("Taking deposits");
    await shot(phone, "cases");
    await go(phone, "/cases/practice-app-a");
    await expect(phone.getByTestId("listed")).toContainText("listed");
    await expect(phone.getByTestId("risks")).toBeVisible();
    await shot(phone, "case-taking-deposits");
    await deposit(phone, "practice-app-a", "60", "deposit-a");
    await expect(phone.getByTestId("my-deposit")).toHaveText("60.00");
    await deposit(phone, "practice-app-b", "10");
    // Moving from one case to another in the app must never carry the deposit to the wrong case.
    await expect(phone.getByTestId("my-deposit")).toHaveText("10.00");
    await go(phone, "/cases/practice-app-a");
    await expect(phone.getByTestId("my-deposit")).toHaveText("60.00");
  });

  await test.step("screen 2: over the target is refused, then deposit (laptop, backer 2)", async () => {
    await go(laptop, "/cases");
    await shot(laptop, "cases");
    await go(laptop, "/cases/practice-app-a");
    await laptop.getByTestId("amount").fill("50");
    await expect(laptop.getByText("Only 40.00 is left before the target")).toBeVisible();
    await expect(laptop.getByTestId("review-deposit")).toBeDisabled();
    await shot(laptop, "over-target");
    await deposit(laptop, "practice-app-a", "40", "deposit-a");
    await expect(laptop.getByText("Target reached. Waiting for a signer")).toBeVisible();
    await shot(laptop, "target-reached");
    await deposit(laptop, "practice-app-b", "10");
  });

  await test.step("screen 2: a wallet not on the backer list (phone, ka-b3)", async () => {
    const other = await device(browser, 375);
    await connect(other, "ka-b3");
    await go(other, "/cases/practice-app-b");
    await expect(other.getByTestId("not-listed")).toBeVisible();
    await expect(other.getByTestId("review-deposit")).toBeDisabled();
    await shot(other, "not-listed");
    await other.context().close();
  });

  await test.step("the team runs the steps (stand-in keys for the outside people)", async () => {
    sh("steps");
  });

  await test.step("screen 3: follow every step (phone and laptop)", async () => {
    for (const p of [phone, laptop]) {
      await go(p, "/cases/practice-app-a/follow");
      await expect(p.getByTestId("step-1")).toContainText("Released by Outside signer: stand-in (practice)");
      await expect(p.getByTestId("step-2")).toContainText("Returned");
      await expect(p.getByTestId("step-2")).toContainText("Credited to backers 29.91");
      await expect(p.getByTestId("step-3")).toContainText("Released by Named backup: stand-in (practice)");
      await expect(p.getByTestId("solvency")).toContainText("Holds what it owes");
      await expect(p.getByTestId("events-source")).toBeVisible();
      await shot(p, "follow-steps-done");
      await go(p, "/cases/practice-app-a");
      await expect(p.getByTestId("claim")).toBeDisabled();
      await shot(p, "steps-under-way");
    }
  });

  await test.step("the first practice run: a result in its 24-hour wait, read from the exported events file", async () => {
    for (const p of [phone, laptop]) {
      await go(p, "/cases/practice-1");
      await expect(p.getByTestId("result-card")).toContainText("Final at");
      await shot(p, "result-waiting");
      await go(p, "/cases/practice-1/follow");
      await expect(p.getByTestId("events-source")).toContainText("exported events");
      await shot(p, "practice-1-follow");
    }
  });

  await test.step("refund: listing B's deadline passes with the target missed", async () => {
    await waitEnabled(phone, "/cases/practice-app-b", "take-back", 20);
    await expect(phone.getByTestId("refund-note")).toContainText("The target was not reached");
    await shot(phone, "refund-open");
    await phone.getByTestId("take-back").click();
    await expect(phone.getByTestId("action-done")).toContainText("10.00 TUSDC sent back to");
    await shot(phone, "refund-done");
    await waitEnabled(laptop, "/cases/practice-app-b", "take-back", 5);
    await shot(laptop, "refund-open");
    await laptop.getByTestId("take-back").click();
    await expect(laptop.getByTestId("action-done")).toBeVisible();
    await shot(laptop, "refund-done");
  });

  await test.step("claim: listing A's end date passes, backers claim the returned step in proportion", async () => {
    await waitEnabled(phone, "/cases/practice-app-a", "claim", 20);
    // 29.91 credited; backer 1 put in 60 of 100, backer 2 put in 40 of 100.
    await expect(phone.getByTestId("claimable")).toContainText("17.946");
    await shot(phone, "claims-open");
    await phone.getByTestId("claim").click();
    await expect(phone.getByTestId("action-done")).toContainText("17.946 TUSDC sent to");
    await shot(phone, "claimed");
    await waitEnabled(laptop, "/cases/practice-app-a", "claim", 5);
    await expect(laptop.getByTestId("claimable")).toContainText("11.964");
    await shot(laptop, "claims-open");
    await laptop.getByTestId("claim").click();
    await expect(laptop.getByTestId("action-done")).toContainText("11.964 TUSDC sent to");
    await shot(laptop, "claimed");
  });

  await test.step("after the claims: the case log and solvency", async () => {
    for (const p of [phone, laptop]) {
      await go(p, "/cases/practice-app-a/follow");
      await expect(p.getByTestId("case-log")).toContainText("Claimed 17.946");
      await expect(p.getByTestId("case-log")).toContainText("Claimed 11.964");
      await shot(p, "follow-after-claims");
    }
  });

  writeFileSync(`${SHOTS}/checks.json`, JSON.stringify({ wallets: { b1: address("ka-b1"), b2: address("ka-b2"), b3: address("ka-b3") }, results }, null, 1));
  const bad = results.filter((r) => r.sideScroll || r.smallText.length || r.smallTargets.length || r.colourOnly.length);
  expect(bad, JSON.stringify(bad, null, 1)).toEqual([]);
});
