import * as React from "react";

/** The first focusable element on every page: lets keyboard users jump past the navigation. */
export function SkipLink() {
  return (
    <a
      href="#content"
      className="fixed top-2 left-2 z-[100] -translate-y-16 rounded-(--button-radius) bg-primary px-4 py-2 font-medium text-on-primary focus:translate-y-0"
    >
      Skip to content
    </a>
  );
}
