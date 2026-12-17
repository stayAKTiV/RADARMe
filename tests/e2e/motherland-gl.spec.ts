import { expect, test, type Page } from "@playwright/test";

async function openMotherland(page: Page) {
  await page.addInitScript(() => {
    sessionStorage.setItem("radarme_welcome_seen", "true");
  });
  await page.goto("/motherland");
  await expect(page.getByTestId("motherland-gl-stage")).toBeVisible({ timeout: 45_000 });
  await expect(page.locator("[data-testid='registry-room-canvas'] canvas")).toBeVisible({
    timeout: 45_000,
  });
}

test.describe("MotherLand GL stage", () => {
  test("mounts the registry-driven GL stage on /motherland", async ({ page }) => {
    test.slow();
    await openMotherland(page);

    await expect(page.getByTestId("registry-room-stage-motherland")).toBeVisible();
    await expect(page.getByTestId("motherland-return-hallway")).toBeVisible();
    await expect(page.getByTestId("registry-room-stage-motherland")).toHaveAttribute(
      "data-reduced-motion",
      /true|false/,
    );
  });

  test("Escape returns to the hallway", async ({ page }) => {
    test.slow();
    await openMotherland(page);

    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
  });

  test("the visible return control returns to the hallway", async ({ page }) => {
    test.slow();
    await openMotherland(page);

    await page.getByTestId("motherland-return-hallway").click();
    await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });
  });

  test("honours prefers-reduced-motion", async ({ page }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openMotherland(page);

    await expect(page.getByTestId("registry-room-stage-motherland")).toHaveAttribute(
      "data-reduced-motion",
      "true",
    );
  });

  test("/motherland subroutes stay DOM application pages", async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem("radarme_welcome_seen", "true");
    });
    await page.goto("/motherland/feed");
    await expect(page.getByTestId("motherland-gl-stage")).toHaveCount(0);
    await expect(page.getByTestId("registry-room-stage-motherland")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
  });
});
