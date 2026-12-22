/** The parts of a click the link reads; a DOM or React mouse event fits. */
export interface PageClick { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; defaultPrevented: boolean; preventDefault(): void }
/** What an `<a>` to an OWOX page needs: its real address (copyable), and the handlers that open it. */
export interface PageLink { href: string; onClick: (e: PageClick) => void; onAuxClick: (e: PageClick) => void }
/** The address and handlers of the page at an app path such as `/ui/<project>/data-marts/<id>/overview`. */
export type PageLinker = (path: string) => PageLink;

/** The origin the Data Flow plugin uses for its links when neither the host nor the context can say their own. */
const FALLBACK_ORIGIN = 'https://app.owox.com';

interface HostUi {
  link?: (path: string) => { href: string; onClick: (e: PageClick) => void } | undefined;
  openExternal?: (url: string) => Promise<void>;
}

/**
 * Links to OWOX pages. The sandbox blocks `target="_blank"` and the host's `openExternal` drops anything but https, so every primary click
 * and a middle click are taken over: an https page opens in a new tab through `openExternal`, whatever the modifier keys; on an http host the
 * page opens in place through the app's own `navigate`, which asks about unsaved changes first and refuses during a save. The anchor keeps its real href, for copying.
 * The origin comes from the host's `ui.link`, then the context's `appOrigin`, then the Data Flow plugin's.
 */
export function pageLinker(ui: HostUi | undefined, appOrigin?: string, navigate?: (path: string) => void): PageLinker {
  return (path) => {
    const href = ui?.link?.(path)?.href ?? `${appOrigin ?? FALLBACK_ORIGIN}${path}`;
    const open = (e: PageClick) => {
      if (href.startsWith('https://')) {
        // without openExternal there is nothing to ask: the anchor stays as it is
        if (!ui?.openExternal) return;
        e.preventDefault();
        void ui.openExternal(href);
        return;
      }
      if (navigate) { e.preventDefault(); navigate(path); return; }
      ui?.link?.(path)?.onClick(e);
    };
    return {
      href,
      onClick: (e) => { if (e.button === 0) open(e); },
      onAuxClick: (e) => { if (e.button === 1) open(e); },
    };
  };
}
