import ApprovedModels from './ApprovedModels.jsx';
import CompanyRules from './CompanyRules.jsx';
import { HistoryButton } from '../ChangeHistory.jsx';
import { t as tr } from '../../i18n.js';
import SpendingLimits from './SpendingLimits.jsx';

/** What the company decides for every project: the least each has to ask, the models, and how much may be used. */
export default function AdminRules() {
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><HistoryButton about="rules:company" title={tr('What was changed in the company rules')} /></div>
      <CompanyRules />
      <ApprovedModels />
      <SpendingLimits />
    </div>
  );
}
