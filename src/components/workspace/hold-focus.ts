/** About a second, for a removal that waits for a transition. After a request, call the returned function then. */
const MAX_FRAMES = 60;

/**
 * For an action that removes the control it came from. Browsers then drop the focus to the top of the page, and someone
 * on a keyboard or a screen reader loses their place. Call this before the action, and the returned function with where
 * the focus should go; nothing happens if it was not lost.
 */
export function holdFocus(): (find: () => HTMLElement | null | undefined) => void {
  const from = document.activeElement;
  return find => {
    // Safari does not focus a button on click: there was no place to keep.
    if (!from || from === document.body) return;
    let frames = MAX_FRAMES;
    const check = () => {
      const at = document.activeElement;
      if (!at || at === document.body) find()?.focus({ preventScroll: true });
      else if (at === from && frames-- > 0) requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  };
}

const first = (selector: string) => document.querySelector<HTMLElement>(selector);

/** Where the skip link goes: the start of the page's content. */
export const mainArea = () => first("main, [role=main]");
/** The list's own controls. They stay whatever the list holds, except while no posting is saved at all. */
export const currentTab = () => first('.status-tab[aria-pressed="true"]') ?? mainArea();
export const pickingToggle = () => first(".picking-toggle") ?? mainArea();
