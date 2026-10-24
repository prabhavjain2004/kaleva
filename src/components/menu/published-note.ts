import type { ImportPlan } from "@/modules/menu/client";

/** What happens to guests after an import, in words. Shared by the spreadsheet and photo screens. */
export function publishedNote(s: ImportPlan["summary"]): string {
  if (s.newPublished > 0 && s.needsPrice === 0 && s.newItems === s.newPublished) {
    return "Your new dishes are live, so guests can see and order them now. Open the menu to check them, add photos, or hide anything you do not want to show.";
  }
  if (s.newPublished > 0) {
    return `${s.newPublished} new ${s.newPublished === 1 ? "dish is" : "dishes are"} live for guests. The rest are drafts: open the menu to add the missing prices and publish them.`;
  }
  if (s.newItems > 0) {
    return "Your new dishes are saved as drafts, so guests cannot see them yet. Open the menu to check them and publish when you are ready.";
  }
  return "Your dishes were updated.";
}
