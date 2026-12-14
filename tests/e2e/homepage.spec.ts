import { expect, test, type Page } from "@playwright/test";

async function enterHallway(page: Page) {
  await page.addInitScript(() => {
    sessionStorage.setItem("radarme_welcome_seen", "true");
  });
  await page.goto("/?autostart=1");
  await expect(page.locator("[data-testid='studio-hallway-canvas-mount'] canvas")).toBeVisible({
    // The Three.js hallway and Vite's first route transform can exceed 20s on
    // a cold CI worker before the canvas is attached.
    timeout: 45_000,
  });
}

test.describe("Music Studio Hallway & Unified Studio Frame", () => {
  test("renders the STAY AKTIV floating logo without legacy footer nav or old top-left header", async ({
    page,
  }) => {
    test.slow();
    await enterHallway(page);

    await expect(page.getByTestId("studio-floating-logo")).toBeVisible();
    const logoImg = page.getByAltText("STAY AKTIV");
    await expect(logoImg).toBeVisible();
    // WS-1: the mark is the animated brand asset, served as a <picture> with
    // an animated WebP source and the app icon as the <img> fallback.
    await expect(logoImg).toHaveAttribute("src", "/media/brand/app-icon-512.png");
    await expect(page.getByTestId("studio-menu-toggle")).toBeVisible();
    // WS-1 replaced the RADARMatrix call-matrix button with the Mochi
    // companion, which lives in the top-left frame overlay.
    await expect(page.getByRole("button", { name: /Mochi, the RADARMe assistant/i })).toBeVisible();
    await expect(page.locator(".app-footer-wrapper")).toHaveCount(0);

    const bounds = await page.locator(".studio-hallway-stage").evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return {
        width: rect.width,
        height: rect.height,
        vw: window.innerWidth,
        vh: window.innerHeight,
      };
    });
    expect(bounds.width).toBe(bounds.vw);
    expect(bounds.height).toBe(bounds.vh);
  });

  test("syncs Day and Night mode with device prefers-color-scheme", async ({ page }) => {
    // The hallway canvas alone can take ~25s to attach on a cold worker, which
    // leaves no headroom inside the 30s default for the two lighting
    // assertions. This is a slow-start budget, not a relaxed assertion.
    test.slow();
    await page.emulateMedia({ colorScheme: "light" });
    await enterHallway(page);
    await expect(page.locator(".studio-hallway-stage")).toHaveAttribute(
      "data-studio-lighting",
      "day",
    );

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator(".studio-hallway-stage")).toHaveAttribute(
      "data-studio-lighting",
      "night",
    );
  });

  test("displays the registry doorways in Map view, supports two-step reveal into RADARMusic Distribution Services, and preserves unified Studio Frame on opened rooms", async ({
    page,
  }) => {
    // Hallway canvas mount + Vite dev-server cold transform of the target
    // route easily exceed the default 30s budget on CI runners.
    test.slow();
    await enterHallway(page);

    await page.getByTestId("hallway-map-tab").click();
    const mapDialog = page.getByRole("dialog", { name: /Studio Hallway Floorplan/i });
    await expect(mapDialog).toBeVisible();
    // WS-1: the map is projected from the environment registry, so the doors
    // are the registry rooms and wings rather than four hardcoded tags.
    await expect(mapDialog).toContainText("RADARMusic");
    await expect(mapDialog).toContainText("Store & Hub");
    await expect(mapDialog).toContainText("MotherLand");
    await expect(mapDialog).toContainText("The RADAR");

    // Walk to the first doorway from Map -> Door Reveal -> Enter Room.
    // Door 01 is RADARMusic (registry order); the distribution room is a
    // separate door further along the ring.
    await page.getByRole("button", { name: "Walk to Door" }).first().click();
    await expect(page.getByTestId("door-reveal-panel")).toBeVisible();
    await expect(page.getByTestId("door-reveal-panel")).toContainText("RADARMusic");

    await page.getByRole("button", { name: /Enter RADARMusic/i }).click();
    await expect(page).toHaveURL(/\/radarmusic/, { timeout: 45_000 });
    await expect(page.locator(".radar-visual-stage")).toBeVisible({ timeout: 20_000 });

    // Opened room keeps floating STAY AKTIV logo, HALLWAY | MAP, and zero legacy footer/header
    await expect(page.getByTestId("studio-floating-logo")).toBeVisible();
    await expect(page.getByTestId("hallway-home-tab")).toBeVisible();
    await expect(page.getByTestId("hallway-map-tab")).toBeVisible();
    await expect(page.locator(".app-footer-wrapper")).toHaveCount(0);
  });

  test("renders The MotherLand Hall in green instead of pink", async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem("radarme_welcome_seen", "true");
    });
    await page.goto("/motherland");
    const roseSpan = page.locator(".motherland-scope .text-rose").first();
    await expect(roseSpan).toBeVisible({ timeout: 12_000 });
    // The scope sets --rose to an oklch() green, so getComputedStyle returns
    // oklch(...) rather than rgb(...). Read the resolved colour and assert on
    // the hue instead of parsing channels that are no longer rgb.
    const color = await roseSpan.evaluate((el) => getComputedStyle(el).color);
    const oklch = color.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/i);
    if (oklch) {
      const hue = Number(oklch[3]);
      // Green sits around 150deg in oklch; pink/magenta sits near 0-20 or 330+.
      expect(hue).toBeGreaterThan(100);
      expect(hue).toBeLessThan(200);
    } else {
      const rgb = color.match(/\d+(\.\d+)?/g);
      expect(rgb).not.toBeNull();
      if (rgb) {
        const [r, g, b] = rgb.map(Number);
        expect(g).toBeGreaterThan(r);
        expect(g).toBeGreaterThan(b);
      }
    }
  });

  test("opens the wing hallways for Store & Hub and Distribution & The RADARRoom", async ({
    page,
  }) => {
    test.slow();
    await enterHallway(page);

    // WS-1: wing hallways render as an enclosed GL corridor (WingPassage3D),
    // not the removed TwinDoorHallway DOM overlay. The door labels stay
    // reachable through the passage's screen-reader nav.
    const wingDialog = page
      .getByTestId("wing-passage-gl")
      .or(page.getByTestId("wing-passage-fallback"));

    // Open Store & Hub -> 3 doors (RADARStore, RADAR Hub, Distribution Services)
    await page.getByTestId("hallway-map-tab").click();
    await page
      .locator("article", { hasText: "Store & Hub" })
      .getByRole("button", { name: /Open Hallway/i })
      .click();
    // WingPassage3D is a lazy chunk that pulls in three.js on first open, so
    // the passage mounts well after the click. 5s (the expect default) is not
    // enough on a cold worker; this is a mount budget, not a relaxed assertion.
    await expect(wingDialog).toBeVisible({ timeout: 30_000 });
    await expect(wingDialog.getByRole("button", { name: "RADARStore" })).toBeAttached();
    await expect(wingDialog.getByRole("button", { name: "RADAR Hub" })).toBeAttached();
    await expect(wingDialog.getByRole("button", { name: "Distribution Services" })).toBeAttached();

    // Escape returns to the main hallway.
    await page.keyboard.press("Escape");
    await expect(wingDialog).toBeHidden();

    // Return to the main hallway (Escape — the sr-only return button sits
    // under the HUD overlay), then open the second wing
    // (Distribution Services -> /distribution, The RADARRoom -> /media)
    await page.keyboard.press("Escape");
    await page.getByTestId("hallway-map-tab").click();
    await page
      .locator("article", { hasText: "Distribution & The RADARRoom" })
      .getByRole("button", { name: /Open Hallway/i })
      .click();
    await expect(wingDialog).toBeVisible({ timeout: 30_000 });
    await expect(wingDialog).toContainText("Distribution Services");
    await expect(wingDialog).toContainText("The RADARRoom");
    // RADARKit is an application introduced from inside Distribution Services,
    // never a door of its own.
    await expect(wingDialog.getByRole("button", { name: "Distribution Services" })).toBeAttached();
    await expect(wingDialog.getByRole("button", { name: "The RADARRoom" })).toBeAttached();
  });

  test("opens the Mochi companion chat and closes it again", async ({ page }) => {
    // Same cold-start budget as the lighting test: the hallway canvas plus the
    // Mochi figure mount can exceed the 30s default before the click lands.
    test.slow();
    await enterHallway(page);

    // WS-1: Mochi replaces the RADARMatrix call-matrix integration. Tapping
    // the figure opens a chat panel; closing it returns to the hallway.
    await page.getByRole("button", { name: /Mochi, the RADARMe assistant/i }).click();
    const panel = page.getByRole("dialog", { name: /Chat with Mochi/i });
    await expect(panel).toBeVisible();

    await panel.getByRole("button", { name: /Close chat/i }).click();
    await expect(panel).toBeHidden();
  });

  test("fits cleanly inside mobile portrait viewport", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await enterHallway(page);

    const overflow = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    expect(overflow.scrollW).toBeLessThanOrEqual(overflow.innerW + 1);
  });
});
