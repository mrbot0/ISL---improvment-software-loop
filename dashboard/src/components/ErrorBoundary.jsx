import { Component } from 'react';
import { reportError } from '../browserReports.js';
import { isStaleChunkError, reloadForNewBuild } from '../lazyView.js';
import { t as tr } from '../i18n.js';
import { CopyCode } from './Failure.jsx';
import Icon from './Icon.jsx';

/**
 * Route-level ERROR BOUNDARY (ISL_Frontend §4). A crash in one view (a bad render, an
 * unexpected shape from the API, LLM data rendered as a child) used to blank the whole
 * screen. Now it's caught: the shell survives, the view shows a friendly error + a reload,
 * and navigating away clears it (each view gets a fresh boundary via `key={view}`).
 *
 * ONE ERROR IS NOT LIKE THE OTHERS. "Failed to fetch dynamically imported module" means the tab is
 * holding an `index.html` from a previous build and asking for a chunk filename that no longer
 * exists. Remounting the view — which is all "Reload view" ever did — re-requests the same missing
 * file and fails identically, so the button was a no-op for the one error an operator hits most on a
 * control plane that redeploys while they watch it. Only a real page load fixes it.
 */
export class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('A view crashed and was contained by the error boundary:', error, info?.componentStack);
    reportError(error, info?.componentStack);
    // Recover without making the operator read a stack trace about a build they did not know changed.
    // Guarded against looping: if the fresh page fails the same way, the error is shown instead.
    if (isStaleChunkError(error)) reloadForNewBuild();
  }

  reset = () => {
    if (isStaleChunkError(this.state.error) && reloadForNewBuild()) return;
    this.setState({ error: null });
  };

  /** What is asked first of who writes that a page broke. Without what was after the `?`: there may be something of theirs in it. */
  details = () => [`${new Date().toISOString()}  ${location.hash.split('?')[0] || '#/'}`, String(this.state.error?.stack || this.state.error).slice(0, 2000), navigator.userAgent].join('\n\n');

  render() {
    if (this.state.error) {
      const stale = isStaleChunkError(this.state.error);
      return (
        <div className="grid h-full place-items-center p-8 text-center" role="alert">
          <div className="max-w-md">
            <div className="text-display">{stale ? <Icon name="restart" /> : <Icon name="alert" />}</div>
            <div className="mt-2 text-lead font-semibold text-white">
              {stale ? tr('This page is from an older version') : tr('This page ran into an error')}
            </div>
            <p className="mt-1 break-words text-body text-slate-500">
              {stale
                ? tr('ISL was updated while this tab was open. Reload to get the new version: nothing is lost.')
                : tr('The rest of ISL keeps working. If it happens again, this is what went wrong:')}
            </p>
            {!stale && <p className="mt-1 break-words font-mono text-note text-slate-400">{String(this.state.error?.message || this.state.error).slice(0, 240)}</p>}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button type="button" onClick={this.reset} className="btn-primary">
                {stale ? tr('Reload the page') : tr('Reload view')}
              </button>
              {!stale && <CopyCode text={this.details()} label={tr('Copy the details, for who looks after ISL')}>{tr('Copy the details')}</CopyCode>}
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
