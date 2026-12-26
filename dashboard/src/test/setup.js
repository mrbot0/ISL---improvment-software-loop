import '@testing-library/jest-dom/vitest';
import * as axeMatchers from 'vitest-axe/matchers';
import { afterEach, expect } from 'vitest';
import italian from '../italian.js';
import { provide } from '../i18n.js';

expect.extend(axeMatchers);
provide('it', italian);
// The filters of a page stay in the address, and the next test starts from an empty one.
afterEach(() => { if (typeof location !== 'undefined' && location.hash) history.replaceState(null, '', location.pathname); });
