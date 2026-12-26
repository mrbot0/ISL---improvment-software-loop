import '@testing-library/jest-dom/vitest';
import * as axeMatchers from 'vitest-axe/matchers';
import { expect } from 'vitest';
import italian from '../italian.js';
import { provide } from '../i18n.js';

expect.extend(axeMatchers);
provide('it', italian);
