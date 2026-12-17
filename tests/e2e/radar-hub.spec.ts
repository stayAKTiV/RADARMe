import { expect, test, type Page } from "@playwright/test";

async function openHub(page: Page) {
  await page.addInitScript(() => {
    sessionStorage.setItem("radarme_welcome_seen", "true");
  });
  await page.goto("/hub");
  await expect(page.getByTestId("radarhub-gl-stage")).toBeVisible({ timeout: 45_000 });
  await expect(page.locator("[data-testid='registry-room-canvas'] canvas")).toBeVisible({
    timeout: 45_000,
  });
}

test.describe("RADAR Hub GL stage", () => {
  test("mounts the registry-driven GL stage on /hub", async ({ page }) => {
    test.slow();
    await openHub(page);

    await expect(page.getByTestId("registry-room-stage-radarhub")).toBeVisible();
    await expect(page.getByTestId("radarhub-return-hallway")).toBeVisible();
    // The stage is driven by the registry, not a bespoke room.
    await expect(page.getByTestId("registry-room-stage-radarhub")).toHaveAttribute(
      "data-reduced-motion",
      /true|false/,
    );
  });

  test("Escape returns to the hallway", async ({ page }) => {
    test.slow();
    await openHub(page);

    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
  });

  test("the visible return control returns to the hallway", async ({ page }) => {
    test.slow();
    await openHub(page);

    await page.getByTestId("radarhub-return-hallway").click();
    await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
  });

  test("honours prefers-reduced-motion", async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openHub(page);

    await expect(page.getByTestId("registry-room-stage-radarhub")).toHaveAttribute(
      "data-reduced-motion",
      "true",
    );
  });

  test("/hub subroutes stay DOM application pages", async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem("radarme_welcome_seen", "true");
    });
    await page.goto("/hub/distribution");
    await expect(page.getByTestId("radarhub-gl-stage")).toHaveCount(0);
    await expect(page.getByTestId("registry-room-stage-radarhub")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
  });
});
