import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const demo = (name: string) => path.resolve(__dirname, "../../demo-data", name);
const PASSWORD = "Correct-horse-9";
const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function register(page: Page, organization: string) {
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Nora Field");
  await page.getByLabel("Work email").fill(`nora.${unique()}@example.com`);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Organization name").fill(organization);
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByRole("heading", { name: "What do you need to know?" })).toBeVisible();
}

async function ask(page: Page, question: string) {
  const answers = page.getByRole("article", { name: "Answer" });
  const before = await answers.count();
  await page.getByLabel("Your question").fill(question);
  await page.getByLabel("Your question").press("Enter");
  await expect(answers).toHaveCount(before + 1);
  return answers.last();
}

test("from registration to a verified, cited answer, with other organizations locked out", async ({ page, browser }) => {
  await register(page, `Field Works ${unique()}`);
  await expect(page.getByText("Your library is empty")).toBeVisible();

  // Upload two real PDFs and wait for indexing.
  await page.getByRole("button", { name: "Add documents" }).click();
  await page.getByLabel("Choose files").setInputFiles([demo("remote-work-policy-2024.pdf"), demo("remote-work-policy-2026.pdf")]);
  await page.getByRole("button", { name: "Upload 2 files" }).click();
  await expect(page.getByText("Upload finished")).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  await expect(page.getByRole("table").getByText("Ready", { exact: true })).toHaveCount(2);

  // Ask, read the answer, and open the evidence.
  await page.getByRole("link", { name: "AI Assistant" }).click();
  const first = await ask(page, "How many days per week can I work remotely according to the 2026 policy?");
  await expect(first).toContainText("three days per week");
  await expect(first.getByText("Verified", { exact: true })).toBeVisible();
  await first.getByRole("button", { name: /steps in/ }).click();
  await expect(first.getByText("Finding evidence")).toBeVisible();
  await first.getByRole("button", { name: "Show source 1" }).first().click();
  const sources = page.getByRole("complementary", { name: "Sources" });
  await expect(sources).toContainText("Eligible employees may work remotely up to three days per week");
  await expect(sources).toContainText("Page 1");

  // A follow-up that only makes sense in context.
  const second = await ask(page, "And how far in advance must I request it?");
  await expect(second).toContainText("working days in advance");
  await first.getByRole("button", { name: "Helpful" }).click();
  await expect(page.getByText("your feedback was saved")).toBeVisible();

  // A question the library can't answer is declined.
  const declined = await ask(page, "What is the parking fee at the Lisbon airport?");
  await expect(declined.getByText("Not enough evidence")).toBeVisible();

  // Follow the citation to the page itself.
  await sources.getByRole("link", { name: "Open page 1" }).click();
  await expect(page).toHaveURL(/\/app\/documents\/.+page=1/);
  const documentUrl = page.url();

  // Compare the two versions.
  await page.getByRole("link", { name: "Compare Documents" }).click();
  await page.getByRole("button", { name: /The earlier document/ }).click();
  const picker = page.getByRole("dialog");
  await picker.getByRole("button", { name: /2024/ }).click();
  await picker.getByRole("button", { name: /2026/ }).click();
  await picker.getByRole("button", { name: "Use these" }).click();
  await expect(page.getByRole("button", { name: /^Changed \d+/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "8. Working from another country" })).toBeVisible();

  // Search, history and analytics reflect what just happened.
  await page.goto("/app/library?q=home+office+allowance");
  await expect(page.getByText("600 USD every two years", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("link", { name: /How many days per week/ })).toBeVisible();
  await page.getByRole("link", { name: "Analytics" }).click();
  await expect(page.getByText("Questions", { exact: true }).locator("..")).toContainText("3");

  // Evaluation says what it needs instead of showing invented scores.
  await page.getByRole("link", { name: "Evaluations" }).click();
  await expect(page.getByText("No evaluation has been run")).toBeVisible();

  // Someone from another organization can't open the document.
  const other = await (await browser.newContext()).newPage();
  await register(other, `Rival ${unique()}`);
  await other.goto(documentUrl);
  await expect(other.getByRole("alert").first()).toContainText("was not found, or you don't have access");
});

test("an invited employee sees no administration, and deletion removes a document from search", async ({ page, browser }) => {
  await register(page, `North ${unique()}`);
  await page.getByRole("link", { name: "People and roles" }).click();
  await page.getByRole("button", { name: "Invite someone" }).click();
  await page.getByLabel("Email", { exact: true }).fill(`lee.${unique()}@example.com`);
  await page.getByRole("button", { name: "Create invitation" }).click();
  const link = await page.getByLabel("Invitation link").inputValue();
  await page.getByRole("button", { name: "Done" }).click();

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await guest.getByLabel("Full name").fill("Lee Marsh");
  await guest.getByLabel("Password").fill(PASSWORD);
  await guest.getByRole("button", { name: "Create account" }).click();
  await expect(guest.getByRole("heading", { name: "What do you need to know?" })).toBeVisible();
  await expect(guest.getByRole("link", { name: "Audit log" })).toHaveCount(0);
  await guest.goto("/app/admin/audit");
  await expect(guest.getByText("You don't have access to this page")).toBeVisible();

  await page.getByRole("link", { name: "Documents", exact: true }).click();
  await page.getByRole("button", { name: "Add documents" }).first().click();
  await page.getByLabel("Choose files").setInputFiles(demo("it-equipment-catalogue.xlsx"));
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("table").getByText("Ready", { exact: true })).toBeVisible();
  await guest.goto("/app/library?q=standing+desk+approval");
  await expect(guest.getByText("Standing desk", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete document" }).click();
  await expect(page.getByText("No documents yet")).toBeVisible();
  await guest.reload();
  await expect(guest.getByText(/Nothing found for/)).toBeVisible();
});

test("the landing page works without WebGL or motion, and on a phone", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your organization's knowledge. Finally connected.");
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.getByRole("button", { name: "Hybrid search" }).click();
  await expect(page.getByText(/The right passage/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
