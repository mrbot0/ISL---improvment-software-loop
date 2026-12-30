/**
 * Something the application has to ask before it goes on, from code that draws nothing: a request that needs the password
 * again, a page that would be left with words in it. One box in the page says it can ask (`on`), and whoever needs the
 * answer waits for it. Two at once ask once.
 *
 * With nobody there to ask, the answer is `otherwise`.
 */
export function question(otherwise = false) {
  let show = null;
  let waiting = null;
  return {
    /** @param {(about: any) => Promise<any>} fn  shows the box, and gives back what was answered */
    on(fn) {
      show = fn;
      return () => { if (show === fn) show = null; };
    },
    ask(about) {
      if (!show) return Promise.resolve(otherwise);
      waiting ??= Promise.resolve(show(about)).finally(() => { waiting = null; });
      return waiting;
    },
    canAsk: () => !!show,
  };
}
