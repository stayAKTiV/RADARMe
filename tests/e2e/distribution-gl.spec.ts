import { expect, test, type Page } from "@playwright/test";

async function openDistribution(page: Page) {
  await page.addInitScript(() => {
    sessionStorage.setItem("radarme_welcome_seen", "true");
  });
  await page.goto("/distribution");
}

async function waitForHydration(page: Page) {
  await page.waitForFunction(
    () => {
      const form = document.querySelector("form");
      if (!form) return false;
      return Object.keys(form).some(
        (k) => k.startsWith("__reactFiber$") || k.startsWith("__reactProps$"),
      );
    },
    undefined,
    { timeout: 30_000 },
  );
}

async function signUpAndOnboard(page: Page) {
  const email = `dist-gl-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const password = "RadarTest!2026";

  await page.goto("/auth/register");
  await waitForHydration(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole("button", { name: /Continue/i }).click();
  await expect(page).toHaveURL(/\/auth\/verify/, { timeout: 20_000 });

  // No email provider runs in this environment, so the server surfaces the
  // issued code on the page (dev-only). Enter it exactly as issued.
  const devCode = page.getByTestId("dev-verification-code-value");
  await expect(devCode).toHaveText(/^\d{6}$/, { timeout: 20_000 });
  const code = (await devCode.textContent()) ?? "";
  for (let i = 1; i <= 6; i++) {
    await page.getByLabel(`Digit ${i}`).fill(code[i - 1]);
  }
  await page.getByRole("button", { name: /Verify email/i }).click();
  await expect(page).toHaveURL(/\/onboarding\/profile/, { timeout: 20_000 });

  await page.getByPlaceholder("e.g. Nova Rain").fill("Distribution Tester");
  await page.getByPlaceholder("novarain").fill(`dist${Date.now() % 100000}`);
  await page.getByRole("button", { name: /Continue/i }).click();
  await expect(page).toHaveURL(/\/onboarding\/artist/, { timeout: 20_000 });

  await page.getByPlaceholder(/Lagos, London, Atlanta/).fill("Lagos");
  await page.getByRole("button", { name: "Afrobeats" }).click();
  await page.getByRole("button", { name: /Enter RADARMe/i }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
}

test.describe("Distribution Services GL stage", () => {
  test("unauthenticated visit shows the restricted gate and no GL canvas", async ({ page }) => {
    await openDistribution(page);

    await expect(
      page.getByRole("heading", { name: /RADARMusic Distribution Services/i }),
    ).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("distribution-gl-stage")).toHaveCount(0);
    await expect(page.getByTestId("registry-room-stage-distribution")).toHaveCount(0);
    await expect(page.locator("[data-testid='registry-room-canvas'] canvas")).toHaveCount(0);
  });

  test("authenticated visit mounts the registry-driven GL stage", async ({ page }) => {
    test.slow();
    await signUpAndOnboard(page);
    await openDistribution(page);

    await expect(page.getByTestId("distribution-gl-stage")).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId("registry-room-stage-distribution")).toBeVisible();
    await expect(page.locator("[data-testid='registry-room-canvas'] canvas")).toBeVisible({
      timeout: 45_000,
    });
    await expect(page.getByTestId("distribution-return-hallway")).toBeVisible();
  });

  test("Escape returns to the hallway from the authenticated stage", async ({ page }) => {
    test.slow();
    await signUpAndOnboard(page);
    await openDistribution(page);

    await expect(page.getByTestId("distribution-gl-stage")).toBeVisible({ timeout: 45_000 });
    // The stage attaches its Escape listener once the shared renderer is ready
    // and the canvas is mounted; wait for that before pressing Escape.
    await expect(page.locator("[data-testid='registry-room-canvas'] canvas")).toBeVisible({
      timeout: 45_000,
    });
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
  });

  test("honours prefers-reduced-motion", async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signUpAndOnboard(page);
    await openDistribution(page);

    await expect(page.getByTestId("registry-room-stage-distribution")).toHaveAttribute(
      "data-reduced-motion",
      "true",
      { timeout: 45_000 },
    );
  });
});
