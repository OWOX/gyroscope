/** The parts of a click the link reads; a DOM or React mouse event fits. */
export interface PageClick { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; preventDefault(): void }
/** What an `<a>` to an OWOX page needs: its real address, and the click handler that opens it in a new tab through the host. */
export interface PageLink { href: string; onClick: (e: PageClick) => void }
/** The address and click of the page at an app path such as `/ui/<project>/data-marts/<id>`. */
export type PageLinker = (path: string) => PageLink;

/** The origin the Data Flow plugin uses for its links when the host cannot say its own. */
const FALLBACK_ORIGIN = 'https://app.owox.com';

interface HostUi { link?: (path: string) => { href: string } | undefined; openExternal?: (url: string) => Promise<void> }

/**
 * Links to OWOX pages that open in a new tab and leave this page, with its unsaved changes, where it is. The host gives its own origin through
 * `ui.link`; without it the Data Flow plugin's origin stands in. A plain click goes through `ui.openExternal`, since the sandbox allows no popups;
 * a modified click, another button, or a host without `openExternal` is left to the anchor's own `target="_blank"`.
 */
export function pageLinker(ui: HostUi | undefined): PageLinker {
  return (path) => {
    const href = ui?.link?.(path)?.href ?? `${FALLBACK_ORIGIN}${path}`;
    return {
      href,
      onClick: (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0 || !ui?.openExternal) return;
        e.preventDefault();
        void ui.openExternal(href);
      },
    };
  };
}
