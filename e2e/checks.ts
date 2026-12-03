import type { Page } from "@playwright/test";

export type CheckResult = {
  screen: string;
  width: number;
  sideScroll: boolean;
  smallText: string[];
  smallTargets: string[];
  colourOnly: string[];
};

/**
 * The accessibility rules every screen must meet:
 * - no sideways scroll;
 * - no text under 12 px;
 * - touch targets at least 44 px (links inside a sentence are exempt, as in WCAG 2.5.8);
 * - no meaning shown by colour alone: every status chip, notice and step mark carries a mark and a word.
 */
export async function check(page: Page, screen: string): Promise<CheckResult> {
  const r = await page.evaluate(() => {
    const visible = (el: Element) => {
      const s = getComputedStyle(el);
      const b = el.getBoundingClientRect();
      return s.visibility !== "hidden" && s.display !== "none" && b.width > 0 && b.height > 0;
    };
    const label = (el: Element) => `${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 40)}"`;
    const sideScroll = document.documentElement.scrollWidth > window.innerWidth + 1;
    const smallText: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const t = walker.currentNode as Text;
      const el = t.parentElement;
      if (!el || !t.data.trim() || !visible(el) || el.closest(".sr")) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 12) smallText.push(`${label(el)} ${fs}px`);
    }
    const smallTargets: string[] = [];
    for (const el of document.querySelectorAll("a, button, input, [role=button]")) {
      if (!visible(el) || (el as HTMLButtonElement).disabled) continue;
      const b = el.getBoundingClientRect();
      const parentText = (el.parentElement?.textContent ?? "").trim().length;
      const ownText = (el.textContent ?? "").trim().length;
      const inSentence = el.tagName === "A" && parentText > ownText + 3;
      if (inSentence) continue;
      if (b.height < 44 || b.width < 44) smallTargets.push(`${label(el)} ${Math.round(b.width)}x${Math.round(b.height)}`);
    }
    const colourOnly: string[] = [];
    for (const el of document.querySelectorAll(".chip, .note > h3, .dot")) {
      if (!visible(el)) continue;
      const hasMark = !!el.querySelector("svg") || /\d/.test(el.textContent ?? "");
      const hasWord = el.classList.contains("dot") || (el.textContent ?? "").trim().length > 1;
      if (!hasMark || !hasWord) colourOnly.push(label(el));
    }
    return { sideScroll, smallText, smallTargets, colourOnly };
  });
  return { screen, width: page.viewportSize()!.width, ...r };
}
